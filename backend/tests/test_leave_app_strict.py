"""
Strict automated test suite for leave-app:
- JWT Auth & Refresh Token Rotation + Logout Idempotency
- Dynamic RBAC & Permission Authorization (401/403/409)
- Input Validation & Edge Cases (400/422)
- Idempotency (Seeder, Reminder Engine, Overlapping Leaves, Double-Approve)
- Data Consistency (Per-User Approval Route Snapshot, Sequential Progression,
  Ticket Price -> Analytics Sync, Return Confirmation -> Leave Status, Pagination)
"""
from datetime import date, timedelta
import math
import os
import tempfile

import pytest

# Configure isolated SQLite test database BEFORE importing app modules
_tmp_db = os.path.join(tempfile.gettempdir(), "leave_app_strict_test.db")
if os.path.exists(_tmp_db):
    os.remove(_tmp_db)
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db}"
os.environ["JWT_SECRET_KEY"] = "strict-test-secret-key-at-least-32-chars"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.db.seed import seed  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.leave import LeaveRequest  # noqa: E402
from app.models.rbac import Role, User  # noqa: E402


@pytest.fixture(scope="module")
def client():
    seed()
    with TestClient(app) as c:
        yield c
    if os.path.exists(_tmp_db):
        try:
            os.remove(_tmp_db)
        except OSError:
            pass


