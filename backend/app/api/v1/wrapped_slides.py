"""The slides that go with a year review's manuscript, and what of them is on the TV board.

A slide belongs to a section of the manuscript, by its heading. The presenter's phone uncovers it bit
by bit and sends the board only what may be seen already: its link works without a login.
"""
from datetime import UTC, datetime, timedelta
from typing import Literal, Optional

from fastapi import HTTPException
from pydantic import Field
from sqlalchemy.orm import Session

from api.v1.stats import _stickers_of_year, evenings_of_year
from core.schemas import TrimmedModel
from core.storage import key_from_url
from models.season import WrappedDraft

SECTIONS_MAX = 60
ROWS_MAX = 8
HEADING_MAX = 200
TITLE_MAX = 120
VALUE_MAX = 60
CAPTION_MAX = 240
# The phone repeats itself every minute. A board that hears nothing any more returns to the evening.
TV_TIMEOUT = timedelta(minutes=5)

Kind = Literal["number", "ranking", "question", "photo"]


class SlideRow(TrimmedModel):
    name: str = Field(max_length=TITLE_MAX)
    value: str = Field("", max_length=VALUE_MAX)


class Slide(TrimmedModel):
    heading: str = Field(max_length=HEADING_MAX)  # of its section; empty before the first heading
    position: int = Field(ge=0)  # of the section, finds it again after its heading was reworded
    kind: Kind
    title: str = Field(max_length=TITLE_MAX)
    value: str = Field("", max_length=VALUE_MAX)  # the figure, or the answer to the question
    caption: str = Field("", max_length=CAPTION_MAX)
    rows: list[SlideRow] = Field([], max_length=ROWS_MAX)  # best first; of a question: further ones with their answers
    media_url: Optional[str] = None
    basis: str = Field("", max_length=16)  # fingerprint of the section's text it was made for
    suggested: bool = False  # by Claude, not accepted yet
    replaces: Optional["Slide"] = None  # the slide a suggestion would take the place of
    detached: bool = False  # taken off its section by the presenter, until it is given to another


class TvRow(TrimmedModel):
    name: Optional[str] = Field(None, max_length=TITLE_MAX)  # None: still covered
    value: Optional[str] = Field(None, max_length=VALUE_MAX)


class TvView(TrimmedModel):
    """What everybody may see at this moment."""
    slide: int = Field(ge=0)
    kind: Literal["title", "number", "ranking", "question", "photo"]
    title: str = Field(max_length=HEADING_MAX)
    value: Optional[str] = Field(None, max_length=VALUE_MAX)
    caption: Optional[str] = Field(None, max_length=CAPTION_MAX)
    rows: list[TvRow] = Field([], max_length=ROWS_MAX)
    media_url: Optional[str] = None
    preload: list[str] = Field([], max_length=SECTIONS_MAX)  # photos still to come, not shown yet
    celebrate: bool = False


def check_photo(url: Optional[str], club_id: int) -> None:
    """Only photos this club uploaded."""
    if url and not (key_from_url(url) or "").startswith(f"media/media_{club_id}_"):
        raise HTTPException(status_code=400, detail="Invalid photo")


def tv_channel(club_id: int) -> str:
    """Where the event bus announces changes to what the club's board shows."""
    return f"tv:{club_id}"


def on_tv(db: Session, club_id: int) -> Optional[dict]:
    """The view a presenter has on the board right now."""
    draft = db.query(WrappedDraft).filter(
        WrappedDraft.club_id == club_id, WrappedDraft.on_tv_at > datetime.now(UTC) - TV_TIMEOUT,
    ).order_by(WrappedDraft.on_tv_at.desc()).first()
    return draft.on_tv if draft else None


def photos_of_year(db: Session, club_id: int, year: int) -> list[dict]:
    """Photos to choose from: the evenings' highlights and the stickers."""
    photos = [{"url": h.media_url, "caption": h.text or "", "date": e.date.date().isoformat()}
              for e in evenings_of_year(db, club_id, year) for h in e.highlights if h.media_url]
    for s in _stickers_of_year(db, club_id, year):
        day = s.stuck_on or s.created_at.date()
        photos += [{"url": url, "caption": s.caption or s.place_name, "date": day.isoformat()}
                   for url in [s.media_url, *(s.extra_media or [])]]
    prefix = f"/uploads/media/media_{club_id}_"
    return sorted((p for p in photos if p["url"].startswith(prefix)), key=lambda p: p["date"])


SLIDES_SCHEMA = {
    "type": "object",
    "properties": {"reply": {"type": "string", "description": "Bei einem Wunsch ein, zwei Sätze an den Kassenwart: was "
                             "sich ändert oder warum nichts. Sonst leer"},
                   "slides": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "section": {"type": "integer", "description": "nr des Abschnitts aus sections"},
            "kind": {"type": "string", "enum": ["number", "ranking", "question", "photo"]},
            "title": {"type": "string", "description": "Überschrift bzw. die Frage, höchstens 60 Zeichen"},
            "value": {"type": "string", "description": "number: die Zahl mit Einheit, question: die Antwort, sonst leer"},
            "caption": {"type": "string", "description": "Ein kurzer Satz dazu, höchstens 100 Zeichen, oder leer"},
            "rows": {"type": "array", "description": "ranking: 3 bis 5 Plätze, der erste Platz zuerst. "
                     "question: weitere Fragen (name) mit ihrer Antwort (value), höchstens 8. Sonst leer",
                     "items": {"type": "object",
                               "properties": {"name": {"type": "string"}, "value": {"type": "string"}},
                               "required": ["name", "value"], "additionalProperties": False}},
            "photo": {"type": ["integer", "null"], "description": "Nur photo: nr des Fotos aus photos, sonst null"},
        },
        "required": ["section", "kind", "title", "value", "caption", "rows", "photo"],
        "additionalProperties": False,
    }}},
    "required": ["reply", "slides"], "additionalProperties": False,
}

