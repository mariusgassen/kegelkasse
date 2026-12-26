"""Add completed_at timestamp to roadmap_item and backfill completed rows.

Revision ID: 098
Revises: 095
Create Date: 2026-12-26

Note: Parallel work on Roadmap #61 reserves revisions 096 (date_polls) and 097
(evening_series). Once those land on main, update down_revision from '095' to
'097' before merging this PR.
"""
from alembic import op
import sqlalchemy as sa

revision = '098'
down_revision = '095'
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()

    op.add_column('roadmap_item', sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True))

    roadmap_table = sa.table(
        'roadmap_item',
        sa.column('status', sa.String),
        sa.column('completed_at', sa.DateTime(timezone=True)),
        sa.column('updated_at', sa.DateTime(timezone=True)),
        sa.column('created_at', sa.DateTime(timezone=True)),
    )
    bind.execute(
        roadmap_table.update()
        .where(roadmap_table.c.status == 'completed')
        .where(roadmap_table.c.completed_at.is_(None))
        .values(completed_at=sa.func.coalesce(roadmap_table.c.updated_at, roadmap_table.c.created_at))
    )

    op.create_index('ix_roadmap_item_completed_at', 'roadmap_item', ['completed_at'], unique=False)


def downgrade():
    op.drop_index('ix_roadmap_item_completed_at', table_name='roadmap_item')
    op.drop_column('roadmap_item', 'completed_at')
