"""Vergnügungsausschuss (Entertainment Committee) models."""
from datetime import UTC, date as date_type

from sqlalchemy import Column, Date, Integer, String, Boolean, DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.sql import func

from core.database import Base


class ClubAnnouncement(Base):
    """Announcement posted by the entertainment committee."""
    __tablename__ = "club_announcement"
    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False)
    title = Column(String, nullable=False)
    text = Column(Text, nullable=True)
    media_url = Column(String, nullable=True)
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # Last edit (migration 078); null until first change. The news feed sorts by updated_at or created_at.
    updated_at = Column(DateTime(timezone=True), nullable=True, onupdate=func.now())
    # Set while it waits to go out (migration 105), see services/announcements.py. Only the author sees it until then.
    publish_at = Column(DateTime(timezone=True), nullable=True)
    is_deleted = Column(Boolean, default=False, nullable=False)


class ClubTrip(Base):
    """Kegelfahrt — a club bowling trip planned by the entertainment committee."""
    __tablename__ = "club_trip"
    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False)
    date = Column(DateTime(timezone=True), nullable=False)
    # Last day of a multi-day trip (migration 062); null = single-day trip.
    end_date = Column(DateTime(timezone=True), nullable=True)
    destination = Column(String, nullable=False)
    note = Column(Text, nullable=True)
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # Last edit (migration 078); null until first change. The news feed sorts by updated_at or created_at.
    updated_at = Column(DateTime(timezone=True), nullable=True, onupdate=func.now())
    is_deleted = Column(Boolean, default=False, nullable=False)

    @property
    def first_day(self) -> date_type:
        return (self.date.astimezone(UTC) if self.date.tzinfo else self.date).date()

    @property
    def last_day(self) -> date_type:
        """Last calendar day of the trip (the start day for a single-day trip)."""
        return max((d.astimezone(UTC) if d.tzinfo else d).date() for d in (self.date, self.end_date) if d)


class TripRsvp(Base):
    """A member's answer to a trip. No row = not answered yet, which never counts as coming along."""
    __tablename__ = "trip_rsvp"
    id = Column(Integer, primary_key=True)
    trip_id = Column(Integer, ForeignKey("club_trip.id", ondelete="CASCADE"), nullable=False)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String, nullable=False)  # models.schedule.RsvpStatus value
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=True, onupdate=func.now())
    __table_args__ = (UniqueConstraint("trip_id", "regular_member_id", name="uq_trip_rsvp_member"),)


class ClubPoll(Base):
    """Poll created by the committee or admins — supports single and multi-answer modes."""
    __tablename__ = "club_poll"
    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False)
    title = Column(String, nullable=False)
    text = Column(Text, nullable=True)
    mode = Column(String, nullable=False, default="single")  # 'single' | 'multi'
    is_closed = Column(Boolean, default=False, nullable=False)
    is_deleted = Column(Boolean, default=False, nullable=False)
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    # Last edit (migration 078); null until first change. The news feed sorts by updated_at or created_at.
    updated_at = Column(DateTime(timezone=True), nullable=True, onupdate=func.now())


class PollOption(Base):
    """An answer option within a ClubPoll."""
    __tablename__ = "poll_option"
    id = Column(Integer, primary_key=True)
    poll_id = Column(Integer, ForeignKey("club_poll.id", ondelete="CASCADE"), nullable=False)
    text = Column(String, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    # Date polls (migration 096): the proposed day, or the range when end_date is set.
    date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    # What the winning date was turned into; a soft-deleted target counts as not created.
    scheduled_evening_id = Column(Integer, ForeignKey("scheduled_evening.id", ondelete="SET NULL"), nullable=True)
    trip_id = Column(Integer, ForeignKey("club_trip.id", ondelete="SET NULL"), nullable=True)


class PollVote(Base):
    """A single vote cast by a user for a poll option."""
    __tablename__ = "poll_vote"
    id = Column(Integer, primary_key=True)
    poll_id = Column(Integer, ForeignKey("club_poll.id", ondelete="CASCADE"), nullable=False)
    option_id = Column(Integer, ForeignKey("poll_option.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("user.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (UniqueConstraint("poll_id", "option_id", "user_id", name="uq_poll_vote"),)
