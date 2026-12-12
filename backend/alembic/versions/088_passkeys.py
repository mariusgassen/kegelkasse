"""Add user_passkey and webauthn_challenge tables for WebAuthn passkeys.

Revision ID: 088
Revises: 087
Create Date: 2026-12-12
"""
from alembic import op
import sqlalchemy as sa

revision = '088'
down_revision = '087'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'user_passkey',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('user.id', ondelete='CASCADE'), nullable=False),
        sa.Column('credential_id', sa.String(length=512), nullable=False),
        sa.Column('public_key', sa.LargeBinary(), nullable=False),
        sa.Column('sign_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('rp_id', sa.String(length=255), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('transports', sa.String(length=255), nullable=True),
        sa.Column('aaguid', sa.String(length=64), nullable=True),
        sa.Column('backup_eligible', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('backup_state', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('last_used_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_user_passkey_id', 'user_passkey', ['id'])
    op.create_index('ix_user_passkey_user_id', 'user_passkey', ['user_id'])
    op.create_index('ix_user_passkey_credential_id', 'user_passkey', ['credential_id'], unique=True)

    op.create_table(
        'webauthn_challenge',
        sa.Column('id', sa.String(length=36), primary_key=True),
        sa.Column('challenge', sa.String(length=128), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('user.id', ondelete='CASCADE'), nullable=True),
        sa.Column('flow', sa.String(length=16), nullable=False),
        sa.Column('rp_id', sa.String(length=255), nullable=False),
        sa.Column('origin', sa.String(length=255), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index('ix_webauthn_challenge_challenge', 'webauthn_challenge', ['challenge'], unique=True)
    op.create_index('ix_webauthn_challenge_user_id', 'webauthn_challenge', ['user_id'])
    op.create_index('ix_webauthn_challenge_expires_at', 'webauthn_challenge', ['expires_at'])


def downgrade():
    op.drop_index('ix_webauthn_challenge_expires_at', table_name='webauthn_challenge')
    op.drop_index('ix_webauthn_challenge_user_id', table_name='webauthn_challenge')
    op.drop_index('ix_webauthn_challenge_challenge', table_name='webauthn_challenge')
    op.drop_table('webauthn_challenge')

    op.drop_index('ix_user_passkey_credential_id', table_name='user_passkey')
    op.drop_index('ix_user_passkey_user_id', table_name='user_passkey')
    op.drop_index('ix_user_passkey_id', table_name='user_passkey')
    op.drop_table('user_passkey')
