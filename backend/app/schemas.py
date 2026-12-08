"""Pydantic request/response contracts."""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.config import TRAFFIC_OPTIONS, VEHICLE_OPTIONS, WEATHER_OPTIONS
from app.core.security import password_problems

Traffic = Literal["Low", "Medium", "High", "Jam"]
Weather = Literal["Sunny", "Cloudy", "Fog", "Stormy"]
Vehicle = Literal["Motorcycle", "Scooter", "Bicycle"]
RoleLiteral = Literal["SUPER_ADMIN", "OPS_MANAGER", "DISPATCHER", "COURIER", "CUSTOMER", "MERCHANT"]


class CartItem(BaseModel):
    product_id: str = Field(min_length=1, max_length=60)
    quantity: int = Field(default=1, ge=1, le=20)


class OrderCreate(BaseModel):
    items: list[CartItem] = Field(min_length=1)
    zone_id: str = Field(min_length=1, max_length=40)
    customer_name: str = Field(default="Guest Customer", max_length=120)
    customer_phone: str = Field(default="", max_length=40)
    customer_email: str = Field(default="", max_length=200)
    address: str = Field(default="", max_length=240)
    notes: str = Field(default="", max_length=500)
    delivery_instructions: str = Field(default="", max_length=240)
    traffic_density: Traffic = "Low"
    weather: Weather = "Sunny"
    vehicle_type: Vehicle = "Motorcycle"
    festival: bool = False
    multiple_deliveries: int = Field(default=0, ge=0, le=3)
    payment_method: Literal["COD", "ONLINE"] = "COD"
    address_id: int | None = None
    store_id: str = Field(default="", max_length=60)

    @field_validator("traffic_density")
    @classmethod
    def _valid_traffic(cls, value: str) -> str:
        if value not in TRAFFIC_OPTIONS:
            raise ValueError("Unsupported traffic density")
        return value

    @field_validator("weather")
    @classmethod
    def _valid_weather(cls, value: str) -> str:
        if value not in WEATHER_OPTIONS:
            raise ValueError("Unsupported weather condition")
        return value

    @field_validator("vehicle_type")
    @classmethod
    def _valid_vehicle(cls, value: str) -> str:
        if value not in VEHICLE_OPTIONS:
            raise ValueError("Unsupported vehicle type")
        return value


class PredictRequest(BaseModel):
    zone_id: str = "indiranagar"
    traffic_density: Traffic = "Medium"
    weather: Weather = "Sunny"
    vehicle_type: Vehicle = "Motorcycle"
    festival: bool = False
    multiple_deliveries: int = Field(default=0, ge=0, le=3)
    order_type: str = Field(default="Meals & Food", max_length=40)
    prep_time_min: float = Field(default=16, ge=0, le=90)
    courier_age: int = Field(default=28, ge=18, le=60)
    courier_rating: float = Field(default=4.6, ge=1, le=5)
    vehicle_condition: int = Field(default=8, ge=1, le=10)
    pickup_lat: float | None = Field(default=None, ge=-90, le=90)
    pickup_lon: float | None = Field(default=None, ge=-180, le=180)
    dropoff_lat: float | None = Field(default=None, ge=-90, le=90)
    dropoff_lon: float | None = Field(default=None, ge=-180, le=180)


class VerifyRequest(BaseModel):
    payload: str = Field(min_length=3, max_length=400)


class ExceptionCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=120)
    note: str = Field(default="", max_length=500)


class RetrainRequest(BaseModel):
    rows: int = Field(default=5000, ge=800, le=15000)
    seed: int = Field(default=42, ge=0, le=100000)


class ActivateModelRequest(BaseModel):
    version: str = Field(min_length=1, max_length=60)


class CourierAssignRequest(BaseModel):
    courier_id: str | None = Field(default=None, max_length=24)
    note: str = Field(default="", max_length=200)


class CancelOrderRequest(BaseModel):
    reason: str = Field(default="Cancelled by customer", min_length=3, max_length=200)


class FeedbackRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=500)


