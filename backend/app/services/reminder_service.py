from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.leave import LeaveFlightTicket, LeaveRequest, ReturnConfirmation
from app.models.notification import Notification, ReminderRule
from app.models.rbac import User, UserRole


def run_reminder_engine(db: Session) -> int:
    """
    Evaluates all active dynamic ReminderRules against upcoming leaves,
    unbooked flight tickets, and pending return confirmations.
    Returns count of new notifications generated.
    """
    today = date.today()
    rules = list(db.scalars(select(ReminderRule).where(ReminderRule.is_active.is_(True))).all())
    created_count = 0

    for rule in rules:
        target_date = today + timedelta(days=rule.days_before)

        if rule.trigger_event == "BEFORE_LEAVE_START":
            leaves = list(
                db.scalars(
                    select(LeaveRequest).where(
                        LeaveRequest.status.in_(["APPROVED", "IN_APPROVAL"]),
                        LeaveRequest.start_date <= target_date,
                        LeaveRequest.start_date >= today,
                    )
                ).all()
            )
            category = "TICKET_REMINDER"
        elif rule.trigger_event == "BEFORE_RETURN_DATE":
            leaves = list(
                db.scalars(
                    select(LeaveRequest)
                    .join(ReturnConfirmation, ReturnConfirmation.leave_request_id == LeaveRequest.id)
                    .where(
                        LeaveRequest.status.in_(["APPROVED", "ON_LEAVE"]),
                        ReturnConfirmation.confirmation_status == "PENDING",
                        ReturnConfirmation.expected_return_date <= target_date,
                        ReturnConfirmation.expected_return_date >= today,
                    )
                ).all()
            )
            category = "RETURN_CONFIRMATION"
        elif rule.trigger_event == "TICKET_UNBOOKED":
            leaves = list(
                db.scalars(
                    select(LeaveRequest)
                    .join(LeaveFlightTicket, LeaveFlightTicket.leave_request_id == LeaveRequest.id)
                    .where(
                        LeaveRequest.status.in_(["APPROVED", "ON_LEAVE"]),
                        LeaveFlightTicket.ticket_status.in_(["REQUESTED", "QUOTED"]),
                        LeaveFlightTicket.requested_date <= target_date,
                        LeaveFlightTicket.requested_date >= today,
                    )
                    .distinct()
                ).all()
            )
            category = "TICKET_REMINDER"
        else:
            continue

        for leave in leaves:
            employee = db.get(User, leave.user_id)
            emp_name = employee.full_name if employee else "Employee"
            body = (
                rule.message_template
                .replace("{employee}", emp_name)
                .replace("{request_number}", leave.request_number)
                .replace("{start_date}", str(leave.start_date))
                .replace("{return_date}", str(leave.return_to_site_date))
            )

            recipient_ids: list = []
            if rule.target_recipient == "EMPLOYEE":
                recipient_ids = [leave.user_id]
            elif rule.target_recipient == "ROLE" and rule.target_role_id:
                recipient_ids = list(
                    db.scalars(
                        select(UserRole.user_id).where(UserRole.role_id == rule.target_role_id)
                    ).all()
                )

            for uid in set(recipient_ids):
                # Avoid duplicate reminders for same rule + leave + user
                exists = db.scalar(
                    select(Notification.id).where(
                        Notification.user_id == uid,
                        Notification.reminder_rule_id == rule.id,
                        Notification.leave_request_id == leave.id,
                    )
                )
                if not exists:
                    db.add(
                        Notification(
                            user_id=uid,
                            reminder_rule_id=rule.id,
                            leave_request_id=leave.id,
                            title=f"{rule.name} ({leave.request_number})",
                            body=body,
                            category=category,
                        )
                    )
                    created_count += 1

    db.commit()
    return created_count
