"""The treasury as facts for the AI search: month-end figures, bookings, evenings and balances.

Everything in here is open to every club member in the Kasse. People appear by Kegelname, or by
first name when they have none; names inside notes and descriptions are replaced the same way.
"""
import re
from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from api.v1.ai import _alias, _first_name
from api.v1.club_treasury import get_treasury_debt_timeline
from api.v1.stats import _penalty_euro
from core.clubtime import club_day, club_today
from models.evening import Evening, RegularMember
from models.payment import ClubExpense, MemberPayment
from models.user import User
from services.audit_lock import booking_day
from services.treasury import compute_guest_balances, compute_member_balances, counted_logs, round_money

MAX_BOOKINGS = 500
DEFAULT_MONTHS = 12

CATEGORIES = {"lane": "Bahnmiete", "trip": "Kegelfahrt", "catering": "Bewirtung", "material": "Material",
              "other": "Sonstiges"}

_EMAIL = re.compile(r"\S+@\S+\.\w+")
_IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b")


class NameFilter:
    """Replaces the members' real names in free text by the name the AI may see."""

    def __init__(self, members: list[RegularMember]):
        names: dict[str, set[str]] = defaultdict(set)
        for m in members:
            alias = _alias(m, m.name)
            first, *rest = re.split(r"\s+", m.name.strip())
            names[m.name.strip().lower()].add(alias)
            names[first.lower()].add(alias)
            for part in rest:
                # Skips particles ("von", "de") and initials
                if part[:1].isupper() and len(part.rstrip(".")) > 1:
                    names[part.lower()].add(alias)
        # Kegelnamen stay as they are, also when they contain a real name
        for m in members:
            if m.nickname:
                names[m.nickname.strip().lower()] = {m.nickname.strip()}
        self._names = {k: v for k, v in names.items() if k}
        self._first = {_first_name(m.name).lower() for m in members}
        alternatives = "|".join(re.escape(n) for n in sorted(self._names, key=len, reverse=True))
        self._pattern = re.compile(rf"(?<!\w)({alternatives})(s?)(?!\w)", re.IGNORECASE) if alternatives else None

    def __call__(self, text: str | None) -> str | None:
        if not text:
            return None
        text = _IBAN.sub("[IBAN]", _EMAIL.sub("[E-Mail]", text))
        return self._pattern.sub(self._replace, text) if self._pattern else text

    def _replace(self, match: re.Match) -> str:
        key = match.group(1).lower()
        aliases = self._names[key]
        if len(aliases) == 1:
            return next(iter(aliases)) + match.group(2)
        # Shared by several people: a first name may stay, a surname may not
        return match.group(0) if key in self._first else "jemand"


def _month(day: date) -> str:
    return day.strftime("%Y-%m")


def _next_month(day: date) -> date:
    return (day.replace(day=1) + timedelta(days=32)).replace(day=1)


def parse_period(start: object, end: object) -> tuple[date, date]:
    """First and last day of the months asked for ("YYYY-MM"), plus the month before to compare with.

    Unreadable months fall back to the last DEFAULT_MONTHS.
    """
    today = club_today()
    try:
        first = datetime.strptime(str(start), "%Y-%m").date()
        last = datetime.strptime(str(end), "%Y-%m").date()
    except ValueError:
        last = today.replace(day=1)
        first = last
        for _ in range(DEFAULT_MONTHS - 1):
            first = (first - timedelta(days=1)).replace(day=1)
    if last < first:
        first, last = last, first
    earliest, latest = date(1970, 2, 1), today.replace(day=1)
    first, last = (min(max(d, earliest), latest) for d in (first, last))
    return (first - timedelta(days=1)).replace(day=1), _next_month(last) - timedelta(days=1)


def _claims_by_month(db: Session, user: User) -> dict[str, tuple[float, float]]:
    """Open debts and member credit at the end of each month in which they changed."""
    claims = {}
    for c in get_treasury_debt_timeline(db=db, user=user):
        claims[_month(club_day(datetime.fromisoformat(c["ts"])))] = (c["total_debt"], c["total_credit"])
    return claims


