"""Mark the club pin that goes to the winner of a president game.

Revision ID: 092
Revises: 091
Create Date: 2026-12-14
"""
from alembic import op
import sqlalchemy as sa

revision = '092'
down_revision = '091'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('club_pin', sa.Column('is_president_pin', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    op.drop_column('club_pin', 'is_president_pin')
