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
    _is_guest_player,
    _member_predictions,
    _penalty_euro,
    _wrapped_stickers,
    _year_penalty_by_member,
    club_wrapped,
    evenings_of_year,
)
from models.committee import ClubPoll, ClubTrip, PollOption, PollVote, TripRsvp
from models.evening import Evening, EveningPlayer, KingPrediction, RegularMember
from models.game import Game
from models.penalty import PenaltyLog
from models.schedule import MemberRsvp, RsvpStatus


def _winners(e: Evening, winner_ref: str | None) -> list[EveningPlayer]:
    kind, _, ref = (winner_ref or "").partition(":")
    return [p for p in e.players if ref and ref == str(p.id if kind == "p" else p.team_id)]


def _logs(e: Evening) -> list[PenaltyLog]:
    return [log for log in e.penalty_log if not log.is_deleted]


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


def _evening_row(e: Evening, members: dict[int, RegularMember], tips: list[KingPrediction],
                 cancelled: set[int], trips: dict[int, str]) -> dict:
    corrections = [log for log in _logs(e) if log.is_correction]
    logs = [log for log in _logs(e) if not log.is_correction]
    games = [g for g in e.games if not g.is_deleted and g.status == "finished"]
    kings = {p.regular_member_id for p in e.players if p.is_king and p.regular_member_id}
    players = []
    for p in e.players:
        beers, shots = _drinks(e, p)
        players.append({
            "name": _alias(p.regular_member, p.name),
            "guest": _is_guest_player(p),
            "penalties": _sum([log for log in logs if log.player_id == p.id]),
            "beers": beers, "shots": shots,
            "wins": sum(p in _winners(e, g.winner_ref) for g in games),
        })
    players.sort(key=lambda p: (-p["penalties"], p["name"]))
    return {
        "date": e.date.date().isoformat(),
        "venue": e.venue,
        "trip": trips.get(e.trip_id),
        "player_count": len(players),
        "king": next((_alias(p.regular_member, p.name) for p in e.players if p.is_king), None),
        "penalty_total": _sum([log for log in logs if not _is_absence(log)]),
        "absence_total": _sum([log for log in logs if _is_absence(log)]),
        "correction_total": _sum(corrections),  # only entered on this evening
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


def _day(value: datetime | None) -> str | None:
    return value.date().isoformat() if value else None


def _member_row(db: Session, m: RegularMember, evenings: list[Evening], year: int,
                ranking: dict) -> dict | None:
    w = _compute_wrapped(evenings, m.id, year, ranking, _member_predictions(db, m.club_id, m.id))
    if not w["has_data"]:
        return None
    own = {p.id for e in evenings for p in e.players if p.regular_member_id == m.id}
    logs = [log for e in evenings for log in _logs(e)]
    absences = [log for log in logs if _is_absence(log) and log.regular_member_id == m.id]
    left = m.deactivated_at is not None or not m.is_active
    return {
        "id": m.id, "name": _alias(m, None),
        "status": "former" if left else "member",
        "joined_on": _day(m.joined_at),  # empty: was already there the year before
        "left_on": _day(m.deactivated_at),
        **{k: v for k, v in w.items()
           if k not in ("year", "regular_member_id", "has_data", "total_evenings", "ranked_members")},
        "absence_total": _sum(absences),
        "absence_count": len(absences),
        "penalties_by_type": _by_type([log for log in logs if log.player_id in own]),
        **_wrapped_stickers(db, m.club_id, m.id, year),
    }


def _guest_rows(evenings: list[Evening]) -> list[dict]:
    guests: dict = {}
    for e in evenings:
        for p in e.players:
            if not _is_guest_player(p):
                continue
            name = _alias(p.regular_member, p.name)
            row = guests.setdefault(p.regular_member_id or name, {"name": name, "evenings": [], "penalty_total": 0.0})
            row["evenings"].append(e.date.date().isoformat())
            row["penalty_total"] = round(row["penalty_total"] + _sum(
                [log for log in _logs(e) if log.player_id == p.id]), 2)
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
    members = [row for m in roster.values() if not m.is_guest and (
        row := _member_row(db, m, evenings, year, ranking))]

    tips: dict[int, list[KingPrediction]] = defaultdict(list)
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
    return {
        "year": year,
        "club": {
            **club_wrapped(db, club_id, year), "president": president,
            "absence_total": _sum([log for log in logs if _is_absence(log)]),
            "absence_count": sum(_is_absence(log) for log in logs),
            "penalties_by_type": _by_type([log for log in logs if not _is_absence(log)]),
            "drink_varieties": dict(varieties.most_common()),
            "prediction_tips": sum(len(t) for t in tips.values()),
        },
        "previous_year": previous if previous["evening_count"] else None,
        "members": sorted(members, key=lambda m: -m["penalty_total"]),
        "guests": _guest_rows(evenings),
        "evenings": [_evening_row(e, roster, tips[e.id], cancelled[e.scheduled_evening_id], destinations)
                     for e in evenings],
        "treasury": _treasury(db, club_id, year),
        "trips": _trips(db, club_id, year, evenings, roster),
        "polls": _polls(db, club_id, year),
    }
