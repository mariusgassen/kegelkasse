"""One address per person: regular_member.email is it, user.email only mirrors it (and may be empty).

Revision ID: 087
Revises: 086
Create Date: 2026-12-09
"""
from alembic import op

revision = '087'
down_revision = '086'
branch_labels = None
depends_on = None


def upgrade():
    # No more generated placeholder addresses — an account without an address has none
    op.alter_column('user', 'email', nullable=True)
    op.execute("UPDATE \"user\" SET email = NULL WHERE lower(email) LIKE '%@kegelkasse.internal'")
    # The address of an account moves onto the person it belongs to
    op.execute("""
        UPDATE regular_member rm SET email = lower(u.email)
        FROM "user" u
        WHERE u.regular_member_id = rm.id AND u.email IS NOT NULL AND rm.email IS NULL
    """)


def downgrade():
    # Placeholders cannot be restored faithfully; give address-less accounts a unique one again
    op.execute("UPDATE \"user\" SET email = 'member_' || id || '@kegelkasse.internal' WHERE email IS NULL")
    op.alter_column('user', 'email', nullable=False)
