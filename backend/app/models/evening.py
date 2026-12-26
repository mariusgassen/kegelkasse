from sqlalchemy import JSON, Column, Integer, Numeric, String, Boolean, Date, DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from core.database import Base


class ClubTeam(Base):
    """Named team slot defined at club level — members are drawn randomly per evening."""
    __tablename__ = "club_team"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    name = Column(String, nullable=False)
    sort_order = Column(Integer, default=0)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class RegularMember(Base):
    """Club's roster of regular players (Stammspieler) and saved guests."""
    __tablename__ = "regular_member"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    name = Column(String, nullable=False)
    nickname = Column(String, nullable=True)
    # Contact address (guest reminders); members' login address lives on User. Migration 086.
    email = Column(String, nullable=True)
    is_guest = Column(Boolean, default=False)
    user_id = Column(Integer, ForeignKey("user.id"), nullable=True)  # linked user account
    is_active = Column(Boolean, default=True)
    deactivated_at = Column(DateTime(timezone=True), nullable=True)  # left the club — excluded from future evenings
    joined_at = Column(DateTime(timezone=True), nullable=True)  # guest promoted to member — guest cap applies before this date
    # Earlier spells of whoever left and came back: [{from: day | None, to: day}, ...], see services/membership.py
    past_memberships = Column(JSON, nullable=False, default=list, server_default="[]")
    birth_date = Column(Date, nullable=True)  # date of birth (YYYY-MM-DD, no timezone shift)
    birthday_opt_out = Column(Boolean, nullable=False, default=False, server_default="false")  # hide birthday from club
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    club = relationship("Club", back_populates="regular_members")


class Evening(Base):
    """A single bowling evening session."""
    __tablename__ = "evening"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    date = Column(DateTime(timezone=True), nullable=False)
    venue = Column(String, nullable=True)
    note = Column(Text, nullable=True)
    is_closed = Column(Boolean, default=False)  # true = archived in history
    ended_at = Column(DateTime(timezone=True), nullable=True)  # when the evening was closed; editable on close
    scheduled_evening_id = Column(Integer, ForeignKey("scheduled_evening.id", ondelete="SET NULL"), nullable=True)
    # Kegelfahrt this evening was started for (migration 100); such an evening has no absence penalties.
    trip_id = Column(Integer, ForeignKey("club_trip.id", ondelete="SET NULL"), nullable=True, index=True)
    # The average the absence fees still rest on after corrections were sorted, until the treasurer
    # decides about the fees (migration 108). None: they follow the penalties of the evening.
    absence_base = Column(Numeric(10, 2, asdecimal=False), nullable=True)
    created_by = Column(Integer, ForeignKey("user.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    club = relationship("Club", back_populates="evenings")
    players = relationship("EveningPlayer", back_populates="evening", cascade="all, delete-orphan")
    teams = relationship("Team", back_populates="evening", cascade="all, delete-orphan")
    penalty_log = relationship("PenaltyLog", back_populates="evening", cascade="all, delete-orphan")
    games = relationship("Game", back_populates="evening", cascade="all, delete-orphan")
    drink_rounds = relationship("DrinkRound", back_populates="evening", cascade="all, delete-orphan")
    highlights = relationship("EveningHighlight", back_populates="evening", cascade="all, delete-orphan",
                              order_by="EveningHighlight.created_at")


class EveningPlayer(Base):
    """A player participating in a specific evening (regular member or guest)."""
    __tablename__ = "evening_player"
    id = Column(Integer, primary_key=True, index=True)
    evening_id = Column(Integer, ForeignKey("evening.id"), nullable=False)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id"), nullable=True)
    name = Column(String, nullable=False)  # denormalized — works for guests too
    team_id = Column(Integer, ForeignKey("team.id"), nullable=True)
    is_king = Column(Boolean, default=False)
    evening = relationship("Evening", back_populates="players")
    regular_member = relationship("RegularMember")
    team = relationship("Team", back_populates="members")


class Team(Base):
    """A team within a specific evening."""
    __tablename__ = "team"
    id = Column(Integer, primary_key=True, index=True)
    evening_id = Column(Integer, ForeignKey("evening.id"), nullable=False)
    name = Column(String, nullable=False)
    evening = relationship("Evening", back_populates="teams")
    members = relationship("EveningPlayer", back_populates="team")


class EveningHighlight(Base):
    """A memorable moment recorded during a bowling evening."""
    __tablename__ = "evening_highlight"
    id = Column(Integer, primary_key=True, index=True)
    evening_id = Column(Integer, ForeignKey("evening.id", ondelete="CASCADE"), nullable=False)
    text = Column(String, nullable=True)
    media_url = Column(String, nullable=True)
    created_by = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    evening = relationship("Evening", back_populates="highlights")


class KingPrediction(Base):
    """A member's prediction for who will be crowned Kegelkönig before the opening game starts."""
    __tablename__ = "king_prediction"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False, index=True)
    scheduled_evening_id = Column(Integer, ForeignKey("scheduled_evening.id", ondelete="CASCADE"), nullable=True, index=True)
    evening_id = Column(Integer, ForeignKey("evening.id", ondelete="CASCADE"), nullable=True, index=True)
    predictor_member_id = Column(Integer, ForeignKey("regular_member.id", ondelete="CASCADE"), nullable=False, index=True)
    predicted_member_id = Column(Integer, ForeignKey("regular_member.id", ondelete="CASCADE"), nullable=False)
    created_by_user_id = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        UniqueConstraint("evening_id", "predictor_member_id", name="uq_king_pred_evening_member"),
        UniqueConstraint("scheduled_evening_id", "predictor_member_id", name="uq_king_pred_schedule_member"),
    )
