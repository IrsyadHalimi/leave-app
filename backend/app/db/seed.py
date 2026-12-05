"""
Idempotent database seeder for leave-app.
Run via: python -m app.db.seed
"""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import Base, SessionLocal, engine
import app.models  # noqa: F401
from app.models.leave import (
    LeaveApprovalStep,
    LeaveFlightTicket,
    LeaveHandoverItem,
    LeaveRequest,
    ReturnConfirmation,
)
from app.models.master import (
    Airline,
    Department,
    JobLevel,
    LeaveType,
    RosterPattern,
    Site,
    TravelLocation,
)
from app.models.notification import ReminderRule
from app.models.rbac import Permission, Role, RolePermission, User, UserRole
from app.models.workflow import ApprovalWorkflow, ApprovalWorkflowStep, UserApprovalRoute
from app.services.reminder_service import run_reminder_engine


PERMISSIONS = [
    ("leave:create", "leave", "create", "Submit roster leave requests"),
    ("leave:view_all", "leave", "view_all", "View all employees leave requests"),
    ("leave:approve", "leave", "approve", "Approve, reject, or request revision on leave steps"),
    ("ticket:manage", "ticket", "manage", "Book flight tickets, set prices, and manage returns"),
    ("analytics:view", "analytics", "view", "View ticket cost and return compliance analytics"),
    ("workflow:manage", "workflow", "manage", "Configure dynamic workflows and per-user approval routes"),
    ("rbac:manage", "rbac", "manage", "Manage users, roles, and permission matrix"),
    ("master:manage", "master", "manage", "Manage sites, departments, roster patterns, airports, airlines, reminders"),
]


def get_or_create(db, model, lookup: dict, defaults: dict | None = None):
    stmt = select(model).filter_by(**lookup)
    obj = db.scalar(stmt)
    if obj:
        return obj
    obj = model(**lookup, **(defaults or {}))
    db.add(obj)
    db.flush()
    return obj


