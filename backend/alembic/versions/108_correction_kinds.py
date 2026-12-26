"""Tell corrections apart: opening balance, evenings from paper, corrections

Existing entries stay unsorted on purpose: only the treasurer knows what each of them stands for.

Revision ID: 108
Revises: 107
Create Date: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa

revision = '108'
down_revision = '107'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('penalty_log', sa.Column('correction_kind', sa.String(16), nullable=True))
    op.add_column('evening', sa.Column('absence_base', sa.Numeric(10, 2), nullable=True))


def downgrade():
    op.drop_column('evening', 'absence_base')
    op.drop_column('penalty_log', 'correction_kind')