class TelemetryIn(BaseModel):
    order_ref: str | None = Field(default=None, max_length=40)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    recorded_at: str | None = None
    device_id: str = Field(default="", max_length=80)
    speed_kph: float | None = Field(default=None, ge=0, le=200)
    heading: float | None = Field(default=None, ge=0, le=360)
    battery_pct: int | None = Field(default=None, ge=0, le=100)
    accuracy_m: float | None = Field(default=None, ge=0, le=5000)
    source: str = Field(default="courier_app", max_length=20)
    event_key: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=200)


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=32)

    @field_validator("password")
    @classmethod
    def _strong_password(cls, value: str) -> str:
        problems = password_problems(value)
        if problems:
            raise ValueError(" ".join(problems))
        return value


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=10, max_length=200)

    @field_validator("new_password")
    @classmethod
    def _strong_password(cls, value: str) -> str:
        problems = password_problems(value)
        if problems:
            raise ValueError(" ".join(problems))
        return value


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=10, max_length=300)
    new_password: str = Field(min_length=10, max_length=200)

    @field_validator("new_password")
    @classmethod
    def _strong_password(cls, value: str) -> str:
        problems = password_problems(value)
        if problems:
            raise ValueError(" ".join(problems))
        return value


class MerchantRegister(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=32)
    store_name: str = Field(min_length=2, max_length=120)
    category: str = Field(default="Groceries", max_length=60)
    category_slug: str = Field(default="groceries", max_length=60)
    tagline: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=2000)
    address_line: str = Field(min_length=5, max_length=240)
    city: str = Field(default="Bengaluru", max_length=80)
    state: str = Field(default="Karnataka", max_length=80)
    pincode: str = Field(default="", max_length=12)
    zone_id: str = Field(default="indiranagar", max_length=40)
    opens_at: str = Field(default="08:00", max_length=5)
    closes_at: str = Field(default="22:00", max_length=5)
    gst_number: str = Field(default="", max_length=20)
    business_info: str = Field(default="", max_length=240)
    min_order: float = Field(default=99, ge=0, le=10000)
    prep_minutes: int = Field(default=12, ge=1, le=120)

    @field_validator("password")
    @classmethod
    def _strong_password(cls, value: str) -> str:
        problems = password_problems(value)
        if problems:
            raise ValueError(" ".join(problems))
        return value


class MerchantProductUpsert(BaseModel):
    id: str | None = Field(default=None, max_length=60)
    name: str = Field(min_length=2, max_length=120)
    brand: str = Field(default="", max_length=80)
    category: str = Field(default="", max_length=60)
    category_slug: str = Field(default="", max_length=60)
    price: float = Field(gt=0, le=200000)
    mrp: float = Field(default=0, ge=0, le=250000)
    unit: str = Field(default="1 unit", max_length=40)
    sku: str = Field(default="", max_length=80)
    prep_time: float = Field(default=5, ge=0, le=120)
    weight_g: int = Field(default=0, ge=0, le=50000)
    emoji: str = Field(default="📦", max_length=16)
    description: str = Field(default="", max_length=400)
    image_url: str = Field(default="", max_length=300)
    is_active: bool = True
    stock: int = Field(default=0, ge=0, le=100000)
    low_stock_threshold: int = Field(default=5, ge=0, le=10000)


class StockUpdate(BaseModel):
    quantity: int = Field(ge=0, le=100000)


class StoreUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    tagline: str | None = Field(default=None, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    category: str | None = Field(default=None, max_length=60)
    category_slug: str | None = Field(default=None, max_length=60)
    logo_url: str | None = Field(default=None, max_length=300)
    banner_url: str | None = Field(default=None, max_length=300)
    phone: str | None = Field(default=None, max_length=32)
    address_line: str | None = Field(default=None, max_length=240)
    city: str | None = Field(default=None, max_length=80)
    state: str | None = Field(default=None, max_length=80)
    pincode: str | None = Field(default=None, max_length=12)
    opens_at: str | None = Field(default=None, max_length=5)
    closes_at: str | None = Field(default=None, max_length=5)
    gst_number: str | None = Field(default=None, max_length=20)
    business_info: str | None = Field(default=None, max_length=240)
    min_order: float | None = Field(default=None, ge=0, le=10000)
    prep_minutes: int | None = Field(default=None, ge=1, le=120)
    is_accepting_orders: bool | None = None
    temporarily_closed: bool | None = None


class OfferUpsert(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    code: str = Field(default="", max_length=40)
    discount_type: Literal["percent", "fixed"] = "percent"
    value: float = Field(gt=0, le=10000)
    min_order: float = Field(default=0, ge=0, le=100000)
    product_id: str | None = Field(default=None, max_length=60)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    is_active: bool = True


class ReviewCreate(BaseModel):
    order_code: str = Field(min_length=3, max_length=40)
    rating: int = Field(ge=1, le=5)
    comment: str = Field(default="", max_length=600)
    product_id: str | None = Field(default=None, max_length=60)


class ReviewReply(BaseModel):
    message: str = Field(min_length=2, max_length=600)


class WishlistToggle(BaseModel):
    product_id: str = Field(min_length=1, max_length=60)


class MerchantDecision(BaseModel):
    status: Literal["APPROVED", "UNDER_REVIEW", "REJECTED", "SUSPENDED"]
    reason: str = Field(default="", max_length=240)


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=32)


class AddressCreate(BaseModel):
    label: str = Field(default="Home", max_length=60)
    line1: str = Field(min_length=5, max_length=240)
    zone_id: str = Field(min_length=1, max_length=40)
    phone: str = Field(default="", max_length=32)
    instructions: str = Field(default="", max_length=240)
    is_default: bool = False


class AddressUpdate(BaseModel):
    label: str | None = Field(default=None, max_length=60)
    line1: str | None = Field(default=None, min_length=5, max_length=240)
    zone_id: str | None = Field(default=None, max_length=40)
    phone: str | None = Field(default=None, max_length=32)
    instructions: str | None = Field(default=None, max_length=240)
    landmark: str | None = Field(default=None, max_length=120)
    pincode: str | None = Field(default=None, max_length=12)
    is_default: bool | None = None


class AdminUserCreate(BaseModel):
    email: EmailStr
    name: str = Field(min_length=2, max_length=120)
    password: str = Field(min_length=10, max_length=200)
    role: RoleLiteral = "CUSTOMER"
    phone: str = Field(default="", max_length=32)


class AdminUserUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    role: RoleLiteral | None = None
    is_active: bool | None = None
    phone: str | None = Field(default=None, max_length=32)


class ProductUpsert(BaseModel):
    id: str | None = Field(default=None, max_length=60)
    name: str = Field(min_length=2, max_length=120)
    category: str = Field(min_length=2, max_length=60)
    price: float = Field(gt=0, le=100000)
    prep_time: float = Field(default=5, ge=0, le=120)
    weight_g: int = Field(default=0, ge=0, le=50000)
    emoji: str = Field(default="📦", max_length=16)
    description: str = Field(default="", max_length=240)
    is_active: bool = True
    stock: int = Field(default=999, ge=0, le=100000)


class ZoneUpsert(BaseModel):
    id: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=2, max_length=80)
    city_type: Literal["Urban", "Suburban", "Rural"] = "Urban"
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    hub: str = Field(min_length=2, max_length=120)
    hub_lat: float = Field(ge=-90, le=90)
    hub_lon: float = Field(ge=-180, le=180)
    sla_minutes: int = Field(default=40, ge=5, le=240)
    delivery_fee: float = Field(default=29, ge=0, le=500)
    is_active: bool = True


class ContactMessage(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    company: str = Field(default="", max_length=160)
    phone: str = Field(default="", max_length=40)
    message: str = Field(min_length=10, max_length=2000)


class SettingUpdate(BaseModel):
    value: float | int | bool | str


class CourierUpsert(BaseModel):
    id: str | None = Field(default=None, max_length=24)
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(default="", max_length=32)
    vehicle_type: Vehicle = "Motorcycle"
    vehicle_condition: int = Field(default=8, ge=1, le=10)
    status: Literal["available", "on_delivery", "off_duty"] = "available"
    is_active: bool = True
