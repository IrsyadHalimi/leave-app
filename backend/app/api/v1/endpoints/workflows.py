import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import PaginationParams, get_current_user, get_pagination, require_permission
from app.db.session import get_db
from app.models.rbac import Role, User
from app.models.workflow import ApprovalWorkflow, ApprovalWorkflowStep, UserApprovalRoute
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.workflow import (
    UserRouteReplace,
    WorkflowCreate,
    WorkflowOut,
    WorkflowStepOut,
)
from app.services.pagination import paginate_select

router = APIRouter(prefix="/workflows", tags=["Dynamic Approval Workflows"])


def _serialize_step(db: Session, step) -> WorkflowStepOut:
    role = db.get(Role, step.approver_role_id) if step.approver_role_id else None
    user = db.get(User, step.approver_user_id) if step.approver_user_id else None
    return WorkflowStepOut(
        id=step.id,
        step_order=step.step_order,
        approver_role_id=step.approver_role_id,
        approver_role_name=role.name if role else None,
        approver_user_id=step.approver_user_id,
        approver_user_name=user.full_name if user else None,
        is_optional=getattr(step, "is_optional", False),
    )


def _serialize_workflow(db: Session, wf: ApprovalWorkflow) -> WorkflowOut:
    steps = list(
        db.scalars(
            select(ApprovalWorkflowStep)
            .where(ApprovalWorkflowStep.workflow_id == wf.id)
            .order_by(ApprovalWorkflowStep.step_order)
        ).all()
    )
    return WorkflowOut(
        id=wf.id,
        name=wf.name,
        site_id=wf.site_id,
        department_id=wf.department_id,
        job_level_id=wf.job_level_id,
        leave_type_id=wf.leave_type_id,
        priority=wf.priority,
        is_active=wf.is_active,
        steps=[_serialize_step(db, s) for s in steps],
    )


@router.get("", response_model=PaginatedResponse[WorkflowOut])
def list_workflows(
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(ApprovalWorkflow).order_by(ApprovalWorkflow.priority.asc(), ApprovalWorkflow.name.asc())
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_workflow(db, w) for w in rows], total, pagination.page, pagination.page_size
    )


@router.post("", response_model=WorkflowOut, status_code=201)
def create_workflow(
    payload: WorkflowCreate,
    _: User = Depends(require_permission("workflow:manage")),
    db: Session = Depends(get_db),
):
    wf = ApprovalWorkflow(
        name=payload.name,
        site_id=payload.site_id,
        department_id=payload.department_id,
        job_level_id=payload.job_level_id,
        leave_type_id=payload.leave_type_id,
        priority=payload.priority,
        is_active=payload.is_active,
    )
    db.add(wf)
    db.flush()
    for s in sorted(payload.steps, key=lambda x: x.step_order):
        db.add(
            ApprovalWorkflowStep(
                workflow_id=wf.id,
                step_order=s.step_order,
                approver_role_id=s.approver_role_id,
                approver_user_id=s.approver_user_id,
                is_optional=s.is_optional,
            )
        )
    db.commit()
    db.refresh(wf)
    return _serialize_workflow(db, wf)


@router.delete("/{workflow_id}", response_model=MessageResponse)
def delete_workflow(
    workflow_id: uuid.UUID,
    _: User = Depends(require_permission("workflow:manage")),
    db: Session = Depends(get_db),
):
    wf = db.get(ApprovalWorkflow, workflow_id)
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    db.delete(wf)
    db.commit()
    return MessageResponse(message="Workflow deleted")


@router.get("/users/{user_id}/route", response_model=list[WorkflowStepOut])
def get_user_approval_route(
    user_id: uuid.UUID,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = list(
        db.scalars(
            select(UserApprovalRoute)
            .where(UserApprovalRoute.user_id == user_id, UserApprovalRoute.is_active.is_(True))
            .order_by(UserApprovalRoute.step_order)
        ).all()
    )
    return [_serialize_step(db, r) for r in rows]


@router.put("/users/{user_id}/route", response_model=list[WorkflowStepOut])
def replace_user_approval_route(
    user_id: uuid.UUID,
    payload: UserRouteReplace,
    _: User = Depends(require_permission("workflow:manage")),
    db: Session = Depends(get_db),
):
    if not db.get(User, user_id):
        raise HTTPException(status_code=404, detail="User not found")

    db.query(UserApprovalRoute).filter(
        UserApprovalRoute.user_id == user_id,
        UserApprovalRoute.leave_type_id == payload.leave_type_id,
    ).delete()

    created = []
    for idx, step in enumerate(sorted(payload.steps, key=lambda x: x.step_order), start=1):
        row = UserApprovalRoute(
            user_id=user_id,
            leave_type_id=payload.leave_type_id,
            step_order=idx,
            approver_role_id=step.approver_role_id,
            approver_user_id=step.approver_user_id,
            is_active=True,
        )
        db.add(row)
        created.append(row)

    db.commit()
    for r in created:
        db.refresh(r)
    return [_serialize_step(db, r) for r in created]
