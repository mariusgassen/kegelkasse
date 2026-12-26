"""Earlier spells of membership of whoever left and came back

Revision ID: 106
Revises: 105
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '106'
down_revision = '105'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('regular_member', sa.Column('past_memberships', sa.JSON(), nullable=False, server_default='[]'))


def downgrade():
    op.drop_column('regular_member', 'past_memberships')
