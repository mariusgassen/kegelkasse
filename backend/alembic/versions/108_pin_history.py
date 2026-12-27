"""What a club pin is given for, and who had it before

Earlier holders are recovered from the audit log as far as it knows them. It has the day a change was
entered, not the day the pin was handed over, so the dates may need correcting by hand.

Revision ID: 108
Revises: 107
Create Date: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa

revision = '108'
down_revision = '107'
branch_labels = None
depends_on = None


def past_spells(changes, current_id, current_since, left):
    """Everybody who had a pin before, as (member id, name, start, end).

    changes: (day, holder before, holder after), a holder being (id, name). left: when members left the club,
    which takes their pins away without an entry of its own.
    """
    spells = []
    holder = None  # (id, name, start)

    def close(end):
        if holder and holder[0] is not None and (end is None or holder[2] != end):
            spells.append((*holder, end))

    def gone(member_id, start, fallback=None):
        day = left.get(member_id)
        return day if day and (start is None or day >= start) else fallback

    for day, before, after in changes:
        if before[0] != (holder[0] if holder else None):
            if holder:
                close(gone(holder[0], holder[2]))
            holder = (*before, None) if before[0] is not None else None
        if after[0] != before[0]:
            close(day)
            holder = (*after, day) if after[0] is not None else None
    if holder and holder[0] != current_id:
        fits = current_since and (holder[2] is None or current_since >= holder[2])
        close(gone(holder[0], holder[2], current_since if fits else None))
    return spells


def _recover(conn):
    meta = sa.MetaData()
    pins, members, log = (sa.Table(n, meta, autoload_with=conn) for n in ('club_pin', 'regular_member', 'audit_log'))
    past = sa.Table('club_pin_holder', meta, autoload_with=conn)
    day = lambda value: value.date() if value else None  # noqa: E731
    left = {m.id: day(m.deactivated_at) for m in conn.execute(sa.select(members.c.id, members.c.deactivated_at))}
    holder = lambda data: ((data or {}).get('holder_regular_member_id'), (data or {}).get('holder_name') or '?')  # noqa: E731
    for pin in conn.execute(sa.select(pins)).all():
        entries = conn.execute(sa.select(log).where(
            log.c.entity_type == 'club_pin', log.c.entity_id == pin.id, log.c.club_id == pin.club_id).order_by(log.c.id))
        changes = [(day(e.created_at), holder(e.before_data), holder(e.after_data)) for e in entries]
        for member_id, name, start, end in past_spells(changes, pin.holder_regular_member_id, day(pin.assigned_at), left):
            conn.execute(past.insert().values(
                pin_id=pin.id, regular_member_id=member_id if member_id in left else None, name=name, start=start, end=end))


def upgrade():
    op.add_column('club_pin', sa.Column('description', sa.String(), nullable=True))
    op.create_table(
        'club_pin_holder',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('pin_id', sa.Integer(), sa.ForeignKey('club_pin.id', ondelete='CASCADE'), nullable=False),
        sa.Column('regular_member_id', sa.Integer(), sa.ForeignKey('regular_member.id', ondelete='SET NULL'), nullable=True),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('start', sa.Date(), nullable=True),
        sa.Column('end', sa.Date(), nullable=True),
    )
    op.create_index('ix_club_pin_holder_pin_id', 'club_pin_holder', ['pin_id'])
    _recover(op.get_bind())


def downgrade():
    op.drop_table('club_pin_holder')
    op.drop_column('club_pin', 'description')
