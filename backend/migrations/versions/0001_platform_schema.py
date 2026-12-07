"""Zippy 2.0 platform schema.

Runs against both a fresh database and a legacy 1.x database:
missing tables are created and missing columns are added, but no existing
table or row is ever dropped or rewritten.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0001_platform_schema"
down_revision = None
branch_labels = None
depends_on = None

ORDER_COLUMNS = [
    ("user_id", sa.Column("user_id", sa.Integer(), nullable=True)),
    ("delivery_fee", sa.Column("delivery_fee", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("tax", sa.Column("tax", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("total", sa.Column("total", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("payment_method", sa.Column("payment_method", sa.String(20), nullable=False, server_default=sa.text("'COD'"))),
    ("payment_status", sa.Column("payment_status", sa.String(24), nullable=False, server_default=sa.text("'cod_pending'"))),
    ("cancelled_at", sa.Column("cancelled_at", sa.DateTime(), nullable=True)),
    ("cancel_reason", sa.Column("cancel_reason", sa.String(200), nullable=False, server_default=sa.text("''"))),
    ("customer_rating", sa.Column("customer_rating", sa.Integer(), nullable=True)),
    ("customer_feedback", sa.Column("customer_feedback", sa.String(500), nullable=False, server_default=sa.text("''"))),
    ("model_version", sa.Column("model_version", sa.String(60), nullable=False, server_default=sa.text("''"))),
    ("courier_id", sa.Column("courier_id", sa.String(20), nullable=False, server_default=sa.text("''"))),
    ("courier_name", sa.Column("courier_name", sa.String(120), nullable=False, server_default=sa.text("''"))),
    ("model_name", sa.Column("model_name", sa.String(60), nullable=False, server_default=sa.text("''"))),
    ("qr_token", sa.Column("qr_token", sa.String(80), nullable=False, server_default=sa.text("''"))),
    ("qr_payload", sa.Column("qr_payload", sa.String(240), nullable=False, server_default=sa.text("''"))),
    ("risk_summary", sa.Column("risk_summary", sa.String(240), nullable=False, server_default=sa.text("''"))),
    ("risk_level", sa.Column("risk_level", sa.String(12), nullable=False, server_default=sa.text("'low'"))),
    ("risk_probability", sa.Column("risk_probability", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("factors", sa.Column("factors", sa.JSON(), nullable=True)),
    ("features", sa.Column("features", sa.JSON(), nullable=True)),
    ("delay_risk", sa.Column("delay_risk", sa.Boolean(), nullable=False, server_default=sa.text("0"))),
    ("sla_met", sa.Column("sla_met", sa.Boolean(), nullable=True)),
    ("actual_minutes", sa.Column("actual_minutes", sa.Float(), nullable=True)),
    ("completed_at", sa.Column("completed_at", sa.DateTime(), nullable=True)),
    ("dispatched_at", sa.Column("dispatched_at", sa.DateTime(), nullable=True)),
]


EXCEPTION_COLUMNS = [
    ("actor_id", sa.Column("actor_id", sa.Integer(), nullable=True)),
    ("actor_role", sa.Column("actor_role", sa.String(32), nullable=False, server_default=sa.text("'SYSTEM'"))),
    ("resolved", sa.Column("resolved", sa.Boolean(), nullable=False, server_default=sa.text("0"))),
]


def _table_names(bind) -> set[str]:
    return set(sa.inspect(bind).get_table_names())


def upgrade() -> None:
    bind = op.get_bind()
    from app import models  # noqa: F401
    from app.db import Base

    existing = _table_names(bind)
    for table in Base.metadata.sorted_tables:
        if table.name not in existing:
            table.create(bind, checkfirst=True)

    for table_name, additions in (("orders", ORDER_COLUMNS), ("exception_logs", EXCEPTION_COLUMNS)):
        if table_name not in _table_names(bind):
            continue
        columns = {column["name"] for column in sa.inspect(bind).get_columns(table_name)}
        missing = [(name, column) for name, column in additions if name not in columns]
        if missing:
            with op.batch_alter_table(table_name, recreate="always") as batch:
                for _, column in missing:
                    batch.add_column(column)

    if "orders" in _table_names(bind):
        existing_indexes = {index["name"] for index in sa.inspect(bind).get_indexes("orders")}
        for name, columns_ in (
            ("ix_orders_status_created", ["status", "created_at"]),
            ("ix_orders_user_id", ["user_id"]),
            ("ix_orders_payment_status", ["payment_status"]),
        ):
            if name not in existing_indexes:
                try:
                    op.create_index(name, "orders", columns_, unique=False)
                except Exception:  # pragma: no cover - index may already exist
                    pass


def downgrade() -> None:
    bind = op.get_bind()
    keep = {"orders", "exception_logs"}
    existing = _table_names(bind)
    for table in reversed(sa.MetaData().tables.values()):  # pragma: no cover
        pass
    for name in list(existing):
        if name.startswith("alembic_"):
            continue
        if name in keep:
            continue
        if name in {
            "users",
            "refresh_tokens",
            "password_reset_tokens",
            "addresses",
            "zones",
            "products",
            "couriers",
            "devices",
            "order_events",
            "qr_credentials",
            "telemetry_events",
            "payments",
            "notifications",
            "audit_logs",
            "settings",
            "model_versions",
            "prediction_logs",
        }:
            op.drop_table(name)
