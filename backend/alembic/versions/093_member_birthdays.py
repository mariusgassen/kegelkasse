"""Add birth_date and birthday_opt_out to regular_member for birthdays & anniversaries (R5).

Revision ID: 093
Revises: 092
Create Date: 2026-12-13
"""
from alembic import op
import sqlalchemy as sa

revision = '093'
down_revision = '092'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('regular_member', sa.Column('birth_date', sa.Date(), nullable=True))
    op.add_column(
        'regular_member',
        sa.Column('birthday_opt_out', sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade():
    op.drop_column('regular_member', 'birthday_opt_out')
    op.drop_column('regular_member', 'birth_date')
