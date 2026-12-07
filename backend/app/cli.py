"""Operational CLI for Zippy Delivery.

Examples:
    python -m app.cli migrate
    python -m app.cli provision-admin --email admin@example.com --name "Ops Lead"
    python -m app.cli seed-demo
    python -m app.cli train --rows 5000 --seed 42
    python -m app.cli process-notifications
    python -m app.cli purge-telemetry --days 30
"""
from __future__ import annotations

import argparse
import secrets
import sys

from app.core.settings import settings
from app.db import SessionLocal
from app.models import User


def _db():
    return SessionLocal()


def cmd_migrate(_: argparse.Namespace) -> int:
    from app.migrate import run_migrations

    run_migrations()
    print("Migrations applied.")
    return 0


def cmd_seed(_: argparse.Namespace) -> int:
    from app.migrate import run_migrations
    from app.services import bootstrap

    run_migrations()
    db = _db()
    try:
        summary = bootstrap.seed_all(db)
    finally:
        db.close()
    print(f"Reference data ready. Demo orders seeded: {summary['seeded_orders']}")
    if summary["demo_accounts"]:
        print("Development demo accounts (change these before sharing):")
        for account in summary["demo_accounts"]:
            print(f"  {account['role']:<14} {account['email']:<24} {account['password']}")
    return 0


def cmd_provision_admin(args: argparse.Namespace) -> int:
    from app.core.security import hash_password, password_problems
    from app.migrate import run_migrations

    run_migrations()
    password = args.password or secrets.token_urlsafe(18)
    problems = password_problems(password)
    if problems:
        print("Password rejected: " + " ".join(problems), file=sys.stderr)
        return 2
    db = _db()
    try:
        email = args.email.lower().strip()
        user = db.query(User).filter(User.email == email).first()
        if user is not None:
            user.role = "SUPER_ADMIN"
            user.password_hash = hash_password(password)
            user.is_active = True
            user.must_change_password = True
            db.commit()
            print(f"Existing account {email} promoted to SUPER_ADMIN and password rotated.")
        else:
            user = User(
                email=email,
                name=args.name,
                role="SUPER_ADMIN",
                password_hash=hash_password(password),
                must_change_password=True,
            )
            db.add(user)
            db.commit()
            print(f"Provisioned SUPER_ADMIN {email}.")
        print(f"Temporary password: {password}")
        print("Sign in and change it immediately.")
    finally:
        db.close()
    return 0


def cmd_train(args: argparse.Namespace) -> int:
    from app.ml import registry
    from app.ml.engine import get_engine
    from app.ml.train_model import train_and_save

    metadata = train_and_save(rows=args.rows, seed=args.seed)
    get_engine().reload()
    db = _db()
    try:
        registry.sync_database(db, metadata)
    finally:
        db.close()
    print(f"Version {metadata['version']} trained with {metadata['best_model']}")
    print(
        "Held-out (synthetic) metrics — MAE {mae} / RMSE {rmse} / R2 {r2}".format(
            **metadata["metrics"]
        )
    )
    return 0


def cmd_notifications(_: argparse.Namespace) -> int:
    from app.services import notifications

    db = _db()
    try:
        counts = notifications.process_pending(db)
    finally:
        db.close()
    print(f"Processed: {counts}")
    return 0


def cmd_purge(args: argparse.Namespace) -> int:
    from app.services import telemetry

    db = _db()
    try:
        deleted = telemetry.purge(db, days=args.days)
    finally:
        db.close()
    print(f"Deleted {deleted} telemetry rows older than {args.days} days.")
    return 0


def cmd_info(_: argparse.Namespace) -> int:
    from app.models import Order

    db = _db()
    try:
        print(f"Environment : {settings.env}")
        print(f"Database    : {settings.database_url}")
        print(f"Orders      : {db.query(Order).count()}")
        print(f"Payments    : {'configured' if settings.payments_configured else 'not configured'}")
        print(f"Email       : {'configured' if settings.email_configured else 'not configured'}")
        print(f"SMS         : {'configured' if settings.sms_configured else 'not configured'}")
    finally:
        db.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Zippy Delivery operations CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("migrate", help="Apply database migrations").set_defaults(func=cmd_migrate)
    sub.add_parser("seed-demo", help="Seed reference data and demo records").set_defaults(func=cmd_seed)

    provision = sub.add_parser("provision-admin", help="Create or rotate the initial administrator")
    provision.add_argument("--email", required=True)
    provision.add_argument("--name", default="Zippy Administrator")
    provision.add_argument("--password", default="")
    provision.set_defaults(func=cmd_provision_admin)

    train = sub.add_parser("train", help="Train and register a new ETA model version")
    train.add_argument("--rows", type=int, default=5000)
    train.add_argument("--seed", type=int, default=42)
    train.set_defaults(func=cmd_train)

    sub.add_parser("process-notifications", help="Flush queued email/SMS notifications").set_defaults(
        func=cmd_notifications
    )

    purge = sub.add_parser("purge-telemetry", help="Delete old telemetry rows")
    purge.add_argument("--days", type=int, default=settings.telemetry_retention_days)
    purge.set_defaults(func=cmd_purge)

    sub.add_parser("info", help="Print deployment/integration status").set_defaults(func=cmd_info)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
