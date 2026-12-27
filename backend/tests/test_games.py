"""Tests for game, drink, and stats endpoints."""
import time
import pytest
from fastapi.testclient import TestClient

from core.security import create_access_token, get_password_hash
from models.user import User, UserRole
from models.evening import Evening, EveningPlayer, RegularMember, Team
from models.penalty import PenaltyLog
from models.game import Game, GameThrowLog
from models.drink import DrinkRound
from models.club import ClubPin
from datetime import datetime, timedelta, UTC


def _utc_ms(dt: datetime) -> float:
    """Timestamp of a stored datetime: SQLite drops tzinfo, naive values are UTC."""
    return (dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt).timestamp() * 1000


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def admin_user(db, club):
    u = User(
        email="gameadmin@test.de",
        name="Game Admin",
        username="gameadmin",
        hashed_password=get_password_hash("adminpass"),
        role=UserRole.admin,
        club_id=club.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    yield u


@pytest.fixture()
def admin_headers(admin_user):
    token = create_access_token({"sub": str(admin_user.id)})
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def regular_member(db, club):
    m = RegularMember(club_id=club.id, name="Hans Kegel", nickname="Kegel-Hans")
    db.add(m)
    db.commit()
    db.refresh(m)
    yield m
    # No explicit teardown — cleanup_evenings handles deletion


@pytest.fixture()
def evening(db, club, admin_user):
    e = Evening(
        club_id=club.id,
        date=datetime(2025, 6, 15, 20, 0),
        venue="Testgasse",
        created_by=admin_user.id,
    )
    db.add(e)
    db.commit()
    db.refresh(e)
    yield e


@pytest.fixture()
def player(db, evening, regular_member):
    p = EveningPlayer(
        evening_id=evening.id,
        name="Hans Kegel",
        regular_member_id=regular_member.id,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    yield p


@pytest.fixture()
def player2(db, evening):
    p = EveningPlayer(
        evening_id=evening.id,
        name="Guest Player",
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    yield p


@pytest.fixture(autouse=True)
def cleanup_evenings(db, club):
    """Runs before club fixture teardown — clears all evening-related data and members."""
    yield
    db.query(PenaltyLog).delete(synchronize_session=False)
    db.query(DrinkRound).delete(synchronize_session=False)
    db.query(GameThrowLog).delete(synchronize_session=False)
    db.query(Game).delete(synchronize_session=False)
    db.query(EveningPlayer).delete(synchronize_session=False)
    db.query(Team).delete(synchronize_session=False)
    db.query(Evening).filter(Evening.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubPin).filter(ClubPin.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.commit()


def _ts():
    return time.time() * 1000


# ---------------------------------------------------------------------------
# POST /api/v1/evening/{eid}/games — create game
# ---------------------------------------------------------------------------

class TestCreateGame:
    def test_member_can_create_game(self, client: TestClient, evening, user, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Große Hausnummer",
            "is_opener": True,
            "winner_type": "individual",
            "loser_penalty": 1.5,
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["name"] == "Große Hausnummer"
        assert "id" in data

    def test_manual_penalties_flag_is_stored_on_game(self, client: TestClient, db, evening, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Strafenspiel", "manual_penalties": True, "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 200
        assert db.query(Game).filter(Game.id == resp.json()["id"]).first().manual_penalties is True

    def test_winner_from_score_flags_are_stored_on_game(self, client: TestClient, db, evening, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Wenigste", "winner_from_score": True, "lower_score_wins": True, "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == resp.json()["id"]).first()
        assert (game.winner_from_score, game.lower_score_wins) == (True, True)
        listed = client.get(f"/api/v1/evening/{evening.id}", headers=auth_headers).json()["games"]
        assert [(g["winner_from_score"], g["lower_score_wins"]) for g in listed] == [(True, True)]

    def test_opener_with_team_winner_type_rejected(self, client: TestClient, evening, auth_headers):
        # König-Spiel is always individual.
        resp = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Bad Opener",
            "is_opener": True,
            "winner_type": "team",
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 400

    def test_update_to_opener_with_team_winner_type_rejected(
            self, client: TestClient, db, evening, auth_headers):
        # Existing team game cannot be flipped to opener via PATCH.
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Team Game",
            "winner_type": "team",
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}",
                            json={"is_opener": True}, headers=auth_headers)
        assert resp.status_code == 400

    def test_president_game_with_team_winner_type_rejected(self, client: TestClient, evening, auth_headers):
        # The president pin goes to a single member, like the crown.
        resp = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Team-Präsident", "is_president_game": True, "winner_type": "team", "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 400
        gid = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Team Game", "winner_type": "team", "client_timestamp": _ts(),
        }, headers=auth_headers).json()["id"]
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}",
                            json={"is_president_game": True}, headers=auth_headers)
        assert resp.status_code == 400

    def test_game_appears_in_evening_detail(self, client: TestClient, evening, user, auth_headers):
        client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Test Game",
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        resp = client.get(f"/api/v1/evening/{evening.id}", headers=auth_headers)
        assert resp.status_code == 200
        games = resp.json()["games"]
        assert any(g["name"] == "Test Game" for g in games)

    def test_requires_auth(self, client: TestClient, evening):
        resp = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "No Auth Game",
            "client_timestamp": _ts(),
        })
        assert resp.status_code == 401

    def test_wrong_club_evening_returns_404(self, client: TestClient, db, club, admin_user, auth_headers):
        from models.club import Club
        other_club = Club(name="Other Club", slug="other-club")
        db.add(other_club)
        db.commit()
        other_evening = Evening(club_id=other_club.id, date=datetime.now(UTC), created_by=admin_user.id)
        db.add(other_evening)
        db.commit()
        try:
            resp = client.post(f"/api/v1/evening/{other_evening.id}/games", json={
                "name": "Sneaky Game",
                "client_timestamp": _ts(),
            }, headers=auth_headers)
            assert resp.status_code == 404
        finally:
            db.query(Evening).filter(Evening.id == other_evening.id).delete(synchronize_session=False)
            db.query(Club).filter(Club.id == other_club.id).delete(synchronize_session=False)
            db.commit()


