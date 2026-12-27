"""Preparing the presentation of the year review.

Members see a year's review only after the first evening of the next year. Whoever presents it
there (Kassenwart, Betreiber) gets the figures from December on, in more detail than the review
shows, and writes a manuscript from them, optionally in a conversation with Claude. There can be
several drafts, each with its own conversation and slides. One of them goes out as a post in the news.
"""
from datetime import UTC, date, datetime
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import AwareDatetime, Field
from sqlalchemy.orm import Session

from api.deps import require_year_review_host
from api.v1.ai import SYSTEM_PROMPT, _require_ai, _run
from api.v1.audit import _user_names
from api.v1.comments import _as_utc
from api.v1.wrapped_facts import prep_facts
from api.v1.wrapped_slides import (
    HEADING_MAX,
    SECTIONS_MAX,
    SLIDES_SCHEMA,
    SLIDES_TASK,
    Slide,
    TvView,
    WISH_TASK,
    check_photo,
    photos_of_year,
    read_suggestions,
    slide_for_claude,
    tv_channel,
)
from core.clubtime import wall_now
from core.database import get_db
from core.events import event_bus
from core.schemas import TrimmedModel
from models.committee import ClubAnnouncement
from models.season import WrappedDraft
from models.user import User
from services.announcements import push_announcement, release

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


def _post(db: Session, draft: WrappedDraft) -> Optional[ClubAnnouncement]:
    """The post the draft goes or went out as, unless it was deleted."""
    if draft.announcement_id is None:
        return None
    return db.query(ClubAnnouncement).filter(
        ClubAnnouncement.id == draft.announcement_id, ClubAnnouncement.is_deleted.is_(False)).first()


def _serialize(db: Session, draft: WrappedDraft) -> dict:
    post = _post(db, draft)
    return {
        "created_by": draft.created_by,
        "post": post and {
            "id": post.id, "title": post.title, "published": post.publish_at is None,
            "at": _as_utc(post.publish_at or post.created_at).isoformat(),
        },
        "created_by_name": _user_names(db, {draft.created_by}).get(draft.created_by),
        "id": draft.id, "title": draft.title, "text": draft.text, "messages": draft.messages,
        "slides": draft.slides,
        "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
    }


def _draft_or_404(db: Session, club_id: int, draft_id: int) -> WrappedDraft:
    draft = db.query(WrappedDraft).filter(WrappedDraft.id == draft_id, WrappedDraft.club_id == club_id).first()
    if draft is None:
        raise HTTPException(status_code=404, detail="Draft not found")
    return draft


def _adopt(draft: WrappedDraft, user: User) -> None:
    """Drafts from before migration 103 have no author: whoever works on one next becomes it."""
    if draft.created_by is None:
        draft.created_by = user.id


@router.get("/{year}")
def get_prep(year: int, db: Session = Depends(get_db), user: User = Depends(require_year_review_host)):
    """The year's figures in detail and the drafts so far, the latest first."""
    facts = _facts_or_404(db, user.club_id, year)
    drafts = db.query(WrappedDraft).filter(
        WrappedDraft.club_id == user.club_id, WrappedDraft.year == year,
    ).order_by(WrappedDraft.updated_at.desc(), WrappedDraft.id.desc()).all()
    return {"facts": facts, "drafts": [_serialize(db, d) for d in drafts],
            "photos": photos_of_year(db, user.club_id, year)}


class DraftCreate(TrimmedModel):
    title: str = Field(min_length=1, max_length=TITLE_MAX)
    text: str = Field("", max_length=TEXT_MAX)
    slides: list[Slide] = Field([], max_length=SECTIONS_MAX)


class TakenMark(TrimmedModel):
    text: str = Field(max_length=TEXT_MAX)
    taken: bool


class DraftUpdate(TrimmedModel):
    title: Optional[str] = Field(None, min_length=1, max_length=TITLE_MAX)
    text: Optional[str] = Field(None, max_length=TEXT_MAX)
    taken: Optional[TakenMark] = None  # an answer that went into the manuscript, or was taken out again
    slides: Optional[list[Slide]] = Field(None, max_length=SECTIONS_MAX)


def _checked(slides: list[Slide], club_id: int) -> list[dict]:
    for s in slides:
        check_photo(s.media_url, club_id)
        if s.replaces:
            _checked([s.replaces], club_id)
    return [s.model_dump() for s in slides]


@router.post("/{year}/drafts")
def create_draft(year: int, data: DraftCreate, db: Session = Depends(get_db),
                 user: User = Depends(require_year_review_host)):
    _check_year(year)
    draft = WrappedDraft(club_id=user.club_id, year=year, title=data.title, text=data.text, messages=[],
                         slides=_checked(data.slides, user.club_id), created_by=user.id)
    db.add(draft)
    db.commit()
    return _serialize(db, draft)


