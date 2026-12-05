from datetime import date, datetime
from decimal import Decimal
import uuid
from pydantic import BaseModel, Field

from app.schemas.common import BaseSchema


class HandoverItemIn(BaseModel):
    task_title: str = Field(min_length=1)
    description: str | None = None
    priority: str = "NORMAL"
    handover_to_user_id: uuid.UUID


class HandoverItemOut(BaseSchema):
    id: uuid.UUID
    task_title: str
    description: str | None = None
    priority: str
    handover_to_user_id: uuid.UUID
    handover_to_name: str | None = None
    handover_status: str
    accepted_at: datetime | None = None


class TicketIn(BaseModel):
    leg_type: str = Field(pattern="^(OUTBOUND|RETURN)$")
    origin_location_id: uuid.UUID
    destination_location_id: uuid.UUID
    requested_date: date
    notes: str | None = None


class TicketUpdate(BaseModel):
    airline_id: uuid.UUID | None = None
    flight_number: str | None = None
    booking_code: str | None = None
    ticket_price: Decimal | None = Field(default=None, ge=0)
    currency: str | None = None
    ticket_status: str | None = None
    requested_date: date | None = None
    notes: str | None = None


class TicketOut(BaseSchema):
    id: uuid.UUID
    leave_request_id: uuid.UUID
    request_number: str | None = None
    employee_name: str | None = None
    site_name: str | None = None
    department_name: str | None = None
    leg_type: str
    origin_location_id: uuid.UUID
    origin_label: str | None = None
    destination_location_id: uuid.UUID
    destination_label: str | None = None
    requested_date: date
    airline_id: uuid.UUID | None = None
    airline_name: str | None = None
    flight_number: str | None = None
    booking_code: str | None = None
    ticket_price: Decimal
    currency: str
    ticket_status: str
    booked_at: datetime | None = None
    notes: str | None = None


class ApprovalStepOut(BaseSchema):
    id: uuid.UUID
    step_order: int
    role_id: uuid.UUID | None = None
    role_name: str | None = None
    assigned_approver_id: uuid.UUID | None = None
    assigned_approver_name: str | None = None
    acted_by_user_id: uuid.UUID | None = None
    acted_by_name: str | None = None
    status: str
    note: str | None = None
    acted_at: datetime | None = None


class ReturnConfirmationOut(BaseSchema):
    id: uuid.UUID
    leave_request_id: uuid.UUID
    request_number: str | None = None
    employee_name: str | None = None
    site_name: str | None = None
    expected_return_date: date
    confirmation_status: str
    confirmed_at: datetime | None = None
    remarks: str | None = None


class LeaveCreate(BaseModel):
    employee_id: uuid.UUID | None = None
    leave_type_id: uuid.UUID
    poh_location_id: uuid.UUID | None = None
    roster_cycle_start: date | None = None
    start_date: date
    end_date: date
    return_to_site_date: date
    total_days: int = Field(ge=1)
    reason: str | None = None
    handover_items: list[HandoverItemIn] = []
    flight_tickets: list[TicketIn] = []


class LeaveExtensionCreate(BaseModel):
    new_end_date: date
    new_return_date: date
    extra_days: int = Field(ge=1)
    reason: str = Field(min_length=1)


class LeaveExtensionDecide(BaseModel):
    decision: str = Field(pattern="^(APPROVED|REJECTED)$")
    review_note: str | None = None


class LeaveExtensionOut(BaseSchema):
    id: uuid.UUID
    leave_request_id: uuid.UUID
    requested_by_user_id: uuid.UUID
    requested_by_name: str | None = None
    previous_end_date: date
    new_end_date: date
    previous_return_date: date
    new_return_date: date
    extra_days: int
    reason: str
    status: str
    reviewed_by_name: str | None = None
    review_note: str | None = None
    reviewed_at: datetime | None = None
    created_at: datetime


class ApprovalActionIn(BaseModel):
    note: str | None = None


class ReassignApproverIn(BaseModel):
    new_approver_user_id: uuid.UUID
    note: str | None = None


class ReturnConfirmIn(BaseModel):
    confirmation_status: str = Field(
        pattern="^(CONFIRMED_ON_TIME|REQUEST_EXTEND|RESCHEDULE_FLIGHT|ARRIVED_AT_SITE|NO_SHOW)$"
    )
    remarks: str | None = None


class HandoverRespondIn(BaseModel):
    status: str = Field(pattern="^(ACCEPTED|REJECTED)$")


class LeaveRequestOut(BaseSchema):
    id: uuid.UUID
    request_number: str
    user_id: uuid.UUID
    employee_name: str | None = None
    employee_code: str | None = None
    site_name: str | None = None
    department_name: str | None = None
    leave_type_id: uuid.UUID
    leave_type_name: str | None = None
    poh_location_id: uuid.UUID | None = None
    poh_label: str | None = None
    roster_cycle_start: date | None = None
    start_date: date
    end_date: date
    return_to_site_date: date
    total_days: int
    reason: str | None = None
    status: str
    current_step_order: int | None = None
    submitted_at: datetime | None = None
    created_at: datetime
    approval_steps: list[ApprovalStepOut] = []
    handover_items: list[HandoverItemOut] = []
    flight_tickets: list[TicketOut] = []
    return_confirmation: ReturnConfirmationOut | None = None
    extensions: list[LeaveExtensionOut] = []
