"""Add king_prediction table for Königs-Tippspiel (R4).

Revision ID: 090
Revises: 089
Create Date: 2026-12-12
"""
from alembic import op
import sqlalchemy as sa

revision = '090'
down_revision = '089'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'king_prediction',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('club_id', sa.Integer(), sa.ForeignKey('club.id', ondelete='CASCADE'), nullable=False),
        sa.Column('scheduled_evening_id', sa.Integer(), sa.ForeignKey('scheduled_evening.id', ondelete='CASCADE'), nullable=True),
        sa.Column('evening_id', sa.Integer(), sa.ForeignKey('evening.id', ondelete='CASCADE'), nullable=True),
        sa.Column('predictor_member_id', sa.Integer(), sa.ForeignKey('regular_member.id', ondelete='CASCADE'), nullable=False),
        sa.Column('predicted_member_id', sa.Integer(), sa.ForeignKey('regular_member.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_by_user_id', sa.Integer(), sa.ForeignKey('user.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint('evening_id', 'predictor_member_id', name='uq_king_pred_evening_member'),
        sa.UniqueConstraint('scheduled_evening_id', 'predictor_member_id', name='uq_king_pred_schedule_member'),
    )
    op.create_index('ix_king_prediction_id', 'king_prediction', ['id'])
    op.create_index('ix_king_prediction_club_id', 'king_prediction', ['club_id'])
    op.create_index('ix_king_prediction_scheduled_evening_id', 'king_prediction', ['scheduled_evening_id'])
    op.create_index('ix_king_prediction_evening_id', 'king_prediction', ['evening_id'])
    op.create_index('ix_king_prediction_predictor_member_id', 'king_prediction', ['predictor_member_id'])


def downgrade():
    op.drop_index('ix_king_prediction_predictor_member_id', table_name='king_prediction')
    op.drop_index('ix_king_prediction_evening_id', table_name='king_prediction')
    op.drop_index('ix_king_prediction_scheduled_evening_id', table_name='king_prediction')
    op.drop_index('ix_king_prediction_club_id', table_name='king_prediction')
    op.drop_index('ix_king_prediction_id', table_name='king_prediction')
    op.drop_table('king_prediction')
