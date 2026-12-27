"""Correcting the penalties of an evening that has already ended (roadmap #74)."""
import time
from datetime import UTC, date, datetime
from unittest.mock import patch

import pytest
from sqlalchemy.orm import Session

from core.security import create_access_token, get_password_hash
from models.audit import AuditLog, TreasuryAudit, TreasuryAuditSignature
from models.club import Club
from models.evening import Evening, EveningPlayer, RegularMember
from models.game import Game
from models.penalty import PenaltyLog
from models.user import User, UserRole

ENDED_AT = datetime(2025, 6, 15, 22, 0, tzinfo=UTC)
IN_EVENING_MS = datetime(2025, 6, 15, 21, 0, tzinfo=UTC).timestamp() * 1000


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    # SQLite hands out ids again, so entries other tests left behind would count as this club's
    db.query(AuditLog).delete(synchronize_session=False)
    db.commit()
    yield
    db.query(TreasuryAuditSignature).delete(synchronize_session=False)
    evening_ids = [eid for (eid,) in db.query(Evening.id).filter(Evening.club_id == club.id)]
    db.query(PenaltyLog).filter(PenaltyLog.evening_id.in_(evening_ids)).delete(synchronize_session=False)
    db.query(Game).filter(Game.evening_id.in_(evening_ids)).delete(synchronize_session=False)
    db.query(EveningPlayer).filter(EveningPlayer.evening_id.in_(evening_ids)).delete(synchronize_session=False)
    for model in (Evening, TreasuryAudit, AuditLog, RegularMember):
        db.query(model).filter(model.club_id == club.id).delete(synchronize_session=False)
    db.commit()


