from datetime import datetime, timezone
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_user_permission_codes
from app.core.event_bus import publish_event
from app.models.leave import (
    LeaveApprovalStep,
    LeaveExtension,
    LeaveFlightTicket,
    LeaveHandoverItem,
    LeaveRequest,
    ReturnConfirmation,
)
from app.models.master import LeaveType, TravelLocation
from app.models.notification import Notification
from app.models.rbac import Role, User, UserRole
from app.models.workflow import ApprovalWorkflow, ApprovalWorkflowStep, UserApprovalRoute
from app.schemas.leave import LeaveCreate, LeaveExtensionCreate


def _find_default_approver_for_role(
    db: Session,
    role_id: uuid.UUID | None,
    requester: User,
) -> uuid.UUID | None:
    if not role_id:
        return None
    # Prefer approver in same site/dept, fallback to any active user with that role
    base = (
        select(User.id)
        .join(UserRole, UserRole.user_id == User.id)
        .where(UserRole.role_id == role_id, User.is_active.is_(True), User.id != requester.id)
    )
    if requester.site_id and requester.department_id:
        match = db.scalar(
            base.where(
                User.site_id == requester.site_id,
                User.department_id == requester.department_id,
            )
        )
        if match:
            return match
    if requester.site_id:
        match = db.scalar(base.where(User.site_id == requester.site_id))
        if match:
            return match
    return db.scalar(base)


def resolve_approval_route(
    db: Session,
    requester: User,
    leave_type_id: uuid.UUID,
) -> list[tuple[int, uuid.UUID | None, uuid.UUID | None]]:
    """
    Resolves ordered (step_order, role_id, assigned_approver_id) dynamically:
    1. Per-user custom route (leave_type-specific, then general)
    2. Most specific active ApprovalWorkflow template
    """
    # 1. Per-user route override
    user_routes = list(
        db.scalars(
            select(UserApprovalRoute)
            .where(
                UserApprovalRoute.user_id == requester.id,
                UserApprovalRoute.leave_type_id == leave_type_id,
                UserApprovalRoute.is_active.is_(True),
            )
            .order_by(UserApprovalRoute.step_order)
        ).all()
    )
    if not user_routes:
        user_routes = list(
            db.scalars(
                select(UserApprovalRoute)
                .where(
                    UserApprovalRoute.user_id == requester.id,
                    UserApprovalRoute.leave_type_id.is_(None),
                    UserApprovalRoute.is_active.is_(True),
                )
                .order_by(UserApprovalRoute.step_order)
            ).all()
        )
    if user_routes:
        return [
            (
                idx,
                r.approver_role_id,
                r.approver_user_id or _find_default_approver_for_role(db, r.approver_role_id, requester),
            )
            for idx, r in enumerate(user_routes, start=1)
        ]

    # 2. Match workflow templates dynamically by specificity
    workflows = list(
        db.scalars(
            select(ApprovalWorkflow)
            .where(ApprovalWorkflow.is_active.is_(True))
            .order_by(ApprovalWorkflow.priority.asc())
        ).all()
    )
    best_wf: ApprovalWorkflow | None = None
    best_score = -1
    for wf in workflows:
        if wf.site_id and wf.site_id != requester.site_id:
            continue
        if wf.department_id and wf.department_id != requester.department_id:
            continue
        if wf.job_level_id and wf.job_level_id != requester.job_level_id:
            continue
        if wf.leave_type_id and wf.leave_type_id != leave_type_id:
            continue
        score = sum(
            1
            for field in (wf.site_id, wf.department_id, wf.job_level_id, wf.leave_type_id)
            if field is not None
        )
        if score > best_score:
            best_score = score
            best_wf = wf

    if not best_wf:
        return []

    wf_steps = list(
        db.scalars(
            select(ApprovalWorkflowStep)
            .where(ApprovalWorkflowStep.workflow_id == best_wf.id)
            .order_by(ApprovalWorkflowStep.step_order)
        ).all()
    )
    return [
        (
            idx,
            s.approver_role_id,
            s.approver_user_id or _find_default_approver_for_role(db, s.approver_role_id, requester),
        )
        for idx, s in enumerate(wf_steps, start=1)
    ]


