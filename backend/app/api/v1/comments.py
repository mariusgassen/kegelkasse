"""Comments and emoji reactions on highlights, announcements, documents and other club items."""
from datetime import datetime, UTC
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from core.schemas import TrimmedModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from api.deps import require_club_member
from core.database import get_db
from core.push import push_to_user
from models.comment import Comment, CommentReaction, ItemReaction
from models.committee import ClubAnnouncement, ClubTrip
from models.document import ClubDocument
from models.evening import EveningHighlight, Evening
from models.user import User, UserRole
from models.evening import RegularMember
from models.sticker import Sticker
from models.roadmap import RoadmapItem

router = APIRouter(prefix="/comments", tags=["comments"])

VALID_PARENT_TYPES = {'highlight', 'announcement', 'trip', 'sticker', 'roadmap', 'document'}

_TYPE_LABEL_DE = {
    'highlight': 'dein Highlight',
    'announcement': 'deine Ankündigung',
    'trip': 'deine Kegelfahrt',
    'sticker': 'deinen Sticker',
    'roadmap': 'deine Roadmap-Idee',
    'document': 'dein Dokument',
}


def _creator_name(user_id: Optional[int], db: Session) -> Optional[str]:
    if not user_id:
        return None
    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        return None
    if u.regular_member_id:
        rm = db.query(RegularMember).filter(RegularMember.id == u.regular_member_id).first()
        if rm:
            return rm.nickname or rm.name
    return u.name


def _names_for_users(user_ids: set[int], db: Session) -> dict[int, str]:
    """Batch-resolve display names (nickname if linked to a RegularMember) for a set of user IDs."""
    if not user_ids:
        return {}
    users = db.query(User).filter(User.id.in_(user_ids)).all()
    rm_ids = {u.regular_member_id for u in users if u.regular_member_id}
    members_by_id = {
        m.id: m for m in db.query(RegularMember).filter(RegularMember.id.in_(rm_ids)).all()
    } if rm_ids else {}
    result: dict[int, str] = {}
    for u in users:
        rm = members_by_id.get(u.regular_member_id) if u.regular_member_id else None
        result[u.id] = (rm.nickname or rm.name) if rm else u.name
    return result


def _parent_title(parent_type: str, parent_id: int, db: Session) -> str:
    """Return a short display title for the parent item."""
    if parent_type == 'announcement':
        item = db.query(ClubAnnouncement).filter(ClubAnnouncement.id == parent_id).first()
        return item.title if item else ''
    if parent_type == 'highlight':
        h = db.query(EveningHighlight).filter(EveningHighlight.id == parent_id).first()
        return (h.text or '')[:60] if h else ''
    if parent_type == 'trip':
        tr = db.query(ClubTrip).filter(ClubTrip.id == parent_id).first()
        return tr.destination if tr else ''
    if parent_type == 'sticker':
        st = db.query(Sticker).filter(Sticker.id == parent_id).first()
        return st.place_name if st else ''
    if parent_type == 'roadmap':
        rm = db.query(RoadmapItem).filter(RoadmapItem.id == parent_id).first()
        return rm.title if rm else ''
    if parent_type == 'document':
        doc = db.query(ClubDocument).filter(ClubDocument.id == parent_id).first()
        if not doc:
            return ''
        return f"{doc.title} v{doc.version}" if doc.version else doc.title
    return ''


def _thread_parent_ids(parent_type: str, parent_id: int, db: Session) -> list[int]:
    """IDs of all items whose comments form one thread.

    A document comment belongs to the version it was written on, but all versions of a document share
    one thread, so earlier remarks stay readable after a new version was uploaded.
    """
    if parent_type != 'document':
        return [parent_id]
    group = db.query(ClubDocument.club_id, ClubDocument.group_id).filter(ClubDocument.id == parent_id).first()
    if not group:
        return [parent_id]
    return [row[0] for row in db.query(ClubDocument.id).filter(
        ClubDocument.club_id == group.club_id, ClubDocument.group_id == group.group_id)]


