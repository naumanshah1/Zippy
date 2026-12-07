"""Pydantic request/response contracts."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.config import TRAFFIC_OPTIONS, VEHICLE_OPTIONS, WEATHER_OPTIONS


class CartItem(BaseModel):
    product_id: str
    quantity: int = Field(default=1, ge=1, le=20)


class OrderCreate(BaseModel):
    items: list[CartItem] = Field(min_length=1)
    zone_id: str
    customer_name: str = Field(default="Guest Customer", max_length=120)
    customer_phone: str = Field(default="+91 90000 00000", max_length=40)
    address: str = Field(default="", max_length=240)
    notes: str = Field(default="", max_length=500)
    traffic_density: Literal["Low", "Medium", "High", "Jam"] = "Low"
    weather: Literal["Sunny", "Cloudy", "Fog", "Stormy"] = "Sunny"
    vehicle_type: Literal["Motorcycle", "Scooter", "Bicycle"] = "Motorcycle"
    festival: bool = False
    multiple_deliveries: int = Field(default=0, ge=0, le=3)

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
    traffic_density: Literal["Low", "Medium", "High", "Jam"] = "Medium"
    weather: Literal["Sunny", "Cloudy", "Fog", "Stormy"] = "Sunny"
    vehicle_type: Literal["Motorcycle", "Scooter", "Bicycle"] = "Motorcycle"
    festival: bool = False
    multiple_deliveries: int = Field(default=0, ge=0, le=3)
    order_type: str = "Meals & Food"
    prep_time_min: float = Field(default=16, ge=0, le=90)
    courier_age: int = Field(default=28, ge=18, le=60)
    courier_rating: float = Field(default=4.6, ge=1, le=5)
    vehicle_condition: int = Field(default=8, ge=1, le=10)
    pickup_lat: float | None = None
    pickup_lon: float | None = None
    dropoff_lat: float | None = None
    dropoff_lon: float | None = None


class VerifyRequest(BaseModel):
    payload: str = Field(min_length=3, max_length=400)


class ExceptionCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=120)
    note: str = Field(default="", max_length=500)


class RetrainRequest(BaseModel):
    rows: int = Field(default=5000, ge=800, le=15000)
    seed: int = Field(default=42, ge=0, le=100000)
