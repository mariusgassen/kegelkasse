"""Expense categories and receipts: who may do what, which receipt is current, what changed since an audit.

A receipt may show private data (card digits, a home address), so its file is only for treasurer, admin
and auditors of the club. That a receipt exists is no secret: the cash book is open to every member.
"""
import hashlib
import io
import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Iterable, Optional

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from api.deps import can_manage_treasury
from models.payment import EXPENSE_CATEGORIES, ClubExpense, ExpenseReceipt
from models.user import User, UserRole

logger = logging.getLogger(__name__)

# The Kassenbericht is German only, like the rest of its texts.
CATEGORY_LABELS_DE = {
    "lane": "Bahnmiete",
    "trip": "Kegelfahrt",
    "catering": "Bewirtung",
    "material": "Material",
    "other": "Sonstiges",
}
NO_CATEGORY_LABEL_DE = "Ohne Kategorie"

MAX_RECEIPT_SIZE = 15 * 1024 * 1024  # a 48 MP iPhone photo still fits
_MAX_PIXELS = 100_000_000
# Receipts are long and narrow: a larger long edge than for feed photos keeps the small print legible.
_MAX_SIDE = 3000
_HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"mif1", b"msf1"}


# ── Categories ───────────────────────────────────────────────────────────────

def check_category(category: Optional[str], amount: float) -> Optional[str]:
    """Validate a category sent by a client. Negative expenses are other income and have none."""
    if not category:
        return None
    if category not in EXPENSE_CATEGORIES:
        raise HTTPException(400, "Unbekannte Kategorie")
    if amount < 0:
        raise HTTPException(400, "Eine Einnahme hat keine Ausgabenkategorie")
    return category


def update_category(expense: ClubExpense, sent: bool, category: Optional[str]) -> None:
    """Apply a PATCH after its new amount: an expense that turns into income loses its category."""
    if sent:
        expense.category = check_category(category, expense.amount)
    elif expense.amount < 0:
        expense.category = None


# ── Rights ───────────────────────────────────────────────────────────────────

def can_view_receipts(user: User) -> bool:
    return user.has_role(UserRole.treasurer, UserRole.admin) or user.is_auditor


def can_book_any_expense(db: Session, user: User) -> bool:
    """Whether there is any expense this user may book: the club's, or those of a Kegelfahrt."""
    return can_manage_treasury(user, db) or user.has_role(UserRole.committee, UserRole.admin)


def can_edit_receipt(db: Session, user: User, expense: ClubExpense) -> bool:
    """Same people who may edit the expense itself (see club_treasury.py and committee.py)."""
    if can_manage_treasury(user, db):
        return True
    return expense.trip_id is not None and user.has_role(UserRole.committee, UserRole.admin)


# ── Lookup ───────────────────────────────────────────────────────────────────

def current_receipts(db: Session, club_id: int, expense_ids: Optional[Iterable[int]] = None) -> dict[int, ExpenseReceipt]:
    q = db.query(ExpenseReceipt).filter(
        ExpenseReceipt.club_id == club_id, ExpenseReceipt.superseded_at.is_(None))
    if expense_ids is not None:
        q = q.filter(ExpenseReceipt.expense_id.in_(list(expense_ids)))
    return {r.expense_id: r for r in q}


def serialize_receipt(receipt: Optional[ExpenseReceipt], user: User) -> Optional[dict]:
    """What the cash book shows about a receipt. The file name can be telling, so only viewers get it."""
    if receipt is None:
        return None
    can_view = can_view_receipts(user)
    return {
        "id": receipt.id,
        "content_type": receipt.content_type,
        "file_name": receipt.file_name if can_view else None,
        "uploaded_at": receipt.created_at.isoformat() if receipt.created_at else None,
        "uploaded_by_name": receipt.uploaded_by_name,
        "can_view": can_view,
    }


def snapshot_receipt(receipt: Optional[ExpenseReceipt]) -> Optional[dict]:
    """The part an audit freezes and the audit log records: enough to prove which file it was."""
    if receipt is None:
        return None
    return {"id": receipt.id, "sha256": receipt.sha256, "content_type": receipt.content_type}


# ── Changes since an audit ───────────────────────────────────────────────────