def _serialize_comment(c: Comment, db: Session, current_user_id: int) -> dict:
    reactions_raw = db.query(CommentReaction).filter(CommentReaction.comment_id == c.id).all()
    reaction_map: dict[str, list[int]] = {}
    for r in reactions_raw:
        reaction_map.setdefault(r.emoji, []).append(r.user_id)
    names = _names_for_users({uid for uids in reaction_map.values() for uid in uids}, db)

    reply_comments = db.query(Comment).filter(
        Comment.parent_comment_id == c.id,
        Comment.is_deleted == False,  # noqa: E712
    ).order_by(Comment.created_at).all()
    replies = [_serialize_comment(r, db, current_user_id) for r in reply_comments]

    # Fetch avatar for author
    avatar: Optional[str] = None
    if c.created_by:
        u = db.query(User).filter(User.id == c.created_by).first()
        if u:
            avatar = u.avatar

    return {
        "id": c.id,
        "text": c.text,
        "media_url": c.media_url,
        "parent_id": c.parent_id,
        "parent_comment_id": c.parent_comment_id,
        "created_by_id": c.created_by,
        "created_by_name": _creator_name(c.created_by, db),
        "created_by_avatar": avatar,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "edited_at": c.edited_at.isoformat() if c.edited_at else None,
        "reactions": [
            {
                "emoji": e,
                "count": len(uids),
                "reacted_by_me": current_user_id in uids,
                "users": [names[uid] for uid in uids if uid in names],
            }
            for e, uids in reaction_map.items()
        ],
        "replies": replies,
    }


def _serialize_item_reactions(
    parent_type: str, parent_id: int, db: Session, current_user_id: int
) -> list[dict]:
    rows = db.query(ItemReaction).filter(
        ItemReaction.parent_type == parent_type,
        ItemReaction.parent_id == parent_id,
    ).all()
    reaction_map: dict[str, list[int]] = {}
    for r in rows:
        reaction_map.setdefault(r.emoji, []).append(r.user_id)
    names = _names_for_users({uid for uids in reaction_map.values() for uid in uids}, db)
    return [
        {
            "emoji": e,
            "count": len(uids),
            "reacted_by_me": current_user_id in uids,
            "users": [names[uid] for uid in uids if uid in names],
        }
        for e, uids in reaction_map.items()
    ]


def _parent_creator_user_id(parent_type: str, parent_id: int, db: Session) -> Optional[int]:
    """Return the user_id of the person who created the parent item."""
    if parent_type == 'announcement':
        item = db.query(ClubAnnouncement).filter(ClubAnnouncement.id == parent_id).first()
        return item.created_by if item else None
    if parent_type == 'highlight':
        h = db.query(EveningHighlight).filter(EveningHighlight.id == parent_id).first()
        return h.created_by if h else None
    if parent_type == 'trip':
        tr = db.query(ClubTrip).filter(ClubTrip.id == parent_id).first()
        return tr.created_by if tr else None
    if parent_type == 'sticker':
        st = db.query(Sticker).filter(Sticker.id == parent_id).first()
        return st.created_by if st else None
    if parent_type == 'roadmap':
        rm = db.query(RoadmapItem).filter(RoadmapItem.id == parent_id).first()
        return rm.created_by_user_id if rm else None
    if parent_type == 'document':
        doc = db.query(ClubDocument).filter(ClubDocument.id == parent_id).first()
        return doc.uploaded_by if doc else None
    return None


def _assert_parent_access(parent_type: str, parent_id: int, user: User, db: Session) -> None:
    """Raise 404 if the parent item doesn't exist or doesn't belong to the user's club."""
    if parent_type == 'announcement':
        item = db.query(ClubAnnouncement).filter(
            ClubAnnouncement.id == parent_id,
            ClubAnnouncement.club_id == user.club_id,
            ClubAnnouncement.is_deleted == False,  # noqa: E712
            ClubAnnouncement.publish_at.is_(None),
        ).first()
        if not item:
            raise HTTPException(404, "Announcement not found")
    elif parent_type == 'highlight':
        h = db.query(EveningHighlight).filter(EveningHighlight.id == parent_id).first()
        if not h:
            raise HTTPException(404, "Highlight not found")
        evening = db.query(Evening).filter(Evening.id == h.evening_id).first()
        if not evening or evening.club_id != user.club_id:
            raise HTTPException(404, "Highlight not found")
    elif parent_type == 'trip':
        tr = db.query(ClubTrip).filter(
            ClubTrip.id == parent_id,
            ClubTrip.club_id == user.club_id,
            ClubTrip.is_deleted == False,  # noqa: E712
        ).first()
        if not tr:
            raise HTTPException(404, "Trip not found")
    elif parent_type == 'sticker':
        st = db.query(Sticker).filter(
            Sticker.id == parent_id,
            Sticker.club_id == user.club_id,
            Sticker.is_deleted == False,  # noqa: E712
        ).first()
        if not st:
            raise HTTPException(404, "Sticker not found")
    elif parent_type == 'roadmap':
        rm = db.query(RoadmapItem).filter(RoadmapItem.id == parent_id).first()
        if not rm:
            raise HTTPException(404, "Roadmap item not found")
        # Global items (club_id is None) can be accessed by everyone.
        # Club-specific items can be accessed by club members or superadmin.
        if rm.club_id is not None and rm.club_id != user.club_id and not user.is_superadmin:
            raise HTTPException(404, "Roadmap item not found")
    elif parent_type == 'document':
        doc = db.query(ClubDocument).filter(
            ClubDocument.id == parent_id,
            ClubDocument.club_id == user.club_id,
        ).first()
        if not doc:
            raise HTTPException(404, "Document not found")


