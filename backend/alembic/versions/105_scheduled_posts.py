"""Announcements that go out later, and the year review draft one came from

Revision ID: 105
Revises: 104
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '105'
down_revision = '104'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('club_announcement', sa.Column('publish_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('wrapped_draft', sa.Column(
        'announcement_id', sa.Integer(), sa.ForeignKey('club_announcement.id', ondelete='SET NULL'), nullable=True))


def downgrade():
    op.drop_column('wrapped_draft', 'announcement_id')
    # Without the date they would all be out at once
    op.execute("UPDATE club_announcement SET is_deleted = true WHERE publish_at IS NOT NULL")
    op.drop_column('club_announcement', 'publish_at')
