"""Sticker wall — photos of club stickers put up on trips and holidays, with their location."""
import logging
from datetime import UTC, date as date_type, datetime, timedelta
from functools import lru_cache
from typing import Literal, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, Response
from pydantic import Field
from sqlalchemy.orm import Session

from api.deps import require_club_member
from api.v1.comments import activity_rollup
from core.config import settings
from core.database import get_db
from core.push import push_to_club
from core.schemas import TrimmedModel
from core.storage import key_from_url
from models.evening import RegularMember
from models.sticker import Sticker
from models.user import User, UserRole

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/stickers", tags=["stickers"])

PLACE_MAX = 120
CAPTION_MAX = 1000
MAX_PHOTOS = 10
_SUBDOMAINS = ("a", "b", "c", "d")
DEFAULT_MAP_STYLE = "voyager"
CARTO_STYLES: dict[str, str] = {
    "voyager": "rastertiles/voyager",
    "voyager_nolabels": "rastertiles/voyager_nolabels",
    "voyager_labels_under": "rastertiles/voyager_labels_under",
    "light_all": "light_all",
    "light_nolabels": "light_nolabels",
    "dark_all": "dark_all",
    "dark_nolabels": "dark_nolabels",
    "club_dark": "dark_all",
    "club_light": "light_all",
}


def _author_names(user_ids: set[int], db: Session) -> dict[int, str]:
    """Kegelname (nickname) of the linked member, else the account name."""
    if not user_ids:
        return {}
    users = db.query(User).filter(User.id.in_(user_ids)).all()
    rm_ids = {u.regular_member_id for u in users if u.regular_member_id}
    members = {m.id: m for m in db.query(RegularMember).filter(RegularMember.id.in_(rm_ids)).all()} if rm_ids else {}
    out: dict[int, str] = {}
    for u in users:
        rm = members.get(u.regular_member_id) if u.regular_member_id else None
        out[u.id] = (rm.nickname or rm.name) if rm else u.name
    return out


def _can_edit(s: Sticker, user: User) -> bool:
    return s.created_by == user.id or user.has_role(UserRole.admin)


def _serialize(
    s: Sticker,
    names: dict[int, str],
    user: User,
    activity: tuple[int, int, Optional[str]] = (0, 0, None),
) -> dict:
    return {
        "id": s.id,
        "media_url": s.media_url,
        "media_urls": [s.media_url, *(s.extra_media or [])],
        "place_name": s.place_name,
        "latitude": s.latitude,
        "longitude": s.longitude,
        "caption": s.caption,
        "stuck_on": s.stuck_on.isoformat() if s.stuck_on else None,
        "created_by_name": names.get(s.created_by) if s.created_by else None,
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "updated_at": s.updated_at.isoformat() if s.updated_at else None,
        "can_edit": _can_edit(s, user),
        "comment_count": activity[0],
        "reaction_count": activity[1],
        "last_activity_at": activity[2],
    }


def _check_media(url: str, club_id: int) -> str:
    """Only photos uploaded through ``POST /uploads/media`` by this club are accepted."""
    key = key_from_url(url)
    if not key or not key.startswith(f"media/media_{club_id}_"):
        raise HTTPException(400, "Invalid photo")
    return url


def _photos(data_url: Optional[str], data_urls: Optional[list[str]], club_id: int) -> list[str]:
    """The validated photo list of a request: ``media_urls`` wins, a lone ``media_url`` still works."""
    urls = data_urls if data_urls else ([data_url] if data_url else [])
    if not urls:
        raise HTTPException(400, "A photo is required")
    if len(urls) > MAX_PHOTOS:
        raise HTTPException(400, f"At most {MAX_PHOTOS} photos")
    return [_check_media(u, club_id) for u in dict.fromkeys(urls)]


def _parse_day(value: Optional[str]) -> Optional[date_type]:
    if not value:
        return None
    try:
        d = date_type.fromisoformat(value[:10])
    except ValueError:
        raise HTTPException(400, "Invalid date")
    # Allow +1 day over UTC to accommodate local/EXIF dates in timezones ahead of UTC (up to UTC+14).
    if d > datetime.now(UTC).date() + timedelta(days=1):
        raise HTTPException(400, "Date is in the future")
    return d


def _clean_place(value: str) -> str:
    if not value:
        raise HTTPException(400, "Place is required")
    return value


def _get_own_club_sticker(sid: int, user: User, db: Session) -> Sticker:
    s = db.query(Sticker).filter(
        Sticker.id == sid, Sticker.club_id == user.club_id, Sticker.is_deleted == False,  # noqa: E712
    ).first()
    if not s:
        raise HTTPException(404, "Sticker not found")
    return s


