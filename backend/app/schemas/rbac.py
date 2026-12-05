import uuid
from pydantic import BaseModel, Field

from app.schemas.common import BaseSchema


class PermissionOut(BaseSchema):
    id: uuid.UUID
    code: str
    module: str
    action: str
    description: str | None = None


class RoleCreate(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = None
    permission_ids: list[uuid.UUID] = []


class RoleUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    is_active: bool | None = None


class RolePermissionAssign(BaseModel):
    permission_ids: list[uuid.UUID]


class RoleOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    description: str | None = None
    is_system: bool
    is_active: bool
    permission_ids: list[uuid.UUID] = []
    permission_codes: list[str] = []


class UserRoleItem(BaseModel):
    role_id: uuid.UUID
    scope_site_id: uuid.UUID | None = None
    scope_department_id: uuid.UUID | None = None


class UserRolesReplace(BaseModel):
    roles: list[UserRoleItem]
