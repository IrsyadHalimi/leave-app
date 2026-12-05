from datetime import date, datetime
from decimal import Decimal
import uuid

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Numeric, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base, TimestampMixin, UUIDPrimaryKeyMixin


class LeaveRequest(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "leave_requests"

    request_number: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    leave_type_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_types.id", ondelete="RESTRICT"), nullable=False
    )
    poh_location_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("travel_locations.id", ondelete="SET NULL"), nullable=True, index=True
    )

    roster_cycle_start: Mapped[date | None] = mapped_column(Date, nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    return_to_site_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    total_days: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    # DRAFT | IN_APPROVAL | REVISION | APPROVED | REJECTED | ON_LEAVE | RETURNED | CANCELLED
    status: Mapped[str] = mapped_column(String(30), default="IN_APPROVAL", nullable=False, index=True)
    current_step_order: Mapped[int | None] = mapped_column(Integer, nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    approval_steps: Mapped[list["LeaveApprovalStep"]] = relationship(
        back_populates="leave_request",
        cascade="all, delete-orphan",
        order_by="LeaveApprovalStep.step_order",
    )
    handover_items: Mapped[list["LeaveHandoverItem"]] = relationship(
        back_populates="leave_request", cascade="all, delete-orphan"
    )
    flight_tickets: Mapped[list["LeaveFlightTicket"]] = relationship(
        back_populates="leave_request", cascade="all, delete-orphan"
    )
    return_confirmation: Mapped["ReturnConfirmation | None"] = relationship(
        back_populates="leave_request", uselist=False, cascade="all, delete-orphan"
    )
    extensions: Mapped[list["LeaveExtension"]] = relationship(
        back_populates="leave_request",
        cascade="all, delete-orphan",
        order_by="LeaveExtension.created_at.desc()",
    )


class LeaveApprovalStep(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Immutable snapshot of resolved approval route at submission time."""

    __tablename__ = "leave_approval_steps"

    leave_request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    step_order: Mapped[int] = mapped_column(Integer, nullable=False)
    role_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("roles.id", ondelete="SET NULL"), nullable=True
    )
    assigned_approver_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    acted_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # WAITING | PENDING | APPROVED | REJECTED | REVISION
    status: Mapped[str] = mapped_column(String(20), default="WAITING", nullable=False, index=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    acted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    leave_request: Mapped["LeaveRequest"] = relationship(back_populates="approval_steps")


class LeaveHandoverItem(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Job pending & penerima job pending."""

    __tablename__ = "leave_handover_items"

    leave_request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    task_title: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    priority: Mapped[str] = mapped_column(String(20), default="NORMAL", nullable=False)
    handover_to_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    handover_status: Mapped[str] = mapped_column(String(20), default="PENDING", nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    leave_request: Mapped["LeaveRequest"] = relationship(back_populates="handover_items")


class LeaveFlightTicket(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Outbound & Return flight ticket records for cost analytics and booking tracking."""

    __tablename__ = "leave_flight_tickets"

    leave_request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # OUTBOUND | RETURN
    leg_type: Mapped[str] = mapped_column(String(20), nullable=False)
    origin_location_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("travel_locations.id", ondelete="RESTRICT"), nullable=False
    )
    destination_location_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("travel_locations.id", ondelete="RESTRICT"), nullable=False
    )
    requested_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    airline_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("airlines.id", ondelete="SET NULL"), nullable=True
    )
    flight_number: Mapped[str | None] = mapped_column(String(40), nullable=True)
    booking_code: Mapped[str | None] = mapped_column(String(40), nullable=True)
    ticket_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0"), nullable=False)
    currency: Mapped[str] = mapped_column(String(10), default="IDR", nullable=False)
    # REQUESTED | QUOTED | BOOKED | ISSUED | RESCHEDULED | CANCELLED
    ticket_status: Mapped[str] = mapped_column(String(20), default="REQUESTED", nullable=False, index=True)
    booked_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    booked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    leave_request: Mapped["LeaveRequest"] = relationship(back_populates="flight_tickets")


class ReturnConfirmation(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Return-to-site readiness confirmation."""

    __tablename__ = "return_confirmations"

    leave_request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_requests.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    expected_return_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    # PENDING | CONFIRMED_ON_TIME | REQUEST_EXTEND | RESCHEDULE_FLIGHT | ARRIVED_AT_SITE | NO_SHOW
    confirmation_status: Mapped[str] = mapped_column(String(30), default="PENDING", nullable=False, index=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    confirmed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)

    leave_request: Mapped["LeaveRequest"] = relationship(back_populates="return_confirmation")


class LeaveExtension(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Leave extension requests with unlimited text reason and approval tracking."""

    __tablename__ = "leave_extensions"

    leave_request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("leave_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    requested_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    previous_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    new_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    previous_return_date: Mapped[date] = mapped_column(Date, nullable=False)
    new_return_date: Mapped[date] = mapped_column(Date, nullable=False)
    extra_days: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)

    # PENDING | APPROVED | REJECTED
    status: Mapped[str] = mapped_column(String(20), default="PENDING", nullable=False, index=True)
    reviewed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    review_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    leave_request: Mapped["LeaveRequest"] = relationship(back_populates="extensions")
