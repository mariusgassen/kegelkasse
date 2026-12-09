"""Remember when an approved guest was reminded of their evening.

Revision ID: 085
Revises: 084
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = '085'
down_revision = '084'
branch_labels = None
depends_on = None


def upgrade():
    # NULL = not reminded yet; keeps the daily job and the manual trigger from mailing twice
    op.add_column('guest_request', sa.Column('reminded_at', sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('guest_request', 'reminded_at')