def _generate_request_number(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    seq = (db.scalar(select(func.count(LeaveRequest.id))) or 0) + 1
    while True:
        candidate = f"LV-{year}-{seq:04d}"
        exists = db.scalar(select(LeaveRequest.id).where(LeaveRequest.request_number == candidate))
        if not exists:
            return candidate
        seq += 1


def create_leave_request(db: Session, requester: User, payload: LeaveCreate) -> LeaveRequest:
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="End date cannot be earlier than start date")
    if payload.return_to_site_date < payload.end_date:
        raise HTTPException(status_code=400, detail="Return to site date cannot be before end date")

    leave_type = db.get(LeaveType, payload.leave_type_id)
    if not leave_type or not leave_type.is_active:
        raise HTTPException(status_code=404, detail="Leave type not found or inactive")

    # Prevent duplicate / overlapping active leave requests for the same user
    overlap = db.scalar(
        select(LeaveRequest.id).where(
            LeaveRequest.user_id == requester.id,
            LeaveRequest.status.notin_(["REJECTED", "CANCELLED"]),
            LeaveRequest.start_date <= payload.end_date,
            LeaveRequest.end_date >= payload.start_date,
        )
    )
    if overlap:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active leave request already overlaps with the selected period",
        )

    # Validate handover recipients
    for item in payload.handover_items:
        if item.handover_to_user_id == requester.id:
            raise HTTPException(status_code=400, detail="Cannot assign job pending handover to yourself")
        recipient = db.get(User, item.handover_to_user_id)
        if not recipient or not recipient.is_active:
            raise HTTPException(status_code=400, detail="Handover recipient user not found or inactive")

    # Validate flight ticket locations
    for ticket in payload.flight_tickets:
        if ticket.origin_location_id == ticket.destination_location_id:
            raise HTTPException(status_code=400, detail="Flight origin and destination cannot be identical")
        if not db.get(TravelLocation, ticket.origin_location_id) or not db.get(TravelLocation, ticket.destination_location_id):
            raise HTTPException(status_code=400, detail="Invalid flight origin or destination location")

    resolved_steps = resolve_approval_route(db, requester, payload.leave_type_id)
    now = datetime.now(timezone.utc)

    poh_id = payload.poh_location_id or requester.homebase_location_id
    if poh_id and not db.get(TravelLocation, poh_id):
        raise HTTPException(status_code=400, detail="Invalid POH location")

    leave = LeaveRequest(
        request_number=_generate_request_number(db),
        user_id=requester.id,
        leave_type_id=payload.leave_type_id,
        poh_location_id=poh_id,
        roster_cycle_start=payload.roster_cycle_start,
        start_date=payload.start_date,
        end_date=payload.end_date,
        return_to_site_date=payload.return_to_site_date,
        total_days=payload.total_days,
        reason=payload.reason,
        status="IN_APPROVAL" if resolved_steps else "APPROVED",
        current_step_order=1 if resolved_steps else None,
        submitted_at=now,
    )
    db.add(leave)
    db.flush()

    # Snapshot approval steps
    for step_order, role_id, approver_id in resolved_steps:
        step = LeaveApprovalStep(
            leave_request_id=leave.id,
            step_order=step_order,
            role_id=role_id,
            assigned_approver_id=approver_id,
            status="PENDING" if step_order == 1 else "WAITING",
        )
        db.add(step)
        if step_order == 1 and approver_id:
            db.add(
                Notification(
                    user_id=approver_id,
                    leave_request_id=leave.id,
                    title=f"Approval Needed: {leave.request_number}",
                    body=f"{requester.full_name} submitted roster leave ({payload.start_date} to {payload.end_date}).",
                    category="APPROVAL",
                )
            )

    # Handover items (Job Pending)
    for item in payload.handover_items:
        db.add(
            LeaveHandoverItem(
                leave_request_id=leave.id,
                task_title=item.task_title,
                description=item.description,
                priority=item.priority,
                handover_to_user_id=item.handover_to_user_id,
                handover_status="PENDING",
            )
        )
        db.add(
            Notification(
                user_id=item.handover_to_user_id,
                leave_request_id=leave.id,
                title=f"Job Handover Assigned: {leave.request_number}",
                body=f"{requester.full_name} assigned pending task '{item.task_title}' to you.",
                category="SYSTEM",
            )
        )

    # Flight ticket legs
    for ticket in payload.flight_tickets:
        db.add(
            LeaveFlightTicket(
                leave_request_id=leave.id,
                leg_type=ticket.leg_type,
                origin_location_id=ticket.origin_location_id,
                destination_location_id=ticket.destination_location_id,
                requested_date=ticket.requested_date,
                notes=ticket.notes,
                ticket_status="REQUESTED",
            )
        )

    # Return confirmation tracker
    db.add(
        ReturnConfirmation(
            leave_request_id=leave.id,
            expected_return_date=payload.return_to_site_date,
            confirmation_status="PENDING",
        )
    )

    db.commit()
    db.refresh(leave)
    return leave