# ---------------------------------------------------------------------------
# POST /api/v1/evening/{eid}/games/{gid}/start
# ---------------------------------------------------------------------------

class TestStartGame:
    def _create_game(self, client, evening, headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Start Test Game",
            "client_timestamp": _ts(),
        }, headers=headers)
        return r.json()["id"]

    def test_start_open_game(self, client: TestClient, db, evening, user, auth_headers):
        gid = self._create_game(client, evening, auth_headers)
        resp = client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=auth_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.status == "running"
        assert game.started_at is not None

    def test_cannot_start_already_running_game(self, client: TestClient, evening, user, auth_headers):
        gid = self._create_game(client, evening, auth_headers)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=auth_headers)
        resp = client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=auth_headers)
        assert resp.status_code == 400

    def test_start_nonexistent_game(self, client: TestClient, evening, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/games/99999/start", headers=auth_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# POST /api/v1/evening/{eid}/games/{gid}/finish
# ---------------------------------------------------------------------------

class TestFinishGame:
    def _create_and_start_game(self, client, evening, headers, is_opener=False, loser_penalty=0.0):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Finish Test Game",
            "is_opener": is_opener,
            "loser_penalty": loser_penalty,
            "client_timestamp": _ts(),
        }, headers=headers)
        gid = r.json()["id"]
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=headers)
        return gid

    def test_finish_game_with_winner(self, client: TestClient, db, evening, player, user, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers)
        resp = client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {f"p:{player.id}": 100},
        }, headers=auth_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.status == "finished"
        assert game.winner_ref == f"p:{player.id}"
        assert game.finished_at is not None

    def test_manual_penalties_finish_books_player_penalties(self, client: TestClient, db, evening, player, player2, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers, loser_penalty=1.0)
        url = f"/api/v1/evening/{evening.id}/games/{gid}/finish"
        win = {"winner_ref": f"p:{player.id}", "winner_name": player.name}
        resp = client.post(url, json={**win, "player_penalties": {f"p:{player2.id}": 2.5, f"p:{player.id}": 0}},
                           headers=auth_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.status == "finished"
        assert game.winner_ref == f"p:{player.id}"
        logs = db.query(PenaltyLog).filter(PenaltyLog.game_id == gid, PenaltyLog.is_deleted == False).all()
        assert [(l.player_id, l.amount) for l in logs] == [(player2.id, 2.5)]
        # re-edit replaces the previous penalties
        client.post(url, json={**win, "player_penalties": {f"p:{player2.id}": 4}}, headers=auth_headers)
        logs = db.query(PenaltyLog).filter(PenaltyLog.game_id == gid, PenaltyLog.is_deleted == False).all()
        assert [(l.player_id, l.amount) for l in logs] == [(player2.id, 4)]

    def test_finish_switches_penalty_mode_for_corrections(self, client: TestClient, db, evening, player, player2, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers, loser_penalty=1.0)
        url = f"/api/v1/evening/{evening.id}/games/{gid}/finish"
        win = {"winner_ref": f"p:{player.id}", "winner_name": player.name}
        client.post(url, json={**win, "loser_penalty": 1.0}, headers=auth_headers)
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.manual_penalties is False
        # Re-edit with per-player penalties turns the game into a manual-penalties game
        assert client.post(url, json={**win, "player_penalties": {f"p:{player2.id}": 3}},
                           headers=auth_headers).status_code == 200
        db.refresh(game)
        assert game.manual_penalties is True
        logs = db.query(PenaltyLog).filter(PenaltyLog.game_id == gid, PenaltyLog.is_deleted == False).all()
        assert [(l.player_id, l.amount) for l in logs] == [(player2.id, 3)]
        # ...and back to the calculated loser penalty
        client.post(url, json={**win, "loser_penalty": 2.0}, headers=auth_headers)
        db.refresh(game)
        assert game.manual_penalties is False
        logs = db.query(PenaltyLog).filter(PenaltyLog.game_id == gid, PenaltyLog.is_deleted == False).all()
        assert [(l.player_id, l.amount) for l in logs] == [(player2.id, 2.0)]

    def test_manual_penalties_per_team_book_every_member(self, client: TestClient, db, evening, player, player2, auth_headers):
        team_a, team_b = Team(evening_id=evening.id, name="A"), Team(evening_id=evening.id, name="B")
        db.add_all([team_a, team_b])
        db.flush()
        player3 = EveningPlayer(evening_id=evening.id, name="Third", team_id=team_b.id)
        player.team_id, player2.team_id = team_a.id, team_b.id
        db.add(player3)
        db.commit()
        gid = self._create_and_start_game(client, evening, auth_headers)
        url = f"/api/v1/evening/{evening.id}/games/{gid}/finish"
        resp = client.post(url, json={"winner_ref": f"t:{team_a.id}", "winner_name": "A",
                                      "player_penalties": {f"t:{team_a.id}": 0, f"t:{team_b.id}": 1.5}},
                           headers=auth_headers)
        assert resp.status_code == 200
        logs = db.query(PenaltyLog).filter(PenaltyLog.game_id == gid, PenaltyLog.is_deleted == False).all()
        assert sorted((l.player_id, l.team_id, l.amount) for l in logs) == sorted(
            [(player2.id, team_b.id, 1.5), (player3.id, team_b.id, 1.5)])
        assert client.post(url, json={"winner_ref": f"t:{team_a.id}", "player_penalties": {"t:999999": 1}},
                           headers=auth_headers).status_code == 400

    def test_manual_penalties_reject_unknown_player_and_negative(self, client: TestClient, evening, player, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers)
        url = f"/api/v1/evening/{evening.id}/games/{gid}/finish"
        win = {"winner_ref": f"p:{player.id}", "winner_name": player.name}
        assert client.post(url, json={**win, "player_penalties": {"p:999999": 1}}, headers=auth_headers).status_code == 400
        assert client.post(url, json={**win, "player_penalties": {f"p:{player.id}": -1}}, headers=auth_headers).status_code == 400

    def test_finish_without_winner_rejected(self, client: TestClient, evening, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers)
        resp = client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={}, headers=auth_headers)
        assert resp.status_code == 400

    def test_opener_game_sets_king_flag(self, client: TestClient, db, evening, player, player2, user, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {},
        }, headers=auth_headers)
        db.refresh(player)
        db.refresh(player2)
        assert player.is_king is True
        assert player2.is_king is False

    def test_second_opener_game_does_not_overwrite_first_king(
            self, client: TestClient, db, evening, player, player2, user, auth_headers):
        gid1 = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid1}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {},
        }, headers=auth_headers)

        # Playing a second opener game must keep the first king crowned
        gid2 = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        resp = client.post(f"/api/v1/evening/{evening.id}/games/{gid2}/finish", json={
            "winner_ref": f"p:{player2.id}",
            "winner_name": player2.name,
            "scores": {},
        }, headers=auth_headers)
        assert resp.status_code == 200
        db.refresh(player)
        db.refresh(player2)
        assert player.is_king is True
        assert player2.is_king is False

        # Correcting the first opener game itself still updates the king
        client.post(f"/api/v1/evening/{evening.id}/games/{gid1}/finish", json={
            "winner_ref": f"p:{player2.id}",
            "winner_name": player2.name,
            "scores": {},
        }, headers=auth_headers)
        db.refresh(player)
        db.refresh(player2)
        assert player.is_king is False
        assert player2.is_king is True

    def test_second_opener_with_earlier_client_timestamp_does_not_steal_crown(
            self, client: TestClient, db, evening, player, player2, auth_headers):
        gid1 = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        now_ms = int(_ts())
        client.post(f"/api/v1/evening/{evening.id}/games/{gid1}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {},
            "client_timestamp": now_ms,
        }, headers=auth_headers)

        # Device with skewed slower clock finishes second opener with earlier timestamp
        gid2 = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid2}/finish", json={
            "winner_ref": f"p:{player2.id}",
            "winner_name": player2.name,
            "scores": {},
            "client_timestamp": now_ms - 60_000,
        }, headers=auth_headers)
        db.refresh(player)
        db.refresh(player2)
        assert player.is_king is True
        assert player2.is_king is False

    def _finish(self, client, evening, headers, gid, winner, ts=None):
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{winner.id}", "winner_name": winner.name, "scores": {},
            **({"client_timestamp": ts} if ts else {}),
        }, headers=headers)

    def test_deleting_the_opener_game_takes_the_crown_back(
            self, client: TestClient, db, evening, player, player2, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        self._finish(client, evening, auth_headers, gid, player)
        resp = client.delete(f"/api/v1/evening/{evening.id}/games/{gid}", headers=auth_headers)
        assert resp.status_code == 200
        db.refresh(player)
        db.refresh(player2)
        assert (player.is_king, player2.is_king) == (False, False)

    def test_deleting_the_crowning_opener_crowns_the_next_one(
            self, client: TestClient, db, evening, player, player2, auth_headers):
        now_ms = int(_ts())
        first = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        self._finish(client, evening, auth_headers, first, player, now_ms - 60_000)
        second = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        self._finish(client, evening, auth_headers, second, player2, now_ms)
        # Deleting the later opener game leaves the king alone
        client.delete(f"/api/v1/evening/{evening.id}/games/{second}", headers=auth_headers)
        db.refresh(player)
        assert player.is_king is True
        # Deleting the one that crowned hands the crown on to the opener game that remains
        third = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        self._finish(client, evening, auth_headers, third, player2, now_ms)
        client.delete(f"/api/v1/evening/{evening.id}/games/{first}", headers=auth_headers)
        db.refresh(player)
        db.refresh(player2)
        assert (player.is_king, player2.is_king) == (False, True)

    def test_unmarking_the_opener_game_takes_the_crown_back(
            self, client: TestClient, db, evening, player, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        self._finish(client, evening, auth_headers, gid, player)
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={"is_opener": False},
                            headers=auth_headers)
        assert resp.status_code == 200
        db.refresh(player)
        assert player.is_king is False

    def test_opener_team_winner_does_not_crown_anyone(
            self, client: TestClient, db, evening, player, player2, user, auth_headers):
        # Defensive guard: even if a team winner_ref slips into finish (shouldn't,
        # since create/update reject is_opener+team), no king flag must be set.
        team_a = Team(evening_id=evening.id, name="Winners")
        db.add(team_a)
        db.flush()
        player.team_id = team_a.id
        player2.team_id = team_a.id
        db.commit()

        gid = self._create_and_start_game(client, evening, auth_headers, is_opener=True)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"t:{team_a.id}",
            "winner_name": team_a.name,
            "scores": {},
        }, headers=auth_headers)
        db.refresh(player)
        db.refresh(player2)
        assert player.is_king is False
        assert player2.is_king is False

    def test_loser_penalty_created(self, client: TestClient, db, evening, player, player2, user, auth_headers):
        gid = self._create_and_start_game(client, evening, auth_headers, loser_penalty=2.0)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {f"p:{player.id}": 100, f"p:{player2.id}": 80},
            "loser_penalty": 2.0,
        }, headers=auth_headers)
        penalty = db.query(PenaltyLog).filter(
            PenaltyLog.game_id == gid,
            PenaltyLog.player_id == player2.id,
        ).first()
        assert penalty is not None
        assert penalty.amount == 2.0

    def test_finish_nonexistent_game(self, client: TestClient, evening, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/games/99999/finish", json={
            "winner_ref": "p:1",
            "winner_name": "Nobody",
            "scores": {},
        }, headers=auth_headers)
        assert resp.status_code == 404


