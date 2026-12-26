"""Expense category and receipts attached to club expenses

Revision ID: 101
Revises: 100
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '101'
down_revision = '100'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('club_expense', sa.Column('category', sa.String(32), nullable=True))
    op.create_table(
        'expense_receipt',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('club_id', sa.Integer(), sa.ForeignKey('club.id', ondelete='CASCADE'), nullable=False),
        sa.Column('expense_id', sa.Integer(), sa.ForeignKey('club_expense.id', ondelete='CASCADE'), nullable=False),
        sa.Column('file_key', sa.String(), nullable=False),
        sa.Column('file_name', sa.String(), nullable=False),
        sa.Column('file_size', sa.Integer(), nullable=False),
        sa.Column('content_type', sa.String(64), nullable=False),
        sa.Column('sha256', sa.String(64), nullable=False),
        sa.Column('uploaded_by', sa.Integer(), sa.ForeignKey('user.id', ondelete='SET NULL'), nullable=True),
        sa.Column('uploaded_by_name', sa.String(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('superseded_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('superseded_by', sa.Integer(), sa.ForeignKey('user.id', ondelete='SET NULL'), nullable=True),
        sa.Column('superseded_by_name', sa.String(), nullable=True),
    )
    op.create_index('ix_expense_receipt_id', 'expense_receipt', ['id'])
    op.create_index('ix_expense_receipt_club_id', 'expense_receipt', ['club_id'])
    op.create_index('ix_expense_receipt_expense_id', 'expense_receipt', ['expense_id'])
    # At most one current receipt per expense; superseded ones stay as the audit trail.
    op.create_index('uq_expense_receipt_current', 'expense_receipt', ['expense_id'], unique=True,
                    postgresql_where=sa.text('superseded_at IS NULL'),
                    sqlite_where=sa.text('superseded_at IS NULL'))


def downgrade():
    op.drop_table('expense_receipt')
    op.drop_column('club_expense', 'category')
