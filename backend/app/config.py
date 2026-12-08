"""Static domain configuration for Zippy Delivery.

Everything here is deterministic reference data: Bengaluru delivery zones,
dark-store hubs, product catalog, courier pool and the operational option sets
shared by the API, the ML pipeline and the frontend.
"""
from __future__ import annotations

from pathlib import Path

from app.core.settings import settings

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
ARTIFACT_DIR = BASE_DIR / "artifacts"
DATASET_PATH = DATA_DIR / "delivery_dataset.csv"
MODEL_PATH = ARTIFACT_DIR / "eta_model.joblib"
METADATA_PATH = ARTIFACT_DIR / "model_metadata.json"
DATABASE_URL = settings.database_url

# Signing material is never stored in source; it is derived from the application
# secret (or an explicit ZIPPY_POD_SECRET in the environment).
APP_SECRET = settings.pod_signing_secret
BASE_SLA_MINUTES = 40

TRAFFIC_OPTIONS = ["Low", "Medium", "High", "Jam"]
WEATHER_OPTIONS = ["Sunny", "Cloudy", "Fog", "Stormy"]
VEHICLE_OPTIONS = ["Motorcycle", "Scooter", "Bicycle"]
CATEGORIES = ["Meals & Food", "Daily Groceries", "Express Parcels"]

# Pickup is always a Zippy dark-store hub; drop-off is the customer's zone centroid.
ZONES = [
    {
        "id": "indiranagar",
        "name": "Indiranagar",
        "city_type": "Urban",
        "lat": 12.9719,
        "lon": 77.6412,
        "hub": "Zippy Hub · Domlur",
        "hub_lat": 12.9580,
        "hub_lon": 77.6300,
        "sla_minutes": 38,
    },
    {
        "id": "koramangala",
        "name": "Koramangala",
        "city_type": "Urban",
        "lat": 12.9352,
        "lon": 77.6245,
        "hub": "Zippy Hub · BTM Layout",
        "hub_lat": 12.9250,
        "hub_lon": 77.6100,
        "sla_minutes": 36,
    },
    {
        "id": "whitefield",
        "name": "Whitefield",
        "city_type": "Suburban",
        "lat": 12.9698,
        "lon": 77.7499,
        "hub": "Zippy Hub · ITPL",
        "hub_lat": 12.9950,
        "hub_lon": 77.7600,
        "sla_minutes": 48,
    },
    {
        "id": "yelahanka",
        "name": "Yelahanka",
        "city_type": "Suburban",
        "lat": 13.1007,
        "lon": 77.5963,
        "hub": "Zippy Hub · New Town",
        "hub_lat": 13.0800,
        "hub_lon": 77.5800,
        "sla_minutes": 50,
    },
    {
        "id": "electronic-city",
        "name": "Electronic City",
        "city_type": "Suburban",
        "lat": 12.8452,
        "lon": 77.6602,
        "hub": "Zippy Hub · Bommanahalli",
        "hub_lat": 12.8600,
        "hub_lon": 77.6800,
        "sla_minutes": 46,
    },
    {
        "id": "jayanagar",
        "name": "Jayanagar",
        "city_type": "Urban",
        "lat": 12.9308,
        "lon": 77.5838,
        "hub": "Zippy Hub · Banashankari",
        "hub_lat": 12.9150,
        "hub_lon": 77.5730,
        "sla_minutes": 34,
    },
    {
        "id": "hebbal",
        "name": "Hebbal",
        "city_type": "Urban",
        "lat": 13.0358,
        "lon": 77.5970,
        "hub": "Zippy Hub · Sahakar Nagar",
        "hub_lat": 13.0500,
        "hub_lon": 77.5900,
        "sla_minutes": 40,
    },
    {
        "id": "marathahalli",
        "name": "Marathahalli",
        "city_type": "Suburban",
        "lat": 12.9591,
        "lon": 77.6974,
        "hub": "Zippy Hub · Brookefield",
        "hub_lat": 12.9750,
        "hub_lon": 77.7200,
        "sla_minutes": 44,
    },
]

