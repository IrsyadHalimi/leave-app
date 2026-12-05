from datetime import date, timedelta
import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.leave import (
    LeaveApprovalStep,
    LeaveFlightTicket,
    LeaveRequest,
    ReturnConfirmation,
)
from app.models.master import Airline, Department, Site, TravelLocation
from app.models.rbac import User

router = APIRouter(prefix="/analytics", tags=["Analytics & Dashboard"])


@router.get("/overview")
def get_analytics_overview(
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Base Ticket Query
    ticket_stmt = (
        select(LeaveFlightTicket)
        .join(LeaveRequest, LeaveRequest.id == LeaveFlightTicket.leave_request_id)
        .join(User, User.id == LeaveRequest.user_id)
        .where(LeaveFlightTicket.ticket_status != "CANCELLED")
    )
    if site_id:
        ticket_stmt = ticket_stmt.where(User.site_id == site_id)
    if department_id:
        ticket_stmt = ticket_stmt.where(User.department_id == department_id)
    if start_date:
        ticket_stmt = ticket_stmt.where(LeaveFlightTicket.requested_date >= start_date)
    if end_date:
        ticket_stmt = ticket_stmt.where(LeaveFlightTicket.requested_date <= end_date)

    tickets = list(db.scalars(ticket_stmt).all())
    total_ticket_cost = sum(float(t.ticket_price) for t in tickets)
    priced_tickets = [t for t in tickets if float(t.ticket_price) > 0]
    avg_ticket_cost = (
        round(total_ticket_cost / len(priced_tickets), 2) if priced_tickets else 0.0
    )
    unbooked_tickets = sum(1 for t in tickets if t.ticket_status in ("REQUESTED", "QUOTED"))

    # Leave counts
    leave_stmt = select(LeaveRequest).join(User, User.id == LeaveRequest.user_id)
    if site_id:
        leave_stmt = leave_stmt.where(User.site_id == site_id)
    if department_id:
        leave_stmt = leave_stmt.where(User.department_id == department_id)
    leaves = list(db.scalars(leave_stmt).all())

    pending_approvals = sum(1 for l in leaves if l.status == "IN_APPROVAL")
    approved_leaves = sum(1 for l in leaves if l.status in ("APPROVED", "ON_LEAVE"))

    today = date.today()
    upcoming_cutoff = today + timedelta(days=7)
    upcoming_returns = (
        db.scalar(
            select(func.count(ReturnConfirmation.id)).where(
                ReturnConfirmation.confirmation_status == "PENDING",
                ReturnConfirmation.expected_return_date >= today,
                ReturnConfirmation.expected_return_date <= upcoming_cutoff,
            )
        )
        or 0
    )

    total_returns = db.scalar(select(func.count(ReturnConfirmation.id))) or 0
    on_time_returns = (
        db.scalar(
            select(func.count(ReturnConfirmation.id)).where(
                ReturnConfirmation.confirmation_status.in_(["CONFIRMED_ON_TIME", "ARRIVED_AT_SITE"])
            )
        )
        or 0
    )
    return_compliance_rate = round((on_time_returns / total_returns) * 100, 1) if total_returns else 100.0

    # Monthly ticket cost trend
    monthly_map: dict[str, float] = {}
    dept_map: dict[str, float] = {}
    route_map: dict[str, dict] = {}
    airline_map: dict[str, float] = {}

    for t in tickets:
        month_key = t.requested_date.strftime("%Y-%m")
        monthly_map[month_key] = monthly_map.get(month_key, 0.0) + float(t.ticket_price)

        leave = db.get(LeaveRequest, t.leave_request_id)
        emp = db.get(User, leave.user_id) if leave else None
        dept = db.get(Department, emp.department_id) if emp and emp.department_id else None
        dept_name = dept.name if dept else "Unassigned"
        dept_map[dept_name] = dept_map.get(dept_name, 0.0) + float(t.ticket_price)

        origin = db.get(TravelLocation, t.origin_location_id)
        dest = db.get(TravelLocation, t.destination_location_id)
        route_key = f"{origin.code if origin else '?'} -> {dest.code if dest else '?'}"
        if route_key not in route_map:
            route_map[route_key] = {"route": route_key, "count": 0, "total_cost": 0.0}
        route_map[route_key]["count"] += 1
        route_map[route_key]["total_cost"] += float(t.ticket_price)

        if t.airline_id:
            al = db.get(Airline, t.airline_id)
            al_name = al.name if al else "Other"
            airline_map[al_name] = airline_map.get(al_name, 0.0) + float(t.ticket_price)

    monthly_trend = [
        {"month": k, "total_cost": v} for k, v in sorted(monthly_map.items())
    ]
    cost_by_department = [
        {"department": k, "total_cost": v}
        for k, v in sorted(dept_map.items(), key=lambda x: x[1], reverse=True)
    ]
    cost_by_route = sorted(route_map.values(), key=lambda x: x["total_cost"], reverse=True)[:8]
    cost_by_airline = [
        {"airline": k, "total_cost": v}
        for k, v in sorted(airline_map.items(), key=lambda x: x[1], reverse=True)
    ]

    return {
        "kpis": {
            "total_ticket_cost": total_ticket_cost,
            "avg_ticket_cost": avg_ticket_cost,
            "total_tickets": len(tickets),
            "unbooked_tickets": unbooked_tickets,
            "pending_approvals": pending_approvals,
            "approved_leaves": approved_leaves,
            "upcoming_returns_7d": upcoming_returns,
            "return_compliance_rate": return_compliance_rate,
        },
        "monthly_trend": monthly_trend,
        "cost_by_department": cost_by_department,
        "cost_by_route": cost_by_route,
        "cost_by_airline": cost_by_airline,
    }


@router.get("/active-leaves-map")
def get_active_leaves_map(
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Returns employees currently on leave / approved upcoming with their POH GPS coordinates
    and return-to-site urgency color level:
      - CRITICAL (<= 2 days): segera kembali bekerja
      - SOON (3..5 days): persiapan kembali
      - SAFE (>= 6 days): masih lama kembali
    """
    today = date.today()
    stmt = (
        select(LeaveRequest)
        .join(User, User.id == LeaveRequest.user_id)
        .where(
            LeaveRequest.status.in_(["APPROVED", "ON_LEAVE"]),
            LeaveRequest.return_to_site_date >= today,
        )
        .order_by(LeaveRequest.return_to_site_date.asc())
    )
    if site_id:
        stmt = stmt.where(User.site_id == site_id)
    if department_id:
        stmt = stmt.where(User.department_id == department_id)

    leaves = list(db.scalars(stmt).all())
    items = []
    summary = {"CRITICAL": 0, "SOON": 0, "SAFE": 0}

    for lv in leaves:
        emp = db.get(User, lv.user_id)
        if not emp:
            continue
        poh_id = lv.poh_location_id or emp.homebase_location_id
        poh = db.get(TravelLocation, poh_id) if poh_id else None
        site = db.get(Site, emp.site_id) if emp.site_id else None
        dept = db.get(Department, emp.department_id) if emp.department_id else None

        days_left = (lv.return_to_site_date - today).days
        if days_left <= 2:
            urgency = "CRITICAL"
        elif days_left <= 5:
            urgency = "SOON"
        else:
            urgency = "SAFE"
        summary[urgency] += 1

        items.append(
            {
                "leave_id": str(lv.id),
                "request_number": lv.request_number,
                "employee_name": emp.full_name,
                "employee_code": emp.employee_code,
                "site_name": site.name if site else None,
                "department_name": dept.name if dept else None,
                "poh_code": poh.code if poh else "N/A",
                "poh_city": poh.city if poh else "Unknown POH",
                "poh_name": poh.name if poh else "Unknown",
                "latitude": poh.latitude if poh else None,
                "longitude": poh.longitude if poh else None,
                "start_date": str(lv.start_date),
                "end_date": str(lv.end_date),
                "return_to_site_date": str(lv.return_to_site_date),
                "days_until_return": days_left,
                "urgency_level": urgency,
                "confirmation_status": lv.return_confirmation.confirmation_status if lv.return_confirmation else "PENDING",
                "extended_count": len([e for e in lv.extensions if e.status == "APPROVED"]),
            }
        )

    return {"summary": summary, "total_active": len(items), "items": items}


@router.get("/calendar-events")
def get_calendar_events(
    year: int = Query(..., ge=2020, le=2100),
    month: int = Query(..., ge=1, le=12),
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Returns departures (start_date) and returns (return_to_site_date) grouped by YYYY-MM-DD
    for the requested calendar month.
    """
    import calendar as py_calendar

    last_day = py_calendar.monthrange(year, month)[1]
    month_start = date(year, month, 1)
    month_end = date(year, month, last_day)

    stmt = (
        select(LeaveRequest)
        .join(User, User.id == LeaveRequest.user_id)
        .where(
            LeaveRequest.status.notin_(["REJECTED", "CANCELLED"]),
            (
                (LeaveRequest.start_date >= month_start) & (LeaveRequest.start_date <= month_end)
            )
            | (
                (LeaveRequest.return_to_site_date >= month_start)
                & (LeaveRequest.return_to_site_date <= month_end)
            ),
        )
        .order_by(LeaveRequest.start_date.asc())
    )
    if site_id:
        stmt = stmt.where(User.site_id == site_id)
    if department_id:
        stmt = stmt.where(User.department_id == department_id)

    leaves = list(db.scalars(stmt).all())
    days: dict[str, dict[str, list]] = {}

    def _ensure_day(day_key: str):
        if day_key not in days:
            days[day_key] = {"departures": [], "returns": []}

    for lv in leaves:
        emp = db.get(User, lv.user_id)
        if not emp:
            continue
        site = db.get(Site, emp.site_id) if emp.site_id else None
        dept = db.get(Department, emp.department_id) if emp.department_id else None
        poh_id = lv.poh_location_id or emp.homebase_location_id
        poh = db.get(TravelLocation, poh_id) if poh_id else None

        payload = {
            "leave_id": str(lv.id),
            "request_number": lv.request_number,
            "employee_name": emp.full_name,
            "employee_code": emp.employee_code,
            "site_name": site.name if site else "-",
            "department_name": dept.name if dept else "-",
            "poh_label": f"{poh.code} — {poh.city}" if poh else "-",
            "start_date": str(lv.start_date),
            "end_date": str(lv.end_date),
            "return_to_site_date": str(lv.return_to_site_date),
            "status": lv.status,
            "confirmation_status": lv.return_confirmation.confirmation_status if lv.return_confirmation else "PENDING",
        }

        if month_start <= lv.start_date <= month_end:
            key = str(lv.start_date)
            _ensure_day(key)
            days[key]["departures"].append(payload)

        if month_start <= lv.return_to_site_date <= month_end:
            key = str(lv.return_to_site_date)
            _ensure_day(key)
            days[key]["returns"].append(payload)

    return {
        "year": year,
        "month": month,
        "days": days,
    }
