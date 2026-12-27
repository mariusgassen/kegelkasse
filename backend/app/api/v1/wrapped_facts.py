"""The raw data behind a year review: what the presenter sees and Claude works from.

Much more than the review itself shows, down to who paid what on which evening. Names follow the
rule for everything that goes to Claude: Kegelname, else the first name only.
"""
from collections import Counter, defaultdict
from datetime import date, datetime

from sqlalchemy import func
from sqlalchemy.orm import Session

from api.v1.ai import _alias
from api.v1.audit import compute_audit_snapshot
from api.v1.stats import (
    _compute_wrapped,
    _member_predictions,
    _penalty_euro,
    _was_guest_player,
    _wrapped_stickers,
    _year_penalty_by_member,
    club_wrapped,
    evenings_of_year,
)
from models.club import ClubPin
from models.committee import ClubPoll, ClubTrip, PollOption, PollVote, TripRsvp
from models.evening import Evening, EveningPlayer, KingPrediction, RegularMember
from models.game import Game
from models.penalty import PenaltyLog
from models.schedule import MemberRsvp, RsvpStatus
from services.king_predictions import king_tips_enabled
from services.membership import memberships
from services.pins import past_holders
from services.treasury import club_guest_cap, counted_logs as _logs


def _winners(e: Evening, winner_ref: str | None) -> list[EveningPlayer]:
    kind, _, ref = (winner_ref or "").partition(":")
    return [p for p in e.players if ref and ref == str(p.id if kind == "p" else p.team_id)]


def _is_absence(log: PenaltyLog) -> bool:
    """Staying away costs the average of the evening. It is no offence, so it is told apart."""
    return log.player_id is None and log.regular_member_id is not None


def _sum(logs: list[PenaltyLog]) -> float:
    return round(sum(_penalty_euro(log) for log in logs), 2)


def _by_type(logs: list[PenaltyLog]) -> list[dict]:
    """Count and amount per kind of penalty, the most expensive first."""
    groups: dict[str, list[PenaltyLog]] = defaultdict(list)
    for log in logs:
        groups[log.penalty_type_name].append(log)
    return sorted(({"name": name, "count": len(group), "amount": _sum(group),
                     "correction": group[0].is_correction} for name, group in groups.items()),
                  key=lambda t: (-t["amount"], t["name"]))


def _drinks(e: Evening, player: EveningPlayer) -> tuple[int, int]:
    rounds = [r for r in e.drink_rounds if not r.is_deleted and player.id in (r.participant_ids or [])]
    beers = sum(r.drink_type == "beer" for r in rounds)
    return beers, len(rounds) - beers


def _game_row(e: Evening, g: Game) -> dict:
    won = _winners(e, g.winner_ref)
    minutes = round((g.finished_at - g.started_at).total_seconds() / 60) if g.started_at and g.finished_at else None
    names = {f"p:{p.id}": _alias(p.regular_member, p.name) for p in e.players} | {f"t:{t.id}": t.name for t in e.teams}
    return {
        "name": g.name,
        "winners": [_alias(p.regular_member, p.name) for p in won],
        "team": next((t.name for t in e.teams if g.winner_ref == f"t:{t.id}"), None),
        "scores": {names[ref]: score for ref, score in (g.scores or {}).items() if ref in names},
        "minutes": minutes,
    }


def _guest_dues(e: Evening, cap: float | None) -> dict[int, tuple[float, float]]:
    """Per guest of the evening: what was booked and what they have to pay of it, at most the cap."""
    dues = {}
    for p in e.players:
        if _was_guest_player(e, p):
            booked = _sum([log for log in _logs(e) if log.player_id == p.id])
            dues[p.id] = booked, booked if cap is None else min(booked, cap)
    return dues


def _cap_effect(e: Evening, cap: float | None) -> dict:
    """The absence fee is the average of what was booked, so it includes what guests never pay."""
    waived = sum(booked - due for booked, due in _guest_dues(e, cap).values())
    absences = sum(_is_absence(log) for log in _logs(e))
    return {
        "guests_waived": round(waived, 2),
        "absence_extra": round(waived / len(e.players) * absences, 2) if e.players else 0.0,
    }


