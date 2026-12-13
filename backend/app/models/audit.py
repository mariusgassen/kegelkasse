"""Kassenprüfung — a frozen treasury report for a period, signed off by the club's auditors."""
from sqlalchemy import Column, Index, Integer, String, Boolean, Date, DateTime, ForeignKey, JSON, Text, UniqueConstraint, event
from sqlalchemy.sql import func

from core.database import Base


class TreasuryAudit(Base):
    """One audit of the treasury for ``period_start``–``period_end`` (inclusive).

    ``snapshot`` is computed once at creation and never recomputed: it is the record the
    auditors signed, so a later edit to a booking must not silently change what they approved.
    Changes made after the audit show up in the *next* audit's edit/delete lists instead.
    """
    __tablename__ = "treasury_audit"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String, nullable=True)
    period_start = Column(Date(), nullable=False)
    period_end = Column(Date(), nullable=False)
    snapshot = Column(JSON, nullable=False)
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class TreasuryAuditSignature(Base):
    """An auditor's verdict on an audit — approval or an objection, with an optional remark."""
    __tablename__ = "treasury_audit_signature"
    id = Column(Integer, primary_key=True, index=True)
    audit_id = Column(Integer, ForeignKey("treasury_audit.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    signer_name = Column(String, nullable=False)  # frozen display name, survives renames/unlinking
    approved = Column(Boolean, nullable=False)
    note = Column(Text, nullable=True)
    signed_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (UniqueConstraint("audit_id", "user_id", name="uq_treasury_audit_signature_user"),)


class AuditLog(Base):
    """Append-only admin audit log recording mutations to bookings, penalties, settings, and members."""
    __tablename__ = "audit_log"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_user_id = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    actor_name = Column(String, nullable=False)
    category = Column(String(32), nullable=False, index=True)  # treasury | penalty | settings | member
    action = Column(String(64), nullable=False, index=True)
    entity_type = Column(String(48), nullable=False, index=True)
    entity_id = Column(Integer, nullable=True, index=True)
    summary = Column(String, nullable=False)
    before_data = Column(JSON, nullable=True)
    after_data = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)

    __table_args__ = (
        Index("ix_audit_log_club_created", "club_id", "created_at"),
        Index("ix_audit_log_club_category", "club_id", "category"),
    )


@event.listens_for(AuditLog, "before_update")
def _prevent_audit_log_update(_mapper, _connection, _target):
    raise ValueError("AuditLog is append-only and cannot be updated")


@event.listens_for(AuditLog, "before_delete")
def _prevent_audit_log_delete(_mapper, _connection, _target):
    raise ValueError("AuditLog is append-only and cannot be deleted")
