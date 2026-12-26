"""Preparing the presentation of the year review.

Members see a year's review only after the first evening of the next year. Whoever presents it
there (Kassenwart, Betreiber) gets the figures from December on, in more detail than the review
shows, and builds a manuscript from them in a conversation with Claude. Figures and manuscript
work without the AI as well.
"""
from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy.orm import Session

from api.deps import require_treasurer
from api.v1.ai import SYSTEM_PROMPT, _alias, _require_ai, _run
from api.v1.stats import (
    _compute_wrapped,
    _member_predictions,
    _penalty_euro,
    _wrapped_stickers,
    _year_penalty_by_member,
    club_wrapped,
    evenings_of_year,
)
from core.clubtime import wall_now
from core.database import get_db
from core.schemas import TrimmedModel
from models.evening import Evening, RegularMember
from models.season import WrappedDraft
from models.user import User

router = APIRouter(prefix="/wrapped-prep", tags=["wrapped-prep"])

TEXT_MAX = 20000
MESSAGE_MAX = 1500
HISTORY_MAX = 12


def _check_year(year: int) -> None:
    if wall_now().date() < date(year, 12, 1):
        raise HTTPException(status_code=403, detail="The review can be prepared from December on")


def _winners(e: Evening, winner_ref: str | None) -> list:
    kind, _, ref = (winner_ref or "").partition(":")
    return [p for p in e.players if ref and ref == str(p.id if kind == "p" else p.team_id)]


def _evening_row(e: Evening) -> dict:
    names = {p.id: _alias(p.regular_member, p.name) for p in e.players}
    paid: dict[str, float] = {}
    for log in e.penalty_log:
        if not log.is_deleted and log.player_id in names:
            paid[names[log.player_id]] = paid.get(names[log.player_id], 0) + _penalty_euro(log)
    top = max(paid.items(), key=lambda kv: kv[1], default=None)
    return {
        "date": e.date.date().isoformat(),
        "venue": e.venue,
        "player_count": len(e.players),
        "king": next((names[p.id] for p in e.players if p.is_king), None),
        "penalty_total": round(sum(_penalty_euro(log) for log in e.penalty_log if not log.is_deleted), 2),
        "top_payer": {"name": top[0], "amount": round(top[1], 2)} if top and top[1] > 0 else None,
        "highlights": [h.text for h in e.highlights if h.text],
    }


def prep_facts(db: Session, club_id: int, year: int) -> dict | None:
    """Everything the presenter and Claude work from, or None for a year without evenings."""
    evenings = sorted(evenings_of_year(db, club_id, year), key=lambda e: e.date)
    if not evenings:
        return None
    penalties = _year_penalty_by_member(evenings)
    members = []
    for m in db.query(RegularMember).filter(
            RegularMember.club_id == club_id, RegularMember.is_guest.is_(False)).all():
        w = _compute_wrapped(evenings, m.id, year, penalties, _member_predictions(db, club_id, m.id))
        if w["has_data"]:
            members.append({"id": m.id, "name": _alias(m, None), **_wrapped_stickers(db, club_id, m.id, year), **{
                k: v for k, v in w.items()
                if k not in ("year", "regular_member_id", "has_data", "total_evenings", "ranked_members")}})
    president = next((
        _alias(winners[0].regular_member, winners[0].name)
        for e in reversed(evenings) for g in e.games
        if g.is_president_game and not g.is_deleted and len(winners := _winners(e, g.winner_ref)) == 1), None)
    previous = club_wrapped(db, club_id, year - 1)
    return {
        "year": year,
        "club": {**club_wrapped(db, club_id, year), "president": president},
        "previous_year": previous if previous["evening_count"] else None,
        "members": sorted(members, key=lambda m: -m["penalty_total"]),
        "evenings": [_evening_row(e) for e in evenings],
    }


def _facts_or_404(db: Session, club_id: int, year: int) -> dict:
    _check_year(year)
    facts = prep_facts(db, club_id, year)
    if facts is None:
        raise HTTPException(status_code=404, detail="No evenings in this year")
    return facts


def _draft(db: Session, club_id: int, year: int) -> WrappedDraft | None:
    return db.query(WrappedDraft).filter(WrappedDraft.club_id == club_id, WrappedDraft.year == year).first()


def _save(db: Session, club_id: int, year: int, text: str) -> None:
    draft = _draft(db, club_id, year)
    if draft is None:
        draft = WrappedDraft(club_id=club_id, year=year)
        db.add(draft)
    draft.text = text
    db.commit()


