"""Automated reminder logic — runs daily via APScheduler."""
import logging
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from core.document_reviews import send_review_reminders
from core.i18n import t as tr
from core.push import notify_user, push_to_club_admins, push_to_regular_member
from core.wrapped_push import announce_wrapped
from models.club import Club
from models.document import ClubDocumentReviewRequest
from models.evening import RegularMember
from models.payment import PaymentRequest, PaymentRequestStatus
from models.schedule import MemberRsvp, ScheduledEvening
from models.user import User
from services.celebrations import celebrations_for_scheduled_evening
from services.treasury import compute_member_balance_map

logger = logging.getLogger(__name__)

DEFAULT_REMINDER_SETTINGS: dict = {
    "debt_weekly": {"enabled": False, "weekday": 1, "min_debt": 5.0},
    "upcoming_evening": {"enabled": False, "days_before": 5},
    "rsvp_reminder": {"enabled": False, "days_before": 3},
    "debt_day_of": {"enabled": False},
    "payment_request_nudge": {"enabled": False, "days_pending": 3},
    "auto_report": {"enabled": False, "days_before": 1},
    "guest_reminder": {"enabled": False, "days_before": 1},
    "birthday_reminder": {"enabled": False, "days_before": 1},
}


def get_reminder_settings(club: Club) -> dict:
    return merge_reminder_settings((club.settings.extra or {}) if club.settings else {})


def merge_reminder_settings(extra: dict) -> dict:
    """Saved reminder settings over the defaults, for every reminder type."""
    saved = extra.get("reminders", {})
    result = {}
    for key, defaults in DEFAULT_REMINDER_SETTINGS.items():
        merged = dict(defaults)
        merged.update(saved.get(key, {}))
        result[key] = merged
    return result


def _compute_balances(db: Session, club_id: int) -> dict[int, float]:
    """Return {regular_member_id: balance} for all active non-guest members."""
    return compute_member_balance_map(db, club_id)


def _member_name(member: RegularMember) -> str:
    return member.nickname or member.name


def _upcoming_evenings(db: Session, club_id: int, today: date) -> list[tuple[date, str | None]]:
    """Return [(event_date, venue)] for all non-deleted scheduled evenings after today."""
    future = datetime.combine(today + timedelta(days=1), datetime.min.time()).replace(tzinfo=timezone.utc)
    rows = db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == club_id,
        ScheduledEvening.is_deleted == False,  # noqa: E712
        ScheduledEvening.scheduled_at >= future,
    ).all()
    return [(r.scheduled_at.date(), r.venue) for r in rows]


def send_debt_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """Weekly debt reminder — fires on the configured weekday for members with outstanding debt."""
    cfg = settings.get("debt_weekly", {})
    if not cfg.get("enabled"):
        return 0
    weekday = int(cfg.get("weekday", 1))  # 0=Mon … 6=Sun (Python weekday)
    if today.weekday() != weekday:
        return 0

    min_debt = float(cfg.get("min_debt", 5.0))
    balances = _compute_balances(db, club.id)
    members = db.query(RegularMember).filter(
        RegularMember.club_id == club.id, RegularMember.is_active == True, RegularMember.is_guest == False
    ).all()

    sent = 0
    for m in members:
        balance = balances.get(m.id, 0.0)
        if balance < -min_debt:
            debt_str = f"{abs(balance):.2f}".replace('.', ',')
            push_to_regular_member(
                db, m.id,
                "💳 Offener Betrag",
                f"Du hast noch {debt_str}€ offen in der Vereinskasse.",
                f"/#treasury:accounts?member={m.id}&memberName={_member_name(m)}",
                category="reminder_debt",
            )
            sent += 1
    return sent


def send_upcoming_evening_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """Upcoming evening reminder — each user can set their own days_before (default from club settings)."""
    cfg = settings.get("upcoming_evening", {})
    if not cfg.get("enabled"):
        return 0

    club_default_days = int(cfg.get("days_before", 5))
    upcoming = _upcoming_evenings(db, club.id, today)
    if not upcoming:
        return 0

    # Index upcoming evenings by date for O(1) lookup
    upcoming_by_date = {d: venue for d, venue in upcoming}

    users = db.query(User).filter(
        User.club_id == club.id,
        User.is_active == True,
        User.regular_member_id.isnot(None),
    ).all()

    sent = 0
    email_cache: dict = {}
    for user in users:
        prefs = user.push_preferences or {}
        days_before = int(prefs.get("reminder_schedule_days", club_default_days))
        target_date = today + timedelta(days=days_before)
        if target_date not in upcoming_by_date:
            continue
        venue = upcoming_by_date[target_date]
        date_str = target_date.strftime("%-d. %B")
        delivered = notify_user(
            db, user,
            "🎳 Kegeln in Kürze",
            f"Kegeln in {days_before} {'Tag' if days_before == 1 else 'Tagen'} ({date_str}){f' – {venue}' if venue else ''}",
            "/schedule",
            category="reminder_schedule",
            email_cache=email_cache,
        )
        if delivered:
            sent += 1
    return sent


