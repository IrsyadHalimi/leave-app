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
from app.db.session import get_db
from app.models.leave import (
    LeaveApprovalStep,
    LeaveFlightTicket,
    LeaveHandoverItem,
    LeaveRequest,
    ReturnConfirmation,
)
from app.models.master import Airline, Department, LeaveType, Site, TravelLocation
from app.models.rbac import Role, User, UserRole
from app.schemas.common import PaginatedResponse
from app.schemas.leave import (
    ApprovalActionIn,
    ApprovalStepOut,
    HandoverItemOut,
    HandoverRespondIn,
    LeaveCreate,
    LeaveExtensionCreate,
    LeaveExtensionDecide,
    LeaveExtensionOut,
    LeaveRequestOut,
    ReassignApproverIn,
    ReturnConfirmationOut,
    TicketOut,
)
from app.services.approval_service import (
    create_leave_extension,
    create_leave_request,
    decide_leave_extension,
    process_approval_action,
)
from app.services.pagination import paginate_select

router = APIRouter(prefix="/leaves", tags=["Leave Requests"])


def serialize_ticket(db: Session, t: LeaveFlightTicket) -> TicketOut:
    leave = db.get(LeaveRequest, t.leave_request_id)
    emp = db.get(User, leave.user_id) if leave else None
    site = db.get(Site, emp.site_id) if emp and emp.site_id else None
    dept = db.get(Department, emp.department_id) if emp and emp.department_id else None
    origin = db.get(TravelLocation, t.origin_location_id)
    dest = db.get(TravelLocation, t.destination_location_id)
    airline = db.get(Airline, t.airline_id) if t.airline_id else None

    return TicketOut(
        id=t.id,
        leave_request_id=t.leave_request_id,
        request_number=leave.request_number if leave else None,
        employee_name=emp.full_name if emp else None,
        site_name=site.name if site else None,
        department_name=dept.name if dept else None,
        leg_type=t.leg_type,
        origin_location_id=t.origin_location_id,
        origin_label=f"{origin.code} — {origin.city}" if origin else None,
        destination_location_id=t.destination_location_id,
        destination_label=f"{dest.code} — {dest.city}" if dest else None,
        requested_date=t.requested_date,
        airline_id=t.airline_id,
        airline_name=airline.name if airline else None,
        flight_number=t.flight_number,
        booking_code=t.booking_code,
        ticket_price=t.ticket_price,
        currency=t.currency,
        ticket_status=t.ticket_status,
        booked_at=t.booked_at,
        notes=t.notes,
    )