def _parent_url(parent_type: str, parent_id: int, comment_id: Optional[int] = None) -> str:
    """Return a deep-link URL pointing directly to the parent item, optionally with a specific comment."""
    if parent_type == 'announcement':
        base = f'/#committee:announcements?item={parent_id}'
    elif parent_type == 'trip':
        base = f'/#committee:trips?item={parent_id}'
    elif parent_type == 'sticker':
        base = f'/#stickers?item={parent_id}'
    elif parent_type == 'roadmap':
        base = f'/#roadmap?item={parent_id}'
    elif parent_type == 'document':
        base = f'/#documents?item={parent_id}'
    else:  # highlight
        base = f'/#evening:highlights?item={parent_id}'
    if comment_id:
        base += f'&comment={comment_id}'
    return base


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Normalize SQLite-naive or tz-aware datetimes to UTC for safe comparison."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def activity_rollup(
    parent_type: str, item_ids: list[int], db: Session,
) -> dict[int, tuple[int, int, Optional[str]]]:
    """Return ``{item_id: (comment_count, reaction_count, last_activity_at_iso)}`` in two queries."""
    if not item_ids:
        return {}
    c_rows = (
        db.query(
            Comment.parent_id,
            func.count(Comment.id),
            func.max(func.coalesce(Comment.edited_at, Comment.created_at)),
        )
        .filter(
            Comment.parent_type == parent_type,
            Comment.parent_id.in_(item_ids),
            Comment.is_deleted == False,  # noqa: E712
        )
        .group_by(Comment.parent_id)
        .all()
    )
    r_rows = (
        db.query(
            ItemReaction.parent_id,
            func.count(ItemReaction.id),
            func.max(ItemReaction.created_at),
        )
        .filter(
            ItemReaction.parent_type == parent_type,
            ItemReaction.parent_id.in_(item_ids),
        )
        .group_by(ItemReaction.parent_id)
        .all()
    )
    comments_by_id = {pid: (cnt, _as_utc(dt)) for pid, cnt, dt in c_rows}
    reactions_by_id = {pid: (cnt, _as_utc(dt)) for pid, cnt, dt in r_rows}
    out: dict[int, tuple[int, int, Optional[str]]] = {}
    for pid in set(comments_by_id) | set(reactions_by_id):
        c_cnt, c_dt = comments_by_id.get(pid, (0, None))
        r_cnt, r_dt = reactions_by_id.get(pid, (0, None))
        latest = max((d for d in (c_dt, r_dt) if d is not None), default=None)
        out[pid] = (c_cnt, r_cnt, latest.isoformat() if latest else None)
    return out


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/{parent_type}/{parent_id}")
def list_comments(
    parent_type: str,
    parent_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if parent_type not in VALID_PARENT_TYPES:
        raise HTTPException(400, "Invalid parent_type")
    _assert_parent_access(parent_type, parent_id, user, db)
    # Only return top-level comments; replies are nested inside each
    comments = db.query(Comment).filter(
        Comment.parent_type == parent_type,
        Comment.parent_id.in_(_thread_parent_ids(parent_type, parent_id, db)),
        Comment.parent_comment_id == None,  # noqa: E711
        Comment.is_deleted == False,  # noqa: E712
    ).order_by(Comment.created_at).all()
    return [_serialize_comment(c, db, user.id) for c in comments]


class ReactionToggle(TrimmedModel):
    emoji: str


# NOTE: /{comment_id}/reactions must be registered BEFORE /{parent_type}/{parent_id}
# so that FastAPI routes "/123/reactions" to this handler rather than treating
# "reactions" as parent_id (int) and returning 422.
@router.post("/{comment_id}/reactions")
def toggle_reaction(
    comment_id: int,
    data: ReactionToggle,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    c = db.query(Comment).filter(
        Comment.id == comment_id,
        Comment.is_deleted == False,  # noqa: E712
    ).first()
    if not c:
        raise HTTPException(404, "Comment not found")
    existing = db.query(CommentReaction).filter(
        CommentReaction.comment_id == comment_id,
        CommentReaction.user_id == user.id,
        CommentReaction.emoji == data.emoji,
    ).first()
    if existing:
        db.delete(existing)
        db.commit()
        return {"action": "removed"}
    r = CommentReaction(comment_id=comment_id, user_id=user.id, emoji=data.emoji)
    db.add(r)
    db.commit()
    # Notify comment author
    if c.created_by and c.created_by != user.id:
        reactor_name = _creator_name(user.id, db) or user.name
        title = f"{data.emoji} {reactor_name}"
        body = "hat deinen Kommentar geliked"
        url = _parent_url(c.parent_type, c.parent_id, c.id)
        background_tasks.add_task(push_to_user, db, c.created_by, title, body, url, "comments")
    return {"action": "added"}


# Item reactions (on highlights / announcements / trips themselves, not on comments)
@router.post("/item-reaction/{parent_type}/{parent_id}")
def toggle_item_reaction(
    parent_type: str,
    parent_id: int,
    data: ReactionToggle,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if parent_type not in VALID_PARENT_TYPES:
        raise HTTPException(400, "Invalid parent_type")
    _assert_parent_access(parent_type, parent_id, user, db)
    existing = db.query(ItemReaction).filter(
        ItemReaction.parent_type == parent_type,
        ItemReaction.parent_id == parent_id,
        ItemReaction.user_id == user.id,
        ItemReaction.emoji == data.emoji,
    ).first()
    if existing:
        db.delete(existing)
        db.commit()
        return {"action": "removed", "reactions": _serialize_item_reactions(parent_type, parent_id, db, user.id)}
    r = ItemReaction(parent_type=parent_type, parent_id=parent_id, user_id=user.id, emoji=data.emoji)
    db.add(r)
    db.commit()
    # Notify item creator
    creator_id = _parent_creator_user_id(parent_type, parent_id, db)
    if creator_id and creator_id != user.id:
        reactor_name = _creator_name(user.id, db) or user.name
        type_label = _TYPE_LABEL_DE.get(parent_type, parent_type)
        title_str = _parent_title(parent_type, parent_id, db)
        push_title = f"{data.emoji} {reactor_name}"
        push_body = f"hat auf {type_label}" + (f" '{title_str}'" if title_str else "") + " reagiert"
        url = _parent_url(parent_type, parent_id)
        background_tasks.add_task(push_to_user, db, creator_id, push_title, push_body, url, "comments")
    return {"action": "added", "reactions": _serialize_item_reactions(parent_type, parent_id, db, user.id)}


@router.get("/item-reactions/{parent_type}/{parent_id}")
def get_item_reactions(
    parent_type: str,
    parent_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if parent_type not in VALID_PARENT_TYPES:
        raise HTTPException(400, "Invalid parent_type")
    _assert_parent_access(parent_type, parent_id, user, db)
    return _serialize_item_reactions(parent_type, parent_id, db, user.id)


class CommentCreate(TrimmedModel):
    text: Optional[str] = None
    media_url: Optional[str] = None
    parent_comment_id: Optional[int] = None  # for replies (max depth 1)


def _notify_new_comment(
    db: Session,
    c: Comment,
    parent_type: str,
    parent_id: int,
    commenter_user_id: int,
    commenter_name: str,
    comment_text: str,
) -> None:
    """Send differentiated push notifications for new comments and replies."""
    if c.parent_comment_id is not None:
        # Reply: notify the author of the parent comment — link to the new reply
        parent_c = db.query(Comment).filter(Comment.id == c.parent_comment_id).first()
        if parent_c and parent_c.created_by and parent_c.created_by != commenter_user_id:
            push_to_user(
                db, parent_c.created_by,
                f"💬 {commenter_name}",
                "hat auf deinen Kommentar geantwortet",
                _parent_url(parent_type, parent_id, c.id), "comments",
            )
        # Also notify item creator if different from reply author and parent comment author
        creator_id = _parent_creator_user_id(parent_type, parent_id, db)
        parent_author = parent_c.created_by if parent_c else None
        if creator_id and creator_id != commenter_user_id and creator_id != parent_author:
            type_label = _TYPE_LABEL_DE.get(parent_type, parent_type)
            push_to_user(
                db, creator_id,
                f"💬 {commenter_name}",
                f"hat {type_label} kommentiert",
                _parent_url(parent_type, parent_id, c.id), "comments",
            )
    else:
        # Top-level comment: notify item creator — link to the new comment
        creator_id = _parent_creator_user_id(parent_type, parent_id, db)
        if creator_id and creator_id != commenter_user_id:
            type_label = _TYPE_LABEL_DE.get(parent_type, parent_type)
            title_str = _parent_title(parent_type, parent_id, db)
            push_to_user(
                db, creator_id,
                f"💬 {commenter_name}",
                f"hat {type_label}" + (f" '{title_str}'" if title_str else "") + " kommentiert",
                _parent_url(parent_type, parent_id, c.id), "comments",
            )


@router.post("/{parent_type}/{parent_id}")
def create_comment(
    parent_type: str,
    parent_id: int,
    data: CommentCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    if parent_type not in VALID_PARENT_TYPES:
        raise HTTPException(400, "Invalid parent_type")
    _assert_parent_access(parent_type, parent_id, user, db)
    text = data.text.strip() if data.text else None
    media_url = data.media_url or None
    if not text and not media_url:
        raise HTTPException(400, "Text or media is required")

    # Validate reply: parent comment must exist and belong to the same thread
    if data.parent_comment_id is not None:
        parent_c = db.query(Comment).filter(
            Comment.id == data.parent_comment_id,
            Comment.parent_type == parent_type,
            Comment.parent_id.in_(_thread_parent_ids(parent_type, parent_id, db)),
            Comment.is_deleted == False,  # noqa: E712
        ).first()
        if not parent_c:
            raise HTTPException(404, "Parent comment not found")

    c = Comment(
        parent_type=parent_type,
        parent_id=parent_id,
        parent_comment_id=data.parent_comment_id,
        text=text,
        media_url=media_url,
        created_by=user.id,
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    commenter_name = _creator_name(user.id, db) or user.name
    comment_text = text or "📷 Bild"
    background_tasks.add_task(
        _notify_new_comment,
        db, c, parent_type, parent_id, user.id, commenter_name, comment_text,
    )
    return _serialize_comment(c, db, user.id)


class CommentEdit(TrimmedModel):
    text: Optional[str] = None
    media_url: Optional[str] = None


@router.patch("/{comment_id}")
def edit_comment(
    comment_id: int,
    data: CommentEdit,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    c = db.query(Comment).filter(
        Comment.id == comment_id,
        Comment.is_deleted == False,  # noqa: E712
    ).first()
    if not c:
        raise HTTPException(404, "Comment not found")
    if c.created_by != user.id:
        raise HTTPException(403, "Only the author can edit a comment")
    text = data.text.strip() if data.text else None
    media_url = data.media_url or None
    if not text and not media_url:
        raise HTTPException(400, "Text or media is required")
    c.text = text
    c.media_url = media_url
    c.edited_at = datetime.now(UTC)
    db.commit()
    db.refresh(c)
    return _serialize_comment(c, db, user.id)


@router.delete("/{comment_id}", status_code=204)
def delete_comment(
    comment_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_member),
):
    c = db.query(Comment).filter(
        Comment.id == comment_id,
        Comment.is_deleted == False,  # noqa: E712
    ).first()
    if not c:
        raise HTTPException(404, "Comment not found")
    if c.created_by != user.id and not user.has_role(UserRole.admin):
        raise HTTPException(403, "Not allowed")
    c.is_deleted = True
    db.commit()