def send_rsvp_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """RSVP reminder — push to members who haven't responded yet, N days before event."""
    cfg = settings.get("rsvp_reminder", {})
    if not cfg.get("enabled"):
        return 0

    days_before = int(cfg.get("days_before", 3))
    target_date = today + timedelta(days=days_before)

    upcoming = _upcoming_evenings(db, club.id, today)
    target_evenings = [d for d, _ in upcoming if d == target_date]
    if not target_evenings:
        return 0

    # Get IDs of evenings on the target date
    future = datetime.combine(today + timedelta(days=1), datetime.min.time()).replace(tzinfo=timezone.utc)
    evenings = db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == club.id,
        ScheduledEvening.is_deleted == False,  # noqa: E712
        ScheduledEvening.scheduled_at >= future,
    ).all()
    target_evening_ids = [e.id for e in evenings if e.scheduled_at.date() == target_date]

    members = db.query(RegularMember).filter(
        RegularMember.club_id == club.id, RegularMember.is_active == True, RegularMember.is_guest == False,
        RegularMember.deactivated_at.is_(None),
    ).all()

    sent = 0
    date_str = target_date.strftime("%-d. %B")
    for eve_id in target_evening_ids:
        responded_ids = {r.regular_member_id for r in db.query(MemberRsvp).filter(
            MemberRsvp.scheduled_evening_id == eve_id
        ).all()}
        for m in members:
            if m.id not in responded_ids:
                push_to_regular_member(
                    db, m.id,
                    "🎳 Kegeln in Kürze – bist du dabei?",
                    f"Kegeln am {date_str}: Bitte jetzt abstimmen!",
                    "/schedule",
                    category="reminder_schedule",
                )
                sent += 1
    return sent


def send_debt_day_of_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """Day-of debt reminder — push to debtors on the day of a scheduled evening."""
    cfg = settings.get("debt_day_of", {})
    if not cfg.get("enabled"):
        return 0

    today_start = datetime.combine(today, datetime.min.time()).replace(tzinfo=timezone.utc)
    today_end = today_start + timedelta(days=1)
    has_evening_today = db.query(ScheduledEvening).filter(
        ScheduledEvening.club_id == club.id,
        ScheduledEvening.is_deleted == False,  # noqa: E712
        ScheduledEvening.scheduled_at >= today_start,
        ScheduledEvening.scheduled_at < today_end,
    ).first() is not None
    if not has_evening_today:
        return 0

    balances = _compute_balances(db, club.id)
    members = db.query(RegularMember).filter(
        RegularMember.club_id == club.id, RegularMember.is_active == True, RegularMember.is_guest == False
    ).all()

    sent = 0
    for m in members:
        balance = balances.get(m.id, 0.0)
        if balance < -0.005:
            debt_str = f"{abs(balance):.2f}".replace('.', ',')
            push_to_regular_member(
                db, m.id,
                "🎳 Heute Kegeln – offener Betrag",
                f"Denk daran: Du hast noch {debt_str}€ in der Kasse offen.",
                f"/#treasury:accounts?member={m.id}&memberName={_member_name(m)}",
                category="reminder_debt",
            )
            sent += 1
    return sent


def send_payment_request_nudge(db: Session, club: Club, settings: dict, today: date) -> int:
    """Remind the Kassenwart and the admins if payment requests have been pending too long."""
    cfg = settings.get("payment_request_nudge", {})
    if not cfg.get("enabled"):
        return 0

    days_pending = int(cfg.get("days_pending", 3))
    cutoff = datetime.combine(today - timedelta(days=days_pending), datetime.min.time()).replace(tzinfo=timezone.utc)

    pending = db.query(PaymentRequest).filter(
        PaymentRequest.club_id == club.id,
        PaymentRequest.status == PaymentRequestStatus.pending,
        PaymentRequest.created_at < cutoff,
    ).all()
    if not pending:
        return 0

    count = len(pending)
    push_to_club_admins(
        db, club.id,
        "💰 Zahlungsanfragen ausstehend",
        f"{count} Zahlungsanfrage{'n' if count != 1 else ''} warte{'n' if count != 1 else ''} auf Bestätigung.",
        "/#treasury:treasurer",
        category="reminder_payments",
    )
    return count


def send_auto_report_reminder(db: Session, club: Club, settings: dict, today: date) -> int:
    """Auto-report reminder — push to all admins N days before the next scheduled evening."""
    cfg = settings.get("auto_report", {})
    if not cfg.get("enabled"):
        return 0

    days_before = int(cfg.get("days_before", 1))
    target_date = today + timedelta(days=days_before)
    upcoming = _upcoming_evenings(db, club.id, today)
    match = next((v for d, v in upcoming if d == target_date), None)
    if match is None:
        return 0

    date_str = target_date.strftime("%-d. %B")
    venue_suffix = f" · {match}" if match else ""
    push_to_club_admins(
        db, club.id,
        "📊 Kassenbericht",
        f"Kegelabend in {days_before} Tag{'en' if days_before != 1 else ''} ({date_str}{venue_suffix}). Bericht herunterladen.",
        "/#treasury:treasurer",
        category="payments",
    )
    return 1