@router.patch("/drafts/{draft_id}")
def update_draft(draft_id: int, data: DraftUpdate, db: Session = Depends(get_db),
                 user: User = Depends(require_year_review_host)):
    draft = _draft_or_404(db, user.club_id, draft_id)
    _adopt(draft, user)
    if data.title is not None:
        draft.title = data.title
    if data.text is not None:
        draft.text = data.text
        post = _post(db, draft)
        if post and post.publish_at is not None:
            post.text = data.text
    if data.slides is not None:
        draft.slides = _checked(data.slides, user.club_id)
    if data.taken is not None:
        draft.messages = [
            {**m, "taken": data.taken.taken}
            if m["role"] == "assistant" and (m.get("passage") or m["text"]).strip() == data.taken.text else m
            for m in draft.messages]
    db.commit()
    return _serialize(db, draft)


@router.delete("/drafts/{draft_id}", status_code=204)
def delete_draft(draft_id: int, db: Session = Depends(get_db), user: User = Depends(require_year_review_host)):
    draft = _draft_or_404(db, user.club_id, draft_id)
    _withdraw(db, draft)
    db.delete(draft)
    db.commit()


def _withdraw(db: Session, draft: WrappedDraft) -> None:
    """Drop the draft's post if it is still waiting. One that is out stays."""
    post = _post(db, draft)
    if post and post.publish_at is not None:
        post.is_deleted = True
        draft.announcement_id = None


class PostRequest(TrimmedModel):
    title: str = Field(min_length=1, max_length=TITLE_MAX)
    publish_at: Optional[AwareDatetime] = None  # in the past or empty: at once


@router.put("/drafts/{draft_id}/post")
def post_draft(draft_id: int, data: PostRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db),
               user: User = Depends(require_year_review_host)):
    """Make this draft the final one: it goes out as a post, at once or at a set time.

    Until then the post follows the manuscript. Only one draft of a year can be waiting.
    """
    draft = _draft_or_404(db, user.club_id, draft_id)
    if not draft.text.strip():
        raise HTTPException(status_code=400, detail="The manuscript is empty")
    post = _post(db, draft)
    if post and post.publish_at is None:
        raise HTTPException(status_code=409, detail="Already published")
    for other in db.query(WrappedDraft).filter(
            WrappedDraft.club_id == user.club_id, WrappedDraft.year == draft.year, WrappedDraft.id != draft.id):
        _withdraw(db, other)
    if post is None:
        post = ClubAnnouncement(club_id=user.club_id, created_by=user.id)
        db.add(post)
    post.title, post.text = data.title, draft.text
    post.publish_at = (data.publish_at or datetime.now(UTC)).astimezone(UTC)
    db.flush()
    draft.announcement_id = post.id
    _adopt(draft, user)
    db.commit()
    if release(db, post.id):
        db.refresh(post)
        background_tasks.add_task(push_announcement, db, post)
    return _serialize(db, draft)


