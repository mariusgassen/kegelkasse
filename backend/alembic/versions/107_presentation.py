"""Slides of a year review draft, and what the TV board shows of them right now

Revision ID: 107
Revises: 106
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '107'
down_revision = '106'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('wrapped_draft', sa.Column('slides', sa.JSON(), nullable=False, server_default='[]'))
    op.add_column('wrapped_draft', sa.Column('on_tv', sa.JSON(), nullable=True))
    op.add_column('wrapped_draft', sa.Column('on_tv_at', sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column('wrapped_draft', 'on_tv_at')
    op.drop_column('wrapped_draft', 'on_tv')
    op.drop_column('wrapped_draft', 'slides')