SLIDES_TASK = (
    "Der Kassenwart trägt das Manuskript vor, und auf dem Fernseher an der Kegelbahn läuft zu jedem Abschnitt eine "
    "Folie mit. Schlag für die Abschnitte in sections je höchstens eine Folie vor, passend zu dem, was dort im "
    "Manuskript steht.\n"
    "- number: eine einzelne Zahl, die beeindruckt oder zum Lachen bringt.\n"
    "- ranking: eine Rangliste. Sie wird vom letzten Platz bis zum Sieger einzeln aufgedeckt.\n"
    "- question: eine Ratefrage an alle, die Antwort wird danach aufgedeckt. title darf sie nicht verraten. "
    "Stehen im Abschnitt mehrere Ratefragen, kommt die erste in title und value und jede weitere in rows, in der "
    "Reihenfolge des Manuskripts. Sie erscheinen einzeln, jede mit ihrer Antwort, bevor die nächste kommt. "
    "Steht die Antwort erst in einem späteren Abschnitt, gehört sie trotzdem auf die Folie der Frage, und der spätere "
    "Abschnitt bekommt keine eigene dafür.\n"
    "- photo: ein Foto aus photos, wenn seine Beschreibung oder sein Datum klar zum Abschnitt passt. Du siehst die "
    "Bilder selbst nicht.\n"
    "Wechsle ab und setz ein bis drei Ratefragen dorthin, wo die Auflösung überrascht. Begrüßung, Überleitungen und "
    "Schluss brauchen keine Folie, lass sie weg. Nimm nur Zahlen und Namen, die in facts oder im Manuskript stehen "
    "oder sich daraus errechnen, und schreib Beträge wie 12,50 €. Die Folien sieht jeder im Raum: nichts, was "
    "jemanden bloßstellt, und keine offenen Beträge einzelner."
)

WISH_TASK = (
    "\n\nDiesmal hat der Kassenwart einen Wunsch zu den Folien in sections. Unter slide steht jeweils, was die Folie "
    "jetzt zeigt; null heißt, dass sie nur die Überschrift zeigt. Setz den Wunsch um, er geht den Vorgaben zu Auswahl "
    "und Abwechslung vor. Gib nur Folien zurück, die sich dadurch ändern, diese aber vollständig, und lass an ihnen "
    "stehen, was der Wunsch nicht betrifft. Folien hinzufügen oder entfernen, das Manuskript ändern oder die "
    "Reihenfolge tauschen kannst du hier nicht. Verlangt er das, sag in reply, wo es geht: neue Folien über „Neue "
    "Folie“, Verschieben über das Menü der Folie, Entfernen beim Bearbeiten der Folie, Texte im Reiter „Ideen“ oder "
    "„Manuskript“.\n\nDer Kassenwart wünscht sich:\n"
)


def slide_for_claude(slide: Optional[Slide], photos: list[dict]) -> Optional[dict]:
    """What a slide shows now, with its photo as a number like in the answer."""
    if slide is None:
        return None
    return {**slide.model_dump(include={"kind", "title", "value", "caption", "rows"}),
            "photo": next((i for i, p in enumerate(photos) if p["url"] == slide.media_url), None)}


def read_suggestions(raw: list[dict], sections: list[dict], photos: list[dict]) -> list[dict]:
    """Claude's answer as slides, without the ones that do not hold together."""
    slides: dict[int, dict] = {}
    for s in raw:
        nr, photo = s["section"], s["photo"]
        if not 0 <= nr < len(sections) or nr in slides or not s["title"].strip():
            continue
        rows = [{"name": r["name"][:TITLE_MAX], "value": r["value"][:VALUE_MAX]} for r in s["rows"] if r["name"].strip()]
        if s["kind"] == "question":
            rows = [r for r in rows if r["value"].strip()]
        url = photos[photo]["url"] if photo is not None and 0 <= photo < len(photos) else None
        complete = {"number": s["value"].strip(), "question": s["value"].strip(), "ranking": rows, "photo": url}
        if not complete[s["kind"]]:
            continue
        slides[nr] = Slide(
            **sections[nr], kind=s["kind"], title=s["title"][:TITLE_MAX], caption=s["caption"][:CAPTION_MAX],
            value=s["value"][:VALUE_MAX] if s["kind"] in ("number", "question") else "",
            rows=rows[:ROWS_MAX] if s["kind"] in ("ranking", "question") else [],
            media_url=url if s["kind"] == "photo" else None, suggested=True,
        ).model_dump()
    return [slides[nr] for nr in sorted(slides)]