# ---------------------------------------------------------------------------
# PATCH /api/v1/evening/{eid}/games/{gid}
# ---------------------------------------------------------------------------

class TestUpdateGame:
    def test_update_game_name(self, client: TestClient, db, evening, user, auth_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Original Name",
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={"name": "Updated Name"}, headers=auth_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.name == "Updated Name"

    def test_update_nonexistent_game(self, client: TestClient, evening, auth_headers):
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/99999", json={"name": "X"}, headers=auth_headers)
        assert resp.status_code == 404

    def test_admin_can_set_started_and_finished_at(self, client: TestClient, db, evening, admin_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Retro Fix", "client_timestamp": _ts(),
        }, headers=admin_headers)
        gid = r.json()["id"]
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={
            "started_at": "2025-06-15T20:00:00Z",
            "finished_at": "2025-06-15T20:45:00Z",
        }, headers=admin_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.started_at.isoformat().startswith("2025-06-15T20:00:00")
        assert game.finished_at.isoformat().startswith("2025-06-15T20:45:00")

    def test_member_can_set_started_at_on_open_evening(self, client: TestClient, evening, user, auth_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Member Timestamp", "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={
            "started_at": "2025-06-15T20:00:00Z",
        }, headers=auth_headers)
        assert resp.status_code == 200

    def test_finished_at_before_started_at_rejected(self, client: TestClient, evening, admin_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Bad Order", "client_timestamp": _ts(),
        }, headers=admin_headers)
        gid = r.json()["id"]
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={
            "started_at": "2025-06-15T20:45:00Z",
            "finished_at": "2025-06-15T20:00:00Z",
        }, headers=admin_headers)
        assert resp.status_code == 400

    def test_recalculated_penalty_uses_game_finished_at(
            self, client: TestClient, db, evening, player, player2, user, auth_headers):
        # Finish the game with a client_timestamp far in the past — finished_at
        # is derived from it, not from "now".
        past_ts = int(_ts() - 3600_000)  # one hour before the test run
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Recalc Test Game",
            "loser_penalty": 2.0,
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=auth_headers)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {f"p:{player.id}": 100, f"p:{player2.id}": 80},
            "loser_penalty": 2.0,
            "client_timestamp": past_ts,
        }, headers=auth_headers)
        game = db.query(Game).filter(Game.id == gid).first()
        finished_at_ms = _utc_ms(game.finished_at)

        # Editing the penalty amount on a finished game re-applies (recalculates)
        # the loser penalties — the new PenaltyLog rows must keep the game's
        # original finish timestamp, not "now" at edit time.
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={
            "loser_penalty": 5.0,
        }, headers=auth_headers)
        assert resp.status_code == 200
        penalty = db.query(PenaltyLog).filter(
            PenaltyLog.game_id == gid,
            PenaltyLog.player_id == player2.id,
            PenaltyLog.is_deleted == False,
        ).first()
        assert penalty is not None
        assert penalty.amount == 5.0
        assert penalty.client_timestamp == pytest.approx(finished_at_ms, abs=1000)

    def test_retiming_finished_at_retimes_existing_penalties(
            self, client: TestClient, db, evening, player, player2, user, auth_headers, admin_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Retime Test Game",
            "loser_penalty": 2.0,
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=auth_headers)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {f"p:{player.id}": 100, f"p:{player2.id}": 80},
            "loser_penalty": 2.0,
            "client_timestamp": int(_ts()),
        }, headers=auth_headers)
        penalty_before = db.query(PenaltyLog).filter(
            PenaltyLog.game_id == gid,
            PenaltyLog.player_id == player2.id,
            PenaltyLog.is_deleted == False,
        ).first()
        original_id = penalty_before.id

        # Correct only the finish time (no amount change) — the existing
        # auto-penalty must move to the new timestamp, not stay at the old one.
        # Must stay after the game's started_at (set to "now" above).
        new_finished_iso = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={
            "finished_at": new_finished_iso,
        }, headers=admin_headers)
        assert resp.status_code == 200

        game = db.query(Game).filter(Game.id == gid).first()
        expected_ms = _utc_ms(game.finished_at)
        penalty_after = db.query(PenaltyLog).filter(
            PenaltyLog.game_id == gid,
            PenaltyLog.player_id == player2.id,
            PenaltyLog.is_deleted == False,
        ).first()
        assert penalty_after is not None
        assert penalty_after.id == original_id  # retimed in place, not recreated
        assert penalty_after.amount == 2.0
        assert penalty_after.client_timestamp == pytest.approx(expected_ms, abs=1000)


