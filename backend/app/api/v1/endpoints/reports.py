import csv
import io
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import (
    PaginationParams,
    get_current_user,
    get_pagination,
    get_user_permission_codes,
)
from app.db.session import get_db
from app.models.leave import LeaveRequest
from app.models.master import Department, LeaveType, Site, TravelLocation
from app.models.rbac import User
from app.schemas.common import PaginatedResponse
from app.services.pagination import paginate_select

router = APIRouter(prefix="/reports", tags=["Leave Reports"])


def _can_view_all_reports(perms: set[str]) -> bool:
    return bool(
        {"analytics:view", "leave:view_all", "leave:approve", "*"}.intersection(perms)
    )


def _parse_month_filter(month: str | None) -> tuple[int, int] | None:
    if not month:
        return None
    parts = month.strip().split("-")
    if len(parts) != 2:
        raise HTTPException(status_code=400, detail="Invalid month format, expected YYYY-MM")
    try:
        yr, mo = int(parts[0]), int(parts[1])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid month format, expected YYYY-MM") from exc
    if not (2000 <= yr <= 2100 and 1 <= mo <= 12):
        raise HTTPException(status_code=400, detail="Month out of range")
    return yr, mo


def _build_filtered_leave_stmt(
    db: Session,
    current_user: User,
    *,
    month: str | None = None,
    year: int | None = None,
    site_id: uuid.UUID | None = None,
    department_id: uuid.UUID | None = None,
    leave_type_id: uuid.UUID | None = None,
    status_filter: str | None = None,
    search: str | None = None,
):
    perms = get_user_permission_codes(db, current_user.id)
    stmt = select(LeaveRequest).join(User, User.id == LeaveRequest.user_id)

    if not _can_view_all_reports(perms):
        stmt = stmt.where(LeaveRequest.user_id == current_user.id)

    parsed_month = _parse_month_filter(month)
    if parsed_month:
        import calendar as py_calendar
        from datetime import date

        yr, mo = parsed_month
        m_start = date(yr, mo, 1)
        m_end = date(yr, mo, py_calendar.monthrange(yr, mo)[1])
        stmt = stmt.where(LeaveRequest.start_date >= m_start, LeaveRequest.start_date <= m_end)
    elif year:
        from datetime import date

        stmt = stmt.where(
            LeaveRequest.start_date >= date(year, 1, 1),
            LeaveRequest.start_date <= date(year, 12, 31),
        )

    if site_id:
        stmt = stmt.where(User.site_id == site_id)
    if department_id:
        stmt = stmt.where(User.department_id == department_id)
    if leave_type_id:
        stmt = stmt.where(LeaveRequest.leave_type_id == leave_type_id)
    if status_filter:
        stmt = stmt.where(LeaveRequest.status == status_filter)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                LeaveRequest.request_number.ilike(like),
                User.full_name.ilike(like),
                User.employee_code.ilike(like),
            )
        )

    return stmt.order_by(LeaveRequest.start_date.desc(), LeaveRequest.created_at.desc())


