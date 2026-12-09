from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from app.api.deps import (
    PaginationParams,
    get_current_user,
    get_pagination,
    require_permission,
)
from app.api.v1.endpoints.auth import serialize_user
from app.core.security import hash_password
from app.db.session import get_db
from app.models.rbac import Permission, RefreshToken, Role, RolePermission, User, UserRole
from app.schemas.auth import UserCreate, UserOut, UserUpdate
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.rbac import (
    PermissionOut,
    RoleCreate,
    RoleOut,
    RolePermissionAssign,
    RoleUpdate,
    UserRolesReplace,
)
from app.services.pagination import paginate_select

router = APIRouter(tags=["RBAC & Users"])


def _serialize_role(db: Session, role: Role) -> RoleOut:
    perms = list(
        db.scalars(
            select(Permission)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id == role.id)
        ).all()
    )
    return RoleOut(
        id=role.id,
        code=role.code,
        name=role.name,
        description=role.description,
        is_system=role.is_system,
        is_active=role.is_active,
        permission_ids=[p.id for p in perms],
        permission_codes=[p.code for p in perms],
    )


@router.get("/permissions", response_model=list[PermissionOut])
def list_permissions(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return list(db.scalars(select(Permission).order_by(Permission.module, Permission.action)).all())


@router.get("/roles", response_model=PaginatedResponse[RoleOut])
def list_roles(
    search: str | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Role).order_by(Role.name.asc())
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Role.name.ilike(like), Role.code.ilike(like)))
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_role(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/roles", response_model=RoleOut, status_code=201)
def create_role(
    payload: RoleCreate,
    _: User = Depends(require_permission("rbac:manage")),
    db: Session = Depends(get_db),
):
    if db.scalar(select(Role).where(Role.code == payload.code.lower())):
        raise HTTPException(status_code=400, detail="Role code already exists")
    role = Role(
        code=payload.code.lower(),
        name=payload.name,
        description=payload.description,
    )
    db.add(role)
    db.flush()
    for pid in payload.permission_ids:
        db.add(RolePermission(role_id=role.id, permission_id=pid))
    db.commit()
    db.refresh(role)
    return _serialize_role(db, role)


@router.put("/roles/{role_id}", response_model=RoleOut)
def update_role(
    role_id: uuid.UUID,
    payload: RoleUpdate,
    _: User = Depends(require_permission("rbac:manage")),
    db: Session = Depends(get_db),
):
    role = db.get(Role, role_id)
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(role, k, v)
    db.commit()
    db.refresh(role)
    return _serialize_role(db, role)


@router.put("/roles/{role_id}/permissions", response_model=RoleOut)
def assign_role_permissions(
    role_id: uuid.UUID,
    payload: RolePermissionAssign,
    _: User = Depends(require_permission("rbac:manage")),
    db: Session = Depends(get_db),
):
    role = db.get(Role, role_id)
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
    for pid in set(payload.permission_ids):
        db.add(RolePermission(role_id=role.id, permission_id=pid))
    db.commit()
    return _serialize_role(db, role)


@router.get("/users", response_model=PaginatedResponse[UserOut])
def list_users(
    search: str | None = Query(default=None),
    site_id: uuid.UUID | None = Query(default=None),
    department_id: uuid.UUID | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(User).order_by(User.full_name.asc())
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                User.full_name.ilike(like),
                User.email.ilike(like),
                User.employee_code.ilike(like),
            )
        )
    if site_id:
        stmt = stmt.where(User.site_id == site_id)
    if department_id:
        stmt = stmt.where(User.department_id == department_id)
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [serialize_user(db, u) for u in rows], total, pagination.page, pagination.page_size
    )


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    _: User = Depends(require_permission("rbac:manage")),
    db: Session = Depends(get_db),
):
    if db.scalar(select(User).where(User.email == payload.email.lower())):
        raise HTTPException(status_code=400, detail="Email already registered")
    if db.scalar(select(User).where(User.employee_code == payload.employee_code)):
        raise HTTPException(status_code=400, detail="Employee code already exists")

    user = User(
        employee_code=payload.employee_code,
        full_name=payload.full_name,
        email=payload.email.lower(),
        phone=payload.phone,
        password_hash=hash_password(payload.password),
        site_id=payload.site_id,
        department_id=payload.department_id,
        job_level_id=payload.job_level_id,
        roster_pattern_id=payload.roster_pattern_id,
        homebase_location_id=payload.homebase_location_id,
    )
    db.add(user)
    db.flush()
    for rid in set(payload.role_ids):
        db.add(UserRole(user_id=user.id, role_id=rid))
    db.commit()
    db.refresh(user)
    return serialize_user(db, user)


@router.put("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: uuid.UUID,
    payload: UserUpdate,
    _: User = Depends(require_permission("rbac:manage")),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    updates = payload.model_dump(exclude_unset=True)

    if "email" in updates and updates["email"] is not None:
        normalized_email = updates["email"].strip().lower()
        existing = db.scalar(select(User).where(User.email == normalized_email, User.id != user.id))
        if existing:
            raise HTTPException(status_code=400, detail="Email already registered")
        updates["email"] = normalized_email

    if "employee_code" in updates and updates["employee_code"] is not None:
        normalized_code = updates["employee_code"].strip()
        existing = db.scalar(
            select(User).where(User.employee_code == normalized_code, User.id != user.id)
        )
        if existing:
            raise HTTPException(status_code=400, detail="Employee code already exists")
        updates["employee_code"] = normalized_code

    if "full_name" in updates and updates["full_name"] is not None:
        updates["full_name"] = updates["full_name"].strip()

    revoke_sessions = False
    if "password" in updates:
        pwd = updates.pop("password")
        if pwd:
            user.password_hash = hash_password(pwd)
            revoke_sessions = True

    if updates.get("is_active") is False:
        revoke_sessions = True

    for k, v in updates.items():
        setattr(user, k, v)

    if revoke_sessions:
        db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=datetime.now(timezone.utc))
        )

    db.commit()
    db.refresh(user)
    return serialize_user(db, user)


@router.put("/users/{user_id}/roles", response_model=UserOut)
def replace_user_roles(
    user_id: uuid.UUID,
    payload: UserRolesReplace,
    _: User = Depends(require_permission("rbac:manage")),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    db.query(UserRole).filter(UserRole.user_id == user.id).delete()
    for item in payload.roles:
        db.add(
            UserRole(
                user_id=user.id,
                role_id=item.role_id,
                scope_site_id=item.scope_site_id,
                scope_department_id=item.scope_department_id,
            )
        )
    db.commit()
    return serialize_user(db, user)
