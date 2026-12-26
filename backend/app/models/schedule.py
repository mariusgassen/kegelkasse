import enum

from sqlalchemy import Boolean, Column, Date, Integer, String, DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from core.database import Base


class GuestRequestStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"


class RsvpStatus(str, enum.Enum):
    attending = "attending"
    absent = "absent"


class EveningSeries(Base):
    """Rule for recurring evenings (migration 097) — see services/evening_series.py."""
    __tablename__ = "evening_series"
    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False, index=True)
    repeat = Column(String, nullable=False)  # services.evening_series.SeriesRepeat
    # First evening; its time of day and (monthly) its weekday position define the rule.
    start_at = Column(DateTime(timezone=True), nullable=False)
    until = Column(Date, nullable=True)  # null = runs until someone ends it
    generated_until = Column(Date, nullable=True)
    venue = Column(String, nullable=True)
    note = Column(Text, nullable=True)
    guest_requests_enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    is_ended = Column(Boolean, nullable=False, default=False, server_default="false")
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class ScheduledEvening(Base):
    """A planned future bowling evening — members can RSVP in advance."""
    __tablename__ = "scheduled_evening"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    venue = Column(String, nullable=True)
    note = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    is_deleted = Column(Boolean, nullable=False, default=False)
    # Shows the public "Gastkegeln anfragen" link for this evening (migration 060).
    guest_requests_enabled = Column(Boolean, nullable=False, default=True, server_default="true")
    series_id = Column(Integer, ForeignKey("evening_series.id", ondelete="SET NULL"), nullable=True)
    series = relationship("EveningSeries")
    rsvps = relationship("MemberRsvp", back_populates="scheduled_evening", cascade="all, delete-orphan")
    guests = relationship("ScheduledEveningGuest", back_populates="scheduled_evening", cascade="all, delete-orphan")


class MemberRsvp(Base):
    """RSVP by a regular member for a scheduled evening."""
    __tablename__ = "member_rsvp"
    id = Column(Integer, primary_key=True, index=True)
    scheduled_evening_id = Column(Integer, ForeignKey("scheduled_evening.id", ondelete="CASCADE"), nullable=False)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id"), nullable=False)
    status = Column(String, nullable=False)  # RsvpStatus value
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    scheduled_evening = relationship("ScheduledEvening", back_populates="rsvps")
    __table_args__ = (UniqueConstraint("scheduled_evening_id", "regular_member_id", name="uq_rsvp_member_evening"),)


class ScheduledEveningGuest(Base):
    """A guest (known or new) pre-registered for a scheduled evening."""
    __tablename__ = "scheduled_evening_guest"
    id = Column(Integer, primary_key=True, index=True)
    scheduled_evening_id = Column(Integer, ForeignKey("scheduled_evening.id", ondelete="CASCADE"), nullable=False)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id", ondelete="SET NULL"), nullable=True)
    name = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # Set once the reminder mail went out, so nobody is reminded twice (migration 085).
    reminded_at = Column(DateTime(timezone=True), nullable=True)
    scheduled_evening = relationship("ScheduledEvening", back_populates="guests")


class GuestRequest(Base):
    """Request from an interested non-member to join a scheduled evening as a guest.

    Submitted through the public API; decided by any club member. Approval creates a
    ScheduledEveningGuest (``guest_id``), so the guest shows up in the evening's guest list.
    """
    __tablename__ = "guest_request"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False)
    scheduled_evening_id = Column(Integer, ForeignKey("scheduled_evening.id", ondelete="CASCADE"), nullable=False)
    name = Column(String, nullable=False)
    email = Column(String, nullable=False)
    message = Column(Text, nullable=True)
    status = Column(String, nullable=False, default=GuestRequestStatus.pending.value, server_default="pending")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    decided_at = Column(DateTime(timezone=True), nullable=True)
    decided_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    guest_id = Column(Integer, ForeignKey("scheduled_evening_guest.id", ondelete="SET NULL"), nullable=True)
    scheduled_evening = relationship("ScheduledEvening")
