# Security

## Threat model summary

| Asset | Threat | Control |
| --- | --- | --- |
| Credentials | offline cracking | Argon2id (`argon2-cffi`), unique salts, no hash ever serialized |
| Sessions | token theft / replay | short access JWT (30 min), rotating refresh (14 d), HttpOnly + SameSite=Lax cookies, reuse detection revokes the token family |
| Privileged endpoints | horizontal/vertical escalation | server-side role checks in `app/api/deps.py`; ownership checks on customer, courier and account routes |
| Delivery proof | forgery, replay, cross-order use | HMAC-SHA256 over `v2|order|nonce`, digest-only storage, expiry, revocation, constant-time compare, atomic single-use claim |
| Payments | spoofed "success" | only a signature-verified Razorpay webhook flips a payment to `paid`; frontend never decides payment state |
| Telemetry | injection / spam | authenticated courier session or per-device key, schema validation, timestamp sanity, duplicate suppression, per-route rate limits |
| Injection | SQL/NoSQL/XSS | SQLAlchemy bound parameters only; React escapes output; no `dangerouslySetInnerHTML` |
| CSRF | cross-site state change | cookies are SameSite=Lax and CORS is an explicit allow-list; mutations require JSON content type |
| Enumeration | user/order discovery | uniform 401s, masked phone numbers on public tracking, no email-existence signal on password reset |
| Secrets | leakage via repo/logs/client | environment only, `.env` git-ignored, redacted logging, no secret in the bundle |

## Implemented controls

- **Password hashing:** Argon2id via `argon2-cffi`; password policy enforced at registration/reset.
- **Sessions:** access + refresh JWTs (`PyJWT`) with `jti`; refresh rotation stores only hashes; reuse of a rotated token revokes the family. Logout revokes the presented refresh token and clears cookies.
- **Cookies:** `HttpOnly`, `SameSite=Lax`, `Secure` when `ZIPPY_COOKIE_SECURE=true`; scoped path.
- **Rate limits:** login, registration, password reset, QR verification and telemetry are throttled (`app/core/ratelimit.py`).
- **Input validation:** Pydantic schemas on every endpoint; enums for traffic, weather, vehicles, statuses; cart and pricing recomputed server-side.
- **Security headers:** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, `Cache-Control: no-store` on API responses.
- **Error envelope:** `{code, message, request_id}`; stack traces are logged, never returned.
- **Audit log:** privileged actions record actor, role, IP, request id, entity and detail.
- **QR hardening:** order-bound tokens, expiry (default 72 h), manual revocation, failed-attempt counting, atomic claim, distinct non-sensitive error codes.
- **Config safety:** production refuses to start without `ZIPPY_SECRET_KEY`; demo seeding and demo passwords are disabled in production.

## Production checklist

- [ ] `ZIPPY_SECRET_KEY` is 64+ random characters, stored in the platform secret store.
- [ ] `ZIPPY_ENV=production`, `ZIPPY_COOKIE_SECURE=true`, `ZIPPY_DEMO_DATA=0`.
- [ ] `ZIPPY_CORS_ORIGINS` lists only real HTTPS origins.
- [ ] TLS terminated at Caddy/reverse proxy; HSTS enabled.
- [ ] PostgreSQL reachable over a private network with a least-privilege user.
- [ ] `python -m app.cli info` shows no demo data and expected integrations.
- [ ] Initial administrator provisioned with `python -m app.cli provision-admin` and the printed password rotated after first login.
- [ ] Razorpay webhook secret configured; webhook URL points at `/api/payments/webhook/razorpay`.
- [ ] Backups scheduled for the database and `backend/app/artifacts` (model versions).
- [ ] Logs shipped off-host; alerting on 5xx rate, login failures, QR failures, drift.
- [ ] `pip-audit` / `npm audit` reviewed; dependency updates applied.
- [ ] Telemetry retention job scheduled (`purge-telemetry`).

## Dependency and vulnerability scanning

CI runs `pip-audit` against `backend/requirements.txt` and the Docker build. It is non-blocking by design (advisory), so findings must be triaged by the owner rather than silently ignored.

## Reporting

Security issues: contact the repository owner privately. Do not open a public issue with exploit details.
