"""Add joined_at timestamp to regular_member for promoted guests.

Revision ID: 089
Revises: 088
Create Date: 2026-12-12
"""
from alembic import op
import sqlalchemy as sa

revision = '089'
down_revision = '088'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('regular_member', sa.Column('joined_at', sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('regular_member', 'joined_at')
