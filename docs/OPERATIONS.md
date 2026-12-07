# Operations runbook

## Daily checks

```bash
python -m app.cli info          # env, integrations, model version, counts
curl -fsS http://127.0.0.1:8000/api/health
```

In the console: **Ops → Overview** (active/delayed, on-time rate, ETA bias, open exceptions), **Analytics → monitoring** (latency, drift, operational MAE).

## Common tasks

| Task | Command / action |
| --- | --- |
| Apply schema changes | `python -m app.cli migrate` (also on startup) |
| Create/rotate administrator | `python -m app.cli provision-admin --email … --name …` |
| Seed demo data (non-production only) | `ZIPPY_DEMO_DATA=1 python -m app.cli seed-demo` |
| Retrain ETA model | `python -m app.cli train --rows 5000 --seed 42` or **Analytics → Retrain** |
| Roll a model back | `POST /api/model/activate {version}` or **Analytics** version list |
| Flush notifications | `python -m app.cli process-notifications` (cron every minute) |
| Purge old telemetry | `python -m app.cli purge-telemetry --days 30` (cron nightly) |
| Reissue a customer pass | `POST /api/orders/{ref}/qr/rotate` |
| Resolve an exception | **Dispatch → Exceptions → Resolve** |
| Disable an account | **Admin → Users → status chip** |
| Change operational settings | **Admin → Settings** (tax rate, delivery fee, SLA buffer, free-delivery threshold) |

## Scheduled jobs

| Job | Frequency | Why |
| --- | --- | --- |
| `process-notifications` | 1 min | Deliver queued email/SMS with retries |
| `purge-telemetry` | nightly | Retention policy (`ZIPPY_TELEMETRY_RETENTION_DAYS`) |
| `train` | weekly/monthly | Refresh model on operational data when real deliveries exist |
| DB backup | daily | Recovery point objective |
| `pip-audit` / `npm audit` | weekly | Dependency risk |

## Incident playbooks

**Elevated 5xx**
1. `docker compose logs -f app` / platform logs; filter `"level": "ERROR"` and the `request_id` from the failing response.
2. Check DB connectivity and disk space.
3. Roll back the image if the error started with a deploy.

**QR verification failing for couriers**
- `400 invalid_signature` → payload corrupted or generated with a rotated key: reissue via `/qr/rotate`.
- `400 qr_expired` → pass older than `ZIPPY_QR_TTL_HOURS`; reissue.
- `409 qr_reused` → already completed; check the order timeline for the verifying courier.
- `429` → rate limit; wait for the window to reset.

**Orders stuck in `ASSIGNED`**
Courier has not accepted. Reassign from **Dispatch** (`PATCH /api/dispatch/orders/{ref}/courier`) or let dispatch rules pick the next available courier.

**Payments show pending**
Online payments require a verified webhook. Check `RAZORPAY_WEBHOOK_SECRET`, the provider dashboard delivery log, and `/api/payments/status`. Never mark an order paid manually.

**Model drift alert**
Compare `/api/model/monitoring` against the training profile. Retrain with real completed deliveries; activate only after the new version's held-out metrics are acceptable.

**Suspected account compromise**
Disable the account (**Admin → Users**), rotate the password via reset, review **Admin → Audit** for that actor, and rotate `ZIPPY_SECRET_KEY` (this invalidates all sessions and delivery passes).

## Monitoring signals worth alerting on

- HTTP 5xx rate and p95 latency.
- Login failures per IP (rate-limit events).
- QR failure rate by code.
- Orders in `IN_TRANSIT` beyond SLA.
- Prediction p95 latency and drift score.
- Queue depth of unsent notifications.
- Disk usage of `db_data` and `app_artifacts`.

## Data handling

- Customer phone numbers are masked on public tracking.
- Telemetry is retained for `ZIPPY_TELEMETRY_RETENTION_DAYS` (default 30).
- Audit rows are append-only in normal operation; deletion requires direct database access.
- Passwords are hashed with Argon2id; never restore a dump into a lower-trust environment without rotating the secret key.
