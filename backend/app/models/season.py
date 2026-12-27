from sqlalchemy import Column, Integer, Numeric, Text, DateTime, JSON, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.sql import func

from core.database import Base


class SeasonSnapshot(Base):
    """Unused since approving a treasury audit locks its period. Dropped one release later (rolling updates)."""
    __tablename__ = "season_snapshot"

    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False, index=True)
    year = Column(Integer, nullable=False)
    closed_at = Column(DateTime(timezone=True), server_default=func.now())
    closed_by_id = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    ranking_data = Column(JSON, nullable=True)
    member_count = Column(Integer, default=0)
    evening_count = Column(Integer, default=0)
    carry_over_count = Column(Integer, default=0)
    total_penalties = Column(Numeric(10, 2, asdecimal=False), default=0.0)
    total_payments = Column(Numeric(10, 2, asdecimal=False), default=0.0)
    notes = Column(Text, nullable=True)

    __table_args__ = (UniqueConstraint("club_id", "year", name="uq_season_snapshot_club_year"),)


class WrappedDraft(Base):
    """A manuscript for presenting a year's review, with the conversation it came from."""
    __tablename__ = "wrapped_draft"

    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False)
    year = Column(Integer, nullable=False)
    title = Column(String(80), nullable=False, server_default="Entwurf 1")
    text = Column(Text, nullable=False)
    # [{role: "user", text}, {role: "assistant", text, passage, replaces, suggestions, taken}, ...]
    messages = Column(JSON, nullable=False, default=list, server_default="[]")
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    # The post it goes out as (migration 105); a deleted one counts as none
    announcement_id = Column(Integer, ForeignKey("club_announcement.id", ondelete="SET NULL"), nullable=True)
    # One per section of the manuscript (migration 107), see api/v1/wrapped_slides.py
    slides = Column(JSON, nullable=False, default=list, server_default="[]")
    # What the TV board shows while this draft is presented, and when the presenter last said so
    on_tv = Column(JSON(none_as_null=True), nullable=True)
    on_tv_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (Index("ix_wrapped_draft_club_year", "club_id", "year"),)
