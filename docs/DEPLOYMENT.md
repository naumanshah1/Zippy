# Deployment

## Local

```bash
python -m venv .venv && .venv\Scripts\activate      # Windows
pip install -r backend/requirements-dev.txt
npm --prefix frontend install
python run.py
```

`run.py` builds the SPA if `frontend/dist` is missing and serves API + SPA on `127.0.0.1:8000`. Use `python run.py --dev` for Vite HMR on `:5173`.

## Docker (single host)

```bash
cp .env.example .env
# set ZIPPY_SECRET_KEY, POSTGRES_PASSWORD, APP_DOMAIN, ZIPPY_CORS_ORIGINS=https://<domain>
docker compose up -d --build
docker compose logs -f app
```

What the compose stack provides:

- `db` — PostgreSQL 16 with a named volume and `pg_isready` healthcheck.
- `app` — the multi-stage image (Node build → Python runtime, non-root user, healthcheck). Runs migrations and seeds reference data on startup; demo seeding is disabled because `ZIPPY_ENV=production`.
- `proxy` — Caddy with automatic TLS for `APP_DOMAIN`, security headers, and reverse proxy to `app:8000`.
- Volumes: `db_data` (database), `app_data`, `app_artifacts` (model versions).

First administrator:

```bash
docker compose exec app python -m app.cli provision-admin --email ops@yourcompany.com --name "Ops Lead"
# copy the printed password; rotate after first login
```

Verify:

```bash
curl -fsS https://<domain>/api/health
curl -fsS https://<domain>/api/config | head
docker compose exec app python -m app.cli info
```

## Managed platform (Render / Railway / Fly.io / ECS)

1. Build the image from the repository `Dockerfile` (no build args needed).
2. Provision PostgreSQL; set `ZIPPY_DATABASE_URL=postgresql+psycopg://user:pass@host:5432/db`.
3. Set environment variables from `.env.example`; at minimum `ZIPPY_ENV=production`, `ZIPPY_SECRET_KEY`, `ZIPPY_COOKIE_SECURE=true`, `ZIPPY_CORS_ORIGINS`.
4. Mount a persistent volume at `/app/backend/app/artifacts` (model versions) and `/app/backend/app/data` if you keep SQLite locally.
5. Expose port 8000; terminate TLS at the platform proxy.
6. Run `provision-admin` once, then `python -m app.cli train` to produce a versioned model artifact.
7. Healthcheck path `/api/health`; start period ≥ 25 s to allow migrations.

## Database

```bash
# Apply migrations (also automatic at startup; never drops data)
python -m app.cli migrate

# PostgreSQL URL form
ZIPPY_DATABASE_URL=postgresql+psycopg://zippy:secret@localhost:5432/zippy python -m app.cli migrate
```

Migration `0001_platform_schema` is idempotent and metadata-driven: it creates missing tables and adds missing columns to legacy tables. It never deletes rows or resets orders.

Backups: `pg_dump` on a schedule plus the artifacts volume. Restore is the reverse; no application-specific restore step is required.

## Updates

```bash
git pull
docker compose build app
docker compose up -d app
```

Migrations run during startup. Keep the previous image tag for rollback; schema changes in this release are additive.

## CI/CD

`.github/workflows/ci.yml` runs on push/PR:

1. Backend: install → `ruff check app tests` → `pytest tests -q` (32 tests).
2. Frontend: `npm ci` → `npm run lint` → `npm run build`.
3. Dependency audit: `pip-audit` (advisory, non-blocking).
4. Docker image build (Buildx cache).

The `deploy` job only runs on manual dispatch of `main` and only proceeds when `DEPLOY_HOST` is configured in the `production` environment. No automatic production deploy is wired; add your provider's release step there after review.

## Rollback

1. Re-deploy the previous image tag.
2. Restore the database dump only if a destructive migration was applied (none in this release).
3. Restore the artifacts volume if you roll back a model version; alternatively `POST /api/model/activate` with the previous version.

## Scaling

- Run multiple app replicas behind the proxy; sessions are stateless (JWT + DB-backed refresh tokens).
- Move rate limiting and WebSocket fan-out to Redis before horizontal scaling (see `docs/ARCHITECTURE.md`).
- Use a managed PostgreSQL with connection pooling; the app opens short-lived sessions per request.
