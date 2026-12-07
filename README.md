# Zippy Delivery

**IoT-Enabled Last-Mile Delivery & ML ETA Platform** — a full-stack capstone project for Computer Science & Engineering (AI & ML).

Zippy unifies the three stages of last-mile delivery — **Pre-Delivery → In-Transit → Post-Delivery** — with a trained machine-learning ETA engine and a cryptographic QR proof-of-delivery handoff that replaces the numeric doorstep OTP.

Every order is scored by a leakage-free scikit-learn pipeline (Linear Regression, Random Forest, Gradient Boosting, XGBoost), assigned a courier, and given a signed `ZIPPY-POD|<order_id>|<sha256_token>` QR pass. The courier scans that pass at the doorstep; the token is verified server-side and the order closes with an exact timestamp and an actual-vs-predicted comparison.

---

## Highlights

- **3-stage delivery workflow** with a visual stepper, live status sync and transition controls.
- **ML ETA & delay-risk engine** — Haversine distance, traffic, weather, vehicle, batching, festival and courier features, served via FastAPI.
- **Cryptographic QR proof-of-delivery** — SHA-256, order-bound, single-use tokens; tampered tokens are rejected with a clear error.
- **Camera scanning in the browser** via `html5-qrcode`, plus a manual token path and a one-click "simulate courier arrival" demo flow.
- **Operator dispatch board** with stage filters, zone filters, search, courier dispatch, QR verification and exception logging.
- **ML model lab** with a 5-fold CV leaderboard, feature importance, actual-vs-predicted scatter plot and a retrain button.
- **Sleek adaptive command-center UI** — React + Vite + Tailwind, dark/light themes, responsive from mobile to wide desktop.
- **Works immediately** — SQLite database pre-seeded with realistic Bengaluru orders; model artifacts train on first launch if missing.

---

## Architecture

```
┌────────────────────────────────────────────────────────────────────┐
│  React + Vite + Tailwind (dark / light adaptive)                   │
│  Storefront · Live Tracking · QR Verifier · Dispatch · Model Lab    │
└───────────────────────────────┬────────────────────────────────────┘
                                │  JSON /api  (Vite proxy in dev)
┌───────────────────────────────▼────────────────────────────────────┐
│  FastAPI  (backend/app/main.py)                                    │
│  Orders · Predictions · Dispatch · QR verification · Analytics     │
│                                                                    │
│  PredictionEngine ── joblib pipeline ── model_metadata.json         │
│  SQLAlchemy ── SQLite (backend/app/data/zippy.db)                   │
└───────────────────────────────┬────────────────────────────────────┘
                                │
┌───────────────────────────────▼────────────────────────────────────┐
│  ML pipeline (backend/app/ml)                                      │
│  Synthetic 5,000-row Bengaluru dataset                             │
│  FeatureEngineer → ColumnTransformer → Regressor (5-fold CV)       │
└────────────────────────────────────────────────────────────────────┘
```

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 6, Tailwind CSS 3, Lucide Icons, React Router 7 |
| QR | `qrcode.react` (SVG customer pass), `html5-qrcode` (webcam scanner), Python `qrcode` + Pillow (server-rendered PNG) |
| Backend | Python 3.10+, FastAPI, Uvicorn, SQLAlchemy 2, Pydantic 2 |
| ML | pandas, NumPy, scikit-learn, XGBoost, joblib |
| Persistence | SQLite (auto-created, pre-seeded) |

---

## Quick start

### 1. Install Python dependencies

```bash
python -m venv .venv

# Windows (Git Bash / PowerShell / cmd)
.venv\Scripts\activate

# macOS / Linux
source .venv/bin/activate

pip install -r backend/requirements.txt
```

### 2. Start everything with one command

```bash
python run.py
```

`run.py` will:

1. verify the Python dependencies,
2. install frontend npm packages and build the React bundle if `frontend/dist` is missing,
3. start FastAPI at **http://127.0.0.1:8000** serving both the API and the built single-page app.

Open **http://127.0.0.1:8000** (API docs at **http://127.0.0.1:8000/docs**).

If the model artifacts are absent, the backend trains all four models on first startup (~15–30 s) and seeds the database.

### Development mode (Vite HMR + FastAPI reload)

```bash
python run.py --dev
```

- UI: http://127.0.0.1:5173
- API: http://127.0.0.1:8000/docs

The Vite dev server proxies `/api` to the backend.

