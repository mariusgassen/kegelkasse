from sqlalchemy import Boolean, Column, Date, Integer, String, DateTime, JSON, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import expression, func

from core.database import Base


class Club(Base):
    __tablename__ = "club"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    slug = Column(String, unique=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    members = relationship("User", back_populates="club")
    regular_members = relationship("RegularMember", back_populates="club")
    penalty_types = relationship("PenaltyType", back_populates="club")
    game_templates = relationship("GameTemplate", back_populates="club")
    evenings = relationship("Evening", back_populates="club")
    settings = relationship("ClubSettings", back_populates="club", uselist=False)
    pins = relationship("ClubPin", back_populates="club")


class ClubSettings(Base):
    """
    Editable club configuration — managed by admins only.
    Stores home venue, logo URL, brand colors, and other preferences.
    """
    __tablename__ = "club_setting"
    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id"), unique=True, nullable=False)
    home_venue = Column(String, nullable=True)  # default venue pre-filled in new evenings
    logo_url = Column(String, nullable=True)  # uploaded logo path
    primary_color = Column(String, default="#e8a020")
    secondary_color = Column(String, default="#6b7c5a")
    extra = Column(JSON, default=dict)  # future extensibility
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    club = relationship("Club", back_populates="settings")



class ClubPin(Base):
    """Physical club pins — temporarily held by one member, must be brought to each evening."""
    __tablename__ = "club_pin"
    id = Column(Integer, primary_key=True)
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=False)
    name = Column(String, nullable=False)
    icon = Column(String, nullable=False, default="📌")
    description = Column(String, nullable=True)  # what it is given for
    holder_regular_member_id = Column(Integer, ForeignKey("regular_member.id", ondelete="SET NULL"), nullable=True)
    holder_name = Column(String, nullable=True)  # denormalized
    assigned_at = Column(DateTime(timezone=True), nullable=True)
    # Goes to the winner of a president game automatically (at most one per club)
    is_president_pin = Column(Boolean, default=False, nullable=False, server_default=expression.false())
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    club = relationship("Club", back_populates="pins")
    holder = relationship("RegularMember")
    past_holders = relationship("ClubPinHolder", cascade="all, delete-orphan", passive_deletes=True,
                                order_by="ClubPinHolder.id")


class ClubPinHolder(Base):
    """Somebody who had a pin before today's holder. See services/pins.py."""
    __tablename__ = "club_pin_holder"
    id = Column(Integer, primary_key=True)
    pin_id = Column(Integer, ForeignKey("club_pin.id", ondelete="CASCADE"), nullable=False, index=True)
    # Empty for people who are not in the app
    regular_member_id = Column(Integer, ForeignKey("regular_member.id", ondelete="SET NULL"), nullable=True)
    name = Column(String, nullable=False)
    start = Column(Date, nullable=True)  # None: unknown
    end = Column(Date, nullable=True)
    member = relationship("RegularMember")