PRODUCTS = [
    {
        "id": "food-dosa",
        "name": "Ghee Masala Dosa",
        "category": "Meals & Food",
        "price": 129,
        "prep_time": 12,
        "weight_g": 350,
        "emoji": "🥞",
        "description": "Crisp dosa, potato masala, coconut chutney and sambar.",
    },
    {
        "id": "food-bisibele",
        "name": "Mysore Bisi Bele Bath",
        "category": "Meals & Food",
        "price": 179,
        "prep_time": 15,
        "weight_g": 450,
        "emoji": "🍲",
        "description": "Slow-cooked rice, lentils and vegetables with ghee and boondi.",
    },
    {
        "id": "food-biryani",
        "name": "Dum Chicken Biryani",
        "category": "Meals & Food",
        "price": 289,
        "prep_time": 22,
        "weight_g": 600,
        "emoji": "🍛",
        "description": "Sealed handi biryani with raita and mirchi ka salan.",
    },
    {
        "id": "food-coffee",
        "name": "Filter Coffee & Vada",
        "category": "Meals & Food",
        "price": 99,
        "prep_time": 8,
        "weight_g": 280,
        "emoji": "☕",
        "description": "Strong decoction coffee with two crisp medu vadas.",
    },
    {
        "id": "grocery-milk",
        "name": "Nandini Toned Milk 1L",
        "category": "Daily Groceries",
        "price": 62,
        "prep_time": 2,
        "weight_g": 1040,
        "emoji": "🥛",
        "description": "Chilled pasteurised milk pouch, same-day batch.",
    },
    {
        "id": "grocery-banana",
        "name": "Fresh Banana Bunch",
        "category": "Daily Groceries",
        "price": 55,
        "prep_time": 3,
        "weight_g": 800,
        "emoji": "🍌",
        "description": "Six hand-picked yelakki bananas from the local market.",
    },
    {
        "id": "grocery-atta",
        "name": "Aashirvaad Atta 5kg",
        "category": "Daily Groceries",
        "price": 265,
        "prep_time": 4,
        "weight_g": 5000,
        "emoji": "🌾",
        "description": "Whole wheat chakki atta, 5 kg family pack.",
    },
    {
        "id": "grocery-eggs",
        "name": "Farm Eggs (12)",
        "category": "Daily Groceries",
        "price": 96,
        "prep_time": 3,
        "weight_g": 720,
        "emoji": "🥚",
        "description": "Free-range brown eggs in a shock-proof tray.",
    },
    {
        "id": "parcel-docs",
        "name": "Documents Envelope",
        "category": "Express Parcels",
        "price": 49,
        "prep_time": 1,
        "weight_g": 200,
        "emoji": "📄",
        "description": "A4 documents in a tamper-evident express envelope.",
    },
    {
        "id": "parcel-electronics",
        "name": "Small Electronics Box",
        "category": "Express Parcels",
        "price": 89,
        "prep_time": 2,
        "weight_g": 1500,
        "emoji": "📦",
        "description": "Bubble-wrapped gadget box, max 1.5 kg.",
    },
    {
        "id": "parcel-pharmacy",
        "name": "Pharmacy Essentials",
        "category": "Express Parcels",
        "price": 69,
        "prep_time": 4,
        "weight_g": 600,
        "emoji": "💊",
        "description": "Sealed pharmacy pack with invoice and cold-chain note.",
    },
    {
        "id": "parcel-gift",
        "name": "Festive Gift Hamper",
        "category": "Express Parcels",
        "price": 149,
        "prep_time": 6,
        "weight_g": 2500,
        "emoji": "🎁",
        "description": "Dry fruits and sweets hamper with a handwritten note.",
    },
]

COURIERS = [
    {"id": "CR-041", "name": "Arjun Rao", "age": 27, "rating": 4.8, "vehicle_condition": 9},
    {"id": "CR-112", "name": "Meghana Shetty", "age": 24, "rating": 4.6, "vehicle_condition": 8},
    {"id": "CR-078", "name": "Imran Pasha", "age": 32, "rating": 4.9, "vehicle_condition": 9},
    {"id": "CR-205", "name": "Divya Nair", "age": 29, "rating": 4.4, "vehicle_condition": 7},
    {"id": "CR-163", "name": "Rakesh Gowda", "age": 38, "rating": 4.2, "vehicle_condition": 6},
    {"id": "CR-097", "name": "Sneha Kulkarni", "age": 22, "rating": 4.7, "vehicle_condition": 8},
    {"id": "CR-188", "name": "Manoj Kumar", "age": 41, "rating": 4.1, "vehicle_condition": 5},
    {"id": "CR-221", "name": "Fatima Khan", "age": 26, "rating": 4.8, "vehicle_condition": 9},
]

EXCEPTION_REASONS = [
    "Customer unreachable",
    "Address not found",
    "Gate / security delay",
    "Heavy rain hold",
    "Vehicle breakdown",
    "QR mismatch reported",
]

ZONE_BY_ID = {zone["id"]: zone for zone in ZONES}
PRODUCT_BY_ID = {product["id"]: product for product in PRODUCTS}
COURIER_BY_ID = {courier["id"]: courier for courier in COURIERS}