def send_document_review_reminders(db: Session, club: Club, today: date) -> int:
    """Automatic Frist reminder — N days before the deadline, only to non-responders."""
    requests = db.query(ClubDocumentReviewRequest).filter(
        ClubDocumentReviewRequest.club_id == club.id,
        ClubDocumentReviewRequest.status == "open",
        ClubDocumentReviewRequest.auto_reminders == True,  # noqa: E712
    ).all()
    sent = 0
    for req in requests:
        due = req.deadline - timedelta(days=req.reminder_days_before or 0)
        if due != today:
            continue
        sent += send_review_reminders(db, req, today=today)
    return sent


def send_guest_event_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """Mail approved guests N days before their evening (they have no account, so no push)."""
    from api.v1.guest_requests import send_guest_reminders  # lazy: api layer imports core
    return send_guest_reminders(db, club, settings, today)


def _format_celebration_item(item: dict, locale: str | None) -> str:
    day_str = f"{item['day']:02d}.{item['month']:02d}."
    if item["kind"] == "anniversary" and item.get("years"):
        return tr(locale, "ical.celebration.anniversary", name=item["member_name"], years=item["years"], date=day_str)
    return tr(locale, "ical.celebration.birthday", name=item["member_name"], date=day_str)


def send_birthday_reminders(db: Session, club: Club, settings: dict, today: date) -> int:
    """Remind club members N days before a scheduled evening about birthdays & anniversaries."""
    cfg = settings.get("birthday_reminder", {})
    if not cfg.get("enabled"):
        return 0

    days_before = int(cfg.get("days_before", 1))
    target_date = today + timedelta(days=days_before)

    day_start = datetime.combine(target_date, datetime.min.time()).replace(tzinfo=timezone.utc)
    day_end = day_start + timedelta(days=1)
    evenings = (
        db.query(ScheduledEvening)
        .filter(
            ScheduledEvening.club_id == club.id,
            ScheduledEvening.is_deleted == False,  # noqa: E712
            ScheduledEvening.scheduled_at >= day_start,
            ScheduledEvening.scheduled_at < day_end,
        )
        .all()
    )
    if not evenings:
        return 0

    users = (
        db.query(User)
        .filter(User.club_id == club.id, User.is_active == True)  # noqa: E712
        .all()
    )
    if not users:
        return 0

    sent = 0
    email_cache: dict = {}
    date_str = target_date.strftime("%d.%m.%Y")
    for se in evenings:
        celebs = celebrations_for_scheduled_evening(db, se, reference_date=today)
        if not celebs:
            continue
        venue_str = f" · {se.venue}" if se.venue else ""
        for user in users:
            items_str = ", ".join(_format_celebration_item(c, user.preferred_locale) for c in celebs)
            delivered = notify_user(
                db,
                user,
                tr(user.preferred_locale, "reminder.birthday.title"),
                tr(user.preferred_locale, "reminder.birthday.body", date=date_str, venue=venue_str, items=items_str),
                f"/#schedule?event={se.id}",
                category="schedule",
                email_cache=email_cache,
            )
            if delivered:
                sent += 1
    return sent


async def send_all_reminders(db: Session) -> None:
    """Run all enabled reminder types for all clubs."""
    today = date.today()
    clubs = db.query(Club).all()
    for club in clubs:
        try:
            n = send_document_review_reminders(db, club, today)
            logger.debug("Club %s document_review_reminders: sent=%d", club.id, n)
        except Exception:
            logger.exception("document_review_reminders failed for club %s", club.id)
        try:
            announce_wrapped(db, club, today)
        except Exception:
            logger.exception("wrapped announcement failed for club %s", club.id)
        if not club.settings:
            continue
        cfg = get_reminder_settings(club)
        for fn_name, fn in [
            ("debt_reminders", send_debt_reminders),
            ("upcoming_evening", send_upcoming_evening_reminders),
            ("rsvp_reminders", send_rsvp_reminders),
            ("debt_day_of", send_debt_day_of_reminders),
            ("payment_nudge", send_payment_request_nudge),
            ("auto_report", send_auto_report_reminder),
            ("guest_reminder", send_guest_event_reminders),
            ("birthday_reminder", send_birthday_reminders),
        ]:
            try:
                n = fn(db, club, cfg, today)
                logger.debug("Club %s %s: sent=%d", club.id, fn_name, n)
            except Exception:
                logger.exception("%s failed for club %s", fn_name, club.id)
