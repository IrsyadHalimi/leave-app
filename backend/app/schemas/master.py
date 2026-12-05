from datetime import datetime
import uuid
from pydantic import BaseModel, Field

from app.schemas.common import BaseSchema


class ReminderRuleIn(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=140)
    trigger_event: str = Field(pattern="^(BEFORE_LEAVE_START|BEFORE_RETURN_DATE|TICKET_UNBOOKED)$")
    days_before: int = Field(ge=0, le=90)
    target_recipient: str = Field(pattern="^(EMPLOYEE|ROLE)$")
    target_role_id: uuid.UUID | None = None
    message_template: str = Field(min_length=5)
    is_active: bool = True


class ReminderRuleOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    trigger_event: str
    days_before: int
    target_recipient: str
    target_role_id: uuid.UUID | None = None
    message_template: str
    is_active: bool


class NotificationOut(BaseSchema):
    id: uuid.UUID
    user_id: uuid.UUID
    leave_request_id: uuid.UUID | None = None
    title: str
    body: str
    category: str
    is_read: bool
    created_at: datetime