def _evening_row(e: Evening, members: dict[int, RegularMember], tips: list[KingPrediction],
                 cancelled: set[int], trips: dict[int, str], cap: float | None) -> dict:
    corrections = [log for log in _logs(e) if log.is_correction]
    logs = [log for log in _logs(e) if not log.is_correction]
    games = [g for g in e.games if not g.is_deleted and g.status == "finished"]
    kings = {p.regular_member_id for p in e.players if p.is_king and p.regular_member_id}
    dues = _guest_dues(e, cap)
    players = []
    for p in e.players:
        beers, shots = _drinks(e, p)
        players.append({
            "name": _alias(p.regular_member, p.name),
            "guest": _was_guest_player(e, p),
            "penalties": _sum([log for log in logs if log.player_id == p.id]),
            "beers": beers, "shots": shots,
            "wins": sum(p in _winners(e, g.winner_ref) for g in games),
            **({"pays": dues[p.id][1]} if p.id in dues else {}),
        })
    players.sort(key=lambda p: (-p["penalties"], p["name"]))
    return {
        "date": e.date.date().isoformat(),
        "venue": e.venue,
        # Kept on paper: all penalties were entered as sums. Games may be there, but not all of them
        "only_sums": bool(corrections) and all(_is_absence(log) for log in logs),
        "trip": trips.get(e.trip_id),
        "player_count": len(players),
        "king": next((_alias(p.regular_member, p.name) for p in e.players if p.is_king), None),
        "penalty_total": _sum([log for log in logs if not _is_absence(log)]),
        "absence_total": _sum([log for log in logs if _is_absence(log)]),
        "correction_total": _sum(corrections),  # only entered on this evening
        **_cap_effect(e, cap),
        "players": players,
        "absences": [{
            "name": _alias(members.get(log.regular_member_id), log.player_name),
            "amount": _penalty_euro(log),
            "cancelled": log.regular_member_id in cancelled,
        } for log in logs if _is_absence(log)],
        "games": [_game_row(e, g) for g in games],
        "tips": [{
            "name": _alias(members.get(t.predictor_member_id), None),
            "tip": _alias(members.get(t.predicted_member_id), None),
            "hit": t.predicted_member_id in kings,
        } for t in tips],
        "highlights": [h.text for h in e.highlights if h.text],
    }


def _member_row(db: Session, m: RegularMember, evenings: list[Evening], year: int,
                ranking: dict) -> dict | None:
    w = _compute_wrapped(evenings, m.id, year, ranking, _member_predictions(db, m.club_id, m.id))
    if not w["has_data"]:
        return None
    # Evenings played as a guest are found in the list of guests, not in both
    own = {p.id for e in evenings for p in e.players if p.regular_member_id == m.id and not _was_guest_player(e, p)}
    logs = [log for e in evenings for log in _logs(e)]
    absences = [log for log in logs if _is_absence(log) and log.regular_member_id == m.id]
    left = m.is_guest or m.deactivated_at is not None or not m.is_active
    return {
        "id": m.id, "name": _alias(m, None),
        "status": "former" if left else "member",
        "memberships": memberships(m),  # an empty start: was already there the year before
        **{k: v for k, v in w.items()
           if k not in ("year", "regular_member_id", "has_data", "total_evenings", "ranked_members")},
        "penalty_total": round(ranking.get(m.id, 0.0), 2),
        "penalty_count": sum(log.player_id in own for log in logs) + len(absences),
        "absence_total": _sum(absences),
        "absence_count": len(absences),
        "penalties_by_type": _by_type([log for log in logs if log.player_id in own]),
        **_wrapped_stickers(db, m.club_id, m.id, year),
    }


def _guest_rows(evenings: list[Evening], cap: float | None) -> list[dict]:
    guests: dict = {}
    for e in evenings:
        dues = _guest_dues(e, cap)
        for p in e.players:
            if p.id not in dues:
                continue
            name = _alias(p.regular_member, p.name)
            row = guests.setdefault(p.regular_member_id or name, {
                "name": name, "evenings": [], "penalty_total": 0.0, "pays_total": 0.0})
            row["evenings"].append(e.date.date().isoformat())
            row["penalty_total"] = round(row["penalty_total"] + dues[p.id][0], 2)
            row["pays_total"] = round(row["pays_total"] + dues[p.id][1], 2)
    return sorted(guests.values(), key=lambda g: (-len(g["evenings"]), g["name"]))