def _login(client: TestClient, email: str, password: str = "password123") -> dict:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def _auth_header(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


# ==================== 1. AUTH, JWT ROTATION & IDEMPOTENCY ====================

def test_auth_login_invalid_and_unauthenticated(client: TestClient):
    res = client.get("/api/v1/auth/me")
    assert res.status_code == 401

    bad = client.post("/api/v1/auth/login", json={"email": "admin@mining.co.id", "password": "wrong"})
    assert bad.status_code == 401


def test_refresh_token_rotation_and_logout_idempotency(client: TestClient):
    tokens = _login(client, "admin@mining.co.id")
    # Rotate refresh token
    r1 = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert r1.status_code == 200
    new_tokens = r1.json()
    assert new_tokens["refresh_token"] != tokens["refresh_token"]

    # Replaying old refresh token MUST fail with 401
    replay = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert replay.status_code == 401

    # Logout twice MUST be idempotent (200 both times)
    lo1 = client.post("/api/v1/auth/logout", json={"refresh_token": new_tokens["refresh_token"]})
    lo2 = client.post("/api/v1/auth/logout", json={"refresh_token": new_tokens["refresh_token"]})
    assert lo1.status_code == 200
    assert lo2.status_code == 200


# ==================== 2. SEEDER & REMINDER IDEMPOTENCY ====================

def test_seeder_is_strictly_idempotent(client: TestClient):
    db = SessionLocal()
    users_before = db.scalar(select(func.count(User.id)))
    roles_before = db.scalar(select(func.count(Role.id)))
    leaves_before = db.scalar(select(func.count(LeaveRequest.id)))
    db.close()

    # Run seed() a second time
    seed()

    db = SessionLocal()
    assert db.scalar(select(func.count(User.id))) == users_before
    assert db.scalar(select(func.count(Role.id))) == roles_before
    assert db.scalar(select(func.count(LeaveRequest.id))) == leaves_before
    db.close()


def test_reminder_engine_idempotency(client: TestClient):
    admin = _auth_header(_login(client, "admin@mining.co.id"))
    r1 = client.post("/api/v1/reminders/run", headers=admin)
    assert r1.status_code == 200
    # Second consecutive run MUST generate 0 duplicate notifications
    r2 = client.post("/api/v1/reminders/run", headers=admin)
    assert r2.status_code == 200
    assert "0 new notification" in r2.json()["message"]


# ==================== 3. DYNAMIC RBAC & ERROR HANDLING ====================

def test_rbac_permission_enforcement_and_conflict_handling(client: TestClient):
    emp = _auth_header(_login(client, "karyawan@mining.co.id"))
    admin = _auth_header(_login(client, "admin@mining.co.id"))

    # Employee cannot create roles, masters, or run reminders
    assert client.post("/api/v1/roles", headers=emp, json={"code": "hse", "name": "HSE"}).status_code == 403
    assert client.post("/api/v1/masters/sites", headers=emp, json={"code": "S9", "name": "S9", "region": "X"}).status_code == 403
    assert client.post("/api/v1/reminders/run", headers=emp).status_code == 403

    # Admin creates new dynamic role
    created = client.post("/api/v1/roles", headers=admin, json={"code": "hse_mgr", "name": "HSE Manager"})
    assert created.status_code == 201
    # Duplicate role code -> 400 (not 500)
    dup = client.post("/api/v1/roles", headers=admin, json={"code": "hse_mgr", "name": "Duplicate"})
    assert dup.status_code == 400

    # Duplicate master code -> 409 Conflict via global IntegrityError handler (not 500!)
    dup_master = client.post(
        "/api/v1/masters/locations",
        headers=admin,
        json={"code": "BPN", "name": "Dup Airport", "city": "Balikpapan"},
    )
    assert dup_master.status_code == 409


# ==================== 4. VALIDATION STRICTNESS ====================

def test_leave_and_ticket_validation(client: TestClient):
    emp_tokens = _login(client, "karyawan@mining.co.id")
    emp = _auth_header(emp_tokens)
    me = client.get("/api/v1/auth/me", headers=emp).json()

    leave_types = client.get("/api/v1/masters/leave-types", headers=emp).json()["items"]
    locs = client.get("/api/v1/masters/locations", headers=emp).json()["items"]
    lt_id = leave_types[0]["id"]
    loc1, loc2 = locs[0]["id"], locs[1]["id"]
    base_day = date.today() + timedelta(days=90)

    # 1. end_date < start_date -> 400
    r = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "start_date": str(base_day),
            "end_date": str(base_day - timedelta(days=2)),
            "return_to_site_date": str(base_day + timedelta(days=1)),
            "total_days": 5,
        },
    )
    assert r.status_code == 400

    # 2. return_to_site_date < end_date -> 400
    r = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "start_date": str(base_day),
            "end_date": str(base_day + timedelta(days=10)),
            "return_to_site_date": str(base_day + timedelta(days=5)),
            "total_days": 10,
        },
    )
    assert r.status_code == 400

    # 3. Self-handover -> 400
    r = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "start_date": str(base_day),
            "end_date": str(base_day + timedelta(days=5)),
            "return_to_site_date": str(base_day + timedelta(days=6)),
            "total_days": 5,
            "handover_items": [{"task_title": "Self Task", "handover_to_user_id": me["id"]}],
        },
    )
    assert r.status_code == 400

    # 4. Identical origin & destination flight -> 400
    r = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "start_date": str(base_day),
            "end_date": str(base_day + timedelta(days=5)),
            "return_to_site_date": str(base_day + timedelta(days=6)),
            "total_days": 5,
            "flight_tickets": [
                {
                    "leg_type": "OUTBOUND",
                    "origin_location_id": loc1,
                    "destination_location_id": loc1,
                    "requested_date": str(base_day),
                }
            ],
        },
    )
    assert r.status_code == 400

    # 5. Negative ticket price -> 422
    admin = _auth_header(_login(client, "admin@mining.co.id"))
    tickets = client.get("/api/v1/tickets", headers=admin).json()["items"]
    assert len(tickets) > 0
    neg = client.put(
        f"/api/v1/tickets/{tickets[0]['id']}",
        headers=admin,
        json={"ticket_price": -1000},
    )
    assert neg.status_code == 422


# ==================== 5. DATA CONSISTENCY & SNAPSHOT WORKFLOW ====================