### Useful flags

```bash
python run.py --build          # force a fresh frontend build
python run.py --open           # open the app in your browser
python run.py --port 9000      # choose another production port
```

### Manual alternative

```bash
# terminal 1
cd backend && uvicorn app.main:app --host 127.0.0.1 --port 8000

# terminal 2
cd frontend && npm install && npm run dev
```

---

## Demo walkthrough

1. **Order Now** — add a meal/grocery/parcel to the cart, pick a Bengaluru zone and adjust traffic, weather, vehicle, festival and batched-stop controls. The sidebar shows a **live ML ETA preview** before ordering.
2. **Place order** — the API scores the order, assigns a courier and returns a signed QR pass. You are redirected to the live tracking page.
3. **Track order** — inspect the 3-stage stepper, confidence range, delay-risk badge and the feature-level ETA explanation. The customer QR pass is shown on the right.
4. **Simulate courier arrival** — if the order is still Pre-Delivery, this dispatches the courier and opens the verifier. Scan with a webcam or press **Scan / verify customer QR token**.
5. **Tamper test** — open the manual tab and click **Try tampered token**. Verification is rejected with `Invalid or tampered QR token — handoff rejected`.
6. **Verify the valid pass** — the order becomes **Post-Delivery**, with actual minutes, ETA variance and SLA status.
7. **Dispatch board** — filter by stage/zone, dispatch couriers, verify QR passes and log exceptions with operator notes.
8. **ML Analytics** — review the model leaderboard, feature importance and actual-vs-predicted scatter, then retrain the arena on 3k–12k rows.

### Reset the demo

Stop the server, delete `backend/app/data/zippy.db`, and start again. The seed re-creates 11 orders across all three stages.

---

## ML pipeline

### Dataset — `backend/app/ml/train_model.py`

A reproducible 5,000-row synthetic corpus of Bengaluru last-mile deliveries using every domain field:

`courier_age`, `courier_rating`, `pickup_lat`, `pickup_lon`, `dropoff_lat`, `dropoff_lon`, `order_date`, `order_time`, `pickup_time`, `weather`, `traffic_density`, `vehicle_condition`, `order_type`, `vehicle_type`, `multiple_deliveries`, `festival`, `city_type` → target `time_taken_min`.

Coordinates are sampled around real zone hubs (Indiranagar, Koramangala, Whitefield, Yelahanka, Electronic City, Jayanagar, Hebbal, Marathahalli). Target time combines travel time, prep, batching, festival and weekend effects plus Gaussian noise.

### Feature engineering (leakage-free)

`FeatureEngineer` is a stateless transformer placed **inside** the scikit-learn pipeline, before any fitted preprocessing:

- **Haversine distance** from pickup/drop-off coordinates,
- **hour of day** from `order_time`,
- **peak-hour flag** (08:00–11:00, 17:00–21:00),
- **weekend flag** from `order_date`,
- **prep-time estimate** from order category,
- ordinal traffic/weather scores.

The `ColumnTransformer` then applies median imputation + standard scaling to numeric features and most-frequent imputation + one-hot encoding to categorical features. Because no target-derived statistics are computed before the split, cross-validation measures genuine generalisation.

### Models and current results

Trained on a 4,000/1,000 split with 5-fold cross-validation:

| Model | CV MAE | CV RMSE | CV R² | Test MAE | Test RMSE | Test R² |
|---|---|---|---|---|---|---|
| **Gradient Boosting** (production) | 4.03 | 5.91 | 0.937 | **3.68** | **5.29** | **0.950** |
| XGBoost | 4.24 | 6.35 | 0.927 | 4.02 | 5.93 | 0.937 |
| Random Forest | 4.86 | 7.30 | 0.904 | 4.53 | 6.59 | 0.922 |
| Linear Regression | 5.57 | 8.83 | 0.859 | 5.58 | 8.81 | 0.861 |

The best pipeline is persisted with `joblib` to `backend/app/artifacts/eta_model.joblib`; metrics, leaderboard, feature importance and test predictions are written to `model_metadata.json`. The dataset is exported to `backend/app/data/delivery_dataset.csv`.

Run training standalone:

```bash
cd backend
python -m app.ml.train_model --rows 5000 --seed 42
```

The UI's **Retrain models** button calls `POST /api/model/retrain`, which regenerates the corpus, refits all four candidates with 5-fold CV, replaces the artifact and hot-reloads the inference engine.

