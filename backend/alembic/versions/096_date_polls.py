"""Date polls: poll options can carry a date (range) and remember what was created from them (R61).

Revision ID: 096
Revises: 095
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '096'
down_revision = '095'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('poll_option', sa.Column('date', sa.Date(), nullable=True))
    op.add_column('poll_option', sa.Column('end_date', sa.Date(), nullable=True))
    op.add_column('poll_option', sa.Column(
        'scheduled_evening_id', sa.Integer(),
        sa.ForeignKey('scheduled_evening.id', ondelete='SET NULL'), nullable=True))
    op.add_column('poll_option', sa.Column(
        'trip_id', sa.Integer(),
        sa.ForeignKey('club_trip.id', ondelete='SET NULL'), nullable=True))


def downgrade():
    op.drop_column('poll_option', 'trip_id')
    op.drop_column('poll_option', 'scheduled_evening_id')
    op.drop_column('poll_option', 'end_date')
    op.drop_column('poll_option', 'date')