def process_approval_action(
    db: Session,
    leave_id: uuid.UUID,
    actor: User,
    decision: str,  # APPROVED | REJECTED | REVISION
    note: str | None = None,
) -> LeaveRequest:
    leave = db.get(LeaveRequest, leave_id)
    if not leave:
        raise HTTPException(status_code=404, detail="Leave request not found")
    if leave.status != "IN_APPROVAL":
        raise HTTPException(status_code=400, detail=f"Leave request is not in approval (status={leave.status})")

    current_step = db.scalar(
        select(LeaveApprovalStep).where(
            LeaveApprovalStep.leave_request_id == leave.id,
            LeaveApprovalStep.step_order == leave.current_step_order,
            LeaveApprovalStep.status == "PENDING",
        )
    )
    if not current_step:
        raise HTTPException(status_code=400, detail="No pending approval step found")

    # Dynamic authorization: assigned approver, holder of step role, or workflow admin
    actor_role_ids = set(
        db.scalars(select(UserRole.role_id).where(UserRole.user_id == actor.id)).all()
    )
    actor_perms = get_user_permission_codes(db, actor.id)
    is_authorized = (
        current_step.assigned_approver_id == actor.id
        or (current_step.role_id in actor_role_ids)
        or ("workflow:manage" in actor_perms)
    )
    if not is_authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to act on this approval step",
        )

    now = datetime.now(timezone.utc)
    current_step.status = decision
    current_step.acted_by_user_id = actor.id
    current_step.note = note
    current_step.acted_at = now

    if decision == "APPROVED":
        next_step = db.scalar(
            select(LeaveApprovalStep)
            .where(
                LeaveApprovalStep.leave_request_id == leave.id,
                LeaveApprovalStep.step_order > current_step.step_order,
            )
            .order_by(LeaveApprovalStep.step_order.asc())
        )
        if next_step:
            next_step.status = "PENDING"
            leave.current_step_order = next_step.step_order
            if next_step.assigned_approver_id:
                db.add(
                    Notification(
                        user_id=next_step.assigned_approver_id,
                        leave_request_id=leave.id,
                        title=f"Approval Needed (Step {next_step.step_order}): {leave.request_number}",
                        body=f"Previous step approved by {actor.full_name}. Awaiting your review.",
                        category="APPROVAL",
                    )
                )
        else:
            leave.status = "APPROVED"
            leave.current_step_order = None
            db.add(
                Notification(
                    user_id=leave.user_id,
                    leave_request_id=leave.id,
                    title=f"Leave Approved: {leave.request_number}",
                    body="All approval steps are complete. Your roster leave is approved.",
                    category="APPROVAL",
                )
            )
    else:
        leave.status = decision
        leave.current_step_order = None
        db.add(
            Notification(
                user_id=leave.user_id,
                leave_request_id=leave.id,
                title=f"Leave {decision.title()}: {leave.request_number}",
                body=f"Action by {actor.full_name}: {note or 'No remarks provided.'}",
                category="APPROVAL",
            )
        )

    db.commit()
    db.refresh(leave)
    if leave.status == "APPROVED":
        emp = db.get(User, leave.user_id)
        from app.models.master import Site
        site = db.get(Site, emp.site_id) if emp and emp.site_id else None
        publish_event(
            "leave.request.approved",
            source="leave-app",
            payload={
                "leave_id": str(leave.id),
                "request_number": leave.request_number,
                "employee_code": emp.employee_code if emp else None,
                "employee_email": emp.email if emp else None,
                "employee_name": emp.full_name if emp else None,
                "site_code": site.code if site else None,
                "site_name": site.name if site else None,
                "start_date": leave.start_date.isoformat(),
                "end_date": leave.end_date.isoformat(),
                "return_to_site_date": leave.return_to_site_date.isoformat(),
                "approved_by_name": actor.full_name,
            },
        )
    return leave


