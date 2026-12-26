"""Create trip_rsvp table: answers of members to a Kegelfahrt

Revision ID: 099
Revises: 098
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '099'
down_revision = '098'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'trip_rsvp',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('trip_id', sa.Integer(), sa.ForeignKey('club_trip.id', ondelete='CASCADE'), nullable=False),
        sa.Column('regular_member_id', sa.Integer(),
                  sa.ForeignKey('regular_member.id', ondelete='CASCADE'), nullable=False),
        sa.Column('status', sa.String(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint('trip_id', 'regular_member_id', name='uq_trip_rsvp_member'),
    )
    op.create_index('ix_trip_rsvp_regular_member_id', 'trip_rsvp', ['regular_member_id'])


def downgrade():
    op.drop_index('ix_trip_rsvp_regular_member_id', table_name='trip_rsvp')
    op.drop_table('trip_rsvp')
