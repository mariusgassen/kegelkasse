"""Preparing the presentation of the year review.

Members see a year's review only after the first evening of the next year. Whoever presents it
there (Kassenwart, Betreiber) gets the figures from December on, in more detail than the review
shows, and writes a manuscript from them, optionally in a conversation with Claude. There can be
several drafts, each with its own conversation.
"""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field
from sqlalchemy.orm import Session

from api.deps import require_treasurer
from api.v1.ai import SYSTEM_PROMPT, _require_ai, _run
from api.v1.audit import _user_names
from api.v1.wrapped_facts import prep_facts
from core.clubtime import wall_now
from core.database import get_db
from core.schemas import TrimmedModel
from models.season import WrappedDraft
from models.user import User

router = APIRouter(prefix="/wrapped-prep", tags=["wrapped-prep"])

TEXT_MAX = 20000
MESSAGE_MAX = 1500
TITLE_MAX = 80
HISTORY_MAX = 12  # messages Claude gets to see
MESSAGES_MAX = 100  # messages kept


def _check_year(year: int) -> None:
    if wall_now().date() < date(year, 12, 1):
        raise HTTPException(status_code=403, detail="The review can be prepared from December on")


def _facts_or_404(db: Session, club_id: int, year: int) -> dict:
    _check_year(year)
    facts = prep_facts(db, club_id, year)
    if facts is None:
        raise HTTPException(status_code=404, detail="No evenings in this year")
    return facts


def _serialize(db: Session, draft: WrappedDraft) -> dict:
    return {
        "created_by_name": _user_names(db, {draft.created_by}).get(draft.created_by),
        "id": draft.id, "title": draft.title, "text": draft.text, "messages": draft.messages,
        "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
    }


def _draft_or_404(db: Session, club_id: int, draft_id: int) -> WrappedDraft:
    draft = db.query(WrappedDraft).filter(WrappedDraft.id == draft_id, WrappedDraft.club_id == club_id).first()
    if draft is None:
        raise HTTPException(status_code=404, detail="Draft not found")
    return draft


@router.get("/{year}")
def get_prep(year: int, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """The year's figures in detail and the drafts so far, the latest first."""
    facts = _facts_or_404(db, user.club_id, year)
    drafts = db.query(WrappedDraft).filter(
        WrappedDraft.club_id == user.club_id, WrappedDraft.year == year,
    ).order_by(WrappedDraft.updated_at.desc(), WrappedDraft.id.desc()).all()
    return {"facts": facts, "drafts": [_serialize(db, d) for d in drafts]}


class DraftCreate(TrimmedModel):
    title: str = Field(min_length=1, max_length=TITLE_MAX)
    text: str = Field("", max_length=TEXT_MAX)


class DraftUpdate(TrimmedModel):
    title: Optional[str] = Field(None, min_length=1, max_length=TITLE_MAX)
    text: Optional[str] = Field(None, max_length=TEXT_MAX)


@router.post("/{year}/drafts")
def create_draft(year: int, data: DraftCreate, db: Session = Depends(get_db),
                 user: User = Depends(require_treasurer)):
    _check_year(year)
    draft = WrappedDraft(club_id=user.club_id, year=year, title=data.title, text=data.text, messages=[],
                         created_by=user.id)
    db.add(draft)
    db.commit()
    return _serialize(db, draft)


@router.patch("/drafts/{draft_id}")
def update_draft(draft_id: int, data: DraftUpdate, db: Session = Depends(get_db),
                 user: User = Depends(require_treasurer)):
    draft = _draft_or_404(db, user.club_id, draft_id)
    for key, value in data.model_dump(exclude_none=True).items():
        setattr(draft, key, value)
    db.commit()
    return _serialize(db, draft)


@router.delete("/drafts/{draft_id}", status_code=204)
def delete_draft(draft_id: int, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    db.delete(_draft_or_404(db, user.club_id, draft_id))
    db.commit()


class AskRequest(TrimmedModel):
    message: str = Field(min_length=1, max_length=MESSAGE_MAX)


class SuggestRequest(TrimmedModel):
    shown: list[str] = Field([], max_length=40)


_SUGGESTIONS = {"type": "array", "items": {"type": "string"},
                "description": "3 bis 4 passende nächste Fragen oder Aufträge, je höchstens 8 Wörter"}

_ANSWER_SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string", "description": "Antwort im Gespräch, Markdown erlaubt"},
        "passage": {"type": ["string", "null"],
                    "description": "Text fürs Manuskript als Markdown, null wenn nur geantwortet wird"},
        "replaces": {"type": "boolean",
                     "description": "true, wenn passage das ganze Manuskript ersetzt, false zum Anhängen"},
        "suggestions": _SUGGESTIONS,
    },
    "required": ["reply", "passage", "replaces", "suggestions"],
    "additionalProperties": False,
}

_SUGGEST_SCHEMA = {
    "type": "object", "properties": {"suggestions": _SUGGESTIONS},
    "required": ["suggestions"], "additionalProperties": False,
}

