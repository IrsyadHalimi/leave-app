from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import (
    PaginationParams,
    get_current_user,
    get_pagination,
    get_user_permission_codes,
    require_permission,
)
from app.api.v1.endpoints.leaves import serialize_ticket
from app.core.event_bus import publish_event
from app.db.session import get_db
from app.models.leave import LeaveFlightTicket, LeaveRequest, ReturnConfirmation
from app.models.master import Site
from app.models.notification import Notification
from app.models.rbac import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.leave import (
    ReturnConfirmationOut,
    ReturnConfirmIn,
    TicketOut,
    TicketUpdate,
)
from app.schemas.master import NotificationOut
from app.services.pagination import paginate_select
from app.services.reminder_service import run_reminder_engine

router = APIRouter(tags=["Tickets, Returns & Reminders"])


@router.get("/tickets", response_model=PaginatedResponse[TicketOut])
def list_tickets(
    search: str | None = Query(default=None),
    ticket_status: str | None = Query(default=None),
    leg_type: str | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    perms = get_user_permission_codes(db, current_user.id)
    stmt = (
        select(LeaveFlightTicket)
        .join(LeaveRequest, LeaveRequest.id == LeaveFlightTicket.leave_request_id)
        .join(User, User.id == LeaveRequest.user_id)
    )
    if "ticket:manage" not in perms and "analytics:view" not in perms:
        stmt = stmt.where(LeaveRequest.user_id == current_user.id)
    if ticket_status:
        stmt = stmt.where(LeaveFlightTicket.ticket_status == ticket_status)
    if leg_type:
        stmt = stmt.where(LeaveFlightTicket.leg_type == leg_type)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                LeaveRequest.request_number.ilike(like),
                User.full_name.ilike(like),
                LeaveFlightTicket.booking_code.ilike(like),
            )
        )

    stmt = stmt.order_by(LeaveFlightTicket.requested_date.asc())
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [serialize_ticket(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.put("/tickets/{ticket_id}", response_model=TicketOut)
def update_ticket(
    ticket_id: uuid.UUID,
    payload: TicketUpdate,
    current_user: User = Depends(require_permission("ticket:manage")),
    db: Session = Depends(get_db),
):
    ticket = db.get(LeaveFlightTicket, ticket_id)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket record not found")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(ticket, k, v)
    if payload.ticket_status in ("BOOKED", "ISSUED"):
        ticket.booked_by_user_id = current_user.id
        ticket.booked_at = datetime.now(timezone.utc)
        leave = db.get(LeaveRequest, ticket.leave_request_id)
        if leave:
            db.add(
                Notification(
                    user_id=leave.user_id,
                    leave_request_id=leave.id,
                    title=f"Flight Ticket {payload.ticket_status}: {leave.request_number}",
                    body=f"{ticket.leg_type} ticket updated (PNR: {ticket.booking_code or '-'}, Flight: {ticket.flight_number or '-'}).",
                    category="TICKET_REMINDER",
                )
            )
    db.commit()
    db.refresh(ticket)
    return serialize_ticket(db, ticket)


@router.get("/returns", response_model=PaginatedResponse[ReturnConfirmationOut])
def list_return_confirmations(
    status_filter: str | None = Query(default=None, alias="status"),
    pagination: PaginationParams = Depends(get_pagination),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    perms = get_user_permission_codes(db, current_user.id)
    stmt = (
        select(ReturnConfirmation)
        .join(LeaveRequest, LeaveRequest.id == ReturnConfirmation.leave_request_id)
        .where(LeaveRequest.status.in_(["APPROVED", "ON_LEAVE", "RETURNED"]))
    )
    if "ticket:manage" not in perms and "leave:view_all" not in perms:
        stmt = stmt.where(LeaveRequest.user_id == current_user.id)
    if status_filter:
        stmt = stmt.where(ReturnConfirmation.confirmation_status == status_filter)
    stmt = stmt.order_by(ReturnConfirmation.expected_return_date.asc())

    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    out = []
    for rc in rows:
        leave = db.get(LeaveRequest, rc.leave_request_id)
        emp = db.get(User, leave.user_id) if leave else None
        site = db.get(Site, emp.site_id) if emp and emp.site_id else None
        out.append(
            ReturnConfirmationOut(
                id=rc.id,
                leave_request_id=rc.leave_request_id,
                request_number=leave.request_number if leave else None,
                employee_name=emp.full_name if emp else None,
                site_name=site.name if site else None,
                expected_return_date=rc.expected_return_date,
                confirmation_status=rc.confirmation_status,
                confirmed_at=rc.confirmed_at,
                remarks=rc.remarks,
            )
        )
    return PaginatedResponse.create(out, total, pagination.page, pagination.page_size)


@router.post("/leaves/{leave_id}/return-confirm", response_model=ReturnConfirmationOut)
def confirm_return(
    leave_id: uuid.UUID,
    payload: ReturnConfirmIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    leave = db.get(LeaveRequest, leave_id)
    if not leave or not leave.return_confirmation:
        raise HTTPException(status_code=404, detail="Return confirmation tracker not found")

    perms = get_user_permission_codes(db, current_user.id)
    if leave.user_id != current_user.id and "ticket:manage" not in perms:
        raise HTTPException(status_code=403, detail="Not authorized to confirm this return")

    rc = leave.return_confirmation
    rc.confirmation_status = payload.confirmation_status
    rc.remarks = payload.remarks
    rc.confirmed_by_user_id = current_user.id
    rc.confirmed_at = datetime.now(timezone.utc)
    if payload.confirmation_status == "ARRIVED_AT_SITE":
        leave.status = "RETURNED"

    db.commit()
    db.refresh(rc)
    emp = db.get(User, leave.user_id)
    site = db.get(Site, emp.site_id) if emp and emp.site_id else None
    if payload.confirmation_status == "ARRIVED_AT_SITE":
        publish_event(
            "leave.return.confirmed",
            source="leave-app",
            payload={
                "leave_id": str(leave.id),
                "request_number": leave.request_number,
                "employee_code": emp.employee_code if emp else None,
                "employee_email": emp.email if emp else None,
                "employee_name": emp.full_name if emp else None,
                "site_code": site.code if site else None,
                "site_name": site.name if site else None,
                "return_date": rc.expected_return_date.isoformat(),
                "confirmed_by_name": current_user.full_name,
            },
        )
    return ReturnConfirmationOut(
        id=rc.id,
        leave_request_id=rc.leave_request_id,
        request_number=leave.request_number,
        employee_name=emp.full_name if emp else None,
        site_name=site.name if site else None,
        expected_return_date=rc.expected_return_date,
        confirmation_status=rc.confirmation_status,
        confirmed_at=rc.confirmed_at,
        remarks=rc.remarks,
    )


@router.get("/notifications", response_model=PaginatedResponse[NotificationOut])
def list_notifications(
    unread_only: bool = Query(default=False),
    pagination: PaginationParams = Depends(get_pagination),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Notification).where(Notification.user_id == current_user.id)
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))
    stmt = stmt.order_by(Notification.created_at.desc())
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [NotificationOut.model_validate(r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.patch("/notifications/{notification_id}/read", response_model=MessageResponse)
def mark_notification_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    notif = db.get(Notification, notification_id)
    if not notif or notif.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_read = True
    db.commit()
    return MessageResponse(message="Marked as read")


@router.post("/reminders/run", response_model=MessageResponse)
def trigger_reminders_now(
    _: User = Depends(require_permission("ticket:manage")),
    db: Session = Depends(get_db),
):
    count = run_reminder_engine(db)
    return MessageResponse(message=f"Reminder engine executed: {count} new notification(s) generated.")
