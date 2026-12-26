"""Recurring evenings: a series keeps creating its evenings a few months ahead (R61).

Revision ID: 097
Revises: 096
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '097'
down_revision = '096'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'evening_series',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('club_id', sa.Integer(), sa.ForeignKey('club.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('repeat', sa.String(), nullable=False),
        sa.Column('start_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('until', sa.Date(), nullable=True),
        sa.Column('generated_until', sa.Date(), nullable=True),
        sa.Column('venue', sa.String(), nullable=True),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('guest_requests_enabled', sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column('is_ended', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('user.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.add_column('scheduled_evening', sa.Column(
        'series_id', sa.Integer(), sa.ForeignKey('evening_series.id', ondelete='SET NULL'), nullable=True))


def downgrade():
    op.drop_column('scheduled_evening', 'series_id')
    op.drop_table('evening_series')