def test_dynamic_route_snapshot_sequential_approval_analytics_and_pagination(client: TestClient):
    emp = _auth_header(_login(client, "karyawan@mining.co.id"))
    atasan = _auth_header(_login(client, "atasan@mining.co.id"))
    pm = _auth_header(_login(client, "pm@mining.co.id"))
    gm = _auth_header(_login(client, "gm@mining.co.id"))
    admin = _auth_header(_login(client, "admin@mining.co.id"))

    me_emp = client.get("/api/v1/auth/me", headers=emp).json()
    users = client.get("/api/v1/users", headers=admin).json()["items"]
    fajar = next(u for u in users if u["email"] == "fajar@mining.co.id")
    lt_id = client.get("/api/v1/masters/leave-types", headers=emp).json()["items"][0]["id"]
    locs = client.get("/api/v1/masters/locations", headers=emp).json()["items"]

    start_d = date.today() + timedelta(days=60)
    end_d = start_d + timedelta(days=13)
    return_d = start_d + timedelta(days=14)

    # Submit leave for Deni (who has custom 4-step route: Atasan -> PM -> GM -> HRD)
    created = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "start_date": str(start_d),
            "end_date": str(end_d),
            "return_to_site_date": str(return_d),
            "total_days": 14,
            "reason": "Strict E2E test leave",
            "handover_items": [
                {"task_title": "Shift Report", "priority": "HIGH", "handover_to_user_id": fajar["id"]}
            ],
            "flight_tickets": [
                {
                    "leg_type": "OUTBOUND",
                    "origin_location_id": locs[0]["id"],
                    "destination_location_id": locs[1]["id"],
                    "requested_date": str(start_d),
                }
            ],
        },
    )
    assert created.status_code == 201, created.text
    leave = created.json()
    leave_id = leave["id"]
    assert len(leave["approval_steps"]) == 4
    assert leave["approval_steps"][0]["status"] == "PENDING"
    assert leave["approval_steps"][1]["status"] == "WAITING"

    # Overlapping submit for same dates MUST fail with 409 Conflict
    overlap = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "start_date": str(start_d + timedelta(days=2)),
            "end_date": str(end_d),
            "return_to_site_date": str(return_d),
            "total_days": 12,
        },
    )
    assert overlap.status_code == 409

    # Mutate Deni's custom route to 1 step AFTER submission -> verify snapshot stays 4 steps!
    roles = client.get("/api/v1/roles", headers=admin).json()["items"]
    hrd_role = next(r for r in roles if r["code"] == "hrd")
    client.put(
        f"/api/v1/workflows/users/{me_emp['id']}/route",
        headers=admin,
        json={"leave_type_id": None, "steps": [{"step_order": 1, "approver_role_id": hrd_role["id"]}]},
    )
    reloaded = client.get(f"/api/v1/leaves/{leave_id}", headers=admin).json()
    assert len(reloaded["approval_steps"]) == 4

    # Out-of-order approver (GM trying to approve Step 1 Atasan) MUST fail with 403
    wrong_step = client.post(f"/api/v1/leaves/{leave_id}/approve", headers=gm, json={"note": "Early"})
    assert wrong_step.status_code == 403

    # Sequential Approval: Step 1 (Atasan) -> Step 2 (PM) -> Step 3 (GM) -> Step 4 (HRD)
    s1 = client.post(f"/api/v1/leaves/{leave_id}/approve", headers=atasan, json={"note": "OK 1"})
    assert s1.status_code == 200 and s1.json()["current_step_order"] == 2

    s2 = client.post(f"/api/v1/leaves/{leave_id}/approve", headers=pm, json={"note": "OK 2"})
    assert s2.status_code == 200 and s2.json()["current_step_order"] == 3

    s3 = client.post(f"/api/v1/leaves/{leave_id}/approve", headers=gm, json={"note": "OK 3"})
    assert s3.status_code == 200 and s3.json()["current_step_order"] == 4

    s4 = client.post(f"/api/v1/leaves/{leave_id}/approve", headers=admin, json={"note": "Final OK"})
    assert s4.status_code == 200 and s4.json()["status"] == "APPROVED"

    # Double-approve after already APPROVED MUST fail with 400
    double_approve = client.post(f"/api/v1/leaves/{leave_id}/approve", headers=admin, json={"note": "Again"})
    assert double_approve.status_code == 400

    # Analytics Consistency: update ticket price -> total_ticket_cost increases by exact amount
    before_cost = client.get("/api/v1/analytics/overview", headers=admin).json()["kpis"]["total_ticket_cost"]
    ticket_id = leave["flight_tickets"][0]["id"]
    upd_ticket = client.put(
        f"/api/v1/tickets/{ticket_id}",
        headers=admin,
        json={"ticket_price": 3500000, "booking_code": "TST999", "ticket_status": "ISSUED"},
    )
    assert upd_ticket.status_code == 200
    after_cost = client.get("/api/v1/analytics/overview", headers=admin).json()["kpis"]["total_ticket_cost"]
    assert round(after_cost - before_cost, 2) == 3500000.0

    # Return confirmation ARRIVED_AT_SITE -> updates leave status to RETURNED
    rc = client.post(
        f"/api/v1/leaves/{leave_id}/return-confirm",
        headers=admin,
        json={"confirmation_status": "ARRIVED_AT_SITE", "remarks": "Checked in at site gate"},
    )
    assert rc.status_code == 200
    final_leave = client.get(f"/api/v1/leaves/{leave_id}", headers=admin).json()
    assert final_leave["status"] == "RETURNED"

    # Server-Side Pagination Consistency
    p1 = client.get("/api/v1/leaves", headers=admin, params={"page": 1, "page_size": 2}).json()
    assert len(p1["items"]) <= 2
    assert p1["total_pages"] == max(1, math.ceil(p1["total"] / 2))