@router.delete("/drafts/{draft_id}/post")
def withdraw_post(draft_id: int, db: Session = Depends(get_db), user: User = Depends(require_year_review_host)):
    """Not final after all: the post does not go out."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    _withdraw(db, draft)
    db.commit()
    return _serialize(db, draft)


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
                     "description": "true, wenn passage das ganze Manuskript ersetzt, false für einen Abschnitt zum Einarbeiten"},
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
    "- members sind Mitglieder (status former = ausgetreten), guests die Gäste mit ihren Abenden. memberships "
    "sind die Mitgliedszeiten mit Eintritt (from) und Austritt (to), mehrere bei Wiedereintritt. Ist from leer, war "
    "das Mitglied schon im Vorjahr dabei; ist to leer, ist es noch Mitglied. Wer im Jahr ein- oder austrat und an "
    "anderen Abenden als Gast kam, steht in beiden Listen. attendance_pct rechnet immer mit allen Abenden des "
    "Jahres.\n"
    "- Wer fehlt, zahlt einen Abwesenheitsbeitrag: absence_total und absences. Er ist kein Vergehen; "
    "cancelled heißt, dass abgesagt war. Bei members und club steckt er in penalty_total mit drin, "
    "penalties_by_type und die Abende führen ihn getrennt.\n"
    "- Gästedeckel: Gäste zahlen pro Abend höchstens club.guest_cap (null = kein Deckel), auch wenn mehr gebucht "
    "ist. Bei Gästen ist penalties bzw. penalty_total das Gebuchte und pays bzw. pays_total das, was sie zahlen "
    "müssen. Stell hohe Gästestrafen nie als Einnahme hin. guests_waived ist, was der Deckel ihnen erlässt.\n"
    "- Der Abwesenheitsbeitrag ist der Durchschnitt der gebuchten Strafen aller Anwesenden, ohne Deckel. Teure Gäste "
    "machen das Fehlen also teurer: absence_extra ist, was die Abwesenden zusammen dadurch mehr zahlen.\n"
    "- penalty_rank zählt nur Mitglieder.\n"
    "- Strafarten mit correction true (z. B. Nachtrag) sind von Hand gebuchte Summen aus dem Übergang von Papier "
    "auf die App oder Korrekturen zwischen beiden. Es sind echte Strafen, sie zählen in Summen und Rängen mit. "
    "Welche Vergehen an welchen Abenden dahinterstecken, weiß niemand: Nenn sie nie als teuerste oder häufigste "
    "Strafe. Die Abende führen sie getrennt als correction_total.\n"
    "- Abende mit only_sums true liefen auf Papier: Nur die Strafen-Summen pro Person sind nachgetragen, "
    "Einzelstrafen fehlen und Spiele stehen höchstens zum Teil drin. Zieh daraus keine Rekorde, Vergleiche oder Trends und sag dazu, dass "
    "Angaben fehlen.\n"
    "- club.penalty_total ist das Gebuchte, club.pays_total das, was nach dem Gästedeckel zu zahlen ist.\n"
    "- prediction_tips 0 im Verein heißt, dass niemand beim Königstipp mitgemacht hat, null, dass der Verein kein Tippspiel hat: Dann erwähne es nicht. "
    "previous_year null heißt, "
    "dass aus dem Vorjahr keine Abende in der App sind. Unter 50 Würfen im Jahr (throw_count) sagt avg_pins nichts "
    "aus.\n"
    "- treasury ist die Vereinskasse des Jahres, open_now die heute offenen Beträge aller zusammen.\n"
    "- pins sind die Vereinsnadeln: wofür es sie gibt (description), der heutige Träger (holder), seit wann er sie hat "
    "(since) und die früheren in past_holders, der letzte zuerst. Leere Daten sind unbekannt: Rate sie nicht. Der Pin mit president true gehört dem Präsidenten. club.president ist, wer das "
    "Präsidentenspiel des Jahres gewonnen hat; ist es leer, gilt der Träger des Präsidenten-Pins. Beim ersten Kegeln des "
    "neuen Jahres werden alle Pins neu vergeben und ein neuer Präsident ausgekegelt. Wer sie dann hat, gibt sie dort "
    "ab: Das passt zu einem Rückblick auf die Amtszeit und als Überleitung zur Neuvergabe. Die Nachfolger stehen "
    "noch nicht fest. Liegt since schon im neuen Jahr, ist der Pin bereits neu vergeben: "
    "Dann ist holder der neue Träger, und wer ihn im Jahr des Rückblicks trug, steht in past_holders.\n\n"
)

_SUGGEST_RULES = (
    "In suggestions schlägst du vor, was als Nächstes lohnt: Fragen zu Auffälligkeiten in den Zahlen, "
    "Ideen für Fun Facts oder Änderungen am Manuskript, aus Sicht des Kassenwarts formuliert und nichts, "
    "was schon erledigt ist."
)

# The app splits the manuscript at its headings: an answer under its own would be a slide of its own
_QUIZ_RULES = (
    "Jede Überschrift, egal welcher Ebene, wird beim Vortragen eine eigene Folie. Bei Ratefragen steht deshalb jede "
    "Antwort direkt hinter ihrer Frage im selben Abschnitt, nie unter einer eigenen Überschrift und nie gesammelt am "
    "Schluss. Mehrere Ratefragen hintereinander kommen zusammen unter eine Überschrift, ohne Zwischenüberschriften."
)

_ANSWER_TASK = _CONTEXT + (
    "Beantworte Fragen zu den Zahlen in reply knapp und mit konkreten Namen und Werten. Für Fun Facts und "
    "Auffälligkeiten darfst du mit den Zahlen rechnen (Summen, Anteile, Vergleiche, Serien über die "
    "Abende), aber keine dazuerfinden. title_key ist der Kegler-Typ aus dem persönlichen Rückblick; "
    "umschreib ihn auf Deutsch und nenn nie den Schlüssel selbst. avg_pins und total_pins gibt es nur, wenn "
    "Würfe erfasst wurden. Fehlt etwas in den Daten, sag das, statt zu raten.\n\n"
    "Was mit passage geschieht, hängt vom Auftrag ab:\n"
    "- Verlangt er, am Manuskript etwas zu ändern, zu kürzen oder einzuarbeiten, oder will er einen ganzen Entwurf: "
    "passage ist das vollständige neue Manuskript und replaces true. Es ersetzt das bisherige sofort. Ändere nur, "
    "worum gebeten wurde, und lass den Rest wörtlich stehen. reply sagt in ein, zwei Sätzen, was jetzt anders ist.\n"
    "- Will er Ideen oder Texte sehen, ohne dass vom Ändern des Manuskripts die Rede ist: passage ist nur der neue "
    "Text und replaces false, nie das ganze Manuskript oder Abschnitte, die schon darin stehen. Er arbeitet ihn mit "
    "einem Knopf ein, schreib ihn also ohne Anrede und Schluss. reply sagt in einem Satz, was es ist.\n"
    "- Bei reinen Fragen ist passage null.\n"
    "Wiederhole den Text aus passage nie in reply. Was auf den Folien steht, änderst du hier nicht: Dafür gibt es im "
    "Reiter „Folien“ das Feld „Wunsch zu den Folien“.\n\n"
    "Das Manuskript ist zum Vorlesen gedacht: kurze Abschnitte mit Überschriften, erst der Verein, dann die "
    "Geschichten und Titel einzelner Mitglieder, am Ende ein Ausblick. "
) + _QUIZ_RULES + "\n\n" + _SUGGEST_RULES


def _ai_data(facts: dict, draft: WrappedDraft) -> dict:
    return {
        "facts": facts, "manuscript": draft.text,
        # Earlier versions of the whole manuscript would only invite repeating them
        "conversation": [{k: m[k] for k in ("role", "text", "passage") if m.get(k) and not (k == "passage" and m.get("replaces"))}
                         for m in draft.messages[-HISTORY_MAX:]],
    }


@router.post("/drafts/{draft_id}/ask")
def ask(draft_id: int, data: AskRequest, db: Session = Depends(get_db), user: User = Depends(require_year_review_host)):
    """One turn of the conversation. It never touches the manuscript: the presenter takes texts over."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    facts = _facts_or_404(db, user.club_id, draft.year)
    cfg = _require_ai(db, user, "recaps")
    result = _run(
        SYSTEM_PROMPT, _ai_data(facts, draft), _ANSWER_SCHEMA,
        task=f"{_ANSWER_TASK}\n\nDer Kassenwart sagt jetzt:\n{data.message}",
        model=cfg["model"], user=user, max_tokens=12000,
    )
    passage = (result["passage"] or "").strip()[:TEXT_MAX] or None
    turns = [
        {"role": "user", "text": data.message},
        {"role": "assistant", "text": result["reply"], "passage": passage,
         "replaces": bool(passage and result["replaces"]), "suggestions": result["suggestions"][:4]},
    ]
    draft.messages = [*draft.messages, *turns][-MESSAGES_MAX:]
    _adopt(draft, user)
    db.commit()
    return {"messages": draft.messages}