@router.get("/{year}")
def get_prep(year: int, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """The year's figures in detail and the manuscript so far."""
    facts = _facts_or_404(db, user.club_id, year)
    draft = _draft(db, user.club_id, year)
    return {"facts": facts, "text": draft.text if draft else ""}


class DraftUpdate(TrimmedModel):
    text: str = Field(max_length=TEXT_MAX)


@router.put("/{year}")
def save_draft(year: int, data: DraftUpdate, db: Session = Depends(get_db),
               user: User = Depends(require_treasurer)):
    _check_year(year)
    _save(db, user.club_id, year, data.text)
    return {"text": data.text}


class PrepTurn(TrimmedModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=4000)


class PrepRequest(TrimmedModel):
    message: str = Field(min_length=1, max_length=MESSAGE_MAX)
    text: Optional[str] = Field(None, max_length=TEXT_MAX)  # the manuscript as it stands on screen
    history: list[PrepTurn] = []


_SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string", "description": "Kurze Antwort im Gespräch, Markdown erlaubt"},
        "text": {"type": ["string", "null"],
                 "description": "Das vollständige neue Manuskript als Markdown, null wenn es unverändert bleibt"},
        "suggestions": {"type": "array", "items": {"type": "string"},
                        "description": "3 bis 4 passende nächste Fragen oder Aufträge, je höchstens 8 Wörter"},
    },
    "required": ["reply", "text", "suggestions"],
    "additionalProperties": False,
}

_TASK = (
    "Du bereitest mit dem Kassenwart die Präsentation des Jahresrückblicks vor. Er trägt sie beim ersten "
    "Kegeln des neuen Jahres vor den Mitgliedern vor. In <daten> stehen unter facts die Zahlen des Jahres "
    "(club, zum Vergleich previous_year, members, evenings; Beträge in Euro), unter manuscript das "
    "bisherige Manuskript und unter conversation das bisherige Gespräch.\n\n"
    "Beantworte Fragen zu den Zahlen in reply knapp und mit konkreten Namen und Werten. Für Fun Facts und Auffälligkeiten darfst du mit den Zahlen rechnen (Summen, Anteile, "
    "Vergleiche, Serien über die Abende), aber keine dazuerfinden. Soll das Manuskript "
    "geschrieben oder geändert werden, gib es in text vollständig zurück und sag in reply in ein, zwei "
    "Sätzen, was du gemacht hast. Ändere nur, worum gebeten wurde, und lass den Rest wörtlich stehen: "
    "Der Kassenwart kann ihn von Hand geschrieben haben. Bei reinen Fragen ist text null.\n\n"
    "Das Manuskript ist zum Vorlesen gedacht: kurze Abschnitte mit Überschriften, erst der Verein, dann die "
    "Geschichten und Titel einzelner Mitglieder, am Ende ein Ausblick. title_key ist der Kegler-Typ aus dem "
    "persönlichen Rückblick; umschreib ihn auf Deutsch und nenn nie den Schlüssel selbst. avg_pins und "
    "total_pins gibt es nur, wenn Würfe erfasst wurden. Fehlt etwas in den Daten, sag das, statt zu raten.\n\n"
    "In suggestions schlägst du vor, was als Nächstes lohnt: Fragen zu Auffälligkeiten in den Zahlen oder "
    "Änderungen am Manuskript, aus Sicht des Kassenwarts formuliert und nichts, was schon erledigt ist."
)


@router.post("/{year}/ask")
def ask(year: int, data: PrepRequest, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """One turn of the conversation. A changed manuscript is saved right away."""
    facts = _facts_or_404(db, user.club_id, year)
    cfg = _require_ai(db, user, "recaps")
    result = _run(
        SYSTEM_PROMPT,
        {"facts": facts, "manuscript": data.text or "",
         "conversation": [t.model_dump() for t in data.history[-HISTORY_MAX:]]},
        _SCHEMA, task=f"{_TASK}\n\nDer Kassenwart sagt jetzt:\n{data.message}",
        model=cfg["model"], max_tokens=12000,
    )
    text = (result["text"] or "").strip()[:TEXT_MAX] or None
    if text:
        _save(db, user.club_id, year, text)
    return {"reply": result["reply"], "text": text, "suggestions": result["suggestions"][:4]}