# ==================== 6. UNLIMITED TEXT, POH MAP & EXTEND CUTI ====================

def test_unlimited_text_poh_map_and_leave_extension_consistency(client: TestClient):
    emp = _auth_header(_login(client, "karyawan@mining.co.id"))
    admin = _auth_header(_login(client, "admin@mining.co.id"))

    # 1. Verify POH Map returns CRITICAL, SOON, SAFE levels with real GPS coordinates
    map_res = client.get("/api/v1/analytics/active-leaves-map", headers=admin)
    assert map_res.status_code == 200
    map_data = map_res.json()
    assert map_data["total_active"] >= 3
    assert map_data["summary"]["CRITICAL"] >= 1
    assert map_data["summary"]["SOON"] >= 1
    assert map_data["summary"]["SAFE"] >= 1
    assert all(item["latitude"] is not None and item["longitude"] is not None for item in map_data["items"])

    # 2. Unlimited TEXT on job pending (1500+ chars) & reason (1500+ chars)
    users = client.get("/api/v1/users", headers=admin).json()["items"]
    fajar = next(u for u in users if u["email"] == "fajar@mining.co.id")
    lt_id = client.get("/api/v1/masters/leave-types", headers=emp).json()["items"][0]["id"]
    locs = client.get("/api/v1/masters/locations", headers=emp).json()["items"]

    long_job = "Pekerjaan pending detail: " + ("Monitoring haul road & fleet telemetry. " * 40)
    long_reason = "Keterangan lengkap cuti roster: " + ("Koordinasi keluarga & jadwal shift. " * 40)
    assert len(long_job) > 1000
    assert len(long_reason) > 1000

    s_date = date.today() + timedelta(days=120)
    e_date = s_date + timedelta(days=13)
    r_date = s_date + timedelta(days=14)
    lv_res = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "leave_type_id": lt_id,
            "poh_location_id": locs[0]["id"],
            "start_date": str(s_date),
            "end_date": str(e_date),
            "return_to_site_date": str(r_date),
            "total_days": 14,
            "reason": long_reason,
            "handover_items": [{"task_title": long_job, "handover_to_user_id": fajar["id"]}],
        },
    )
    assert lv_res.status_code == 201, lv_res.text
    lv = lv_res.json()
    assert lv["handover_items"][0]["task_title"] == long_job
    assert lv["reason"] == long_reason

    # Approve the 1-step route (admin) so it becomes APPROVED and eligible for extension
    app_res = client.post(f"/api/v1/leaves/{lv['id']}/approve", headers=admin, json={"note": "Approved"})
    assert app_res.status_code == 200 and app_res.json()["status"] == "APPROVED"

    # 3. Extend Cuti validation (new_end_date <= current end_date -> 400)
    bad_ext = client.post(
        f"/api/v1/leaves/{lv['id']}/extensions",
        headers=emp,
        json={
            "new_end_date": str(e_date),
            "new_return_date": str(r_date + timedelta(days=1)),
            "extra_days": 1,
            "reason": "Invalid date",
        },
    )
    assert bad_ext.status_code == 400

    # Valid Extend Cuti request
    new_end = e_date + timedelta(days=3)
    new_ret = new_end + timedelta(days=1)
    ext_res = client.post(
        f"/api/v1/leaves/{lv['id']}/extensions",
        headers=emp,
        json={
            "new_end_date": str(new_end),
            "new_return_date": str(new_ret),
            "extra_days": 3,
            "reason": "Perpanjangan cuti karena kendala jadwal penerbangan dan keperluan mendesak keluarga.",
        },
    )
    assert ext_res.status_code == 201, ext_res.text
    ext_id = ext_res.json()["extensions"][0]["id"]

    # Duplicate pending extension -> 409 Conflict
    dup_ext = client.post(
        f"/api/v1/leaves/{lv['id']}/extensions",
        headers=emp,
        json={
            "new_end_date": str(new_end + timedelta(days=1)),
            "new_return_date": str(new_ret + timedelta(days=1)),
            "extra_days": 4,
            "reason": "Duplicate pending",
        },
    )
    assert dup_ext.status_code == 409

    # Approve extension -> atomically updates end_date, return_to_site_date, total_days, and return_confirmation
    dec = client.post(
        f"/api/v1/leaves/extensions/{ext_id}/decide",
        headers=admin,
        json={"decision": "APPROVED", "review_note": "Approved +3 days"},
    )
    assert dec.status_code == 200
    updated_lv = dec.json()
    assert updated_lv["end_date"] == str(new_end)
    assert updated_lv["return_to_site_date"] == str(new_ret)
    assert updated_lv["total_days"] == 17
    assert updated_lv["return_confirmation"]["expected_return_date"] == str(new_ret)

    # Double-deciding already approved extension -> 400
    double_dec = client.post(
        f"/api/v1/leaves/extensions/{ext_id}/decide",
        headers=admin,
        json={"decision": "REJECTED"},
    )
    assert double_dec.status_code == 400

    # 4. Calendar events endpoint returns departures & returns grouped by date
    cal = client.get(
        "/api/v1/analytics/calendar-events",
        headers=admin,
        params={"year": date.today().year, "month": date.today().month},
    )
    assert cal.status_code == 200
    assert "days" in cal.json() and len(cal.json()["days"]) >= 1

    # 5. Submit on behalf: Employee CANNOT submit for another employee (403)
    s_ob = date.today() + timedelta(days=180)
    forbidden_ob = client.post(
        "/api/v1/leaves",
        headers=emp,
        json={
            "employee_id": fajar["id"],
            "leave_type_id": lt_id,
            "start_date": str(s_ob),
            "end_date": str(s_ob + timedelta(days=5)),
            "return_to_site_date": str(s_ob + timedelta(days=6)),
            "total_days": 6,
        },
    )
    assert forbidden_ob.status_code == 403

    # Admin CAN submit on behalf of Fajar -> leave belongs to Fajar
    admin_ob = client.post(
        "/api/v1/leaves",
        headers=admin,
        json={
            "employee_id": fajar["id"],
            "leave_type_id": lt_id,
            "start_date": str(s_ob),
            "end_date": str(s_ob + timedelta(days=5)),
            "return_to_site_date": str(s_ob + timedelta(days=6)),
            "total_days": 6,
            "reason": "Submitted by HRD on behalf of employee",
        },
    )
    assert admin_ob.status_code == 201, admin_ob.text
    assert admin_ob.json()["user_id"] == fajar["id"]


