"""Winner preselection from the scores on game templates and games.

`winner_from_score` preselects the best score as the winner when a game is finished (it can still be
changed by hand); `lower_score_wins` makes the lowest score the best one.

Revision ID: 091
Revises: 090
Create Date: 2026-12-14
"""
from alembic import op
import sqlalchemy as sa

revision = '091'
down_revision = '090'
branch_labels = None
depends_on = None


def upgrade():
    for table in ('game_template', 'game'):
        op.add_column(table, sa.Column('winner_from_score', sa.Boolean(), nullable=False, server_default=sa.false()))
        op.add_column(table, sa.Column('lower_score_wins', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    for table in ('game', 'game_template'):
        op.drop_column(table, 'lower_score_wins')
        op.drop_column(table, 'winner_from_score')