def create_leave_extension(
    db: Session,
    leave_id: uuid.UUID,
    actor: User,
    payload: LeaveExtensionCreate,
) -> LeaveExtension:
    leave = db.get(LeaveRequest, leave_id)
    if not leave:
        raise HTTPException(status_code=404, detail="Leave request not found")
    if leave.status not in ("APPROVED", "ON_LEAVE"):
        raise HTTPException(
            status_code=400,
            detail="Only APPROVED or ON_LEAVE requests can be extended",
        )

    perms = get_user_permission_codes(db, actor.id)
    if leave.user_id != actor.id and "leave:approve" not in perms and "ticket:manage" not in perms:
        raise HTTPException(status_code=403, detail="Not authorized to request extension for this leave")

    if payload.new_end_date <= leave.end_date:
        raise HTTPException(status_code=400, detail="New end date must be after current end date")
    if payload.new_return_date < payload.new_end_date:
        raise HTTPException(status_code=400, detail="New return date cannot be before new end date")

    pending_ext = db.scalar(
        select(LeaveExtension.id).where(
            LeaveExtension.leave_request_id == leave.id,
            LeaveExtension.status == "PENDING",
        )
    )
    if pending_ext:
        raise HTTPException(status_code=409, detail="An extension request is already pending for this leave")

    ext = LeaveExtension(
        leave_request_id=leave.id,
        requested_by_user_id=actor.id,
        previous_end_date=leave.end_date,
        new_end_date=payload.new_end_date,
        previous_return_date=leave.return_to_site_date,
        new_return_date=payload.new_return_date,
        extra_days=payload.extra_days,
        reason=payload.reason,
        status="PENDING",
    )
    db.add(ext)
    db.commit()
    db.refresh(ext)
    return ext


def decide_leave_extension(
    db: Session,
    ext_id: uuid.UUID,
    actor: User,
    decision: str,
    review_note: str | None = None,
) -> LeaveExtension:
    ext = db.get(LeaveExtension, ext_id)
    if not ext:
        raise HTTPException(status_code=404, detail="Leave extension request not found")
    if ext.status != "PENDING":
        raise HTTPException(status_code=400, detail=f"Extension already processed (status={ext.status})")

    leave = db.get(LeaveRequest, ext.leave_request_id)
    if not leave:
        raise HTTPException(status_code=404, detail="Parent leave request not found")

    now = datetime.now(timezone.utc)
    ext.status = decision
    ext.reviewed_by_user_id = actor.id
    ext.review_note = review_note
    ext.reviewed_at = now

    if decision == "APPROVED":
        leave.end_date = ext.new_end_date
        leave.return_to_site_date = ext.new_return_date
        leave.total_days = leave.total_days + ext.extra_days
        if leave.return_confirmation:
            leave.return_confirmation.expected_return_date = ext.new_return_date
            leave.return_confirmation.confirmation_status = "PENDING"
            leave.return_confirmation.remarks = f"Extended (+{ext.extra_days}d): {ext.reason}"

    db.add(
        Notification(
            user_id=leave.user_id,
            leave_request_id=leave.id,
            title=f"Leave Extension {decision.title()}: {leave.request_number}",
            body=f"New return date: {ext.new_return_date} (+{ext.extra_days} days). Note: {review_note or '-'}",
            category="APPROVAL",
        )
    )
    db.commit()
    db.refresh(ext)
    return ext
