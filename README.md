# Zippy

**Your neighbourhood. Delivered faster.**

Zippy is a hyperlocal commerce and delivery marketplace: a buyer storefront for nearby shops, a merchant portal for shopkeepers, the original operations console and courier app, an ML ETA engine and cryptographic proof of delivery — one API, one database, one permission model.

Pilot deployment: Bengaluru, 8 delivery zones, 8 seeded stores with 48 products, 8 courier profiles.

---

## What is in the box

| Area | Implementation |
| --- | --- |
| Backend | FastAPI + SQLAlchemy 2 + Alembic. Modular routers (`app/api/routers`), services (`app/services`), core (`app/core`), ML (`app/ml`). |
| Frontend | React 19 + Vite 6 + Tailwind 3, Lucide icons, route-level code splitting, light/dark themes. |
| Auth | Argon2id passwords, short-lived access JWT + rotating refresh tokens in HttpOnly cookies (Bearer also supported), refresh-reuse detection, five roles enforced server-side, audit log. |
| Marketplace | Buyer storefront: home feed, search with filters/sort/pagination, quick view, product pages, store discovery, cart/checkout, wishlist, reviews, account centre with live tracking, addresses and payments. |
| Merchant portal | Onboarding with admin verification, live order queue (accept/reject/prepare/pack), product CRUD with image upload, logged stock movements, offers, earnings/settlement view, analytics and review replies. |
| Orders | Explicit lifecycle state machine (`PRE_DELIVERY → CONFIRMED → PREPARING → PACKED → IN_TRANSIT → COMPLETED`), atomic stock reservation, backend re-pricing, store offers, courier assignment, exceptions, receipts, actual-vs-predicted ETA. |
| QR proof of delivery | HMAC-SHA256 order-bound passes, digest-only storage, expiry, revocation, rate limiting, atomic single-use claim, replay rejection. |
| ML | 4 algorithms (Linear, Random Forest, Gradient Boosting, XGBoost) in leakage-free sklearn pipelines, 5-fold CV, held-out test set, versioned artifacts, counterfactual ETA explanations, drift + latency monitoring. |
| Telemetry | Authenticated ingestion (courier session or device key), idempotency, out-of-order handling, retention purge; WebSocket broadcast with polling fallback. |
| Payments | Cash on delivery by default; Razorpay activation only when credentials exist, verified webhook is the only path to `paid`. |
| Notifications | In-app + email (SMTP) + SMS (HTTP provider), queued with retries and status logging; unconfigured channels are reported honestly. |
| Ops/Admin | Live overview, dispatch board, analytics, user/catalog/zone/courier/settings/audit administration. |
| Infra | Multi-stage Dockerfile, docker-compose (app + PostgreSQL + Caddy), GitHub Actions CI, `.env.example`. |
| Tests | 41 pytest tests covering auth, RBAC, orders, state machine, QR security, marketplace/merchant isolation, stock, telemetry and analytics. |

---

## Quick start (local, one command)

Requirements: Python 3.11+, Node 20+.

```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r backend/requirements-dev.txt
npm --prefix frontend install

python run.py            # builds the frontend if needed, then serves http://127.0.0.1:8000
```

Development with hot reload (Vite on :5173 proxying the API on :8000):

```bash
python run.py --dev
```

Demo accounts are seeded only when `ZIPPY_DEMO_DATA` is enabled and the environment is not production:

| Role | Email | Password |
| --- | --- | --- |
| Super administrator | `admin@zippy.dev` | `ZippyDemo!2026` |
| Operations manager | `ops@zippy.dev` | `ZippyDemo!2026` |
| Dispatcher | `dispatcher@zippy.dev` | `ZippyDemo!2026` |
| Courier | `courier@zippy.dev` | `ZippyDemo!2026` |
| Customer | `customer@zippy.dev` | `ZippyDemo!2026` |
| Merchant (grocery, approved) | `merchant@zippy.dev` | `ZippyDemo!2026` |
| Merchant (dairy, approved) | `doodh@zippy.dev` | `ZippyDemo!2026` |
| Merchant (stationery, pending review) | `paper@zippy.dev` | `ZippyDemo!2026` |