class StickerCreate(TrimmedModel):
    media_url: Optional[str] = None
    media_urls: Optional[list[str]] = None
    place_name: str = Field(max_length=PLACE_MAX)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    caption: Optional[str] = Field(default=None, max_length=CAPTION_MAX)
    stuck_on: Optional[str] = None


class StickerUpdate(TrimmedModel):
    media_url: Optional[str] = None
    media_urls: Optional[list[str]] = None
    place_name: Optional[str] = Field(default=None, max_length=PLACE_MAX)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    caption: Optional[str] = Field(default=None, max_length=CAPTION_MAX)
    stuck_on: Optional[str] = None  # "" clears the date


@router.get("/")
def list_stickers(db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    """All stickers of the caller's club, newest first (by the day stuck, then by posting time)."""
    items = db.query(Sticker).filter(
        Sticker.club_id == user.club_id, Sticker.is_deleted == False,  # noqa: E712
    ).all()
    items.sort(key=lambda s: (s.stuck_on or (s.created_at.date() if s.created_at else date_type.min),
                              s.created_at or datetime.min.replace(tzinfo=UTC), s.id), reverse=True)
    names = _author_names({s.created_by for s in items if s.created_by}, db)
    activity = activity_rollup("sticker", [s.id for s in items], db)
    return [_serialize(s, names, user, activity.get(s.id, (0, 0, None))) for s in items]


@router.post("/")
def create_sticker(data: StickerCreate, background_tasks: BackgroundTasks, db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    photos = _photos(data.media_url, data.media_urls, user.club_id)
    s = Sticker(
        club_id=user.club_id,
        created_by=user.id,
        media_url=photos[0],
        extra_media=photos[1:] or None,
        place_name=_clean_place(data.place_name),
        latitude=data.latitude,
        longitude=data.longitude,
        caption=data.caption or None,
        stuck_on=_parse_day(data.stuck_on),
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    logger.info("Sticker created: id=%d club=%d user=%d place=%r", s.id, user.club_id, user.id, s.place_name)
    author = _author_names({user.id}, db)
    # Opt-in category (off by default); the poster does not need to hear about their own post.
    background_tasks.add_task(
        push_to_club, db, user.club_id, "🏷️ Neuer Sticker",
        f"{author.get(user.id, user.name)} hat einen Sticker in {s.place_name} gepostet",
        f"/#stickers?item={s.id}", category="stickers", exclude_user_id=user.id,
    )
    return _serialize(s, author, user)


@router.patch("/{sid}")
def update_sticker(sid: int, data: StickerUpdate, db: Session = Depends(get_db),
                   user: User = Depends(require_club_member)):
    s = _get_own_club_sticker(sid, user, db)
    if not _can_edit(s, user):
        raise HTTPException(403, "Only the author or an admin can edit this sticker")
    fields = data.model_dump(exclude_unset=True)
    # Validate everything before touching the ORM object, so a rejected request leaves no dirty state.
    updates: dict = {}
    if fields.get("media_urls") or fields.get("media_url"):
        photos = _photos(fields.get("media_url"), fields.get("media_urls"), user.club_id)
        updates["media_url"] = photos[0]
        updates["extra_media"] = photos[1:] or None
    if "place_name" in fields and fields["place_name"] is not None:
        updates["place_name"] = _clean_place(fields["place_name"])
    if ("latitude" in fields) != ("longitude" in fields):
        raise HTTPException(400, "Latitude and longitude must be changed together")
    if fields.get("latitude") is not None and fields.get("longitude") is not None:
        updates["latitude"] = fields["latitude"]
        updates["longitude"] = fields["longitude"]
    if "caption" in fields:
        updates["caption"] = fields["caption"] or None
    if "stuck_on" in fields:
        updates["stuck_on"] = _parse_day(fields["stuck_on"])
    for k, v in updates.items():
        setattr(s, k, v)
    s.updated_at = datetime.now(UTC)
    db.commit()
    db.refresh(s)
    return _serialize(
        s,
        _author_names({s.created_by} if s.created_by else set(), db),
        user,
        activity_rollup("sticker", [s.id], db).get(s.id, (0, 0, None)),
    )


@router.delete("/{sid}", status_code=204)
def delete_sticker(sid: int, db: Session = Depends(get_db), user: User = Depends(require_club_member)):
    s = _get_own_club_sticker(sid, user, db)
    if not _can_edit(s, user):
        raise HTTPException(403, "Only the author or an admin can delete this sticker")
    s.is_deleted = True
    db.commit()


def _client_referer(request: Request) -> Optional[str]:
    referer = request.headers.get("referer")
    if referer:
        return referer
    origin = request.headers.get("origin")
    if origin:
        return f"{origin.rstrip('/')}/"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    if host:
        proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
        return f"{proto.split(',')[0].strip()}://{host.split(',')[0].strip()}/"
    return None


def _fetch_carto_tile(url: str, params: dict[str, str], headers: dict[str, str]) -> tuple[bytes, str]:
    import httpx
    resp = httpx.get(url, params=params, headers=headers, timeout=10, follow_redirects=True)
    resp.raise_for_status()
    return resp.content, resp.headers.get("content-type", "image/png")


def _fetch_photon(q: str, lang: str) -> dict:
    import httpx
    resp = httpx.get(settings.PHOTON_URL, params={"q": q, "lang": lang, "limit": "8"},
                     headers={"User-Agent": "Kegelkasse/1.0"}, timeout=5)
    resp.raise_for_status()
    return resp.json()


def _place_from_feature(feature: dict) -> Optional[dict]:
    """A Photon feature as "City, Country" plus the full address that tells namesakes apart."""
    p = feature.get("properties") or {}
    coords = (feature.get("geometry") or {}).get("coordinates") or []
    name, country = p.get("name"), p.get("country")
    # A settlement is its own locality; places without one (mountains, islands) keep their name.
    locality = name if p.get("type") == "city" else (p.get("city") or name)
    label = ", ".join(dict.fromkeys(x for x in (locality, country) if x))
    if not label or len(coords) != 2:
        return None
    parts = (name, p.get("street"), p.get("district"), p.get("city"), p.get("county"), p.get("state"), country)
    return {
        "label": label[:PLACE_MAX],
        "detail": ", ".join(dict.fromkeys(x for x in parts if x)),
        "latitude": coords[1],
        "longitude": coords[0],
    }


@lru_cache(maxsize=1024)
def _suggest_places(q: str, lang: str) -> list[dict]:
    """Cached per query: Photon's public server asks for fair use. Failures raise and aren't cached."""
    places: dict[tuple[str, str], dict] = {}
    for feature in _fetch_photon(q, lang).get("features") or []:
        place = _place_from_feature(feature)
        if place:
            places.setdefault((place["label"], place["detail"]), place)
    return list(places.values())[:5]


@router.get("/places")
def suggest_places(
    q: str = Query(min_length=1, max_length=PLACE_MAX),
    lang: Literal["de", "en"] = "de",
    user: User = Depends(require_club_member),
):
    """Place suggestions while typing, proxied so members' IP addresses never reach Photon."""
    try:
        return _suggest_places(" ".join(q.lower().split()), lang)
    except Exception as exc:
        # Only the error type: the message would contain what the member typed.
        logger.warning("Photon place lookup failed: %s", type(exc).__name__)
        raise HTTPException(502, "Place search unavailable")


@router.get("/tiles/{z}/{x}/{y}.png", include_in_schema=False)
def proxy_tile(
    z: int,
    x: int,
    y: int,
    request: Request,
    r: str = Query(default=""),
    style: str = Query(default=DEFAULT_MAP_STYLE),
):
    """Proxy CARTO basemap tiles so ``CARTO_API_KEY`` stays on the server and out of client bundles."""
    if not (0 <= z <= 20) or not (0 <= x < (1 << z)) or not (0 <= y < (1 << z)):
        raise HTTPException(400, "Invalid tile coordinates")
    retina = "@2x" if r == "@2x" else ""
    sub = _SUBDOMAINS[(x + y) % len(_SUBDOMAINS)]
    style_path = CARTO_STYLES.get(style, CARTO_STYLES[DEFAULT_MAP_STYLE])
    template = settings.CARTO_TILE_URL
    if "{style}" in template:
        url = template.format(s=sub, style=style_path, z=z, x=x, y=y, r=retina)
    else:
        url = template.replace("rastertiles/voyager", style_path).format(s=sub, z=z, x=x, y=y, r=retina)
    params: dict[str, str] = {}
    headers = {"User-Agent": "Kegelkasse/1.0"}
    referer = _client_referer(request)
    if referer:
        headers["Referer"] = referer
    if settings.CARTO_API_KEY:
        params["key"] = settings.CARTO_API_KEY
    try:
        content, media_type = _fetch_carto_tile(url, params, headers)
    except Exception as exc:
        logger.warning("CARTO tile fetch failed (%s): %s", url, exc)
        raise HTTPException(502, "Tile upstream unavailable")
    return Response(
        content=content,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=86400"},
    )

