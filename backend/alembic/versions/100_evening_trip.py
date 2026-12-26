"""Link an evening to the Kegelfahrt it was started for

Revision ID: 100
Revises: 099
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '100'
down_revision = '099'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('evening', sa.Column(
        'trip_id', sa.Integer(), sa.ForeignKey('club_trip.id', ondelete='SET NULL'), nullable=True))
    op.create_index('ix_evening_trip_id', 'evening', ['trip_id'])


def downgrade():
    op.drop_index('ix_evening_trip_id', table_name='evening')
    op.drop_column('evening', 'trip_id')