class MergeRequest(TrimmedModel):
    text: str = Field(min_length=1, max_length=TEXT_MAX)


_MERGE_SCHEMA = {
    "type": "object",
    "properties": {"manuscript": {"type": "string", "description": "Das vollständige neue Manuskript als Markdown"}},
    "required": ["manuscript"], "additionalProperties": False,
}

_MERGE_TASK = (
    "In <daten> stehen unter manuscript das Manuskript, mit dem der Kassenwart beim ersten Kegeln des neuen Jahres "
    "den Jahresrückblick vorträgt, und unter addition ein Text, den er darin haben will. Arbeite addition in das "
    "Manuskript ein und gib das vollständige neue Manuskript zurück.\n"
    "- Setz den Inhalt dorthin, wo er thematisch passt, auch verteilt auf mehrere Stellen. Häng ihn nur ans Ende, "
    "wenn er dort hingehört, und nie hinter einen Ausblick oder Schluss.\n"
    "- Gleich Ton, Anrede und Überschriften an das Manuskript an und glätte die Übergänge. Sätze, die sich nur an "
    "den Kassenwart richten (z. B. „Hier ein paar Ideen“), lässt du weg.\n"
    "- Übernimm alle Fakten, Namen und Zahlen aus addition. Was schon im Manuskript steht, kommt nicht doppelt vor. "
    "Widersprechen sich beide, gilt addition.\n"
    "- Alles andere im Manuskript bleibt wörtlich stehen, nichts fällt weg.\n"
    "- "
) + _QUIZ_RULES


