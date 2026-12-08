"""Administration: users, catalog, zones, couriers, settings, audit."""
from __future__ import annotations

import re
import secrets

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api import deps
from app.core.errors import ConflictError, NotFoundError
from app.core.security import hash_password
from app.core.settings import settings
from app.db import utcnow
from app.ml import registry
from app.models import AuditLog, Courier, Order, Product, User, Zone
from app.schemas import (
    AdminUserCreate,
    AdminUserUpdate,
    CourierUpsert,
    MerchantDecision,
    ProductUpsert,
    SettingUpdate,
    ZoneUpsert,
)
from app.services import audit, catalog, notifications, payments, settings_store

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:40]


@router.get("/users")
def list_users(
    search: str | None = Query(default=None),
    role: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    query = db.query(User)
    if search:
        needle = f"%{search.strip()}%"
        query = query.filter(or_(User.name.ilike(needle), User.email.ilike(needle), User.phone.ilike(needle)))
    if role and role != "ALL":
        query = query.filter(User.role == role)
    total = query.with_entities(func.count(User.id)).scalar() or 0
    rows = query.order_by(User.created_at.desc()).offset(offset).limit(limit).all()
    return {
        "users": [
            {
                "id": row.id,
                "email": row.email,
                "name": row.name,
                "phone": row.phone,
                "role": row.role,
                "is_active": row.is_active,
                "created_at": row.created_at.isoformat() + "Z",
                "last_login_at": row.last_login_at.isoformat() + "Z" if row.last_login_at else None,
            }
            for row in rows
        ],
        "total": total,
    }


@router.post("/users", status_code=201)
def create_user(
    payload: AdminUserCreate,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    email = payload.email.lower().strip()
    if db.query(User).filter(User.email == email).first():
        raise ConflictError("A user with that email already exists.")
    user = User(
        email=email,
        name=payload.name.strip(),
        phone=payload.phone,
        role=payload.role,
        password_hash=hash_password(payload.password),
        must_change_password=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    audit.record(
        db,
        action="admin.user_created",
        actor=viewer,
        entity_type="user",
        entity_id=user.id,
        request=request,
        detail={"role": user.role},
    )
    return {"id": user.id, "message": "User created. Share the temporary password securely."}


@router.patch("/users/{user_id}")
def update_user(
    user_id: int,
    payload: AdminUserUpdate,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("User not found.")
    if user.id == viewer.id and payload.is_active is False:
        raise ConflictError("You cannot disable your own account.")
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.phone is not None:
        user.phone = payload.phone.strip()
    if payload.role is not None:
        if user.id == viewer.id and payload.role != viewer.role:
            raise ConflictError("You cannot change your own role.")
        user.role = payload.role
    if payload.is_active is not None:
        user.is_active = payload.is_active
    db.commit()
    audit.record(
        db,
        action="admin.user_updated",
        actor=viewer,
        entity_type="user",
        entity_id=user.id,
        request=request,
        detail=payload.model_dump(exclude_none=True),
    )
    return {"message": "User updated."}


@router.post("/users/{user_id}/reset-password")
def reset_password(
    user_id: int,
    payload: dict,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("User not found.")
    password = str(payload.get("password") or "").strip() or f"Zpy-{secrets.token_urlsafe(9)}"
    if len(password) < 10:
        raise ConflictError("Use a temporary password of at least 10 characters.")
    user.password_hash = hash_password(password)
    user.must_change_password = True
    from app.models import RefreshToken

    db.query(RefreshToken).filter(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None)).update(
        {"revoked_at": utcnow()}
    )
    db.commit()
    audit.record(db, action="admin.password_reset", actor=viewer, entity_type="user", entity_id=user.id, request=request)
    return {"temporary_password": password, "message": "Share this password securely; the user must change it."}


@router.get("/audit")
def audit_events(
    action: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    query = db.query(AuditLog)
    if action:
        query = query.filter(AuditLog.action.ilike(f"%{action}%"))
    rows = query.order_by(AuditLog.created_at.desc()).limit(limit).all()
    return {
        "events": [
            {
                "id": row.id,
                "action": row.action,
                "actor_id": row.actor_id,
                "actor_role": row.actor_role,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "ip_address": row.ip_address,
                "detail": row.detail,
                "created_at": row.created_at.isoformat() + "Z",
            }
            for row in rows
        ]
    }


# ------------------------------------------------------------------- catalog
@router.get("/products")
def admin_products(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    rows = db.query(Product).order_by(Product.category, Product.name).all()
    return {
        "products": [
            {**catalog.product_dict(row), "is_active": row.is_active} for row in rows
        ]
    }


@router.post("/products", status_code=201)
def create_product(
    payload: ProductUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    product_id = payload.id or _slug(payload.name)
    if db.get(Product, product_id):
        raise ConflictError("A product with that identifier already exists.")
    row = Product(
        id=product_id,
        name=payload.name,
        category=payload.category,
        price=payload.price,
        prep_time=payload.prep_time,
        weight_g=payload.weight_g,
        emoji=payload.emoji,
        description=payload.description,
        stock=payload.stock,
        is_active=payload.is_active,
    )
    db.add(row)
    db.commit()
    audit.record(db, action="catalog.product_created", actor=viewer, entity_type="product", entity_id=row.id, request=request)
    return catalog.product_dict(row)


@router.patch("/products/{product_id}")
def update_product(
    product_id: str,
    payload: ProductUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    row = db.get(Product, product_id)
    if row is None:
        raise NotFoundError("Product not found.")
    row.name = payload.name
    row.category = payload.category
    row.price = payload.price
    row.prep_time = payload.prep_time
    row.weight_g = payload.weight_g
    row.emoji = payload.emoji
    row.description = payload.description
    row.stock = payload.stock
    row.is_active = payload.is_active
    db.commit()
    audit.record(db, action="catalog.product_updated", actor=viewer, entity_type="product", entity_id=row.id, request=request)
    return catalog.product_dict(row)


@router.delete("/products/{product_id}", status_code=204)
def retire_product(
    product_id: str,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    from fastapi import Response

    row = db.get(Product, product_id)
    if row is None:
        raise NotFoundError("Product not found.")
    row.is_active = False
    db.commit()
    audit.record(db, action="catalog.product_retired", actor=viewer, entity_type="product", entity_id=row.id, request=request)
    return Response(status_code=204)


# --------------------------------------------------------------------- zones
@router.get("/zones")
def admin_zones(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    rows = db.query(Zone).order_by(Zone.name).all()
    return {"zones": [{**catalog.zone_dict(row), "is_active": row.is_active} for row in rows]}


@router.post("/zones", status_code=201)
def create_zone(
    payload: ZoneUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    zone_id = payload.id or _slug(payload.name)
    if db.get(Zone, zone_id):
        raise ConflictError("A zone with that identifier already exists.")
    row = Zone(
        id=zone_id,
        name=payload.name,
        city_type=payload.city_type,
        lat=payload.lat,
        lon=payload.lon,
        hub=payload.hub,
        hub_lat=payload.hub_lat,
        hub_lon=payload.hub_lon,
        sla_minutes=payload.sla_minutes,
        delivery_fee=payload.delivery_fee,
        is_active=payload.is_active,
    )
    db.add(row)
    db.commit()
    audit.record(db, action="zones.created", actor=viewer, entity_type="zone", entity_id=row.id, request=request)
    return catalog.zone_dict(row)


@router.patch("/zones/{zone_id}")
def update_zone(
    zone_id: str,
    payload: ZoneUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    row = db.get(Zone, zone_id)
    if row is None:
        raise NotFoundError("Zone not found.")
    row.name = payload.name
    row.city_type = payload.city_type
    row.lat = payload.lat
    row.lon = payload.lon
    row.hub = payload.hub
    row.hub_lat = payload.hub_lat
    row.hub_lon = payload.hub_lon
    row.sla_minutes = payload.sla_minutes
    row.delivery_fee = payload.delivery_fee
    row.is_active = payload.is_active
    db.commit()
    audit.record(db, action="zones.updated", actor=viewer, entity_type="zone", entity_id=row.id, request=request)
    return catalog.zone_dict(row)


# ------------------------------------------------------------------ couriers
@router.get("/couriers")
def admin_couriers(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    rows = db.query(Courier).order_by(Courier.name).all()
    return {
        "couriers": [
            {**catalog.courier_dict(row), "user_id": row.user_id, "is_active": row.is_active} for row in rows
        ]
    }


@router.post("/couriers", status_code=201)
def create_courier(
    payload: CourierUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    courier_id = payload.id or f"CR-{secrets.randbelow(900) + 100}"
    if db.get(Courier, courier_id):
        raise ConflictError("A courier with that identifier already exists.")
    row = Courier(
        id=courier_id,
        name=payload.name,
        phone=payload.phone,
        vehicle_type=payload.vehicle_type,
        vehicle_condition=payload.vehicle_condition,
        status=payload.status,
        is_active=payload.is_active,
    )
    db.add(row)
    db.commit()
    audit.record(db, action="courier.created", actor=viewer, entity_type="courier", entity_id=row.id, request=request)
    return catalog.courier_dict(row)


@router.patch("/couriers/{courier_id}")
def update_courier(
    courier_id: str,
    payload: CourierUpsert,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    row = db.get(Courier, courier_id)
    if row is None:
        raise NotFoundError("Courier not found.")
    row.name = payload.name
    row.phone = payload.phone
    row.vehicle_type = payload.vehicle_type
    row.vehicle_condition = payload.vehicle_condition
    row.status = payload.status
    row.is_active = payload.is_active
    db.commit()
    audit.record(db, action="courier.updated", actor=viewer, entity_type="courier", entity_id=row.id, request=request)
    return catalog.courier_dict(row)


@router.post("/couriers/{courier_id}/link-user")
def link_courier(
    courier_id: str,
    payload: dict,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    row = db.get(Courier, courier_id)
    if row is None:
        raise NotFoundError("Courier not found.")
    user_id = payload.get("user_id")
    if user_id is None:
        row.user_id = None
        db.commit()
        return {"message": "Courier unlinked."}
    user = db.get(User, int(user_id))
    if user is None:
        raise NotFoundError("User not found.")
    row.user_id = user.id
    if user.role == "CUSTOMER":
        user.role = "COURIER"
    db.commit()
    audit.record(db, action="courier.linked", actor=viewer, entity_type="courier", entity_id=row.id, request=request)
    return {"message": f"{user.name} can now use the courier app."}


# ------------------------------------------------------------------ settings
@router.get("/settings")
def get_settings(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    return {"settings": settings_store.all_settings(db)}


@router.patch("/settings/{key}")
def update_setting(
    key: str,
    payload: SettingUpdate,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.ops_user),
):
    if key not in settings_store.DEFAULTS:
        raise NotFoundError("Unknown setting.")
    settings_store.set_value(db, key, payload.value, updated_by=viewer.id)
    audit.record(
        db,
        action="settings.updated",
        actor=viewer,
        entity_type="setting",
        entity_id=key,
        request=request,
        detail={"value": payload.value},
    )
    return {"message": "Setting saved.", "key": key, "value": payload.value}


@router.get("/system")
def system_info(
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    payment_status = payments.status()
    return {
        "environment": settings.env,
        "version": settings.app_version,
        "counts": {
            "users": db.query(func.count(User.id)).scalar() or 0,
            "orders": db.query(func.count(Order.id)).scalar() or 0,
            "products": db.query(func.count(Product.id)).scalar() or 0,
            "couriers": db.query(func.count(Courier.id)).scalar() or 0,
        },
        "model": {
            "active": registry.active_version(),
            "versions": len(registry.list_versions()),
        },
        "integrations": {
            **payment_status,
            **notifications.integration_status(db),
            "maps": {"configured": settings.maps_configured},
        },
        "security": {
            "secret_configured": bool(settings.secret_key),
            "cookie_secure": settings.cookie_secure,
            "demo_data_enabled": settings.demo_data and not settings.is_production,
        },
    }


# ---------------------------------------------------------------- marketplace
@router.get("/merchants")
def list_merchants(
    status: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.staff_user),
):
    from app.models import Product as ProductModel
    from app.models import Store

    query = db.query(Store)
    if status and status != "ALL":
        query = query.filter(Store.status == status)
    if q:
        needle = f"%{q.strip()}%"
        query = query.filter(or_(Store.name.ilike(needle), Store.owner_id.in_(
            db.query(User.id).filter(User.email.ilike(needle))
        )))
    rows = query.order_by(Store.created_at.desc()).all()
    owners = {user.id: user for user in db.query(User).all()}
    counts = dict(
        db.query(ProductModel.store_id, func.count(ProductModel.id)).group_by(ProductModel.store_id).all()
    )
    return {
        "stores": [
            {
                "id": row.id,
                "name": row.name,
                "category": row.category,
                "city": row.city,
                "status": row.status,
                "owner": {
                    "id": row.owner_id,
                    "name": owners[row.owner_id].name if row.owner_id in owners else "",
                    "email": owners[row.owner_id].email if row.owner_id in owners else "",
                    "phone": owners[row.owner_id].phone if row.owner_id in owners else "",
                },
                "products": int(counts.get(row.id, 0)),
                "rating": row.rating,
                "created_at": row.created_at.isoformat() + "Z",
                "approved_at": row.approved_at.isoformat() + "Z" if row.approved_at else None,
                "rejection_reason": row.rejection_reason,
            }
            for row in rows
        ],
        "total": len(rows),
    }


@router.post("/merchants/{store_id}/decision")
def decide_merchant(
    store_id: str,
    payload: MerchantDecision,
    request: Request,
    db: Session = Depends(deps.get_db),
    viewer: User = Depends(deps.admin_user),
):
    from app.models import Store

    store = db.get(Store, store_id)
    if store is None:
        raise NotFoundError("Store not found.")
    store.status = payload.status
    store.rejection_reason = payload.reason[:240]
    if payload.status == "APPROVED":
        store.approved_at = utcnow()
        store.is_accepting_orders = True
        store.temporarily_closed = False
    else:
        store.is_accepting_orders = False
    db.commit()
    audit.record(
        db,
        action=f"merchant.{payload.status.lower()}",
        actor=viewer,
        request=request,
        entity_type="store",
        entity_id=store.id,
        detail={"status": payload.status, "reason": payload.reason},
    )
    return {"message": f"{store.name} is now {payload.status.replace('_', ' ').lower()}.", "status": store.status}