def _treasury(db: Session, club_id: int, year: int) -> dict:
    """The club's money over the year. Balances of single members stay out of it."""
    snap = compute_audit_snapshot(db, club_id, date(year, 1, 1), date(year, 12, 31))
    categories: dict[str, float] = defaultdict(float)
    for b in snap["bookings"]:
        if b["kind"] == "expense" and b["amount"] < 0:
            categories[b["category"] or "uncategorised"] -= b["amount"]
    return {
        **{k: snap[k] for k in ("opening_cash", "deposits", "payouts", "other_income", "expenses", "closing_cash")},
        "expenses_by_category": [{"category": c, "amount": round(a, 2)}
                                 for c, a in sorted(categories.items(), key=lambda kv: -kv[1])],
        "biggest_expenses": [{"date": b["date"], "description": b["label"], "amount": -b["amount"]}
                             for b in sorted((b for b in snap["bookings"] if b["kind"] == "expense" and b["amount"] < 0),
                                             key=lambda b: b["amount"])[:10]],
        "open_now": snap["outstanding_total"],  # as of today: open balances have no history
    }


def _trips(db: Session, club_id: int, year: int, evenings: list[Evening],
           members: dict[int, RegularMember]) -> list[dict]:
    rows = []
    for trip in db.query(ClubTrip).filter(
            ClubTrip.club_id == club_id, ClubTrip.is_deleted.is_(False),
            ClubTrip.date >= datetime(year, 1, 1), ClubTrip.date < datetime(year + 1, 1, 1)).order_by(ClubTrip.date):
        crew = [_alias(members.get(r.regular_member_id), None) for r in db.query(TripRsvp).filter(
            TripRsvp.trip_id == trip.id, TripRsvp.status == RsvpStatus.attending)]
        crew += [_alias(p.regular_member, p.name) for e in evenings if e.trip_id == trip.id for p in e.players]
        rows.append({"destination": trip.destination, "from": trip.first_day.isoformat(),
                     "to": trip.last_day.isoformat(), "participants": sorted(set(crew))})
    return rows


def _pins(db: Session, club_id: int, members: dict[int, RegularMember]) -> list[dict]:
    """The club's pins, what they are for, who has them today and who had them before."""
    return [{
        "name": pin.name, "icon": pin.icon, "description": pin.description, "president": pin.is_president_pin,
        "holder": _alias(members.get(pin.holder_regular_member_id), pin.holder_name) if pin.holder_regular_member_id else None,
        "since": pin.assigned_at.date().isoformat() if pin.assigned_at else None,
        "past_holders": [{
            "name": _alias(h.member, h.name),
            "from": h.start.isoformat() if h.start else None, "to": h.end.isoformat() if h.end else None,
        } for h in past_holders(pin)],
    } for pin in db.query(ClubPin).filter(ClubPin.club_id == club_id).order_by(ClubPin.is_president_pin.desc(), ClubPin.id)]


def _polls(db: Session, club_id: int, year: int) -> list[dict]:
    """The year's polls with their results, without who voted for what."""
    votes = dict(db.query(PollVote.option_id, func.count(PollVote.id)).join(
        ClubPoll, ClubPoll.id == PollVote.poll_id).filter(ClubPoll.club_id == club_id).group_by(PollVote.option_id).all())
    return [{
        "question": poll.title, "closed": poll.is_closed,
        "results": {o.text: votes.get(o.id, 0) for o in db.query(PollOption).filter(
            PollOption.poll_id == poll.id).order_by(PollOption.sort_order)},
    } for poll in db.query(ClubPoll).filter(
        ClubPoll.club_id == club_id, ClubPoll.is_deleted.is_(False),
        ClubPoll.created_at >= datetime(year, 1, 1), ClubPoll.created_at < datetime(year + 1, 1, 1),
    ).order_by(ClubPoll.id)]