def _headers(db: Session, club_id: int, role: UserRole) -> dict:
    u = User(email=f"{role.value}-{club_id}@past.de", name=role.value, hashed_password=get_password_hash("pass"),
             role=role, club_id=club_id, is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


@pytest.fixture()
def admin_headers(db: Session, club: Club) -> dict:
    return _headers(db, club.id, UserRole.admin)


@pytest.fixture()
def treasurer_headers(db: Session, club: Club) -> dict:
    return _headers(db, club.id, UserRole.treasurer)


def _add(db: Session, obj):
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@pytest.fixture()
def evening(db: Session, club: Club) -> Evening:
    return _add(db, Evening(club_id=club.id, date=datetime(2025, 6, 15, 18, tzinfo=UTC), ended_at=ENDED_AT,
                            is_closed=True))


@pytest.fixture()
def players(db: Session, club: Club, evening: Evening) -> list[EveningPlayer]:
    members = [_add(db, RegularMember(club_id=club.id, name=name)) for name in ("Hans", "Klaus")]
    return [_add(db, EveningPlayer(evening_id=evening.id, name=m.name, regular_member_id=m.id)) for m in members]


@pytest.fixture()
def entry(db: Session, evening: Evening, players) -> PenaltyLog:
    return _add(db, PenaltyLog(
        evening_id=evening.id, player_id=players[0].id, player_name="Hans", penalty_type_name="Pudel", icon="🐩",
        amount=3, mode="count", unit_amount=0.5, client_timestamp=IN_EVENING_MS,
        created_at=datetime(2025, 6, 15, 21, tzinfo=UTC)))


def _booking(player: EveningPlayer, **over) -> dict:
    return {"player_ids": [player.id], "penalty_type_name": "Bande", "icon": "🎱", "amount": 2.0, "mode": "euro",
            "client_timestamp": IN_EVENING_MS + 1, **over}


def _all_requests(client, evening, entry, player, headers):
    url = f"/api/v1/evening/{evening.id}/penalties"
    return [
        client.post(url, headers=headers, json=_booking(player)),
        client.patch(f"{url}/{entry.id}", headers=headers, json={"amount": 9}),
        client.delete(f"{url}/{entry.id}", headers=headers),
    ]


def _balance(client, headers, member_id) -> float:
    rows = client.get("/api/v1/club/member-balances", headers=headers).json()
    return next(r["penalty_total"] for r in rows if r["regular_member_id"] == member_id)


@pytest.mark.parametrize("role", ["admin_headers", "treasurer_headers"])
def test_corrects_without_reopening(client, db, club, evening, players, entry, role, request):
    headers = request.getfixturevalue(role)
    hans, klaus = (p.regular_member_id for p in players)
    assert _balance(client, headers, hans) == 1.5
    url = f"/api/v1/evening/{evening.id}/penalties"

    assert client.post(url, headers=headers, json=_booking(players[0])).status_code == 200
    assert _balance(client, headers, hans) == 3.5
    assert client.patch(f"{url}/{entry.id}", headers=headers, json={
        "player_id": players[1].id, "penalty_type_name": "Klingel", "unit_amount": 1.0}).status_code == 200
    assert (_balance(client, headers, hans), _balance(client, headers, klaus)) == (2.0, 3.0)
    assert client.delete(f"{url}/{entry.id}", headers=headers).status_code == 200
    assert _balance(client, headers, klaus) == 0

    detail = client.get(f"/api/v1/evening/{evening.id}", headers=headers).json()
    assert detail["is_closed"] is True
    assert detail["ended_at"].startswith("2025-06-15T22:00")
    assert [(p["player_name"], p["client_timestamp"]) for p in detail["penalty_log"]] == [("Hans", IN_EVENING_MS + 1)]

    actions = [a.action for a in db.query(AuditLog).filter(AuditLog.club_id == club.id).order_by(AuditLog.id)]
    assert actions == ["penalty.create", "penalty.update", "penalty.delete"]


def test_member_and_anonymous_are_rejected(client, db, evening, players, entry, auth_headers):
    assert [r.status_code for r in _all_requests(client, evening, entry, players[0], auth_headers)] == [403] * 3
    assert [r.status_code for r in _all_requests(client, evening, entry, players[0], {})] == [401] * 3
    absence = client.post(f"/api/v1/evening/{evening.id}/absence-penalties", headers=auth_headers)
    assert absence.status_code == 403
    db.refresh(entry)
    assert (entry.is_deleted, entry.amount) == (False, 3)
    assert db.query(PenaltyLog).filter(PenaltyLog.evening_id == evening.id).count() == 1


def test_member_still_books_while_the_evening_runs(client, db, evening, players, entry, auth_headers):
    evening.is_closed = False
    db.commit()
    assert [r.status_code for r in _all_requests(client, evening, entry, players[0], auth_headers)] == [200] * 3


def test_approved_period_is_locked(client, db, club, evening, players, entry, admin_headers):
    audit = TreasuryAudit(club_id=club.id, period_start=date(2025, 1, 1), period_end=date(2025, 12, 31), snapshot={})
    _add(db, audit)
    _add(db, TreasuryAuditSignature(audit_id=audit.id, signer_name="P", approved=True))
    responses = _all_requests(client, evening, entry, players[0], admin_headers)
    assert [r.status_code for r in responses] == [400] * 3
    assert "gesperrt" in responses[0].json()["detail"]
    db.refresh(entry)
    assert (entry.is_deleted, entry.amount) == (False, 3)


def test_other_club(client, db, evening, players, entry):
    other = _add(db, Club(name="Other", slug="other-past"))
    try:
        headers = _headers(db, other.id, UserRole.admin)
        assert [r.status_code for r in _all_requests(client, evening, entry, players[0], headers)] == [404] * 3
    finally:
        db.query(User).filter(User.club_id == other.id).delete()
        db.delete(other)
        db.commit()


def test_players_of_another_evening_are_rejected(client, db, club, evening, players, entry, admin_headers):
    elsewhere = _add(db, Evening(club_id=club.id, date=datetime(2025, 7, 1, tzinfo=UTC), is_closed=True))
    stranger = _add(db, EveningPlayer(evening_id=elsewhere.id, name="Fremd"))
    url = f"/api/v1/evening/{evening.id}/penalties"
    assert client.post(url, headers=admin_headers, json=_booking(stranger)).status_code == 404
    assert client.patch(f"{url}/{entry.id}", headers=admin_headers, json={"player_id": stranger.id}).status_code == 404


def test_update_log_names_what_changed(client, db, club, evening, players, entry, admin_headers):
    url = f"/api/v1/evening/{evening.id}/penalties/{entry.id}"
    # Moving only the time is a change as well
    client.patch(url, headers=admin_headers, json={"date": "2025-06-15T20:30:00+00:00"})
    client.patch(url, headers=admin_headers, json={"player_id": players[1].id, "amount": 1})
    summaries = [a.summary for a in db.query(AuditLog).filter(AuditLog.club_id == club.id).order_by(AuditLog.id)]
    assert summaries == ["Strafe Pudel (Hans) geändert: Zeitpunkt",
                         "Strafe Pudel (Hans) geändert: Hans → Klaus, 3× → 1×"]


def test_absence_fee_moved_to_a_player_leaves_the_absent_member(client, db, evening, players, admin_headers):
    fee = _add(db, PenaltyLog(
        evening_id=evening.id, regular_member_id=players[1].regular_member_id, player_name="Klaus",
        penalty_type_name="Abwesenheit", icon="🏠", amount=4, mode="euro", client_timestamp=IN_EVENING_MS))
    assert client.patch(f"/api/v1/evening/{evening.id}/penalties/{fee.id}", headers=admin_headers,
                        json={"player_id": players[0].id}).status_code == 200
    db.refresh(fee)
    assert (fee.player_name, fee.regular_member_id) == ("Hans", None)


def test_absence_fees_follow_the_average(client, db, club, evening, players, entry, admin_headers):
    def fee(name, amount, **over):
        member = _add(db, RegularMember(club_id=club.id, name=name))
        return _add(db, PenaltyLog(
            evening_id=evening.id, regular_member_id=member.id, player_name=name, penalty_type_name="Abwesenheit",
            icon="🏠", amount=amount, mode="euro", client_timestamp=IN_EVENING_MS, **over))

    # Average so far: 1.50 € / 2 players
    cancelled, no_show, by_hand, waived = (
        fee("Rita", 0.75), fee("Gerd", 5.75), fee("Uschi", 0.75), fee("Karl", 0.75, is_deleted=True))
    url = f"/api/v1/evening/{evening.id}/penalties"

    def amounts():
        db.expire_all()
        return [f.amount for f in (cancelled, no_show, by_hand, waived)]

    assert client.patch(f"{url}/{by_hand.id}", headers=admin_headers, json={"amount": 3}).status_code == 200
    assert amounts() == [0.75, 5.75, 3, 0.75]
    client.post(url, headers=admin_headers, json=_booking(players[1]))
    assert amounts() == [1.75, 6.75, 3, 0.75]
    # Sent again, it changes nothing
    client.post(url, headers=admin_headers, json=_booking(players[1]))
    assert amounts() == [1.75, 6.75, 3, 0.75]
    client.patch(f"{url}/{entry.id}", headers=admin_headers, json={"amount": 1})
    assert amounts() == [1.25, 6.25, 3, 0.75]
    client.delete(f"{url}/{entry.id}", headers=admin_headers)
    assert amounts() == [1.0, 6.0, 3, 0.75]
    assert _balance(client, admin_headers, cancelled.regular_member_id) == 1.0

    log = db.query(AuditLog).filter(AuditLog.club_id == club.id, AuditLog.action == "penalty.absence").all()
    assert log[0].summary == "Abwesenheitsstrafen angepasst (2 Abwesende, Ø 0,75 € → 1,75 €)"
    assert len(log) == 3


def test_absence_fees_wait_for_the_end_of_a_running_evening(client, db, evening, players, entry, auth_headers):
    evening.is_closed = False
    db.commit()
    fee = _add(db, PenaltyLog(
        evening_id=evening.id, regular_member_id=players[1].regular_member_id, player_name="Klaus",
        penalty_type_name="Abwesenheit", icon="🏠", amount=4, mode="euro", client_timestamp=IN_EVENING_MS))
    client.post(f"/api/v1/evening/{evening.id}/penalties", headers=auth_headers, json=_booking(players[0]))
    db.refresh(fee)
    assert fee.amount == 4


def test_game_penalty_stays_with_its_game(client, db, evening, players, entry, admin_headers):
    game = _add(db, Game(evening_id=evening.id, name="Abräumen", status="finished", client_timestamp=IN_EVENING_MS))
    entry.game_id = game.id
    db.commit()
    url = f"/api/v1/evening/{evening.id}/penalties/{entry.id}"
    client.patch(url, headers=admin_headers, json={"amount": 1})
    db.refresh(entry)
    assert (entry.game_id, entry.amount) == (game.id, 1)


def test_pushes_name_the_euro_value_and_lead_to_the_past_evening(
        client, evening, players, entry, admin_headers):
    url = f"/api/v1/evening/{evening.id}/penalties"
    link = f"/#schedule?evening={evening.id}"
    with patch("api.v1.evenings.push_to_regular_member") as push:
        client.post(url, headers=admin_headers, json=_booking(players[0]))
        client.patch(f"{url}/{entry.id}", headers=admin_headers, json={"amount": 4})
        client.delete(f"{url}/{entry.id}", headers=admin_headers)
    added, cancelled = (c.args for c in push.call_args_list)
    assert added[-1] == link
    assert cancelled[2:] == ("↩️ Strafe storniert", "🐩 Pudel: 2,00€ wurde rückgängig gemacht.", link)


def test_sync_endpoint_follows_the_same_rule(client, db, evening, players, entry, auth_headers, admin_headers):
    payload = {"client_id": "x", "changes": [
        {"type": "add_penalty", "timestamp": time.time(), "data": {"evening_id": evening.id, **_booking(players[0])}},
        {"type": "delete_penalty", "timestamp": time.time(),
         "data": {"evening_id": evening.id, "penalty_id": entry.id}},
    ]}
    assert client.post("/api/v1/sync/", headers=auth_headers, json=payload).json()["applied"] == 0
    db.refresh(entry)
    assert entry.is_deleted is False
    assert client.post("/api/v1/sync/", headers=admin_headers, json=payload).json()["applied"] == 2
