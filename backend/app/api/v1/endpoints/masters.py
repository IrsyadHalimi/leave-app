from typing import Any
import uuid

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import PaginationParams, get_current_user, get_pagination, require_permission
from app.db.session import get_db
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
from app.models.rbac import User
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.master import ReminderRuleIn, ReminderRuleOut
from app.services.pagination import paginate_select

router = APIRouter(prefix="/masters", tags=["Dynamic Master Data"])

MASTER_REGISTRY: dict[str, tuple[Any, list[str]]] = {
    "sites": (Site, ["code", "name", "region", "nearest_location_id", "is_active"]),
    "departments": (Department, ["code", "name", "is_active"]),
    "job-levels": (JobLevel, ["code", "name", "rank_order", "is_active"]),
    "roster-patterns": (RosterPattern, ["code", "name", "work_days", "off_days", "travel_days", "is_active"]),
    "leave-types": (LeaveType, ["code", "name", "requires_ticket", "requires_handover", "is_active"]),
    "locations": (TravelLocation, ["code", "name", "city", "latitude", "longitude", "is_active"]),
    "airlines": (Airline, ["code", "name", "is_active"]),
}


def _to_dict(obj: Any, fields: list[str]) -> dict[str, Any]:
    data = {"id": str(obj.id)}
    for f in fields:
        val = getattr(obj, f)
        data[f] = str(val) if isinstance(val, uuid.UUID) else val
    return data


@router.get("/reminder-rules", response_model=PaginatedResponse[ReminderRuleOut])
def list_reminder_rules(
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(ReminderRule).order_by(ReminderRule.days_before.desc())
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [ReminderRuleOut.model_validate(r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/reminder-rules", response_model=ReminderRuleOut, status_code=201)
def create_reminder_rule(
    payload: ReminderRuleIn,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    rule = ReminderRule(**payload.model_dump())
    db.add(rule)
    db.commit()
    db.refresh(rule)
    return ReminderRuleOut.model_validate(rule)


@router.delete("/reminder-rules/{rule_id}", response_model=MessageResponse)
def delete_reminder_rule(
    rule_id: uuid.UUID,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    rule = db.get(ReminderRule, rule_id)
    if not rule:
        raise HTTPException(status_code=404, detail="Reminder rule not found")
    db.delete(rule)
    db.commit()
    return MessageResponse(message="Reminder rule deleted")


@router.get("/{resource}")
def list_master_items(
    resource: str,
    search: str | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if resource not in MASTER_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Unknown master resource: {resource}")
    model, fields = MASTER_REGISTRY[resource]
    stmt = select(model).order_by(model.name.asc())
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(model.name.ilike(like), model.code.ilike(like)))
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_to_dict(r, fields) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/{resource}", status_code=201)
def create_master_item(
    resource: str,
    payload: dict[str, Any] = Body(...),
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    if resource not in MASTER_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Unknown master resource: {resource}")
    model, fields = MASTER_REGISTRY[resource]
    filtered = {k: v for k, v in payload.items() if k in fields}
    if "code" not in filtered or "name" not in filtered:
        raise HTTPException(status_code=400, detail="Fields 'code' and 'name' are required")
    obj = model(**filtered)
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return _to_dict(obj, fields)


@router.put("/{resource}/{item_id}")
def update_master_item(
    resource: str,
    item_id: uuid.UUID,
    payload: dict[str, Any] = Body(...),
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    if resource not in MASTER_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Unknown master resource: {resource}")
    model, fields = MASTER_REGISTRY[resource]
    obj = db.get(model, item_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Item not found")
    for k, v in payload.items():
        if k in fields:
            setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return _to_dict(obj, fields)


@router.delete("/{resource}/{item_id}", response_model=MessageResponse)
def delete_master_item(
    resource: str,
    item_id: uuid.UUID,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    if resource not in MASTER_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Unknown master resource: {resource}")
    model, _ = MASTER_REGISTRY[resource]
    obj = db.get(model, item_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Item not found")
    db.delete(obj)
    db.commit()
    return MessageResponse(message="Deleted successfully")