def _month_rows(payments: list[MemberPayment], expenses: list[ClubExpense],
                claims: dict[str, tuple[float, float]]) -> list[dict]:
    """One row per month since the first booking, with the same figures the Kasse shows."""
    flows: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for p in payments:
        if not p.is_writeoff:
            flows[_month(booking_day(p))]["einzahlungen" if p.amount >= 0 else "auszahlungen"] += abs(p.amount)
    for x in expenses:
        row = flows[_month(booking_day(x))]
        if x.amount >= 0:
            row["ausgaben"] += x.amount
            row[f"kategorie:{CATEGORIES.get(x.category, 'ohne Kategorie')}"] += x.amount
        else:
            row["sonstige_einnahmen"] -= x.amount
    active = [*flows, *claims]
    if not active:
        return []

    rows = []
    cash = assets = debt = credit = 0.0
    day = datetime.strptime(min(active), "%Y-%m").date()
    last = max(max(active), _month(club_today()))
    while _month(day) <= last:
        month = _month(day)
        f = flows.get(month, {})
        sums = {k: f.get(k, 0.0) for k in ("einzahlungen", "auszahlungen", "sonstige_einnahmen", "ausgaben")}
        change = sums["einzahlungen"] - sums["auszahlungen"] + sums["sonstige_einnahmen"] - sums["ausgaben"]
        cash += change
        debt, credit = claims.get(month, (debt, credit))
        previous, assets = assets, cash + debt - credit
        rows.append({
            "monat": month,
            **{k: round_money(v) for k, v in sums.items()},
            "ausgaben_nach_kategorie": {k.split(":", 1)[1]: round_money(v) for k, v in f.items() if ":" in k},
            "kassenbestand_veraenderung": round_money(change),
            "kassenbestand_monatsende": round_money(cash),
            "offene_forderungen_monatsende": round_money(debt),
            "guthaben_mitglieder_monatsende": round_money(credit),
            "vereinsvermoegen_veraenderung": round_money(assets - previous),
            "vereinsvermoegen_monatsende": round_money(assets),
        })
        day = _next_month(day)
    return rows


def treasury_facts(db: Session, user: User, start: date, end: date) -> tuple[dict, NameFilter]:
    """The club's treasury: every month in sums, the bookings and evenings from ``start`` to ``end``."""
    cid = user.club_id
    members = db.query(RegularMember).filter(RegularMember.club_id == cid).all()
    by_id = {m.id: m for m in members}
    clean = NameFilter(members)

    payments = [p for p in db.query(MemberPayment).filter(
        MemberPayment.club_id == cid, MemberPayment.is_deleted == False)  # noqa: E712
        if booking_day(p)]
    expenses = [x for x in db.query(ClubExpense).filter(
        ClubExpense.club_id == cid, ClubExpense.is_deleted == False)  # noqa: E712
        if booking_day(x)]

    bookings = []
    for p in payments:
        kind = "abschreibung" if p.is_writeoff else "einzahlung" if p.amount >= 0 else "auszahlung"
        m = by_id.get(p.regular_member_id)
        bookings.append({"datum": booking_day(p).isoformat(), "art": kind, "betrag": round_money(abs(p.amount)),
                         "person": _alias(m, None), "notiz": clean(p.note)})
    for x in expenses:
        bookings.append({"datum": booking_day(x).isoformat(), "art": "ausgabe" if x.amount >= 0 else "sonstige_einnahme",
                         "betrag": round_money(abs(x.amount)), "beschreibung": clean(x.description),
                         "kategorie": CATEGORIES.get(x.category)})
    bookings = sorted((b for b in bookings if start.isoformat() <= b["datum"] <= end.isoformat()),
                      key=lambda b: b["datum"], reverse=True)

    # Evening times are stored as wall-clock time, so the date is the club's day already
    evenings = [e for e in db.query(Evening).filter(Evening.club_id == cid).order_by(Evening.date)
                if start <= e.date.date() <= end]

    return {
        "monate": _month_rows(payments, expenses, _claims_by_month(db, user)),
        "zeitraum_buchungen": {"von": start.isoformat(), "bis": end.isoformat()},
        "buchungen": bookings[:MAX_BOOKINGS],
        "aeltere_buchungen_weggelassen": max(0, len(bookings) - MAX_BOOKINGS),
        "kegelabende": [{"datum": e.date.date().isoformat(), "teilnehmer": len(e.players),
                         "strafen_gesamt": round_money(sum(_penalty_euro(log) for log in counted_logs(e)))}
                        for e in evenings],
        "konten_heute": [
            {"person": _alias(by_id.get(b["regular_member_id"]), b["name"]), "gast": guest,
             "strafen_gesamt": b["penalty_total"], "gezahlt_gesamt": b["payments_total"], "saldo": b["balance"]}
            for guest, rows in ((False, compute_member_balances(db, cid)), (True, compute_guest_balances(db, cid)))
            for b in rows],
    }, clean
