"""Manuscript for presenting the year review

Revision ID: 102
Revises: 101
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '102'
down_revision = '101'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'wrapped_draft',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('club_id', sa.Integer(), sa.ForeignKey('club.id', ondelete='CASCADE'), nullable=False),
        sa.Column('year', sa.Integer(), nullable=False),
        sa.Column('text', sa.Text(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint('club_id', 'year', name='uq_wrapped_draft_club_year'),
    )


def downgrade():
    op.drop_table('wrapped_draft')
