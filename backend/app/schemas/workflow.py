import uuid
from pydantic import BaseModel, Field

from app.schemas.common import BaseSchema


class WorkflowStepIn(BaseModel):
    step_order: int = Field(ge=1)
    approver_role_id: uuid.UUID | None = None
    approver_user_id: uuid.UUID | None = None
    is_optional: bool = False


class WorkflowStepOut(BaseSchema):
    id: uuid.UUID
    step_order: int
    approver_role_id: uuid.UUID | None = None
    approver_role_name: str | None = None
    approver_user_id: uuid.UUID | None = None
    approver_user_name: str | None = None
    is_optional: bool = False


class WorkflowCreate(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    site_id: uuid.UUID | None = None
    department_id: uuid.UUID | None = None
    job_level_id: uuid.UUID | None = None
    leave_type_id: uuid.UUID | None = None
    priority: int = Field(default=10, ge=1)
    is_active: bool = True
    steps: list[WorkflowStepIn] = Field(min_length=1)


class WorkflowOut(BaseSchema):
    id: uuid.UUID
    name: str
    site_id: uuid.UUID | None = None
    department_id: uuid.UUID | None = None
    job_level_id: uuid.UUID | None = None
    leave_type_id: uuid.UUID | None = None
    priority: int
    is_active: bool
    steps: list[WorkflowStepOut] = []


class UserRouteStepIn(BaseModel):
    step_order: int = Field(ge=1)
    approver_role_id: uuid.UUID | None = None
    approver_user_id: uuid.UUID | None = None


class UserRouteReplace(BaseModel):
    leave_type_id: uuid.UUID | None = None
    steps: list[UserRouteStepIn]