_CONTEXT = (
    "Du bereitest mit dem Kassenwart die Präsentation des Jahresrückblicks vor. Er trägt sie beim ersten "
    "Kegeln des neuen Jahres vor den Mitgliedern vor. In <daten> stehen unter facts die Zahlen des Jahres "
    "(Beträge in Euro), unter manuscript das bisherige Manuskript und unter conversation das bisherige "
    "Gespräch.\n"
    "So liest du die Zahlen:\n"
    "- members sind Mitglieder (status former = ausgetreten), guests die Gäste mit ihren Abenden. joined_on und "
    "left_on sind Ein- und Austritt. Ist joined_on leer, war das Mitglied schon im Vorjahr dabei.\n"
    "- Wer fehlt, zahlt einen Abwesenheitsbeitrag: absence_total und absences. Er ist kein Vergehen; "
    "cancelled heißt, dass abgesagt war. Bei members und club steckt er in penalty_total mit drin, "
    "penalties_by_type und die Abende führen ihn getrennt.\n"
    "- penalty_rank zählt nur Mitglieder.\n"
    "- Strafarten mit correction true (z. B. Nachtrag) sind von Hand gebuchte Summen aus dem Übergang von Papier "
    "auf die App oder Korrekturen zwischen beiden. Es sind echte Strafen, sie zählen in Summen und Rängen mit. "
    "Welche Vergehen an welchen Abenden dahinterstecken, weiß niemand: Nenn sie nie als teuerste oder häufigste "
    "Strafe. Die Abende führen sie getrennt als correction_total.\n"
    "- prediction_tips 0 im Verein heißt, dass niemand beim Königstipp mitgemacht hat. previous_year null heißt, "
    "dass aus dem Vorjahr keine Abende in der App sind. Unter 50 Würfen im Jahr (throw_count) sagt avg_pins nichts "
    "aus.\n"
    "- treasury ist die Vereinskasse des Jahres, open_now die heute offenen Beträge aller zusammen.\n\n"
)

_SUGGEST_RULES = (
    "In suggestions schlägst du vor, was als Nächstes lohnt: Fragen zu Auffälligkeiten in den Zahlen, "
    "Ideen für Fun Facts oder Änderungen am Manuskript, aus Sicht des Kassenwarts formuliert und nichts, "
    "was schon erledigt ist."
)

_ANSWER_TASK = _CONTEXT + (
    "Beantworte Fragen zu den Zahlen in reply knapp und mit konkreten Namen und Werten. Für Fun Facts und "
    "Auffälligkeiten darfst du mit den Zahlen rechnen (Summen, Anteile, Vergleiche, Serien über die "
    "Abende), aber keine dazuerfinden. title_key ist der Kegler-Typ aus dem persönlichen Rückblick; "
    "umschreib ihn auf Deutsch und nenn nie den Schlüssel selbst. avg_pins und total_pins gibt es nur, wenn "
    "Würfe erfasst wurden. Fehlt etwas in den Daten, sag das, statt zu raten.\n\n"
    "Du änderst das Manuskript nicht selbst, der Kassenwart übernimmt deine Texte mit einem Knopf. Soll "
    "etwas fürs Manuskript entstehen, steht es fertig formuliert in passage und reply sagt nur in einem "
    "Satz, was es ist, ohne den Text zu wiederholen. Ein neuer Abschnitt wird angehängt (replaces false). "
    "Bei Änderungen am bestehenden Text enthält passage das vollständige Manuskript (replaces true): "
    "Ändere dann nur, worum gebeten wurde, und lass den Rest wörtlich stehen. Bei reinen Fragen ist passage "
    "null.\n\n"
    "Das Manuskript ist zum Vorlesen gedacht: kurze Abschnitte mit Überschriften, erst der Verein, dann die "
    "Geschichten und Titel einzelner Mitglieder, am Ende ein Ausblick.\n\n"
) + _SUGGEST_RULES


def _ai_data(facts: dict, draft: WrappedDraft) -> dict:
    return {
        "facts": facts, "manuscript": draft.text,
        "conversation": [{k: m[k] for k in ("role", "text", "passage") if m.get(k)}
                         for m in draft.messages[-HISTORY_MAX:]],
    }


@router.post("/drafts/{draft_id}/ask")
def ask(draft_id: int, data: AskRequest, db: Session = Depends(get_db), user: User = Depends(require_treasurer)):
    """One turn of the conversation. It never touches the manuscript: the presenter takes texts over."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    facts = _facts_or_404(db, user.club_id, draft.year)
    cfg = _require_ai(db, user, "recaps")
    result = _run(
        SYSTEM_PROMPT, _ai_data(facts, draft), _ANSWER_SCHEMA,
        task=f"{_ANSWER_TASK}\n\nDer Kassenwart sagt jetzt:\n{data.message}",
        model=cfg["model"], max_tokens=12000,
    )
    passage = (result["passage"] or "").strip()[:TEXT_MAX] or None
    turns = [
        {"role": "user", "text": data.message},
        {"role": "assistant", "text": result["reply"], "passage": passage,
         "replaces": bool(passage and result["replaces"]), "suggestions": result["suggestions"][:4]},
    ]
    draft.messages = [*draft.messages, *turns][-MESSAGES_MAX:]
    db.commit()
    return {"messages": draft.messages}


@router.post("/drafts/{draft_id}/suggestions")
def more_suggestions(draft_id: int, data: SuggestRequest, db: Session = Depends(get_db),
                     user: User = Depends(require_treasurer)):
    """Further ideas for what to ask, other than the ones already shown."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    facts = _facts_or_404(db, user.club_id, draft.year)
    cfg = _require_ai(db, user, "recaps")
    result = _run(
        SYSTEM_PROMPT, {**_ai_data(facts, draft), "already_shown": [s[:200] for s in data.shown]}, _SUGGEST_SCHEMA,
        task=f"{_CONTEXT}{_SUGGEST_RULES} Wiederhole nichts aus already_shown, auch nicht umformuliert.",
        model=cfg["search_model"], max_tokens=4000,
    )
    return {"suggestions": result["suggestions"][:4]}
