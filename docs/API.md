# API reference

Base URL: `/api` · Interactive docs: `/docs` · Schema: `/api/openapi.json`

## Conventions

- JSON in/out. Authenticated browser clients rely on HttpOnly cookies; API clients may send `Authorization: Bearer <access_token>`.
- Errors use `{ "detail": { "code": "...", "message": "...", "request_id": "..." } }` (validation errors use FastAPI's 422 shape). Every response carries `X-Request-ID`.
- Timestamps are ISO-8601 UTC. Money is INR, rounded to 2 decimals on the server.
- List endpoints accept `limit` (cap 200) and `offset`.
- Customers see masked phone numbers on public tracking. Staff + assigned courier see full details.

## System

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | public | Liveness + DB check |
| GET | `/api/config` | public | Zones, products, couriers, payment/notification availability, model metadata |
| GET | `/api/integrations` | staff | Which external integrations are configured |
| POST | `/api/contact` | public (rate limited) | Sales/contact enquiry |
| GET | `/api/products`, `/api/zones` | public | Catalog and zones |

## Authentication

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/auth/register` | Creates a `CUSTOMER`; sets cookies; returns access token |
| POST | `/api/auth/login` | Accepts `{email, password}`; rate limited per IP+email |
| POST | `/api/auth/refresh` | Rotates the refresh token; reuse revokes the family |
| POST | `/api/auth/logout` | Revokes refresh token, clears cookies |
| GET | `/api/auth/me` | Session payload (+ unread notifications, courier link) |
| PATCH | `/api/auth/me` | Update name/phone |
| POST | `/api/auth/password` | Change password (requires current password) |
| POST | `/api/auth/password-reset/request` | Always 202, no account enumeration |
| POST | `/api/auth/password-reset/confirm` | Consume one-time token |
| GET/POST | `/api/auth/addresses` | Saved addresses |
| DELETE | `/api/auth/addresses/{id}` | Remove address |
| GET | `/api/auth/notifications` | In-app notifications |
| POST | `/api/auth/notifications/{id}/read`, `/read-all` | Mark read |

## Orders (customer)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/orders` | Create order. Body: `items[{product_id, quantity}]`, `zone_id`, customer fields, `traffic_density`, `weather`, `vehicle_type`, `festival`, `multiple_deliveries`, `payment_method` (`COD`\|`ONLINE`). Prices are recomputed from the catalog. |
| GET | `/api/orders` | Staff/dispatcher list with filters (`status`, `zone_id`, `courier_id`, `q`, pagination) |
| GET | `/api/orders/{ref}` | Order by id or code (public detail is masked) |
| GET | `/api/orders/{ref}/track` | Public tracking projection |
| GET | `/api/orders/{ref}/events` | Lifecycle history (staff) |
| GET | `/api/orders/{ref}/receipt` | Receipt (customer/staff) |
| POST | `/api/orders/{ref}/cancel` | Customer/staff cancel while pre-delivery |
| POST | `/api/orders/{ref}/feedback` | Rating + comment after completion |
| POST | `/api/orders/{ref}/dispatch` | Dispatcher assignment (idempotent, 409 if already dispatched) |
| POST | `/api/orders/{ref}/exception` | Log exception |
| POST | `/api/orders/{ref}/qr/rotate` | Revoke + reissue the delivery pass |
| POST | `/api/orders/{ref}/verify` | Staff/dispatcher QR verification (`{payload}`) |
| GET | `/api/account/orders`, `/api/account/summary` | Signed-in customer's own orders/summary |

### Order states

`CREATED → ASSIGNED → PICKED_UP → IN_TRANSIT → ARRIVED → COMPLETED`, plus `CANCELLED` and `FAILED`. Invalid transitions return `409` with `code: "invalid_transition"`.

## Courier

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/courier/me` | Courier profile + status |
| POST | `/api/courier/status` | `available` / `off_duty` |
| GET | `/api/courier/assignments` | Active assignments |
| GET | `/api/courier/history` | Completed deliveries |
| POST | `/api/courier/orders/{ref}/accept` \| `reject` | Respond to assignment |
| POST | `/api/courier/orders/{ref}/pickup` \| `start` \| `arrive` | Lifecycle progression |
| POST | `/api/courier/orders/{ref}/verify` | **QR proof of delivery** — body `{payload}`; 200 once, `409 qr_reused` after, `400` for invalid/tampered/expired/revoked |
| POST | `/api/courier/orders/{ref}/location` | Telemetry sample for this order |
| POST | `/api/courier/orders/{ref}/exception` \| `fail` | Report problem / mark failed |
| GET | `/api/courier/performance` | Personal delivery metrics |

## Dispatch (DISPATCHER+)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/dispatch/board` | Orders with filters + pagination |
| PATCH | `/api/dispatch/orders/{ref}/courier` | Assign or reassign |
| POST | `/api/dispatch/orders/{ref}/exception` | Log exception |
| GET | `/api/dispatch/exceptions` | Open exceptions |
| POST | `/api/dispatch/exceptions/{id}/resolve` | Resolve |

## Analytics (DISPATCHER+)

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/analytics` | Totals, on-time rate, revenue, zone/courier performance, delay distribution, traffic/weather impact, actual-vs-predicted, live positions, model monitoring |
| GET | `/api/analytics/overview` | Compact KPI set |
| GET | `/api/analytics/monitoring` | Prediction drift, latency, operational MAE |

## ML

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/api/predict` | public (rate limited) | ETA + distance + risk + `factors` + `baseline` + `uncertainty` + `model_version` + `latency_ms` |
| GET | `/api/model` | public | Active metadata (algorithm, metrics, trained_at, version, evaluation basis) |
| GET | `/api/model/versions` | staff | Artifact versions + active |
| POST | `/api/model/activate` | OPS_MANAGER+ | Activate a version |
| POST | `/api/model/retrain` | OPS_MANAGER+ | `{rows, seed}`; trains, registers, reloads |
| GET | `/api/model/monitoring` | staff | Drift report (`days`) |

Prediction example:

```json
{
  "zone": "Indiranagar",
  "prediction": {
    "eta_minutes": 39.6,
    "distance_km": 1.97,
    "confidence_low": 32.8,
    "confidence_high": 46.3,
    "uncertainty": { "low": 32.8, "high": 46.3, "method": "residual_std_band", "calibrated": false },
    "risk_level": "medium",
    "delay_risk": true,
    "factors": [
      { "label": "Jam traffic density", "impact": 4.4, "direction": "delay" },
      { "label": "Stormy weather", "impact": 2.7, "direction": "delay" }
    ],
    "baseline": { "predicted_minutes": 22.5, "travel_minutes": 4.4, "prep_minutes": 16.0 },
    "interaction_residual": 1.0,
    "model": "Gradient Boosting",
    "model_version": "v2026…",
    "evaluation_basis": "synthetic_dataset",
    "latency_ms": 7.8
  }
}
```

## Telemetry

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/api/telemetry` | courier session or `X-Device-Key` | Validates coordinates, timestamps, duplicates, ordering |
| GET | `/api/telemetry/{ref}` | staff/owner | Trail for one order |
| GET/POST | `/api/telemetry/devices` | staff | Register/list devices (keys returned once) |
| POST | `/api/telemetry/purge` | OPS_MANAGER+ | Apply retention |

Sample body: `{ "order_ref": "ZPY-…", "lat": 12.97, "lon": 77.64, "recorded_at": "2026-12-07T10:00:00Z", "device_id": "esp32-01", "source": "device", "event_key": "uuid" }`.

## Payments

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/payments/intent/{ref}` | `503 integration_unavailable` unless Razorpay keys are configured |
| GET | `/api/payments/status` | Configured providers / enabled methods |
| POST | `/api/payments/webhook/razorpay` | Signature-verified; the only path that marks a payment `paid` |

## Admin (SUPER_ADMIN)

`GET/POST /api/admin/users`, `PATCH /api/admin/users/{id}`, `POST /api/admin/users/{id}/reset-password`,
`GET/POST /api/admin/products`, `PATCH/DELETE /api/admin/products/{id}`,
`GET/POST /api/admin/zones`, `PATCH /api/admin/zones/{id}`,
`GET/POST /api/admin/couriers`, `PATCH /api/admin/couriers/{id}`, `POST /api/admin/couriers/{id}/link-user`,
`GET /api/admin/settings`, `PATCH /api/admin/settings/{key}`,
`GET /api/admin/system`, `GET /api/admin/audit`.

## Real-time

`POST /api/realtime/ticket` (`{room}`) → `{ticket, websocket_url, expires_in}`. Connect to `/ws?ticket=…`; tickets are single-use, expire in 30 s and authorise one room. Unexpected disconnects should reconnect with a fresh ticket; clients poll as a fallback.
