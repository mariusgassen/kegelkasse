"""Publishing announcements, at once or at the time set in ``publish_at``.

``publish_at`` is only set while an announcement is waiting. Whatever shows announcements to the club
filters on it being empty.
"""
import logging
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from core.push import push_to_club
from models.committee import ClubAnnouncement

logger = logging.getLogger(__name__)


def push_announcement(db: Session, ann: ClubAnnouncement) -> None:
    # No category: announcements are always delivered, not filterable
    push_to_club(db, ann.club_id, f"📣 {ann.title}", ann.text[:120] if ann.text else ann.title,
                 f"/#committee:announcements?item={ann.id}")


def _due() -> tuple:
    return ClubAnnouncement.publish_at <= datetime.now(UTC), ClubAnnouncement.is_deleted.is_(False)


def release(db: Session, announcement_id: int) -> bool:
    """Publish an announcement if its time has come; False if it is not due or already out."""
    # The update decides who publishes: two app instances can overlap during a deploy
    released = db.query(ClubAnnouncement).filter(
        ClubAnnouncement.id == announcement_id, *_due(),
    ).update({"created_at": ClubAnnouncement.publish_at, "publish_at": None, "updated_at": None},
             synchronize_session=False)
    db.commit()
    if released:
        logger.info("Announcement published: id=%d", announcement_id)
    return bool(released)


def publish_due(db: Session) -> int:
    """Publish and announce everything whose time has come; returns how many went out."""
    sent = 0
    for (aid,) in db.query(ClubAnnouncement.id).filter(*_due()).order_by(ClubAnnouncement.publish_at).all():
        if not release(db, aid):
            continue
        sent += 1
        try:
            push_announcement(db, db.get(ClubAnnouncement, aid, populate_existing=True))
        except Exception:
            logger.exception("Push for announcement %d failed", aid)
            db.rollback()
    return sent