def prep_facts(db: Session, club_id: int, year: int) -> dict | None:
    """Everything the presenter and Claude work from, or None for a year without evenings."""
    evenings = sorted(evenings_of_year(db, club_id, year), key=lambda e: e.date)
    if not evenings:
        return None
    roster = {m.id: m for m in db.query(RegularMember).filter(RegularMember.club_id == club_id)}
    logs = [log for e in evenings for log in _logs(e)]

    ranking = _year_penalty_by_member(evenings)
    # Whoever has left since then was a member for a part of the year
    former = {p.regular_member_id for e in evenings for p in e.players if not _was_guest_player(e, p)}
    former |= {log.regular_member_id for log in logs if _is_absence(log)}
    members = [row for m in roster.values() if (not m.is_guest or m.id in former) and (
        row := _member_row(db, m, evenings, year, ranking))]

    tips: dict[int, list[KingPrediction]] = defaultdict(list)
    plays_tips = king_tips_enabled(db, club_id)
    if plays_tips:
        for t in db.query(KingPrediction).filter(KingPrediction.evening_id.in_([e.id for e in evenings])):
            tips[t.evening_id].append(t)
    cancelled: dict[int, set[int]] = defaultdict(set)
    for r in db.query(MemberRsvp).filter(
            MemberRsvp.scheduled_evening_id.in_([e.scheduled_evening_id for e in evenings if e.scheduled_evening_id]),
            MemberRsvp.status == RsvpStatus.absent):
        cancelled[r.scheduled_evening_id].add(r.regular_member_id)
    destinations = dict(db.query(ClubTrip.id, ClubTrip.destination).filter(ClubTrip.club_id == club_id).all())

    varieties = Counter()
    for e in evenings:
        for r in e.drink_rounds:
            if not r.is_deleted and r.variety:
                varieties[r.variety] += len(r.participant_ids or [])
    president = next((
        _alias(won[0].regular_member, won[0].name)
        for e in reversed(evenings) for g in e.games
        if g.is_president_game and not g.is_deleted and len(won := _winners(e, g.winner_ref)) == 1), None)
    previous = club_wrapped(db, club_id, year - 1)
    raw_cap = club_guest_cap(db, club_id)
    cap = float(raw_cap) if raw_cap is not None else None
    effects = [_cap_effect(e, cap) for e in evenings]
    waived = round(sum(x["guests_waived"] for x in effects), 2)
    club = club_wrapped(db, club_id, year)
    guests = _guest_rows(evenings, cap)
    types = _by_type([log for log in logs if not _is_absence(log)])
    absence_total = _sum([log for log in logs if _is_absence(log)])
    rows = [_evening_row(e, roster, tips[e.id], cancelled[e.scheduled_evening_id], destinations, cap)
            for e in evenings]
    return {
        "year": year,
        # The same penalties added up in four ways. Booked amounts, before the guest cap
        "sums": {
            "club": club["penalty_total"],
            "members_and_guests": round(sum(m["penalty_total"] for m in members)
                                        + sum(g["penalty_total"] for g in guests), 2),
            "evenings": round(sum(r["penalty_total"] + r["absence_total"] + r["correction_total"] for r in rows), 2),
            "types": round(sum(t["amount"] for t in types) + absence_total, 2),
        },
        "club": {
            **club, "president": president,
            "pays_total": round(club["penalty_total"] - waived, 2),
            "absence_total": absence_total,
            "absence_count": sum(_is_absence(log) for log in logs),
            "penalties_by_type": types,
            "guest_cap": cap,  # today's setting: earlier ones are not kept
            "guests_waived": waived,
            "absence_extra": round(sum(x["absence_extra"] for x in effects), 2),
            "drink_varieties": dict(varieties.most_common()),
            "prediction_tips": sum(len(t) for t in tips.values()) if plays_tips else None,
        },
        "previous_year": previous if previous["evening_count"] else None,
        "members": sorted(members, key=lambda m: -m["penalty_total"]),
        "guests": guests,
        "evenings": rows,
        "treasury": _treasury(db, club_id, year),
        "trips": _trips(db, club_id, year, evenings, roster),
        "pins": _pins(db, club_id, roster),
        "polls": _polls(db, club_id, year),
    }