def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def receipts_by_expense(db: Session, club_id: int) -> dict[int, list[ExpenseReceipt]]:
    out: dict[int, list[ExpenseReceipt]] = defaultdict(list)
    for r in db.query(ExpenseReceipt).filter(ExpenseReceipt.club_id == club_id).order_by(ExpenseReceipt.id):
        out[r.expense_id].append(r)
    return out


def receipt_changes(snapshot: dict, audit_created_at: Optional[datetime], first_signed_at: Optional[datetime],
                    receipts: dict[int, list[ExpenseReceipt]]) -> list[dict]:
    """How the receipts of a frozen audit differ from today's.

    Audits from before receipts existed carry no ``receipt`` key; for them every receipt was added later.
    """
    out = []
    for b in snapshot.get("bookings", []):
        if b.get("kind") != "expense":
            continue
        rows = receipts.get(b["id"], [])
        frozen_id = (b.get("receipt") or {}).get("id")
        current = next((r for r in rows if r.superseded_at is None), None)
        if current is not None:
            if current.id == frozen_id:
                continue
            kind = "replaced" if frozen_id else "added"
            at, by = _utc(current.created_at), current.uploaded_by_name
        else:
            gone = [r for r in rows if r.superseded_at is not None]
            if not gone:
                continue
            last = gone[-1]
            at, by = _utc(last.superseded_at), last.superseded_by_name
            # Nothing frozen and nothing now: only worth a note if one came and went in between.
            if frozen_id is None and (audit_created_at is None or at <= _utc(audit_created_at)):
                continue
            kind = "removed"
        out.append({
            "expense_id": b["id"], "label": b.get("label"), "kind": kind, "at": at.isoformat(), "by": by,
            "after_signature": first_signed_at is not None and at > _utc(first_signed_at),
        })
    return out


# ── Files ────────────────────────────────────────────────────────────────────

def _sniff(data: bytes) -> Optional[str]:
    """File type by content: browsers guess the declared one from the file name."""
    if data.startswith(b"%PDF-"):
        return "PDF"
    if data.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    if data[4:8] == b"ftyp" and data[8:12] in _HEIF_BRANDS:
        return "HEIF"
    return None


def _to_jpeg(data: bytes, kind: str) -> bytes:
    """Re-encode as an upright JPEG: every browser can show it (HEIC only Safari can), and location
    and other metadata of the photo are gone."""
    from PIL import Image, ImageOps

    if kind == "HEIF":
        import pillow_heif

        pillow_heif.register_heif_opener()
    # iPhone JPEGs with an embedded gain map open as MPO
    img = Image.open(io.BytesIO(data), formats=["JPEG", "MPO"] if kind == "JPEG" else [kind])
    if img.width * img.height > _MAX_PIXELS:
        raise ValueError("too many pixels")
    img = ImageOps.exif_transpose(img)
    img.thumbnail((_MAX_SIDE, _MAX_SIDE), Image.LANCZOS)
    if img.mode in ("RGBA", "LA", "P"):
        rgba = img.convert("RGBA")
        img = Image.new("RGB", rgba.size, "white")
        img.paste(rgba, mask=rgba.getchannel("A"))
    out = io.BytesIO()
    img.convert("RGB").save(out, "JPEG", quality=85, optimize=True)
    return out.getvalue()


def read_receipt(file: UploadFile) -> tuple[bytes, str]:
    """Checked content and type of an uploaded receipt: a PDF as is, a photo as JPEG."""
    data = file.file.read(MAX_RECEIPT_SIZE + 1)
    if len(data) > MAX_RECEIPT_SIZE:
        raise HTTPException(413, "Der Beleg ist zu groß (höchstens 15 MB)")
    kind = _sniff(data)
    if kind is None:
        raise HTTPException(400, "Als Beleg gehen nur Fotos (JPEG, PNG, WebP, HEIC) und PDF")
    if kind == "PDF":
        return data, "application/pdf"
    try:
        return _to_jpeg(data, kind), "image/jpeg"
    except Exception as e:  # Pillow raises many types for broken input
        logger.info("Receipt image not readable: %s", type(e).__name__)
        raise HTTPException(400, "Das Bild lässt sich nicht lesen")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
