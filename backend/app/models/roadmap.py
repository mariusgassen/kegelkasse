"""Community-driven roadmap and member upvotes for Kegelkasse."""
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, Sequence, String, Text, UniqueConstraint, event, func, select
from sqlalchemy.orm import Session

from core.database import Base


class RoadmapItem(Base):
    """An item or idea on the Kegelkasse roadmap.

    ``club_id`` is NULL for official Kegelkasse roadmap items visible to all clubs.
    If ``club_id`` is set, it was submitted by a member of that club (community proposal).
    ``status`` can be: 'idea', 'planned', 'in_progress', 'completed', 'rejected', 'duplicate'.
    ``number`` is an ascending human-readable reference number (e.g. #3).
    """
    __tablename__ = "roadmap_item"

    id = Column(Integer, primary_key=True, index=True)
    number = Column(
        Integer,
        Sequence("roadmap_item_number_seq"),
        nullable=False,
        unique=True,
        index=True,
    )
    club_id = Column(Integer, ForeignKey("club.id", ondelete="CASCADE"), nullable=True, index=True)
    created_by_user_id = Column(Integer, ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    author_name = Column(String(100), nullable=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(String(20), nullable=False, default="idea", index=True)
    category = Column(String(50), nullable=True, default="feature", index=True)
    tags = Column(String(200), nullable=True)
    is_pinned = Column(Boolean, nullable=False, default=False)
    duplicate_of_id = Column(Integer, ForeignKey("roadmap_item.id", ondelete="SET NULL"), nullable=True)
    target_version = Column(String(20), nullable=True)
    is_official = Column(Boolean, nullable=False, default=False)
    admin_notes = Column(Text, nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class RoadmapVote(Base):
    """A member upvote on a roadmap item."""
    __tablename__ = "roadmap_vote"

    id = Column(Integer, primary_key=True, index=True)
    item_id = Column(Integer, ForeignKey("roadmap_item.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("item_id", "user_id", name="uq_roadmap_vote"),
    )


@event.listens_for(Session, "before_flush")
def _assign_roadmap_item_numbers(session: Session, flush_context, instances) -> None:
    """Assign sequential item numbers on dialects without Sequence support (e.g. SQLite)."""
    bind = session.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        return
    pending = [obj for obj in session.new if isinstance(obj, RoadmapItem) and obj.number is None]
    if not pending:
        return
    with session.no_autoflush:
        db_max = session.execute(select(func.coalesce(func.max(RoadmapItem.number), 0))).scalar_one()
    in_session_max = max(
        (obj.number for obj in session.new if isinstance(obj, RoadmapItem) and obj.number is not None),
        default=0,
    )
    next_num = max(db_max, in_session_max) + 1
    for obj in pending:
        obj.number = next_num
        next_num += 1
