"""Marketplace schema: stores, categories, reviews, wishlists, inventory, refunds.

Additive and idempotent, like 0001: missing tables are created and missing
columns are added. No table or row is dropped or rewritten.
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_marketplace"
down_revision = "0001_platform_schema"
branch_labels = None
depends_on = None

PRODUCT_COLUMNS = [
    ("store_id", sa.Column("store_id", sa.String(60), nullable=False, server_default=sa.text("''"))),
    ("category_slug", sa.Column("category_slug", sa.String(60), nullable=False, server_default=sa.text("'groceries'"))),
    ("brand", sa.Column("brand", sa.String(80), nullable=False, server_default=sa.text("'Zippy'"))),
    ("sku", sa.Column("sku", sa.String(80), nullable=False, server_default=sa.text("''"))),
    ("unit", sa.Column("unit", sa.String(40), nullable=False, server_default=sa.text("'1 pack'"))),
    ("mrp", sa.Column("mrp", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("low_stock_threshold", sa.Column("low_stock_threshold", sa.Integer(), nullable=False, server_default=sa.text("5"))),
    ("rating", sa.Column("rating", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("review_count", sa.Column("review_count", sa.Integer(), nullable=False, server_default=sa.text("0"))),
]

ORDER_COLUMNS = [
    ("store_id", sa.Column("store_id", sa.String(60), nullable=False, server_default=sa.text("''"))),
    ("store_name", sa.Column("store_name", sa.String(120), nullable=False, server_default=sa.text("''"))),
    ("discount", sa.Column("discount", sa.Float(), nullable=False, server_default=sa.text("0"))),
    ("offer_code", sa.Column("offer_code", sa.String(40), nullable=False, server_default=sa.text("''"))),
    ("merchant_accepted_at", sa.Column("merchant_accepted_at", sa.DateTime(), nullable=True)),
    ("packed_at", sa.Column("packed_at", sa.DateTime(), nullable=True)),
    ("rejection_reason", sa.Column("rejection_reason", sa.String(200), nullable=False, server_default=sa.text("''"))),
]

ADDRESS_COLUMNS = [
    ("landmark", sa.Column("landmark", sa.String(120), nullable=False, server_default=sa.text("''"))),
    ("pincode", sa.Column("pincode", sa.String(12), nullable=False, server_default=sa.text("''"))),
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

    for table_name, additions in (
        ("products", PRODUCT_COLUMNS),
        ("orders", ORDER_COLUMNS),
        ("addresses", ADDRESS_COLUMNS),
    ):
        if table_name not in _table_names(bind):
            continue
        columns = {column["name"] for column in sa.inspect(bind).get_columns(table_name)}
        missing = [(name, column) for name, column in additions if name not in columns]
        if missing:
            with op.batch_alter_table(table_name, recreate="always") as batch:
                for _, column in missing:
                    batch.add_column(column)

    if "products" in _table_names(bind):
        indexes = {index["name"] for index in sa.inspect(bind).get_indexes("products")}
        for name, columns_ in (
            ("ix_products_store_id", ["store_id"]),
            ("ix_products_category_slug", ["category_slug"]),
        ):
            if name not in indexes:
                try:
                    op.create_index(name, "products", columns_, unique=False)
                except Exception:  # pragma: no cover - index may already exist
                    pass


def downgrade() -> None:
    # Additive release: dropping marketplace tables would destroy merchant data.
    pass