def _serialize_report_row(
    leave: LeaveRequest,
    users_map: dict[uuid.UUID, User],
    sites_map: dict[uuid.UUID, Site],
    depts_map: dict[uuid.UUID, Department],
    types_map: dict[uuid.UUID, LeaveType],
    locs_map: dict[uuid.UUID, TravelLocation],
) -> dict:
    emp = users_map.get(leave.user_id)
    site = sites_map.get(emp.site_id) if emp and emp.site_id else None
    dept = depts_map.get(emp.department_id) if emp and emp.department_id else None
    lt = types_map.get(leave.leave_type_id)
    poh_id = leave.poh_location_id or (emp.homebase_location_id if emp else None)
    poh = locs_map.get(poh_id) if poh_id else None

    active_tickets = [t for t in leave.flight_tickets if t.ticket_status != "CANCELLED"]
    ticket_cost = round(sum(float(t.ticket_price) for t in active_tickets), 2)
    approved_ext = sum(1 for e in leave.extensions if e.status == "APPROVED")

    return {
        "id": str(leave.id),
        "request_number": leave.request_number,
        "month": leave.start_date.strftime("%Y-%m"),
        "employee_id": str(leave.user_id),
        "employee_code": emp.employee_code if emp else "-",
        "employee_name": emp.full_name if emp else "-",
        "site_id": str(site.id) if site else None,
        "site_name": site.name if site else "Unassigned",
        "department_id": str(dept.id) if dept else None,
        "department_name": dept.name if dept else "Unassigned",
        "leave_type_id": str(leave.leave_type_id),
        "leave_type_name": lt.name if lt else "Other",
        "poh_label": f"{poh.code} — {poh.city}" if poh else "-",
        "start_date": str(leave.start_date),
        "end_date": str(leave.end_date),
        "return_to_site_date": str(leave.return_to_site_date),
        "total_days": leave.total_days,
        "status": leave.status,
        "return_status": (
            leave.return_confirmation.confirmation_status
            if leave.return_confirmation
            else "PENDING"
        ),
        "ticket_count": len(active_tickets),
        "ticket_cost": ticket_cost,
        "handover_count": len(leave.handover_items),
        "extension_count": approved_ext,
        "reason": leave.reason or "",
    }


def _load_lookup_maps(db: Session):
    users_map = {u.id: u for u in db.scalars(select(User)).all()}
    sites_map = {s.id: s for s in db.scalars(select(Site)).all()}
    depts_map = {d.id: d for d in db.scalars(select(Department)).all()}
    types_map = {t.id: t for t in db.scalars(select(LeaveType)).all()}
    locs_map = {l.id: l for l in db.scalars(select(TravelLocation)).all()}
    return users_map, sites_map, depts_map, types_map, locs_map


def _group_rows(rows: list[dict], key_field: str, label_field: str, sort_by_key: bool = False) -> list[dict]:
    total_reqs = len(rows) or 1
    buckets: dict[str, dict] = {}
    for r in rows:
        raw_key = r.get(key_field)
        key = str(raw_key) if raw_key else "unassigned"
        label = r.get(label_field) or "Unassigned"
        if key not in buckets:
            buckets[key] = {
                "key": key,
                "label": label,
                "requests": 0,
                "employee_ids": set(),
                "total_days": 0,
                "ticket_cost": 0.0,
            }
        b = buckets[key]
        b["requests"] += 1
        b["employee_ids"].add(r["employee_id"])
        b["total_days"] += int(r["total_days"] or 0)
        b["ticket_cost"] += float(r["ticket_cost"] or 0.0)

    result = [
        {
            "key": b["key"],
            "label": b["label"],
            "requests": b["requests"],
            "employees": len(b["employee_ids"]),
            "total_days": b["total_days"],
            "ticket_cost": round(b["ticket_cost"], 2),
            "share_pct": round((b["requests"] / total_reqs) * 100, 1),
        }
        for b in buckets.values()
    ]
    if sort_by_key:
        result.sort(key=lambda x: x["key"], reverse=True)
    else:
        result.sort(key=lambda x: (-x["requests"], -x["total_days"], x["label"]))
    return result