@router.post("/drafts/{draft_id}/merge")
def merge(draft_id: int, data: MergeRequest, db: Session = Depends(get_db), user: User = Depends(require_year_review_host)):
    """The manuscript with a text worked into it. Nothing is saved: the app does that and offers to undo it."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    if not draft.text.strip():
        return {"text": data.text}
    cfg = _require_ai(db, user, "recaps")
    result = _run(SYSTEM_PROMPT, {"manuscript": draft.text, "addition": data.text}, _MERGE_SCHEMA,
                  task=_MERGE_TASK, model=cfg["model"], user=user, max_tokens=16000)
    text = result["manuscript"].strip()
    if not text:
        raise HTTPException(status_code=503, detail="ai_unavailable:empty")
    if len(text) > TEXT_MAX:
        raise HTTPException(status_code=422, detail="manuscript_too_long")
    return {"text": text}


@router.post("/drafts/{draft_id}/suggestions")
def more_suggestions(draft_id: int, data: SuggestRequest, db: Session = Depends(get_db),
                     user: User = Depends(require_year_review_host)):
    """Further ideas for what to ask, other than the ones already shown."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    facts = _facts_or_404(db, user.club_id, draft.year)
    cfg = _require_ai(db, user, "recaps")
    result = _run(
        SYSTEM_PROMPT, {**_ai_data(facts, draft), "already_shown": [s[:200] for s in data.shown]}, _SUGGEST_SCHEMA,
        task=f"{_CONTEXT}{_SUGGEST_RULES} Wiederhole nichts aus already_shown, auch nicht umformuliert.",
        model=cfg["search_model"], user=user, max_tokens=4000,
    )
    return {"suggestions": result["suggestions"][:4]}


class SectionRef(TrimmedModel):
    heading: str = Field(max_length=HEADING_MAX)
    position: int = Field(ge=0)
    slide: Optional[Slide] = None  # what it shows now, to go with a wish


class SlidesRequest(TrimmedModel):
    sections: list[SectionRef] = Field(min_length=1, max_length=SECTIONS_MAX)
    wish: str = Field("", max_length=MESSAGE_MAX)


@router.post("/drafts/{draft_id}/slides/suggest")
def suggest_slides(draft_id: int, data: SlidesRequest, db: Session = Depends(get_db),
                   user: User = Depends(require_year_review_host)):
    """Slides Claude would show with these sections, or how it would change them to meet a wish.

    Nothing is saved: the presenter accepts each one.
    """
    draft = _draft_or_404(db, user.club_id, draft_id)
    facts = _facts_or_404(db, user.club_id, draft.year)
    cfg = _require_ai(db, user, "recaps")
    photos = photos_of_year(db, user.club_id, draft.year)
    sections = [s.model_dump(include={"heading", "position"}) for s in data.sections]
    result = _run(
        SYSTEM_PROMPT,
        {"facts": facts, "manuscript": draft.text,
         "sections": [{"nr": i, "heading": s.heading or "(Anfang ohne Überschrift)",
                       **({"slide": slide_for_claude(s.slide, photos)} if data.wish else {})}
                      for i, s in enumerate(data.sections)],
         "photos": [{"nr": i, "caption": p["caption"], "date": p["date"]} for i, p in enumerate(photos)]},
        SLIDES_SCHEMA, task=_CONTEXT + SLIDES_TASK + (WISH_TASK + data.wish if data.wish else ""), model=cfg["model"], user=user, max_tokens=12000,
    )
    return {"slides": read_suggestions(result["slides"], sections, photos), "reply": result["reply"]}


@router.put("/drafts/{draft_id}/tv", status_code=204)
def show_on_tv(draft_id: int, view: TvView, background_tasks: BackgroundTasks, db: Session = Depends(get_db),
               user: User = Depends(require_year_review_host)):
    """Put a view on the club's TV board, in place of the evening. Sent again every minute to stay there."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    for url in (view.media_url, *view.preload):
        check_photo(url, user.club_id)
    shown = view.model_dump()
    changed = draft.on_tv != shown
    draft.on_tv, draft.on_tv_at = shown, datetime.now(UTC)
    db.commit()
    if changed:
        background_tasks.add_task(event_bus.publish, tv_channel(user.club_id))


@router.delete("/drafts/{draft_id}/tv", status_code=204)
def leave_tv(draft_id: int, background_tasks: BackgroundTasks, db: Session = Depends(get_db),
             user: User = Depends(require_year_review_host)):
    """The board returns to the evening."""
    draft = _draft_or_404(db, user.club_id, draft_id)
    draft.on_tv = draft.on_tv_at = None
    db.commit()
    background_tasks.add_task(event_bus.publish, tv_channel(user.club_id))
