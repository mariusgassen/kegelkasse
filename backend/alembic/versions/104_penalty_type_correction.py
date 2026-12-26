"""Mark penalty types that carry over sums or correct them instead of standing for an offence

Revision ID: 104
Revises: 103
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '104'
down_revision = '103'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('penalty_type', sa.Column('is_correction', sa.Boolean(), nullable=False, server_default='false'))
    # The name clubs used by hand for sums from paper
    op.execute("UPDATE penalty_type SET is_correction = true WHERE lower(trim(name)) = 'nachtrag'")


def downgrade():
    op.drop_column('penalty_type', 'is_correction')