# ==================== 7. LEAVE REPORTS SUMMARY, CLASSIFICATIONS & CSV EXPORT ====================

def test_leave_reports_summary_transactions_scoping_and_csv(client: TestClient):
    admin = _auth_header(_login(client, "admin@mining.co.id"))
    emp = _auth_header(_login(client, "karyawan@mining.co.id"))
    me_emp = client.get("/api/v1/auth/me", headers=emp).json()

    # 1. Admin summary returns totals + all 5 classifications consistent with transactions
    sum_res = client.get("/api/v1/reports/summary", headers=admin)
    assert sum_res.status_code == 200, sum_res.text
    summary = sum_res.json()
    assert summary["totals"]["total_requests"] >= 4
    assert summary["totals"]["total_days"] > 0
    for key in ("by_month", "by_department", "by_site", "by_leave_type", "by_status"):
        groups = summary["classifications"][key]
        assert len(groups) >= 1
        assert sum(g["requests"] for g in groups) == summary["totals"]["total_requests"]
        assert sum(g["total_days"] for g in groups) == summary["totals"]["total_days"]

    # 2. Month & Department filtering consistency
    first_month = summary["available_months"][0]
    m_sum = client.get("/api/v1/reports/summary", headers=admin, params={"month": first_month})
    assert m_sum.status_code == 200
    m_tx = client.get("/api/v1/reports/transactions", headers=admin, params={"month": first_month, "page_size": 50})
    assert m_tx.status_code == 200
    assert m_tx.json()["total"] == m_sum.json()["totals"]["total_requests"]
    assert all(item["month"] == first_month for item in m_tx.json()["items"])

    # Invalid month format -> 400
    bad_m = client.get("/api/v1/reports/summary", headers=admin, params={"month": "2026-99"})
    assert bad_m.status_code == 400

    # 3. Employee scope isolation: employee only sees their own leave transactions
    emp_tx = client.get("/api/v1/reports/transactions", headers=emp, params={"page_size": 50})
    assert emp_tx.status_code == 200
    assert emp_tx.json()["total"] >= 1
    assert all(item["employee_id"] == me_emp["id"] for item in emp_tx.json()["items"])
    assert emp_tx.json()["total"] < summary["totals"]["total_requests"]

    # 4. CSV export returns valid UTF-8 CSV with header & rows
    csv_res = client.get("/api/v1/reports/export", headers=admin, params={"month": first_month})
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "Request #,Month,Employee Code" in csv_res.text