def serialize_leave(db: Session, leave: LeaveRequest) -> LeaveRequestOut:
    emp = db.get(User, leave.user_id)
    site = db.get(Site, emp.site_id) if emp and emp.site_id else None
    dept = db.get(Department, emp.department_id) if emp and emp.department_id else None
    lt = db.get(LeaveType, leave.leave_type_id)
    poh_id = leave.poh_location_id or (emp.homebase_location_id if emp else None)
    poh = db.get(TravelLocation, poh_id) if poh_id else None

    steps_out: list[ApprovalStepOut] = []
    for s in sorted(leave.approval_steps, key=lambda x: x.step_order):
        role = db.get(Role, s.role_id) if s.role_id else None
        assigned = db.get(User, s.assigned_approver_id) if s.assigned_approver_id else None
        acted = db.get(User, s.acted_by_user_id) if s.acted_by_user_id else None
        steps_out.append(
            ApprovalStepOut(
                id=s.id,
                step_order=s.step_order,
                role_id=s.role_id,
                role_name=role.name if role else None,
                assigned_approver_id=s.assigned_approver_id,
                assigned_approver_name=assigned.full_name if assigned else None,
                acted_by_user_id=s.acted_by_user_id,
                acted_by_name=acted.full_name if acted else None,
                status=s.status,
                note=s.note,
                acted_at=s.acted_at,
            )
        )

    handovers_out: list[HandoverItemOut] = []
    for h in leave.handover_items:
        receiver = db.get(User, h.handover_to_user_id)
        handovers_out.append(
            HandoverItemOut(
                id=h.id,
                task_title=h.task_title,
                description=h.description,
                priority=h.priority,
                handover_to_user_id=h.handover_to_user_id,
                handover_to_name=receiver.full_name if receiver else None,
                handover_status=h.handover_status,
                accepted_at=h.accepted_at,
            )
        )

    tickets_out = [serialize_ticket(db, t) for t in leave.flight_tickets]
    rc = leave.return_confirmation
    rc_out = (
        ReturnConfirmationOut(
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
        if rc
        else None
    )

    extensions_out: list[LeaveExtensionOut] = []
    for ext in leave.extensions:
        req_user = db.get(User, ext.requested_by_user_id)
        rev_user = db.get(User, ext.reviewed_by_user_id) if ext.reviewed_by_user_id else None
        extensions_out.append(
            LeaveExtensionOut(
                id=ext.id,
                leave_request_id=ext.leave_request_id,
                requested_by_user_id=ext.requested_by_user_id,
                requested_by_name=req_user.full_name if req_user else None,
                previous_end_date=ext.previous_end_date,
                new_end_date=ext.new_end_date,
                previous_return_date=ext.previous_return_date,
                new_return_date=ext.new_return_date,
                extra_days=ext.extra_days,
                reason=ext.reason,
                status=ext.status,
                reviewed_by_name=rev_user.full_name if rev_user else None,
                review_note=ext.review_note,
                reviewed_at=ext.reviewed_at,
                created_at=ext.created_at,
            )
        )

    return LeaveRequestOut(
        id=leave.id,
        request_number=leave.request_number,
        user_id=leave.user_id,
        employee_name=emp.full_name if emp else None,
        employee_code=emp.employee_code if emp else None,
        site_name=site.name if site else None,
        department_name=dept.name if dept else None,
        leave_type_id=leave.leave_type_id,
        leave_type_name=lt.name if lt else None,
        poh_location_id=poh_id,
        poh_label=f"{poh.code} — {poh.city}" if poh else None,
        roster_cycle_start=leave.roster_cycle_start,
        start_date=leave.start_date,
        end_date=leave.end_date,
        return_to_site_date=leave.return_to_site_date,
        total_days=leave.total_days,
        reason=leave.reason,
        status=leave.status,
        current_step_order=leave.current_step_order,
        submitted_at=leave.submitted_at,
        created_at=leave.created_at,
        approval_steps=steps_out,
        handover_items=handovers_out,
        flight_tickets=tickets_out,
        return_confirmation=rc_out,
        extensions=extensions_out,
    )


@router.get("", response_model=PaginatedResponse[LeaveRequestOut])
def list_leaves(
    search: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    scope: str = Query(default="all", pattern="^(all|mine|pending_approval)$"),
    site_id: uuid.UUID | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    perms = get_user_permission_codes(db, current_user.id)
    stmt = select(LeaveRequest).join(User, User.id == LeaveRequest.user_id)

    if scope == "mine" or (scope == "all" and "leave:view_all" not in perms and "analytics:view" not in perms):
        if scope == "pending_approval":
            pass
        else:
            stmt = stmt.where(LeaveRequest.user_id == current_user.id)

    if scope == "pending_approval":
        role_ids = list(db.scalars(select(UserRole.role_id).where(UserRole.user_id == current_user.id)).all())
        stmt = (
            stmt.join(LeaveApprovalStep, LeaveApprovalStep.leave_request_id == LeaveRequest.id)
            .where(
                LeaveRequest.status == "IN_APPROVAL",
                LeaveApprovalStep.status == "PENDING",
                or_(
                    LeaveApprovalStep.assigned_approver_id == current_user.id,
                    LeaveApprovalStep.role_id.in_(role_ids) if role_ids else False,
                ),
            )
            .distinct()
        )

    if status_filter:
        stmt = stmt.where(LeaveRequest.status == status_filter)
    if site_id:
        stmt = stmt.where(User.site_id == site_id)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                LeaveRequest.request_number.ilike(like),
                User.full_name.ilike(like),
                User.employee_code.ilike(like),
            )
        )

    stmt = stmt.order_by(LeaveRequest.created_at.desc())
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [serialize_leave(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("", response_model=LeaveRequestOut, status_code=201)
def submit_leave(
    payload: LeaveCreate,
    current_user: User = Depends(require_permission("leave:create")),
    db: Session = Depends(get_db),
):
    target_user = current_user
    if payload.employee_id and payload.employee_id != current_user.id:
        perms = get_user_permission_codes(db, current_user.id)
        if "leave:view_all" not in perms and "rbac:manage" not in perms and "ticket:manage" not in perms:
            raise HTTPException(
                status_code=403,
                detail="You are only allowed to submit leave requests for yourself",
            )
        found = db.get(User, payload.employee_id)
        if not found or not found.is_active:
            raise HTTPException(status_code=404, detail="Target employee not found or inactive")
        target_user = found

    leave = create_leave_request(db, target_user, payload)
    return serialize_leave(db, leave)


@router.get("/{leave_id}", response_model=LeaveRequestOut)
def get_leave_detail(
    leave_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    leave = db.get(LeaveRequest, leave_id)
    if not leave:
        raise HTTPException(status_code=404, detail="Leave request not found")

    perms = get_user_permission_codes(db, current_user.id)
    is_involved = (
        leave.user_id == current_user.id
        or any(s.assigned_approver_id == current_user.id for s in leave.approval_steps)
        or any(h.handover_to_user_id == current_user.id for h in leave.handover_items)
    )
    if not is_involved and "leave:view_all" not in perms and "analytics:view" not in perms:
        raise HTTPException(status_code=403, detail="Not authorized to view this leave request")
    return serialize_leave(db, leave)


@router.post("/{leave_id}/approve", response_model=LeaveRequestOut)
def approve_leave(
    leave_id: uuid.UUID,
    payload: ApprovalActionIn,
    current_user: User = Depends(require_permission("leave:approve")),
    db: Session = Depends(get_db),
):
    leave = process_approval_action(db, leave_id, current_user, "APPROVED", payload.note)
    return serialize_leave(db, leave)


@router.post("/{leave_id}/reject", response_model=LeaveRequestOut)
def reject_leave(
    leave_id: uuid.UUID,
    payload: ApprovalActionIn,
    current_user: User = Depends(require_permission("leave:approve")),
    db: Session = Depends(get_db),
):
    leave = process_approval_action(db, leave_id, current_user, "REJECTED", payload.note)
    return serialize_leave(db, leave)


@router.post("/{leave_id}/revision", response_model=LeaveRequestOut)
def request_revision(
    leave_id: uuid.UUID,
    payload: ApprovalActionIn,
    current_user: User = Depends(require_permission("leave:approve")),
    db: Session = Depends(get_db),
):
    leave = process_approval_action(db, leave_id, current_user, "REVISION", payload.note)
    return serialize_leave(db, leave)


@router.post("/{leave_id}/steps/{step_id}/reassign", response_model=LeaveRequestOut)
def reassign_step_approver(
    leave_id: uuid.UUID,
    step_id: uuid.UUID,
    payload: ReassignApproverIn,
    _: User = Depends(require_permission("workflow:manage")),
    db: Session = Depends(get_db),
):
    step = db.get(LeaveApprovalStep, step_id)
    if not step or step.leave_request_id != leave_id:
        raise HTTPException(status_code=404, detail="Approval step not found")
    if step.status not in ("PENDING", "WAITING"):
        raise HTTPException(status_code=400, detail="Only pending or waiting steps can be reassigned")
    step.assigned_approver_id = payload.new_approver_user_id
    if payload.note:
        step.note = payload.note
    db.commit()
    leave = db.get(LeaveRequest, leave_id)
    return serialize_leave(db, leave)


@router.post("/handovers/{handover_id}/respond", response_model=HandoverItemOut)
def respond_handover(
    handover_id: uuid.UUID,
    payload: HandoverRespondIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.get(LeaveHandoverItem, handover_id)
    if not item:
        raise HTTPException(status_code=404, detail="Handover item not found")
    if item.handover_to_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only assigned handover recipient can respond")
    item.handover_status = payload.status
    item.accepted_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(item)
    return HandoverItemOut(
        id=item.id,
        task_title=item.task_title,
        description=item.description,
        priority=item.priority,
        handover_to_user_id=item.handover_to_user_id,
        handover_to_name=current_user.full_name,
        handover_status=item.handover_status,
        accepted_at=item.accepted_at,
    )


@router.post("/{leave_id}/extensions", response_model=LeaveRequestOut, status_code=201)
def request_leave_extension(
    leave_id: uuid.UUID,
    payload: LeaveExtensionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    create_leave_extension(db, leave_id, current_user, payload)
    leave = db.get(LeaveRequest, leave_id)
    return serialize_leave(db, leave)


@router.post("/extensions/{ext_id}/decide", response_model=LeaveRequestOut)
def decide_extension(
    ext_id: uuid.UUID,
    payload: LeaveExtensionDecide,
    current_user: User = Depends(require_permission("leave:approve")),
    db: Session = Depends(get_db),
):
    ext = decide_leave_extension(db, ext_id, current_user, payload.decision, payload.review_note)
    leave = db.get(LeaveRequest, ext.leave_request_id)
    return serialize_leave(db, leave)