@router.get("/summary")
def get_leave_report_summary(
    month: str | None = Query(default=None, description="Filter month YYYY-MM"),
    year: int | None = Query(default=None, ge=2000, le=2100),
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    leave_type_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = _build_filtered_leave_stmt(
        db,
        current_user,
        month=month,
        year=year,
        site_id=site_id,
        department_id=department_id,
        leave_type_id=leave_type_id,
        status_filter=status_filter,
        search=search,
    )
    leaves = list(db.scalars(stmt).all())
    maps = _load_lookup_maps(db)
    rows = [_serialize_report_row(lv, *maps) for lv in leaves]

    # Collect available months across user's accessible scope (for dropdown)
    perms = get_user_permission_codes(db, current_user.id)
    month_stmt = select(LeaveRequest.start_date)
    if not _can_view_all_reports(perms):
        month_stmt = month_stmt.where(LeaveRequest.user_id == current_user.id)
    all_dates = list(db.scalars(month_stmt).all())
    available_months = sorted({d.strftime("%Y-%m") for d in all_dates}, reverse=True)

    total_requests = len(rows)
    total_employees = len({r["employee_id"] for r in rows})
    total_days = sum(r["total_days"] for r in rows)
    avg_days = round(total_days / total_requests, 1) if total_requests else 0.0
    total_ticket_cost = round(sum(r["ticket_cost"] for r in rows), 2)
    approved_or_active = sum(1 for r in rows if r["status"] in ("APPROVED", "ON_LEAVE", "RETURNED"))
    pending_approval = sum(1 for r in rows if r["status"] == "IN_APPROVAL")

    return {
        "totals": {
            "total_requests": total_requests,
            "total_employees": total_employees,
            "total_days": total_days,
            "avg_days": avg_days,
            "total_ticket_cost": total_ticket_cost,
            "approved_or_active": approved_or_active,
            "pending_approval": pending_approval,
        },
        "classifications": {
            "by_month": _group_rows(rows, "month", "month", sort_by_key=True),
            "by_department": _group_rows(rows, "department_id", "department_name"),
            "by_site": _group_rows(rows, "site_id", "site_name"),
            "by_leave_type": _group_rows(rows, "leave_type_id", "leave_type_name"),
            "by_status": _group_rows(rows, "status", "status"),
        },
        "available_months": available_months,
    }


@router.get("/transactions", response_model=PaginatedResponse[dict])
def list_leave_report_transactions(
    month: str | None = Query(default=None, description="Filter month YYYY-MM"),
    year: int | None = Query(default=None, ge=2000, le=2100),
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    leave_type_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = _build_filtered_leave_stmt(
        db,
        current_user,
        month=month,
        year=year,
        site_id=site_id,
        department_id=department_id,
        leave_type_id=leave_type_id,
        status_filter=status_filter,
        search=search,
    )
    leaves, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    maps = _load_lookup_maps(db)
    items = [_serialize_report_row(lv, *maps) for lv in leaves]
    return PaginatedResponse.create(items, total, pagination.page, pagination.page_size)


@router.get("/export")
def export_leave_report_csv(
    month: str | None = Query(default=None),
    year: int | None = Query(default=None, ge=2000, le=2100),
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    leave_type_id: uuid.UUID | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = _build_filtered_leave_stmt(
        db,
        current_user,
        month=month,
        year=year,
        site_id=site_id,
        department_id=department_id,
        leave_type_id=leave_type_id,
        status_filter=status_filter,
        search=search,
    )
    leaves = list(db.scalars(stmt).all())
    maps = _load_lookup_maps(db)
    rows = [_serialize_report_row(lv, *maps) for lv in leaves]

    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for clean Excel opening
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Request #",
            "Month",
            "Employee Code",
            "Employee Name",
            "Department",
            "Site",
            "POH",
            "Leave Type",
            "Start Date",
            "End Date",
            "Return to Site",
            "Total Days",
            "Status",
            "Return Status",
            "Tickets",
            "Ticket Cost (IDR)",
            "Reason",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                r["request_number"],
                r["month"],
                r["employee_code"],
                r["employee_name"],
                r["department_name"],
                r["site_name"],
                r["poh_label"],
                r["leave_type_name"],
                r["start_date"],
                r["end_date"],
                r["return_to_site_date"],
                r["total_days"],
                r["status"],
                r["return_status"],
                r["ticket_count"],
                r["ticket_cost"],
                r["reason"],
            ]
        )

    filename = f"leave-report-{month or year or 'all'}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