# ==================== 8. ADMIN EDIT USER & CHANGE PASSWORD ====================

def test_admin_edit_user_and_change_password(client: TestClient):
    admin = _auth_header(_login(client, "admin@mining.co.id"))
    emp_tok = _login(client, "karyawan@mining.co.id")
    emp = _auth_header(emp_tok)
    emp_me = client.get("/api/v1/auth/me", headers=emp).json()

    # Non-admin cannot edit user or change password
    forbidden = client.put(
        f"/api/v1/users/{emp_me['id']}",
        headers=emp,
        json={"full_name": "Unauthorized Edit", "password": "newpassword123"},
    )
    assert forbidden.status_code == 403

    # Admin updates profile and changes password
    upd = client.put(
        f"/api/v1/users/{emp_me['id']}",
        headers=admin,
        json={
            "full_name": "Budi Santoso Updated",
            "phone": "+6281200011122",
            "password": "newpassword456",
        },
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["full_name"] == "Budi Santoso Updated"
    assert upd.json()["phone"] == "+6281200011122"

    # Old refresh token revoked after password change
    old_ref = client.post("/api/v1/auth/refresh", json={"refresh_token": emp_tok["refresh_token"]})
    assert old_ref.status_code == 401

    # Old password fails, new password succeeds
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "karyawan@mining.co.id", "password": "password123"},
        ).status_code
        == 401
    )
    new_tok = _login(client, "karyawan@mining.co.id", "newpassword456")
    assert new_tok["access_token"]

    # Restore original profile & password cleanly
    restore = client.put(
        f"/api/v1/users/{emp_me['id']}",
        headers=admin,
        json={"full_name": emp_me["full_name"], "password": "password123"},
    )
    assert restore.status_code == 200
