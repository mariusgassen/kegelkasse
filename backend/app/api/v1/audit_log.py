"""Read-only Admin Audit Log endpoints — filtered, paginated queries and CSV export (R6)."""
import csv
import io
import json
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import or_
from sqlalchemy.orm import Session

from api.deps import require_club_admin
from core.database import get_db
from models.audit import AuditLog
from models.user import User

router = APIRouter(prefix="/audit-log", tags=["audit-log"])

VALID_CATEGORIES = ("treasury", "penalty", "settings", "member")


def _parse_filter_date(raw: Optional[str], *, end_of_day: bool = False) -> Optional[datetime]:
    if not raw:
        return None
    try:
        d = date.fromisoformat(raw)
    except ValueError:
        raise HTTPException(400, "Ungültiges Datumsformat (YYYY-MM-DD erwartet)")
    dt = datetime.combine(d, datetime.min.time()).replace(tzinfo=timezone.utc)
    if end_of_day:
        dt = dt + timedelta(days=1)
    return dt


def _apply_filters(
    q,
    *,
    club_id: int,
    category: Optional[str] = None,
    action: Optional[str] = None,
    actor_user_id: Optional[int] = None,
    search: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
):
    q = q.filter(AuditLog.club_id == club_id)
    if category:
        if category not in VALID_CATEGORIES:
            raise HTTPException(400, "Ungültige Kategorie")
        q = q.filter(AuditLog.category == category)
    if action:
        q = q.filter(AuditLog.action.ilike(f"%{action.strip()}%"))
    if actor_user_id is not None:
        q = q.filter(AuditLog.actor_user_id == actor_user_id)
    start_dt = _parse_filter_date(date_from, end_of_day=False)
    end_dt = _parse_filter_date(date_to, end_of_day=True)
    if start_dt:
        q = q.filter(AuditLog.created_at >= start_dt)
    if end_dt:
        q = q.filter(AuditLog.created_at < end_dt)
    if search and search.strip():
        term = f"%{search.strip()}%"
        q = q.filter(
            or_(
                AuditLog.summary.ilike(term),
                AuditLog.actor_name.ilike(term),
                AuditLog.action.ilike(term),
                AuditLog.entity_type.ilike(term),
            )
        )
    return q


def _serialize_entry(row: AuditLog) -> dict:
    return {
        "id": row.id,
        "club_id": row.club_id,
        "actor_user_id": row.actor_user_id,
        "actor_name": row.actor_name,
        "category": row.category,
        "action": row.action,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "summary": row.summary,
        "before_data": row.before_data,
        "after_data": row.after_data,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _csv_safe_cell(val: object) -> str:
    s = "" if val is None else str(val)
    # Mitigate CSV spreadsheet formula injection
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        if not (s[0] == "-" and s[1:].replace(".", "", 1).isdigit()):
            return "'" + s
    return s


@router.get("")
def list_audit_log(
    category: Optional[str] = None,
    action: Optional[str] = None,
    actor_user_id: Optional[int] = None,
    search: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(require_club_admin),
):
    """Club admin only: list paginated, filtered audit log entries strictly scoped to the caller's club."""
    if not user.club_id:
        return {"total": 0, "limit": limit, "offset": offset, "items": [], "actors": []}

    base_q = _apply_filters(
        db.query(AuditLog),
        club_id=user.club_id,
        category=category,
        action=action,
        actor_user_id=actor_user_id,
        search=search,
        date_from=date_from,
        date_to=date_to,
    )
    total = base_q.count()
    rows = base_q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).offset(offset).limit(limit).all()

    actor_rows = (
        db.query(AuditLog.actor_user_id, AuditLog.actor_name)
        .filter(AuditLog.club_id == user.club_id, AuditLog.actor_user_id.isnot(None))
        .distinct()
        .all()
    )
    actors = sorted(
        [{"id": uid, "name": name} for uid, name in actor_rows],
        key=lambda a: a["name"].casefold(),
    )

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [_serialize_entry(r) for r in rows],
        "actors": actors,
    }


@router.get("/export")
def export_audit_log_csv(
    category: Optional[str] = None,
    action: Optional[str] = None,
    actor_user_id: Optional[int] = None,
    search: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_club_admin),
):
    """Club admin only: export filtered audit log as a UTF-8 CSV file."""
    if not user.club_id:
        raise HTTPException(403, "Kein Verein zugeordnet")

    q = _apply_filters(
        db.query(AuditLog),
        club_id=user.club_id,
        category=category,
        action=action,
        actor_user_id=actor_user_id,
        search=search,
        date_from=date_from,
        date_to=date_to,
    )
    rows = q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(5000).all()

    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for Excel
    writer = csv.writer(buf, delimiter=";")
    writer.writerow(["ID", "Zeitstempel", "Akteur", "Kategorie", "Aktion", "Objekt", "Objekt-ID", "Beschreibung", "Vorher", "Nachher"])
    for r in rows:
        writer.writerow([
            r.id,
            r.created_at.isoformat() if r.created_at else "",
            _csv_safe_cell(r.actor_name),
            _csv_safe_cell(r.category),
            _csv_safe_cell(r.action),
            _csv_safe_cell(r.entity_type),
            r.entity_id if r.entity_id is not None else "",
            _csv_safe_cell(r.summary),
            _csv_safe_cell(json.dumps(r.before_data, ensure_ascii=False) if r.before_data is not None else ""),
            _csv_safe_cell(json.dumps(r.after_data, ensure_ascii=False) if r.after_data is not None else ""),
        ])

    return Response(
        content=buf.getvalue().encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="audit-log.csv"'},
    )