def seed():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        # 1. Permissions
        perm_map: dict[str, Permission] = {}
        for code, module, action, desc in PERMISSIONS:
            perm_map[code] = get_or_create(
                db,
                Permission,
                {"code": code},
                {"module": module, "action": action, "description": desc},
            )

        # 2. Dynamic Roles
        role_specs = [
            ("super_admin", "Super Admin", "Full system access", True, list(perm_map.keys())),
            ("hrd", "HRD / GA", "HR & Ticket Operations", False, ["leave:create", "leave:view_all", "leave:approve", "ticket:manage", "analytics:view", "workflow:manage", "master:manage"]),
            ("atasan", "Atasan / Supervisor", "Direct line supervisor", False, ["leave:create", "leave:view_all", "leave:approve", "analytics:view"]),
            ("pm", "Project Manager (PM)", "Site project manager", False, ["leave:create", "leave:view_all", "leave:approve", "analytics:view"]),
            ("gm", "General Manager (GM)", "Executive approver", False, ["leave:create", "leave:view_all", "leave:approve", "analytics:view"]),
            ("employee", "Karyawan Roster", "Site employee", False, ["leave:create"]),
        ]
        role_map: dict[str, Role] = {}
        for code, name, desc, is_sys, perm_codes in role_specs:
            role = get_or_create(
                db,
                Role,
                {"code": code},
                {"name": name, "description": desc, "is_system": is_sys},
            )
            role_map[code] = role
            for pc in perm_codes:
                exists = db.scalar(
                    select(RolePermission).where(
                        RolePermission.role_id == role.id,
                        RolePermission.permission_id == perm_map[pc].id,
                    )
                )
                if not exists:
                    db.add(RolePermission(role_id=role.id, permission_id=perm_map[pc].id))

        # 3. Master Data (with real Indonesian POH GPS Coordinates)
        loc_bpn = get_or_create(db, TravelLocation, {"code": "BPN"}, {"name": "SAMS Sepinggan", "city": "Balikpapan", "latitude": -1.2683, "longitude": 116.8945})
        loc_cgk = get_or_create(db, TravelLocation, {"code": "CGK"}, {"name": "Soekarno-Hatta", "city": "Jakarta", "latitude": -6.1256, "longitude": 106.6559})
        loc_upg = get_or_create(db, TravelLocation, {"code": "UPG"}, {"name": "Sultan Hasanuddin", "city": "Makassar", "latitude": -5.0616, "longitude": 119.5540})
        loc_sub = get_or_create(db, TravelLocation, {"code": "SUB"}, {"name": "Juanda", "city": "Surabaya", "latitude": -7.3798, "longitude": 112.7869})
        loc_kdi = get_or_create(db, TravelLocation, {"code": "KDI"}, {"name": "Haluoleo", "city": "Kendari", "latitude": -4.0816, "longitude": 122.4182})
        loc_kno = get_or_create(db, TravelLocation, {"code": "KNO"}, {"name": "Kualanamu", "city": "Medan", "latitude": 3.6422, "longitude": 98.8853})
        for loc, lat, lon in [
            (loc_bpn, -1.2683, 116.8945),
            (loc_cgk, -6.1256, 106.6559),
            (loc_upg, -5.0616, 119.5540),
            (loc_sub, -7.3798, 112.7869),
            (loc_kdi, -4.0816, 122.4182),
            (loc_kno, 3.6422, 98.8853),
        ]:
            if loc.latitude is None:
                loc.latitude = lat
                loc.longitude = lon

        site_kaltim = get_or_create(db, Site, {"code": "SITE-KT1"}, {"name": "Site Kutai Timur", "region": "Kalimantan Timur", "nearest_location_id": loc_bpn.id})
        site_sultra = get_or_create(db, Site, {"code": "SITE-ST2"}, {"name": "Site Morowali Utara", "region": "Sulawesi Tenggara", "nearest_location_id": loc_kdi.id})

        dept_prod = get_or_create(db, Department, {"code": "PROD"}, {"name": "Mining Production"})
        dept_plant = get_or_create(db, Department, {"code": "PLANT"}, {"name": "Plant & Maintenance"})
        dept_hrga = get_or_create(db, Department, {"code": "HRGA"}, {"name": "HR & General Affairs"})

        lvl_staff = get_or_create(db, JobLevel, {"code": "OPR"}, {"name": "Operator / Staff", "rank_order": 1})
        lvl_spv = get_or_create(db, JobLevel, {"code": "SPV"}, {"name": "Supervisor", "rank_order": 2})
        lvl_mgr = get_or_create(db, JobLevel, {"code": "MGR"}, {"name": "Manager", "rank_order": 3})

        roster_62 = get_or_create(db, RosterPattern, {"code": "6W2W"}, {"name": "6 Minggu On / 2 Minggu Off", "work_days": 42, "off_days": 14, "travel_days": 2})
        get_or_create(db, RosterPattern, {"code": "8W2W"}, {"name": "8 Minggu On / 2 Minggu Off", "work_days": 56, "off_days": 14, "travel_days": 2})

        lt_roster = get_or_create(db, LeaveType, {"code": "ROSTER"}, {"name": "Cuti Roster", "requires_ticket": True, "requires_handover": True})
        get_or_create(db, LeaveType, {"code": "ANNUAL"}, {"name": "Cuti Tahunan", "requires_ticket": False, "requires_handover": True})
        get_or_create(db, LeaveType, {"code": "EMERGENCY"}, {"name": "Cuti Darurat / Khusus", "requires_ticket": True, "requires_handover": False})

        al_ga = get_or_create(db, Airline, {"code": "GA"}, {"name": "Garuda Indonesia"})
        al_id = get_or_create(db, Airline, {"code": "ID"}, {"name": "Batik Air"})
        get_or_create(db, Airline, {"code": "QG"}, {"name": "Citilink"})

        # 4. Seed Users (password: password123)
        pw = hash_password("password123")
        user_specs = [
            ("EMP-0001", "Arif Darmawan (Admin)", "admin@mining.co.id", site_kaltim, dept_hrga, lvl_mgr, loc_cgk, ["super_admin", "hrd"]),
            ("EMP-0002", "Budi Santoso (Atasan)", "atasan@mining.co.id", site_kaltim, dept_prod, lvl_spv, loc_sub, ["atasan"]),
            ("EMP-0003", "Hendra Wijaya (PM)", "pm@mining.co.id", site_kaltim, dept_prod, lvl_mgr, loc_cgk, ["pm"]),
            ("EMP-0004", "Rizal Pratama (GM)", "gm@mining.co.id", site_kaltim, dept_prod, lvl_mgr, loc_cgk, ["gm"]),
            ("EMP-0005", "Deni Saputra (Karyawan)", "karyawan@mining.co.id", site_kaltim, dept_prod, lvl_staff, loc_upg, ["employee"]),
            ("EMP-0006", "Fajar Nugroho (Plant)", "fajar@mining.co.id", site_sultra, dept_plant, lvl_staff, loc_sub, ["employee"]),
        ]
        user_map: dict[str, User] = {}
        for code, name, email, site, dept, lvl, hb, rcodes in user_specs:
            u = get_or_create(
                db,
                User,
                {"email": email},
                {
                    "employee_code": code,
                    "full_name": name,
                    "password_hash": pw,
                    "site_id": site.id,
                    "department_id": dept.id,
                    "job_level_id": lvl.id,
                    "roster_pattern_id": roster_62.id,
                    "homebase_location_id": hb.id,
                },
            )
            user_map[email] = u
            for rc in rcodes:
                exists = db.scalar(
                    select(UserRole).where(UserRole.user_id == u.id, UserRole.role_id == role_map[rc].id)
                )
                if not exists:
                    db.add(UserRole(user_id=u.id, role_id=role_map[rc].id))

        # 5. Dynamic Approval Workflow Template: Atasan -> PM -> HRD
        wf = db.scalar(select(ApprovalWorkflow).where(ApprovalWorkflow.name == "Default Roster Staff"))
        if not wf:
            wf = ApprovalWorkflow(name="Default Roster Staff", priority=10, is_active=True)
            db.add(wf)
            db.flush()
            for idx, rcode in enumerate(["atasan", "pm", "hrd"], start=1):
                db.add(
                    ApprovalWorkflowStep(
                        workflow_id=wf.id,
                        step_order=idx,
                        approver_role_id=role_map[rcode].id,
                    )
                )

        # Custom Per-User Approval Route for Deni: Atasan -> PM -> GM -> HRD
        deni = user_map["karyawan@mining.co.id"]
        if not db.scalar(select(UserApprovalRoute).where(UserApprovalRoute.user_id == deni.id)):
            for idx, rcode in enumerate(["atasan", "pm", "gm", "hrd"], start=1):
                db.add(
                    UserApprovalRoute(
                        user_id=deni.id,
                        step_order=idx,
                        approver_role_id=role_map[rcode].id,
                    )
                )

        # 6. Dynamic Reminder Rules
        get_or_create(
            db,
            ReminderRule,
            {"code": "REM_TICKET_H7"},
            {
                "name": "Reminder Pemesanan Tiket H-7",
                "trigger_event": "TICKET_UNBOOKED",
                "days_before": 7,
                "target_recipient": "ROLE",
                "target_role_id": role_map["hrd"].id,
                "message_template": "Tiket untuk {employee} ({request_number}) berangkat {start_date} belum dipesan.",
            },
        )
        get_or_create(
            db,
            ReminderRule,
            {"code": "REM_RETURN_H5"},
            {
                "name": "Reminder Konfirmasi Kembali H-5",
                "trigger_event": "BEFORE_RETURN_DATE",
                "days_before": 5,
                "target_recipient": "EMPLOYEE",
                "message_template": "Halo {employee}, mohon konfirmasi kesiapan kembali ke site pada {return_date} ({request_number}).",
            },
        )

        # 7. Sample Leave & Tickets for immediate dashboard analytics
        if not db.scalar(select(LeaveRequest).where(LeaveRequest.request_number == "LV-2026-0001")):
            today = date.today()
            lv1 = LeaveRequest(
                request_number="LV-2026-0001",
                user_id=deni.id,
                leave_type_id=lt_roster.id,
                poh_location_id=loc_upg.id,
                roster_cycle_start=today - timedelta(days=42),
                start_date=today - timedelta(days=10),
                end_date=today + timedelta(days=3),
                return_to_site_date=today + timedelta(days=4),
                total_days=14,
                reason="Cuti Roster Siklus Q4",
                status="APPROVED",
                submitted_at=datetime.now(timezone.utc) - timedelta(days=20),
            )
            db.add(lv1)
            db.flush()
            db.add(
                LeaveHandoverItem(
                    leave_request_id=lv1.id,
                    task_title="Daily Excavator Inspection Log",
                    description="Serah terima checklist unit EX-04 ke shift B.",
                    priority="HIGH",
                    handover_to_user_id=user_map["fajar@mining.co.id"].id,
                    handover_status="ACCEPTED",
                )
            )
            db.add(
                LeaveFlightTicket(
                    leave_request_id=lv1.id,
                    leg_type="OUTBOUND",
                    origin_location_id=loc_bpn.id,
                    destination_location_id=loc_upg.id,
                    requested_date=today - timedelta(days=10),
                    airline_id=al_ga.id,
                    flight_number="GA-563",
                    booking_code="XK92LP",
                    ticket_price=Decimal("2450000"),
                    ticket_status="ISSUED",
                )
            )
            db.add(
                LeaveFlightTicket(
                    leave_request_id=lv1.id,
                    leg_type="RETURN",
                    origin_location_id=loc_upg.id,
                    destination_location_id=loc_bpn.id,
                    requested_date=today + timedelta(days=4),
                    airline_id=al_id.id,
                    flight_number="ID-6281",
                    booking_code="MN44QR",
                    ticket_price=Decimal("2180000"),
                    ticket_status="REQUESTED",
                )
            )
            db.add(
                ReturnConfirmation(
                    leave_request_id=lv1.id,
                    expected_return_date=today + timedelta(days=4),
                    confirmation_status="PENDING",
                )
            )

            # Second sample leave currently IN_APPROVAL
            lv2 = LeaveRequest(
                request_number="LV-2026-0002",
                user_id=user_map["fajar@mining.co.id"].id,
                leave_type_id=lt_roster.id,
                roster_cycle_start=today - timedelta(days=35),
                start_date=today + timedelta(days=6),
                end_date=today + timedelta(days=19),
                return_to_site_date=today + timedelta(days=20),
                total_days=14,
                reason="Cuti Roster Periode Desember",
                status="IN_APPROVAL",
                current_step_order=1,
                submitted_at=datetime.now(timezone.utc) - timedelta(days=1),
            )
            db.add(lv2)
            db.flush()
            db.add(
                LeaveApprovalStep(
                    leave_request_id=lv2.id,
                    step_order=1,
                    role_id=role_map["atasan"].id,
                    assigned_approver_id=user_map["atasan@mining.co.id"].id,
                    status="PENDING",
                )
            )
            db.add(
                LeaveApprovalStep(
                    leave_request_id=lv2.id,
                    step_order=2,
                    role_id=role_map["pm"].id,
                    assigned_approver_id=user_map["pm@mining.co.id"].id,
                    status="WAITING",
                )
            )
            db.add(
                LeaveApprovalStep(
                    leave_request_id=lv2.id,
                    step_order=3,
                    role_id=role_map["hrd"].id,
                    assigned_approver_id=user_map["admin@mining.co.id"].id,
                    status="WAITING",
                )
            )
            db.add(
                LeaveFlightTicket(
                    leave_request_id=lv2.id,
                    leg_type="OUTBOUND",
                    origin_location_id=loc_kdi.id,
                    destination_location_id=loc_sub.id,
                    requested_date=today + timedelta(days=6),
                    ticket_price=Decimal("1950000"),
                    ticket_status="QUOTED",
                )
            )
            db.add(
                ReturnConfirmation(
                    leave_request_id=lv2.id,
                    expected_return_date=today + timedelta(days=20),
                    confirmation_status="PENDING",
                )
            )

            # Third sample leave: CRITICAL (returns in 1 day, POH Surabaya)
            lv3 = LeaveRequest(
                request_number="LV-2026-0003",
                user_id=user_map["atasan@mining.co.id"].id,
                leave_type_id=lt_roster.id,
                poh_location_id=loc_sub.id,
                start_date=today - timedelta(days=13),
                end_date=today,
                return_to_site_date=today + timedelta(days=1),
                total_days=14,
                reason="Cuti Roster (Segera Kembali ke Site)",
                status="ON_LEAVE",
                submitted_at=datetime.now(timezone.utc) - timedelta(days=15),
            )
            db.add(lv3)
            db.flush()
            db.add(
                ReturnConfirmation(
                    leave_request_id=lv3.id,
                    expected_return_date=today + timedelta(days=1),
                    confirmation_status="CONFIRMED_ON_TIME",
                )
            )

            # Fourth sample leave: SAFE (returns in 9 days, POH Medan)
            lv4 = LeaveRequest(
                request_number="LV-2026-0004",
                user_id=user_map["pm@mining.co.id"].id,
                leave_type_id=lt_roster.id,
                poh_location_id=loc_kno.id,
                start_date=today - timedelta(days=4),
                end_date=today + timedelta(days=8),
                return_to_site_date=today + timedelta(days=9),
                total_days=13,
                reason="Cuti Roster (Masih Lama Kembali)",
                status="ON_LEAVE",
                submitted_at=datetime.now(timezone.utc) - timedelta(days=10),
            )
            db.add(lv4)
            db.flush()
            db.add(
                ReturnConfirmation(
                    leave_request_id=lv4.id,
                    expected_return_date=today + timedelta(days=9),
                    confirmation_status="PENDING",
                )
            )

        db.commit()
        run_reminder_engine(db)
        print("Seed completed successfully! Default login: admin@mining.co.id / password123")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
