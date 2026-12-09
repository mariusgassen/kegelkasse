"""Contact email on the roster entry, so guests without an account can be reached.

Revision ID: 086
Revises: 085
Create Date: 2026-12-09
"""
from alembic import op
import sqlalchemy as sa

revision = '086'
down_revision = '085'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('regular_member', sa.Column('email', sa.String(), nullable=True))
    # Guests accepted so far gave their address in the request form — keep it on the roster entry
    op.execute("""
        UPDATE regular_member rm SET email = lower(gr.email)
        FROM guest_request gr
        JOIN scheduled_evening_guest seg ON seg.id = gr.guest_id
        WHERE seg.regular_member_id = rm.id AND gr.status = 'approved' AND rm.email IS NULL
    """)


def downgrade():
    op.drop_column('regular_member', 'email')