# ---------------------------------------------------------------------------
# DELETE /api/v1/evening/{eid}/games/{gid}
# ---------------------------------------------------------------------------

class TestDeleteGame:
    def test_soft_delete_game(self, client: TestClient, db, evening, user, auth_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "To Delete",
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        resp = client.delete(f"/api/v1/evening/{evening.id}/games/{gid}", headers=auth_headers)
        assert resp.status_code == 200
        game = db.query(Game).filter(Game.id == gid).first()
        assert game.is_deleted is True

    def test_delete_game_also_soft_deletes_penalties(self, client: TestClient, db, evening, player, player2, user, auth_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Penalty Game",
            "loser_penalty": 3.0,
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        gid = r.json()["id"]
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=auth_headers)
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": f"p:{player.id}",
            "winner_name": player.name,
            "scores": {f"p:{player.id}": 100, f"p:{player2.id}": 80},
            "loser_penalty": 3.0,
        }, headers=auth_headers)
        client.delete(f"/api/v1/evening/{evening.id}/games/{gid}", headers=auth_headers)
        penalties = db.query(PenaltyLog).filter(PenaltyLog.game_id == gid).all()
        assert all(p.is_deleted for p in penalties)


# ---------------------------------------------------------------------------
# POST /api/v1/evening/{eid}/drinks
# ---------------------------------------------------------------------------

