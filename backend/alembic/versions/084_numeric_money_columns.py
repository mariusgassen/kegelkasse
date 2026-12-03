"""Migrate monetary columns from Float to exact Numeric(10, 2).

Revision ID: 084
Revises: 083
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = '084'
down_revision = '083'
branch_labels = None
depends_on = None

MONEY_COLUMNS: list[tuple[str, str, bool]] = [
    ("member_payment", "amount", False),
    ("payment_request", "amount", False),
    ("club_expense", "amount", False),
    ("penalty_type", "default_amount", True),
    ("penalty_log", "amount", False),
    ("penalty_log", "unit_amount", True),
    ("game_template", "default_loser_penalty", True),
    ("game_template", "per_point_penalty", True),
    ("game", "loser_penalty", True),
    ("game", "per_point_penalty", True),
    ("season_snapshot", "total_penalties", True),
    ("season_snapshot", "total_payments", True),
]


def upgrade():
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    for table_name, col_name, nullable in MONEY_COLUMNS:
        kwargs = {
            "existing_type": sa.Float(),
            "type_": sa.Numeric(10, 2),
            "existing_nullable": nullable,
        }
        if is_pg:
            kwargs["postgresql_using"] = f"ROUND({col_name}::numeric, 2)"
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.alter_column(col_name, **kwargs)


def downgrade():
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    for table_name, col_name, nullable in reversed(MONEY_COLUMNS):
        kwargs = {
            "existing_type": sa.Numeric(10, 2),
            "type_": sa.Float(),
            "existing_nullable": nullable,
        }
        if is_pg:
            kwargs["postgresql_using"] = f"{col_name}::double precision"
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.alter_column(col_name, **kwargs)