### Inference & delay risk

`backend/app/ml/engine.py` loads the pipeline and returns:

- predicted ETA (minutes) and Haversine distance,
- an 80% confidence interval derived from the hold-out residual σ,
- delay probability from the normal CDF against the zone SLA,
- `On-Time SLA` / `Moderate Risk` / `High Delay Risk` classification,
- per-factor impacts computed by counterfactual perturbation (e.g. traffic → Low, weather → Sunny), yielding messages such as **“+8.4 mins due to High traffic density & Stormy weather”**.

---

## QR proof-of-delivery

1. On order creation the API generates a 128-bit nonce and computes
   `token = SHA-256(order_id | nonce | APP_SECRET)`.
2. The QR payload is `ZIPPY-POD|<order_id>|<token>`; it is rendered client-side with `qrcode.react` and server-side with `qrcode`/Pillow.
3. Verification checks the payload prefix, order binding and token using `hmac.compare_digest`.
4. Invalid or tampered tokens return HTTP 400; verification before dispatch returns HTTP 409.
5. Valid verification closes the order as **Post-Delivery**, records `completed_at`, actual minutes, SLA outcome and the ETA variance.

The secret can be rotated with the `ZIPPY_POD_SECRET` environment variable.

---

## Project structure

```
zippy-delivery/
├── run.py                        # one-command launcher (production + --dev)
├── README.md
├── backend/
│   ├── requirements.txt
│   └── app/
│       ├── main.py               # FastAPI routes, seeding, SPA serving
│       ├── config.py             # zones, catalog, couriers, paths
│       ├── db.py                 # SQLAlchemy models + SQLite session
│       ├── schemas.py            # Pydantic contracts
│       ├── ml/
│       │   ├── features.py       # Haversine + stateless FeatureEngineer
│       │   ├── train_model.py    # dataset generation + 4-model arena
│       │   └── engine.py         # inference, risk, explanations
│       ├── data/                 # generated dataset + zippy.db
│       └── artifacts/            # eta_model.joblib + model_metadata.json
└── frontend/
    ├── package.json
    ├── vite.config.js
    ├── tailwind.config.js
    ├── index.html
    └── src/
        ├── App.jsx / main.jsx
        ├── index.css             # design tokens, dark/light themes
        ├── lib/                  # api client, formatting, app context
        ├── components/           # Layout, Charts, QRVerifier, UI kit
        └── views/                # Storefront, Track, TrackOrder, Dispatch, Analytics
```

---

## API reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Service + model health |
| `GET` | `/api/config` | Catalog, zones, options, couriers |
| `POST` | `/api/predict` | Score arbitrary delivery conditions |
| `POST` | `/api/orders` | Create order, assign courier, generate QR and ETA |
| `GET` | `/api/orders` | Filterable dispatch list (`status`, `zone`, `search`) |
| `GET` | `/api/orders/{id}` | Order detail incl. QR image and token |
| `POST` | `/api/orders/{id}/dispatch` | Pre-Delivery → In-Transit |
| `POST` | `/api/orders/{id}/verify` | Verify QR payload → Post-Delivery |
| `POST` | `/api/orders/{id}/exception` | Log an operational exception |
| `GET` | `/api/analytics` | Live operational telemetry |
| `GET` | `/api/model` | Leaderboard, metrics, feature importance, test predictions |
| `POST` | `/api/model/retrain` | Retrain all models and hot-reload |

Interactive docs: **http://127.0.0.1:8000/docs**.

---

## Configuration

| Variable | Default | Description |
|---|---|---|
| `ZIPPY_POD_SECRET` | dev secret | HMAC/SHA-256 secret for QR tokens |
| `ZIPPY_DATABASE_URL` | SQLite file | SQLAlchemy database URL |

Prices are in ₹ and all timestamps are displayed in **Asia/Kolkata**.

---

## Notes for evaluation

- The dataset is synthetic but statistically structured (peak-hour, monsoon, festival and batching effects), so the model learns non-trivial relationships rather than memorising random noise.
- Held-out MAE of ~3.7 minutes and R² of ~0.95 (5,000-row corpus) are reported directly from the training run; the UI reads the same `model_metadata.json`, so the leaderboard is never hand-edited.
- No numeric OTP exists anywhere in the flow; the QR token is the single handoff proof.
- The seed database contains 11 realistic orders across all three stages so the dispatch board and analytics are populated on first load.
