"""SQLite persistence layer for Zippy Delivery."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String, Text, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

from app.config import DATABASE_URL

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
    future=True,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Base(DeclarativeBase):
    pass


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    status: Mapped[str] = mapped_column(String(24), default="PRE_DELIVERY", index=True)

    customer_name: Mapped[str] = mapped_column(String(120))
    customer_phone: Mapped[str] = mapped_column(String(40), default="")
    address: Mapped[str] = mapped_column(String(240), default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    zone_id: Mapped[str] = mapped_column(String(40), index=True)
    zone_name: Mapped[str] = mapped_column(String(80))
    city_type: Mapped[str] = mapped_column(String(20), default="Urban")
    pickup_label: Mapped[str] = mapped_column(String(120), default="")
    pickup_lat: Mapped[float] = mapped_column(Float)
    pickup_lon: Mapped[float] = mapped_column(Float)
    dropoff_lat: Mapped[float] = mapped_column(Float)
    dropoff_lon: Mapped[float] = mapped_column(Float)

    items: Mapped[list] = mapped_column(JSON, default=list)
    item_count: Mapped[int] = mapped_column(Integer, default=1)
    subtotal: Mapped[float] = mapped_column(Float, default=0)
    weight_g: Mapped[int] = mapped_column(Integer, default=0)
    order_type: Mapped[str] = mapped_column(String(40), default="Meals & Food")
    prep_time_min: Mapped[float] = mapped_column(Float, default=0)

    traffic_density: Mapped[str] = mapped_column(String(20), default="Low")
    weather: Mapped[str] = mapped_column(String(20), default="Sunny")
    vehicle_type: Mapped[str] = mapped_column(String(20), default="Motorcycle")
    festival: Mapped[int] = mapped_column(Integer, default=0)
    multiple_deliveries: Mapped[int] = mapped_column(Integer, default=0)

    courier_id: Mapped[str] = mapped_column(String(20), default="")
    courier_name: Mapped[str] = mapped_column(String(120), default="")
    courier_age: Mapped[int] = mapped_column(Integer, default=28)
    courier_rating: Mapped[float] = mapped_column(Float, default=4.6)
    vehicle_condition: Mapped[int] = mapped_column(Integer, default=8)

    eta_minutes: Mapped[float] = mapped_column(Float, default=0)
    distance_km: Mapped[float] = mapped_column(Float, default=0)
    confidence_low: Mapped[float] = mapped_column(Float, default=0)
    confidence_high: Mapped[float] = mapped_column(Float, default=0)
    sla_minutes: Mapped[int] = mapped_column(Integer, default=40)
    delay_risk: Mapped[bool] = mapped_column(default=False)
    risk_level: Mapped[str] = mapped_column(String(12), default="low")
    risk_probability: Mapped[float] = mapped_column(Float, default=0)
    risk_summary: Mapped[str] = mapped_column(String(240), default="")
    factors: Mapped[list] = mapped_column(JSON, default=list)
    model_name: Mapped[str] = mapped_column(String(60), default="")
    features: Mapped[dict] = mapped_column(JSON, default=dict)

    qr_token: Mapped[str] = mapped_column(String(80), default="")
    qr_payload: Mapped[str] = mapped_column(String(240), default="")

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    dispatched_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    actual_minutes: Mapped[float | None] = mapped_column(Float, nullable=True)
    sla_met: Mapped[bool | None] = mapped_column(nullable=True)

    exceptions = relationship(
        "ExceptionLog",
        back_populates="order",
        cascade="all, delete-orphan",
        order_by="ExceptionLog.created_at.desc()",
    )


class ExceptionLog(Base):
    __tablename__ = "exception_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[str] = mapped_column(String(40), ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    reason: Mapped[str] = mapped_column(String(120))
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    order = relationship("Order", back_populates="exceptions")


def init_db() -> None:
    Base.metadata.create_all(bind=engine)
