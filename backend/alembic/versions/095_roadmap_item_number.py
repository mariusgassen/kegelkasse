"""Add ascending item number to roadmap_item and backfill existing rows.

Revision ID: 095
Revises: 094
Create Date: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa

revision = '095'
down_revision = '094'
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()

    op.add_column('roadmap_item', sa.Column('number', sa.Integer(), nullable=True))

    roadmap_table = sa.table(
        'roadmap_item',
        sa.column('id', sa.Integer),
        sa.column('number', sa.Integer),
    )
    rows = bind.execute(sa.select(roadmap_table.c.id).order_by(roadmap_table.c.id.asc())).fetchall()
    for idx, row in enumerate(rows, start=1):
        bind.execute(
            roadmap_table.update().where(roadmap_table.c.id == row.id).values(number=idx)
        )

    if bind.dialect.name == 'postgresql':
        op.execute("CREATE SEQUENCE IF NOT EXISTS roadmap_item_number_seq")
        op.execute(
            "SELECT setval('roadmap_item_number_seq', "
            "COALESCE((SELECT MAX(number) FROM roadmap_item), 0) + 1, false)"
        )
        op.execute("ALTER SEQUENCE roadmap_item_number_seq OWNED BY roadmap_item.number")
        op.alter_column(
            'roadmap_item',
            'number',
            existing_type=sa.Integer(),
            nullable=False,
            server_default=sa.text("nextval('roadmap_item_number_seq')"),
        )
    else:
        with op.batch_alter_table('roadmap_item') as batch_op:
            batch_op.alter_column('number', existing_type=sa.Integer(), nullable=False)

    op.create_index('ix_roadmap_item_number', 'roadmap_item', ['number'], unique=True)


def downgrade():
    op.drop_index('ix_roadmap_item_number', table_name='roadmap_item')
    op.drop_column('roadmap_item', 'number')
    bind = op.get_bind()
    if bind.dialect.name == 'postgresql':
        op.execute("DROP SEQUENCE IF EXISTS roadmap_item_number_seq")
