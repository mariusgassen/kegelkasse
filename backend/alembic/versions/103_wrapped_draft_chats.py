"""Several drafts per year review, each with its own conversation

Revision ID: 103
Revises: 102
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '103'
down_revision = '102'
branch_labels = None
depends_on = None


def upgrade():
    op.drop_constraint('uq_wrapped_draft_club_year', 'wrapped_draft', type_='unique')
    op.create_index('ix_wrapped_draft_club_year', 'wrapped_draft', ['club_id', 'year'])
    op.add_column('wrapped_draft', sa.Column('title', sa.String(80), nullable=False, server_default='Entwurf 1'))
    op.add_column('wrapped_draft', sa.Column('messages', sa.JSON(), nullable=False, server_default='[]'))
    # Unknown for the drafts written before
    op.add_column('wrapped_draft', sa.Column(
        'created_by', sa.Integer(), sa.ForeignKey('user.id', ondelete='SET NULL'), nullable=True))


def downgrade():
    # One draft per year again: keep the latest
    op.execute("""
        DELETE FROM wrapped_draft a USING wrapped_draft b
        WHERE a.club_id = b.club_id AND a.year = b.year AND a.id < b.id
    """)
    op.drop_column('wrapped_draft', 'created_by')
    op.drop_column('wrapped_draft', 'messages')
    op.drop_column('wrapped_draft', 'title')
    op.drop_index('ix_wrapped_draft_club_year', 'wrapped_draft')
    op.create_unique_constraint('uq_wrapped_draft_club_year', 'wrapped_draft', ['club_id', 'year'])
