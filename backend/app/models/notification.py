import uuid

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base, TimestampMixin, UUIDPrimaryKeyMixin


class ReminderRule(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Dynamic H-X reminder rules configured by HRD/Admin without hardcoding."""

    __tablename__ = "reminder_rules"

    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    # BEFORE_LEAVE_START | BEFORE_RETURN_DATE | TICKET_UNBOOKED
    trigger_event: Mapped[str] = mapped_column(String(40), nullable=False)
    days_before: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    # EMPLOYEE | ROLE
    target_recipient: Mapped[str] = mapped_column(String(30), default="EMPLOYEE", nullable=False)
    target_role_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("roles.id", ondelete="SET NULL"), nullable=True
    )
    message_template: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Notification(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "notifications"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reminder_rule_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("reminder_rules.id", ondelete="SET NULL"), nullable=True
    )
    leave_request_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_requests.id", ondelete="CASCADE"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    # APPROVAL | TICKET_REMINDER | RETURN_CONFIRMATION | SYSTEM
    category: Mapped[str] = mapped_column(String(30), default="SYSTEM", nullable=False, index=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