class TestAddDrinkRound:
    def test_add_beer_round(self, client: TestClient, evening, player, player2, user, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/drinks", json={
            "drink_type": "beer",
            "participant_ids": [player.id, player2.id],
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["drink_type"] == "beer"
        assert "id" in data

    def test_add_shots_round(self, client: TestClient, evening, player, user, auth_headers):
        resp = client.post(f"/api/v1/evening/{evening.id}/drinks", json={
            "drink_type": "shots",
            "participant_ids": [player.id],
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        assert resp.status_code == 200

    def test_drink_appears_in_evening_detail(self, client: TestClient, evening, player, user, auth_headers):
        client.post(f"/api/v1/evening/{evening.id}/drinks", json={
            "drink_type": "beer",
            "participant_ids": [player.id],
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        resp = client.get(f"/api/v1/evening/{evening.id}", headers=auth_headers)
        drinks = resp.json()["drink_rounds"]
        assert len(drinks) > 0

    def test_requires_auth(self, client: TestClient, evening, player):
        resp = client.post(f"/api/v1/evening/{evening.id}/drinks", json={
            "drink_type": "beer",
            "participant_ids": [player.id],
            "client_timestamp": _ts(),
        })
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# DELETE /api/v1/evening/{eid}/drinks/{rid}
# ---------------------------------------------------------------------------

class TestDeleteDrinkRound:
    def test_soft_delete_drink(self, client: TestClient, db, evening, player, user, auth_headers):
        r = client.post(f"/api/v1/evening/{evening.id}/drinks", json={
            "drink_type": "beer",
            "participant_ids": [player.id],
            "client_timestamp": _ts(),
        }, headers=auth_headers)
        rid = r.json()["id"]
        resp = client.delete(f"/api/v1/evening/{evening.id}/drinks/{rid}", headers=auth_headers)
        assert resp.status_code == 200
        drink = db.query(DrinkRound).filter(DrinkRound.id == rid).first()
        assert drink.is_deleted is True


# ---------------------------------------------------------------------------
# GET /api/v1/stats/year/{year}
# ---------------------------------------------------------------------------

class TestYearStats:
    def test_empty_year_returns_structure(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/stats/year/2025", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["year"] == 2025
        assert data["evening_count"] == 0
        assert data["total_penalties"] == 0
        assert data["players"] == []

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/stats/year/2025")
        assert resp.status_code == 401

    def test_counts_evenings_for_club(self, client: TestClient, evening, user, auth_headers):
        # evening fixture is 2025-06-15, so year 2025 should have 1 evening
        resp = client.get("/api/v1/stats/year/2025", headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json()["evening_count"] == 1

    def test_does_not_count_other_years(self, client: TestClient, evening, user, auth_headers):
        resp = client.get("/api/v1/stats/year/2024", headers=auth_headers)
        assert resp.json()["evening_count"] == 0


# ---------------------------------------------------------------------------
# GET /api/v1/stats/me/{year}
# ---------------------------------------------------------------------------

class TestMyStats:
    def test_empty_stats(self, client: TestClient, user, auth_headers):
        resp = client.get("/api/v1/stats/me/2025", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert data["year"] == 2025
        assert data["evenings_attended"] == 0
        assert data["penalty_total"] == 0.0
        assert data["game_wins"] == 0

    def test_requires_auth(self, client: TestClient):
        resp = client.get("/api/v1/stats/me/2025")
        assert resp.status_code == 401

    def test_counts_attended_evenings(self, client: TestClient, db, evening, user, regular_member, auth_headers):
        user.regular_member_id = regular_member.id
        db.commit()
        p = EveningPlayer(
            evening_id=evening.id,
            name=regular_member.name,
            regular_member_id=regular_member.id,
        )
        db.add(p)
        db.commit()
        resp = client.get("/api/v1/stats/me/2025", headers=auth_headers)
        assert resp.json()["evenings_attended"] == 1
        user.regular_member_id = None
        db.commit()


# ---------------------------------------------------------------------------
# POST /api/v1/evening/{eid}/games/{gid}/throws — add camera throw
# ---------------------------------------------------------------------------

class TestCameraThrows:
    @pytest.fixture()
    def running_game(self, db, evening, player):
        """A started (running) game needed for throw submission."""
        from datetime import datetime, UTC
        import time as _time
        g = Game(
            evening_id=evening.id,
            name="Throw Test Game",
            status="running",
            started_at=datetime.now(UTC),
            client_timestamp=_time.time() * 1000,
        )
        db.add(g)
        db.commit()
        db.refresh(g)
        return g

    def test_admin_can_add_throw(self, client: TestClient, evening, running_game, player, admin_headers):
        resp = client.post(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            json={"throw_num": 1, "pins": 7, "cumulative": 7},
            headers=admin_headers,
        )
        assert resp.status_code == 200
        assert resp.json()["ok"] is True

    def test_throw_is_upserted_by_throw_num(self, client: TestClient, evening, running_game, admin_headers):
        """Posting the same throw_num twice updates the existing entry."""
        client.post(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            json={"throw_num": 1, "pins": 5},
            headers=admin_headers,
        )
        resp = client.post(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            json={"throw_num": 1, "pins": 9},
            headers=admin_headers,
        )
        assert resp.status_code == 200

    def test_member_can_add_throw(self, client: TestClient, evening, running_game, auth_headers):
        resp = client.post(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            json={"throw_num": 1, "pins": 3},
            headers=auth_headers,
        )
        assert resp.status_code == 200

    def test_nonexistent_game_returns_404(self, client: TestClient, evening, admin_headers):
        resp = client.post(
            f"/api/v1/evening/{evening.id}/games/999999/throws",
            json={"throw_num": 1, "pins": 5},
            headers=admin_headers,
        )
        assert resp.status_code == 404

    def test_requires_auth(self, client: TestClient, evening, running_game):
        resp = client.post(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            json={"throw_num": 1, "pins": 5},
        )
        assert resp.status_code == 401

    def test_serialized_throw_carries_a_timestamp(self, client: TestClient, db, evening, running_game,
                                                  admin_headers):
        """The evening payload dates each throw so the live ticker can place it chronologically (#65)."""
        client.post(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            json={"throw_num": 1, "pins": 9, "cumulative": 9},
            headers=admin_headers,
        )
        resp = client.get(f"/api/v1/evening/{evening.id}", headers=admin_headers)
        assert resp.status_code == 200
        game = next(g for g in resp.json()["games"] if g["id"] == running_game.id)
        created_at = game["throws"][0]["created_at"]
        assert created_at
        # Parseable as an ISO timestamp on the client (`Date.parse`).
        datetime.fromisoformat(created_at)

    def test_admin_can_delete_single_throw(self, client: TestClient, db, evening, running_game, admin_headers):
        """DELETE /throws/{tid} removes a specific throw."""
        throw = GameThrowLog(game_id=running_game.id, throw_num=2, pins=4)
        db.add(throw)
        db.commit()
        resp = client.delete(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws/{throw.id}",
            headers=admin_headers,
        )
        assert resp.status_code == 200
        assert db.query(GameThrowLog).filter(GameThrowLog.id == throw.id).first() is None

    def test_delete_nonexistent_throw_returns_404(self, client: TestClient, evening, running_game, admin_headers):
        resp = client.delete(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws/999999",
            headers=admin_headers,
        )
        assert resp.status_code == 404

    def test_admin_can_clear_all_throws(self, client: TestClient, db, evening, running_game, admin_headers):
        """DELETE /throws (no tid) clears all throws for the game."""
        for i in range(3):
            db.add(GameThrowLog(game_id=running_game.id, throw_num=i + 1, pins=5))
        db.commit()
        resp = client.delete(
            f"/api/v1/evening/{evening.id}/games/{running_game.id}/throws",
            headers=admin_headers,
        )
        assert resp.status_code == 200
        assert db.query(GameThrowLog).filter(GameThrowLog.game_id == running_game.id).count() == 0


# ---------------------------------------------------------------------------
# PATCH /api/v1/evening/{eid}/games/{gid}/active-player
# ---------------------------------------------------------------------------

class TestActivePlayer:
    @pytest.fixture()
    def game(self, db, evening):
        import time as _time
        g = Game(
            evening_id=evening.id,
            name="Active Player Game",
            client_timestamp=_time.time() * 1000,
        )
        db.add(g)
        db.commit()
        db.refresh(g)
        return g

    def test_member_can_set_active_player(self, client: TestClient, evening, game, player, auth_headers):
        resp = client.patch(
            f"/api/v1/evening/{evening.id}/games/{game.id}/active-player",
            json={"player_id": player.id},
            headers=auth_headers,
        )
        assert resp.status_code == 200
        assert resp.json()["ok"] is True

    def test_active_player_stored_in_game(self, client: TestClient, db, evening, game, player, auth_headers):
        client.patch(
            f"/api/v1/evening/{evening.id}/games/{game.id}/active-player",
            json={"player_id": player.id},
            headers=auth_headers,
        )
        db.refresh(game)
        assert game.active_player_id == player.id

    def test_can_clear_active_player(self, client: TestClient, db, evening, game, player, auth_headers):
        game.active_player_id = player.id
        db.commit()
        resp = client.patch(
            f"/api/v1/evening/{evening.id}/games/{game.id}/active-player",
            json={"player_id": None},
            headers=auth_headers,
        )
        assert resp.status_code == 200
        db.refresh(game)
        assert game.active_player_id is None

    def test_nonexistent_game_returns_404(self, client: TestClient, evening, auth_headers):
        resp = client.patch(
            f"/api/v1/evening/{evening.id}/games/999999/active-player",
            json={"player_id": None},
            headers=auth_headers,
        )
        assert resp.status_code == 404

    def test_requires_auth(self, client: TestClient, evening, game):
        resp = client.patch(
            f"/api/v1/evening/{evening.id}/games/{game.id}/active-player",
            json={"player_id": None},
        )
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# President game: the winner takes over the president pin; history in the stats
# ---------------------------------------------------------------------------

class TestPresidentGame:
    @pytest.fixture()
    def president_pin(self, db, club):
        pin = ClubPin(club_id=club.id, name="Präsidentennadel", icon="🎯", is_president_pin=True)
        db.add(pin)
        db.commit()
        db.refresh(pin)
        yield pin

    def _finish(self, client, evening, headers, winner_ref, finished_ms, president=True):
        gid = client.post(f"/api/v1/evening/{evening.id}/games", json={
            "name": "Präsidentenspiel", "is_president_game": president, "client_timestamp": _ts(),
        }, headers=headers).json()["id"]
        client.post(f"/api/v1/evening/{evening.id}/games/{gid}/start", headers=headers)
        resp = client.post(f"/api/v1/evening/{evening.id}/games/{gid}/finish", json={
            "winner_ref": winner_ref, "winner_name": "Sieger", "client_timestamp": finished_ms,
        }, headers=headers)
        assert resp.status_code == 200
        return gid

    def test_winner_takes_over_the_president_pin(self, client: TestClient, db, evening, player, regular_member,
                                                 president_pin, auth_headers):
        finished = int(datetime(2026, 1, 9, 22, 0, tzinfo=UTC).timestamp() * 1000)
        self._finish(client, evening, auth_headers, f"p:{player.id}", finished)
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id == regular_member.id
        assert president_pin.holder_name == regular_member.name
        assert president_pin.assigned_at.replace(tzinfo=UTC) == datetime(2026, 1, 9, 22, 0, tzinfo=UTC)

    def test_other_games_and_team_winners_leave_the_pin_alone(self, client: TestClient, db, evening, player,
                                                              president_pin, auth_headers):
        self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()), president=False)
        self._finish(client, evening, auth_headers, "t:1", int(_ts()))
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id is None

    def test_correcting_an_older_president_game_keeps_the_pin(self, client: TestClient, db, club, evening, player,
                                                             regular_member, president_pin, auth_headers):
        other = RegularMember(club_id=club.id, name="Grete")
        db.add(other)
        db.flush()
        player2 = EveningPlayer(evening_id=evening.id, name="Grete", regular_member_id=other.id)
        db.add(player2)
        db.commit()
        older = self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()) - 3_600_000)
        self._finish(client, evening, auth_headers, f"p:{player2.id}", int(_ts()))
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id == other.id
        client.post(f"/api/v1/evening/{evening.id}/games/{older}/finish", json={
            "winner_ref": f"p:{player.id}", "winner_name": "Hans", "scores": {"x": 1},
        }, headers=auth_headers)
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id == other.id

    def test_marking_a_finished_game_later_hands_over_the_pin(self, client: TestClient, db, evening, player,
                                                              regular_member, president_pin, auth_headers):
        gid = self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()), president=False)
        resp = client.patch(f"/api/v1/evening/{evening.id}/games/{gid}", json={"is_president_game": True},
                            headers=auth_headers)
        assert resp.status_code == 200
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id == regular_member.id

    def test_deleting_a_president_game_gives_the_pin_back(self, client: TestClient, db, club, evening, player,
                                                          regular_member, president_pin, auth_headers):
        other = RegularMember(club_id=club.id, name="Grete")
        db.add(other)
        db.flush()
        player2 = EveningPlayer(evening_id=evening.id, name="Grete", regular_member_id=other.id)
        db.add(player2)
        db.commit()
        older_ms = int(_ts()) - 3_600_000
        self._finish(client, evening, auth_headers, f"p:{player.id}", older_ms)
        newer = self._finish(client, evening, auth_headers, f"p:{player2.id}", int(_ts()))
        resp = client.delete(f"/api/v1/evening/{evening.id}/games/{newer}", headers=auth_headers)
        assert resp.status_code == 200
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id == regular_member.id
        assert _utc_ms(president_pin.assigned_at) == older_ms

    def test_deleting_the_only_president_game_frees_the_pin(self, client: TestClient, db, evening, player,
                                                            president_pin, auth_headers):
        gid = self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()))
        client.delete(f"/api/v1/evening/{evening.id}/games/{gid}", headers=auth_headers)
        db.refresh(president_pin)
        assert (president_pin.holder_regular_member_id, president_pin.assigned_at) == (None, None)

    def test_deleting_the_only_president_game_returns_the_pin_to_who_had_it(
            self, client: TestClient, db, club, evening, player, president_pin, auth_headers):
        before = RegularMember(club_id=club.id, name="Grete")
        db.add(before)
        db.flush()
        president_pin.holder_regular_member_id, president_pin.holder_name = before.id, before.name
        president_pin.assigned_at = datetime(2025, 1, 10, 22, tzinfo=UTC)
        db.commit()
        gid = self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()))
        db.refresh(president_pin)
        assert [(h.name, h.start.isoformat()) for h in president_pin.past_holders] == [("Grete", "2025-01-10")]
        client.delete(f"/api/v1/evening/{evening.id}/games/{gid}", headers=auth_headers)
        db.refresh(president_pin)
        assert (president_pin.holder_regular_member_id, president_pin.assigned_at.date().isoformat()) == (before.id, "2025-01-10")
        assert president_pin.past_holders == []

    def test_deleting_keeps_a_pin_moved_by_hand(self, client: TestClient, db, club, evening, player,
                                                president_pin, auth_headers):
        gid = self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()))
        other = RegularMember(club_id=club.id, name="Grete")
        db.add(other)
        db.flush()
        president_pin.holder_regular_member_id = other.id
        president_pin.assigned_at = datetime.now(UTC)
        db.commit()
        client.delete(f"/api/v1/evening/{evening.id}/games/{gid}", headers=auth_headers)
        db.refresh(president_pin)
        assert president_pin.holder_regular_member_id == other.id

    def test_history_lists_president_games_newest_first(self, client: TestClient, evening, player,
                                                        regular_member, auth_headers):
        self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()) - 3_600_000)
        self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()), president=False)
        newest = self._finish(client, evening, auth_headers, f"p:{player.id}", int(_ts()))
        resp = client.get("/api/v1/stats/presidents", headers=auth_headers)
        assert resp.status_code == 200
        rows = resp.json()
        assert [r["game_id"] for r in rows][0] == newest
        assert len(rows) == 2
        assert rows[0]["regular_member_id"] == regular_member.id
        assert client.get("/api/v1/stats/presidents").status_code == 401