Storefront: `/` · Search: `/search` · Merchant portal: `/merchant/login` · Ops console: `/ops` · Admin: `/admin`

Merchant verification lives in **Administration → Merchants**; approving a store makes it visible in the storefront.

API docs: <http://127.0.0.1:8000/docs> · OpenAPI: `/api/openapi.json`

---

## Commands you will actually use

Run from `backend/` with the virtualenv active (or prefix `../.venv/Scripts/python.exe` on Windows):

```bash
python -m app.cli info                 # environment, integrations, model version, row counts
python -m app.cli migrate              # apply Alembic migrations (also runs on startup)
python -m app.cli seed-demo            # reference data + demo accounts/orders
python -m app.cli provision-admin --email admin@example.com --name "Ops Lead"   # prints a generated password
python -m app.cli train --rows 5000 --seed 42   # retrain + register a model version
python -m app.cli process-notifications         # flush queued email/SMS
python -m app.cli purge-telemetry --days 30     # apply retention policy
```

Quality gates:

```bash
cd backend && ../.venv/Scripts/python.exe -m ruff check app tests
cd backend && ../.venv/Scripts/python.exe -m pytest tests -q
cd frontend && npm run lint
cd frontend && npm run build
```

---

## Roles and access

| Role | Can do |
| --- | --- |
| `CUSTOMER` | Own orders, tracking, addresses, in-app notifications, feedback |
| `COURIER` | Assigned orders, accept/reject, pickup/start/arrive, QR verify, exceptions, own performance |
| `DISPATCHER` | Dispatch board, assignment/reassignment, ops overview, analytics |
| `OPS_MANAGER` | Everything above + exceptions resolution, model activation/retraining |
| `SUPER_ADMIN` | Everything + user, courier, catalog, zone and setting administration |

Authorization is enforced in the API (`app/api/deps.py`); the frontend hides navigation it cannot use, but never relies on that.

---

## Configuration

Copy `.env.example` to `.env` and fill in what you need. Nothing secret is committed and no secret is exposed to the browser.

| Variable | Purpose |
| --- | --- |
| `ZIPPY_ENV` | `development` / `test` / `staging` / `production` |
| `ZIPPY_SECRET_KEY` | Required in production (≥32 chars). Development generates `backend/app/data/.dev_secret` once. |
| `ZIPPY_DATABASE_URL` | SQLite by default; `postgresql+psycopg://…` for production |
| `ZIPPY_CORS_ORIGINS` | Comma-separated browser origins |
| `ZIPPY_COOKIE_SECURE` | `true` behind HTTPS |
| `ZIPPY_QR_TTL_HOURS` | Delivery pass lifetime (default 72h) |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Online payments (disabled until set) |
| `ZIPPY_SMTP_*`, `ZIPPY_EMAIL_FROM` | Email notifications |
| `ZIPPY_SMS_WEBHOOK_URL`, `ZIPPY_SMS_API_KEY` | SMS notifications |
| `ZIPPY_MAP_PROVIDER`, `ZIPPY_MAP_TOKEN` | Optional map tiles for live tracking |

`GET /api/config` reports which integrations are configured, so the UI can label them instead of pretending.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Security](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Operations runbook](docs/OPERATIONS.md)
- [Onboarding (customer, courier, admin)](docs/ONBOARDING.md)

## Honest limitations

- ML metrics are evaluated on a **synthetic** Bengaluru dataset; they are labelled as such in the UI and API (`evaluation_basis`). Real-world accuracy requires retraining on operational history.
- No physical IoT hardware is connected. Device-key authentication and validated ingestion exist; demo positions are flagged `simulated`.
- Multi-tenancy is not implemented. The schema and service boundaries are prepared for a tenant column, not forked per customer.
- Map rendering uses coordinates and a configured provider link; no licensed map tiles are bundled.
- Email/SMS/payments remain disabled until credentials are configured.
