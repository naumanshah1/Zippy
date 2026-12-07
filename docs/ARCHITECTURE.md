# Architecture

## Shape of the system

```
Browser (React 19 / Vite)
   │  fetch + credentials: include      │  WebSocket /api/ws?ticket=…
   ▼                                    ▼
FastAPI app (app/main.py factory)
   ├── app/core        settings · security · logging · errors · rate limits · middleware
   ├── app/api/routers auth account orders dispatch courier telemetry analytics ml payments admin system routes.py ws.py
   ├── app/services    orders lifecycle qr pricing catalog telemetry analytics payments notifications settings_store audit bootstrap
   ├── app/ml          engine · registry · monitor · train_model · features
   ├── app/models.py   SQLAlchemy models (single metadata)
   └── app/migrate.py  Alembic runner (startup + CLI)
        │
        ▼
SQLite (development)  /  PostgreSQL (production)
```

The SPA is served by the same FastAPI process from `frontend/dist` with a catch-all route, so a single container is a complete deployment. All `/api/*` and `/ws` routes take precedence.

## Backend layering

- **Routers** validate input (Pydantic schemas), resolve the caller (`app/api/deps.py`) and delegate. No business rules live in routers.
- **Services** hold domain logic and transactions: `orders.create_order` re-prices from the catalog, checks stock, computes the ETA, assigns a courier and writes lifecycle events in one transaction.
- **Models** are the single source of schema truth. Alembic migration `0001_platform_schema` is metadata-driven and idempotent: it creates missing tables and adds missing columns to legacy `orders` / `exception_logs` tables via batch alters.
- **Core** provides cross-cutting concerns: Argon2id hashing, JWT issue/verify, cookie helpers, request-id logging, error envelope, in-memory rate limiting, security headers.

## Order lifecycle

```
CREATED ──dispatch──▶ ASSIGNED ──accept──▶ PICKED_UP ──start──▶ IN_TRANSIT ──arrive──▶ ARRIVED ──verify QR──▶ COMPLETED
   │                     │                    │                     │                    │
   └──cancel──▶ CANCELLED ◀──fail/reject──────┴─────────────────────┴──────exception─────┘
```

`app/services/lifecycle.py` owns the allowed-transition table. Each transition writes an `OrderEvent` (actor id, role, timestamp, note). Illegal transitions return `409 invalid_transition`.

Timestamps are stored in UTC (`app/db.py: utcnow`); IST is applied only at presentation boundaries.

## Proof-of-delivery design

- Payload: `ZIPPY-POD|v2|<order_id>|<nonce>|<hmac>` where `hmac = HMAC-SHA256(signing_key, "v2|<order_id>|<nonce>")`.
- Storage: only `SHA-256(hmac)` is persisted in `qr_credentials` with `expires_at`, `used_at`, `revoked_at`, `failed_attempts`.
- Verification: constant-time compare, expiry/revocation checks, then a conditional `UPDATE … WHERE used_at IS NULL`; zero rows affected means another request already consumed it → `409 qr_reused`.
- Legacy `v1` payloads are accepted during migration and immediately reissued as `v2` on bootstrap.
- The signing key derives from `ZIPPY_SECRET_KEY` (or an explicit `ZIPPY_POD_SECRET`) and never leaves the server.

## Real-time and telemetry

- `POST /api/telemetry` accepts courier-session or device-key authenticated samples, rejects duplicate `event_id`s and out-of-order timestamps, and stores source (`gps`, `simulated`, `device`).
- Samples are broadcast to subscribers of that order over `/ws` and to the ops channel; the ticket endpoint (`POST /api/realtime/ticket`) issues a short-lived, single-use, room-scoped ticket.
- Clients fall back to polling (`useOrderStream` in `frontend/src/lib/realtime.js` polls when the socket is unavailable).

## ML pipeline

- `features.py` defines numeric/categorical columns and builds a `ColumnTransformer` inside the sklearn `Pipeline`, so preprocessing is fit per fold (no leakage).
- `train_model.py` generates the synthetic dataset (reproducible seed), evaluates Linear Regression, Random Forest, Gradient Boosting and XGBoost with 5-fold CV and a stratified 80/20 held-out split, and persists the best pipeline plus metadata (version, timestamp, metrics, leaderboard, features, training profile).
- `engine.py` loads the active artifact, exposes a cached pipeline, computes the residual-band uncertainty (explicitly not calibrated), and decomposes each prediction by re-running the live model on counterfactual inputs.
- `monitor.py` reports prediction distribution, latency percentiles, feature drift and (when actuals exist) operational MAE.
- `registry.py` versions artifacts and supports activation; the active version is mirrored into `model_versions`.

## Frontend structure

```
src/
  App.jsx            routes + role guards + lazy loading
  components/        Layout (shell), ui primitives, Charts, QRVerifier, ErrorBoundary
  lib/api.js         typed client, ApiError, refresh-on-401 retry
  lib/app-context    session, config, model metadata, toasts, can()
  lib/realtime.js    useOrderStream (WS + polling fallback)
  views/             Landing, AuthPage, Legal, Storefront, Track, TrackOrder, Account,
                     Courier, OpsOverview, Dispatch, Analytics, Admin
```

Design tokens live in `src/index.css` + `tailwind.config.js` (`brand`, `accent`, `ink`, `muted`, `surface`, `canvas`, `line`, semantic success/warn/danger).

## Scaling notes

- SQLite is single-writer; production uses PostgreSQL. All hot queries are indexed (`orders.code`, `orders.status`, `order_events.order_id`, `telemetry_events.order_id+recorded_at`, `prediction_logs.created_at`).
- List endpoints paginate (`limit`/`offset`, hard caps). The UI never loads all history.
- WebSocket fan-out is in-process. Horizontal scaling needs a shared pub/sub (Redis/NATS) and sticky or stateless ticketed connections.
- Rate limiting is in-process; multi-instance deployments should move counters to Redis.
- Long tasks (retraining, notification flush) are CLI/queued; the API can be split into worker processes without changing the domain layer.
