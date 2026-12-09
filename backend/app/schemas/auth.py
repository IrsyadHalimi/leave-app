import uuid
from pydantic import BaseModel, EmailStr, Field

from app.schemas.common import BaseSchema


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=4)


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RoleBrief(BaseSchema):
    id: uuid.UUID
    code: str
    name: str


class UserOut(BaseSchema):
    id: uuid.UUID
    employee_code: str
    full_name: str
    email: str
    phone: str | None = None
    site_id: uuid.UUID | None = None
    site_name: str | None = None
    department_id: uuid.UUID | None = None
    department_name: str | None = None
    job_level_id: uuid.UUID | None = None
    job_level_name: str | None = None
    roster_pattern_id: uuid.UUID | None = None
    roster_pattern_name: str | None = None
    homebase_location_id: uuid.UUID | None = None
    is_active: bool
    roles: list[RoleBrief] = []


class UserMeResponse(UserOut):
    permissions: list[str] = []


class UserCreate(BaseModel):
    employee_code: str = Field(min_length=2, max_length=40)
    full_name: str = Field(min_length=2, max_length=140)
    email: EmailStr
    phone: str | None = None
    password: str = Field(min_length=6)
    site_id: uuid.UUID | None = None
    department_id: uuid.UUID | None = None
    job_level_id: uuid.UUID | None = None
    roster_pattern_id: uuid.UUID | None = None
    homebase_location_id: uuid.UUID | None = None
    role_ids: list[uuid.UUID] = []


class UserUpdate(BaseModel):
    employee_code: str | None = Field(default=None, min_length=2, max_length=40)
    full_name: str | None = Field(default=None, min_length=2, max_length=140)
    email: EmailStr | None = None
    phone: str | None = None
    password: str | None = Field(default=None, min_length=6)
    site_id: uuid.UUID | None = None
    department_id: uuid.UUID | None = None
    job_level_id: uuid.UUID | None = None
    roster_pattern_id: uuid.UUID | None = None
    homebase_location_id: uuid.UUID | None = None
    is_active: bool | None = None
