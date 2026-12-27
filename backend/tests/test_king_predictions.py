"""Tests for R4 Königs-Tippspiel endpoints, lock & reveal rules, achievements, Wrapped, and leaderboard."""
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from core.security import create_access_token, get_password_hash
from models.club import Club, ClubSettings
from models.evening import Evening, EveningHighlight, EveningPlayer, KingPrediction, RegularMember
from models.game import Game, GameThrowLog
from models.penalty import PenaltyLog
from models.schedule import MemberRsvp, ScheduledEvening
from models.user import User, UserRole


@pytest.fixture(autouse=True)
def king_tips_on(db: Session, club: Club, cleanup_king_predictions):
    """The game is opt-in, so every test here plays in a club that switched it on."""
    db.add(ClubSettings(club_id=club.id, extra={"king_tips_enabled": True}))
    db.commit()


def _switch_off(db: Session, club: Club) -> None:
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).one().extra = {}
    db.commit()


@pytest.fixture(autouse=True)
def cleanup_king_predictions(db: Session, club: Club):
    yield
    db.query(KingPrediction).delete(synchronize_session=False)
    evenings = db.query(Evening).filter(Evening.club_id == club.id).all()
    for e in evenings:
        db.query(GameThrowLog).filter(GameThrowLog.game_id.in_(
            db.query(Game.id).filter(Game.evening_id == e.id)
        )).delete(synchronize_session=False)
        db.query(PenaltyLog).filter(PenaltyLog.evening_id == e.id).delete(synchronize_session=False)
        db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).delete(synchronize_session=False)
        db.query(Game).filter(Game.evening_id == e.id).delete(synchronize_session=False)
        db.query(EveningHighlight).filter(EveningHighlight.evening_id == e.id).delete(synchronize_session=False)
    db.query(Evening).filter(Evening.club_id == club.id).delete(synchronize_session=False)
    db.query(MemberRsvp).delete(synchronize_session=False)
    db.query(ScheduledEvening).filter(ScheduledEvening.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.commit()


def _make_member(db: Session, club_id: int, name: str, **kwargs) -> RegularMember:
    kwargs.setdefault("is_active", True)
    m = RegularMember(club_id=club_id, name=name, **kwargs)
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


def _make_user_for_member(
    db: Session,
    club_id: int,
    member: RegularMember,
    email: str,
    role: UserRole = UserRole.member,
) -> tuple[User, dict[str, str]]:
    u = User(
        email=email,
        name=member.name,
        hashed_password=get_password_hash("pass"),
        role=role,
        club_id=club_id,
        regular_member_id=member.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    headers = {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}
    return u, headers


def _create_evening_with_opener(
    db: Session,
    *,
    club_id: int,
    created_by: int,
    members: list[RegularMember],
    date: datetime | None = None,
    with_opener: bool = True,
) -> tuple[Evening, dict[int, EveningPlayer], Game | None]:
    ev = Evening(
        club_id=club_id,
        created_by=created_by,
        date=date or datetime.now(UTC),
        venue="Kegelbahn",
    )
    db.add(ev)
    db.flush()
    players_by_mid: dict[int, EveningPlayer] = {}
    for m in members:
        p = EveningPlayer(
            evening_id=ev.id,
            regular_member_id=m.id,
            name=m.name,
        )
        db.add(p)
        db.flush()
        players_by_mid[m.id] = p
    opener = None
    if with_opener:
        opener = Game(
            evening_id=ev.id,
            name="Königsspiel",
            is_opener=True,
            status="open",
        )
        db.add(opener)
    db.commit()
    db.refresh(ev)
    if opener:
        db.refresh(opener)
    return ev, players_by_mid, opener


class TestKingPredictionScheduleAndLifecycle:
    def test_schedule_tip_carries_over_on_start_and_locks_on_opener(
        self,
        client: TestClient,
        db: Session,
        club: Club,
    ):
        alice = _make_member(db, club.id, "Alice")
        bob = _make_member(db, club.id, "Bob")
        carol = _make_member(db, club.id, "Carol")

        _, h_alice = _make_user_for_member(db, club.id, alice, "alice@tip.de", role=UserRole.admin)
        _, h_bob = _make_user_for_member(db, club.id, bob, "bob@tip.de")

        se = ScheduledEvening(
            club_id=club.id,
            scheduled_at=datetime.now(UTC) + timedelta(days=5),
            venue="Goldener Kegel",
            created_by=1,
        )
        db.add(se)
        db.commit()
        db.refresh(se)

        # Alice tips Carol, Bob tips Alice while scheduled.
        r1 = client.put(
            f"/api/v1/schedule/{se.id}/king-prediction",
            json={"predicted_member_id": carol.id},
            headers=h_alice,
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["locked"] is False
        assert d1["total_tips"] == 1
        assert d1["predictions"] == []  # hidden before lock
        assert d1["my_prediction"]["predicted_member_id"] == carol.id

        # Bob checks schedule GET before tipping: sees tip count = 1, predictions still hidden.
        r_bob_pre = client.get(f"/api/v1/schedule/{se.id}/king-prediction", headers=h_bob)
        assert r_bob_pre.status_code == 200
        assert r_bob_pre.json()["total_tips"] == 1
        assert r_bob_pre.json()["predictions"] == []
        assert r_bob_pre.json()["my_prediction"] is None

        # Bob places and then deletes, then places again.
        r_bob_put = client.put(
            f"/api/v1/schedule/{se.id}/king-prediction",
            json={"predicted_member_id": bob.id},
            headers=h_bob,
        )
        assert r_bob_put.status_code == 200
        assert r_bob_put.json()["total_tips"] == 2

        r_bob_del = client.delete(f"/api/v1/schedule/{se.id}/king-prediction", headers=h_bob)
        assert r_bob_del.status_code == 200
        assert r_bob_del.json()["total_tips"] == 1
        assert r_bob_del.json()["my_prediction"] is None

        client.put(
            f"/api/v1/schedule/{se.id}/king-prediction",
            json={"predicted_member_id": alice.id},
            headers=h_bob,
        )

        # Schedule list exposes king_tip_count, my_king_prediction, king_prediction_locked.
        r_list = client.get("/api/v1/schedule/", headers=h_alice)
        assert r_list.status_code == 200
        item = next(x for x in r_list.json() if x["id"] == se.id)
        assert item["king_tip_count"] == 2
        assert item["king_prediction_locked"] is False
        assert item["my_king_prediction"]["predicted_member_id"] == carol.id

        # Start evening from scheduled evening -> carried over to evening_id.
        r_start_ev = client.post(
            f"/api/v1/schedule/{se.id}/start",
            json={"member_ids": [alice.id, bob.id, carol.id]},
            headers=h_alice,
        )
        assert r_start_ev.status_code == 200
        eid = r_start_ev.json()["id"]

        r_ev_ctx = client.get(f"/api/v1/evening/{eid}/king-prediction", headers=h_alice)
        assert r_ev_ctx.status_code == 200
        ev_ctx = r_ev_ctx.json()
        assert ev_ctx["locked"] is False
        assert ev_ctx["total_tips"] == 2
        assert ev_ctx["predictions"] == []  # still hidden!
        assert ev_ctx["my_prediction"]["predicted_member_id"] == carol.id

        # Can still change tip before opener starts.
        r_change = client.put(
            f"/api/v1/evening/{eid}/king-prediction",
            json={"predicted_member_id": alice.id},
            headers=h_alice,
        )
        assert r_change.status_code == 200
        assert r_change.json()["my_prediction"]["predicted_member_id"] == alice.id

        # Create & start opener game -> locks predictions on BOTH evening & schedule endpoints.
        r_game = client.post(
            f"/api/v1/evening/{eid}/games",
            json={"name": "König", "is_opener": True, "client_timestamp": 1700000000100},
            headers=h_alice,
        )
        assert r_game.status_code == 200
        gid = r_game.json()["id"]

        r_g_start = client.post(f"/api/v1/evening/{eid}/games/{gid}/start", json={}, headers=h_alice)
        assert r_g_start.status_code == 200

        # Both PUT and DELETE now fail with 409 on both /evening and /schedule!
        assert client.put(
            f"/api/v1/evening/{eid}/king-prediction",
            json={"predicted_member_id": carol.id},
            headers=h_alice,
        ).status_code == 409
        assert client.delete(
            f"/api/v1/evening/{eid}/king-prediction",
            headers=h_alice,
        ).status_code == 409
        assert client.put(
            f"/api/v1/schedule/{se.id}/king-prediction",
            json={"predicted_member_id": carol.id},
            headers=h_alice,
        ).status_code == 409
        assert client.delete(
            f"/api/v1/schedule/{se.id}/king-prediction",
            headers=h_alice,
        ).status_code == 409

        # Reveal after lock (before opener finishes): predictions are visible, is_correct is None.
        r_revealed = client.get(f"/api/v1/evening/{eid}/king-prediction", headers=h_alice)
        assert r_revealed.status_code == 200
        rev = r_revealed.json()
        assert rev["locked"] is True
        assert rev["actual_king_member_id"] is None
        assert len(rev["predictions"]) == 2
        assert all(p["is_correct"] is None for p in rev["predictions"])

        # Schedule context also reflects locked state once linked evening's opener starts.
        r_sched_locked = client.get(f"/api/v1/schedule/{se.id}/king-prediction", headers=h_bob)
        assert r_sched_locked.status_code == 200
        assert r_sched_locked.json()["locked"] is True

        # Finish opener with Alice as winner -> actual_king_member_id & is_correct resolved!
        ev_detail = client.get(f"/api/v1/evening/{eid}", headers=h_alice).json()
        alice_player = next(p for p in ev_detail["players"] if p["regular_member_id"] == alice.id)
        r_finish = client.post(
            f"/api/v1/evening/{eid}/games/{gid}/finish",
            json={
                "winner_ref": f"p:{alice_player['id']}",
                "winner_name": alice.name,
                "scores": {},
                "client_timestamp": 1700000009000,
            },
            headers=h_alice,
        )
        assert r_finish.status_code == 200

        r_scored = client.get(f"/api/v1/evening/{eid}/king-prediction", headers=h_alice)
        assert r_scored.status_code == 200
        scored = r_scored.json()
        assert scored["actual_king_member_id"] == alice.id
        assert scored["actual_king_name"] == "Alice"
        assert scored["my_prediction"]["is_correct"] is True
        assert len(scored["predictions"]) == 2
        assert all(p["is_correct"] is True for p in scored["predictions"])


class TestKingPredictionGuards:
    def test_guards_unlinked_deactivated_guest_and_cross_club(
        self,
        client: TestClient,
        db: Session,
        club: Club,
    ):
        alice = _make_member(db, club.id, "Alice")
        guest = _make_member(db, club.id, "Gast", is_guest=True)
        deactivated = _make_member(db, club.id, "Ex", is_active=False, deactivated_at=datetime.now(UTC))

        u_alice, h_alice = _make_user_for_member(db, club.id, alice, "alice@guard.de", role=UserRole.admin)

        # User without linked regular_member_id.
        unlinked = User(
            email="unlinked@guard.de",
            name="Unlinked",
            hashed_password=get_password_hash("pass"),
            role=UserRole.member,
            club_id=club.id,
            regular_member_id=None,
            is_active=True,
        )
        db.add(unlinked)
        # Other club + member + user.
        other_club = Club(name="Fremdclub", slug="fremdclub-tip")
        db.add(other_club)
        db.flush()
        other_member = RegularMember(club_id=other_club.id, name="Fremder", is_active=True)
        db.add(other_member)
        db.flush()
        other_user = User(
            email="other@guard.de",
            name="Fremder",
            hashed_password=get_password_hash("pass"),
            role=UserRole.member,
            club_id=other_club.id,
            regular_member_id=other_member.id,
            is_active=True,
        )
        db.add(other_user)
        db.commit()

        h_unlinked = {"Authorization": f"Bearer {create_access_token({'sub': str(unlinked.id)})}"}
        h_other = {"Authorization": f"Bearer {create_access_token({'sub': str(other_user.id)})}"}

        ev, _, _ = _create_evening_with_opener(
            db, club_id=club.id, created_by=u_alice.id, members=[alice], with_opener=False
        )

        # Unlinked user gets 400 on PUT/DELETE.
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": alice.id},
            headers=h_unlinked,
        ).status_code == 400
        assert client.delete(
            f"/api/v1/evening/{ev.id}/king-prediction",
            headers=h_unlinked,
        ).status_code == 400

        # Cannot tip a deactivated member, guest not playing tonight, or a member from another club (404).
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": deactivated.id},
            headers=h_alice,
        ).status_code == 404
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": guest.id},
            headers=h_alice,
        ).status_code == 404
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": other_member.id},
            headers=h_alice,
        ).status_code == 404

        # If a guest or deactivated former member is on tonight's evening roster, they CAN be tipped.
        db.add(EveningPlayer(evening_id=ev.id, regular_member_id=guest.id, name=guest.name))
        db.add(EveningPlayer(evening_id=ev.id, regular_member_id=deactivated.id, name=deactivated.name))
        db.commit()
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": guest.id},
            headers=h_alice,
        ).status_code == 200
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": deactivated.id},
            headers=h_alice,
        ).status_code == 200

        # Cross-club user cannot access our club's evening prediction (404).
        assert client.get(
            f"/api/v1/evening/{ev.id}/king-prediction",
            headers=h_other,
        ).status_code == 404
        assert client.put(
            f"/api/v1/evening/{ev.id}/king-prediction",
            json={"predicted_member_id": other_member.id},
            headers=h_other,
        ).status_code == 404

        # Unauthenticated calls return 401 across all 7 R4 endpoints.
        assert client.get(f"/api/v1/evening/{ev.id}/king-prediction").status_code == 401
        assert client.put(f"/api/v1/evening/{ev.id}/king-prediction", json={"predicted_member_id": alice.id}).status_code == 401
        assert client.delete(f"/api/v1/evening/{ev.id}/king-prediction").status_code == 401
        assert client.get("/api/v1/schedule/1/king-prediction").status_code == 401
        assert client.put("/api/v1/schedule/1/king-prediction", json={"predicted_member_id": alice.id}).status_code == 401
        assert client.delete("/api/v1/schedule/1/king-prediction").status_code == 401
        assert client.get("/api/v1/stats/king-predictions/2026").status_code == 401

        db.query(KingPrediction).filter(KingPrediction.evening_id == ev.id).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_([unlinked.id, other_user.id])).delete(synchronize_session=False)
        db.query(RegularMember).filter(RegularMember.id == other_member.id).delete(synchronize_session=False)
        db.query(Club).filter(Club.id == other_club.id).delete(synchronize_session=False)
        db.commit()

    def test_adopts_orphan_schedule_tip_and_handles_second_evening_from_same_schedule(
        self,
        client: TestClient,
        db: Session,
        club: Club,
    ):
        alice = _make_member(db, club.id, "Alice")
        bob = _make_member(db, club.id, "Bob")
        u_alice, h_alice = _make_user_for_member(db, club.id, alice, "alice@orphan.de", role=UserRole.admin)

        se = ScheduledEvening(
            club_id=club.id,
            scheduled_at=datetime.now(UTC) + timedelta(days=3),
            venue="Bahnhaus",
            created_by=u_alice.id,
        )
        db.add(se)
        db.flush()

        # First evening linked to se + an orphan pre-evening row (evening_id=None) arriving late.
        ev1 = Evening(
            club_id=club.id,
            created_by=u_alice.id,
            date=datetime.now(UTC),
            venue="Bahnhaus",
            scheduled_evening_id=se.id,
        )
        db.add(ev1)
        db.flush()
        db.add(KingPrediction(
            club_id=club.id,
            scheduled_evening_id=se.id,
            evening_id=None,
            predictor_member_id=alice.id,
            predicted_member_id=alice.id,
            created_by_user_id=u_alice.id,
        ))
        db.commit()

        # PUT on ev1 adopts the orphan row and updates it without UniqueConstraint failure.
        r1 = client.put(
            f"/api/v1/evening/{ev1.id}/king-prediction",
            json={"predicted_member_id": bob.id},
            headers=h_alice,
        )
        assert r1.status_code == 200
        assert r1.json()["total_tips"] == 1
        assert r1.json()["my_prediction"]["predicted_member_id"] == bob.id

        # Close ev1 and create a second evening from the same ScheduledEvening; tipping still succeeds!
        ev1.is_closed = True
        ev2 = Evening(
            club_id=club.id,
            created_by=u_alice.id,
            date=datetime.now(UTC) + timedelta(hours=1),
            venue="Bahnhaus 2",
            scheduled_evening_id=se.id,
        )
        db.add(ev2)
        db.commit()

        r2 = client.put(
            f"/api/v1/evening/{ev2.id}/king-prediction",
            json={"predicted_member_id": alice.id},
            headers=h_alice,
        )
        assert r2.status_code == 200
        assert r2.json()["total_tips"] == 1
        assert r2.json()["my_prediction"]["predicted_member_id"] == alice.id


class TestKingPredictionStatsAndAchievements:
    def test_achievements_wrapped_and_leaderboard(
        self,
        client: TestClient,
        db: Session,
        club: Club,
    ):
        alice = _make_member(db, club.id, "Alice")
        bob = _make_member(db, club.id, "Bob")
        carol = _make_member(db, club.id, "Carol")

        u_alice, h_alice = _make_user_for_member(db, club.id, alice, "alice@stats.de", role=UserRole.admin)
        u_bob, h_bob = _make_user_for_member(db, club.id, bob, "bob@stats.de")

        year = 2026
        # Create 3 evenings in 2026 where Alice wins the king crown every time,
        # Bob tips Alice correctly 3 times in a row (streak = 3, hits = 3, pts = 9),
        # Alice tips Bob 2 times (wrong) and Alice 1 time (hit = 1, pts = 3).
        for day_offset, alice_pick in [(10, bob.id), (20, bob.id), (30, alice.id)]:
            ev, players_by_mid, _ = _create_evening_with_opener(
                db,
                club_id=club.id,
                created_by=u_alice.id,
                members=[alice, bob, carol],
                date=datetime(year, 1, day_offset, 20, 0, tzinfo=UTC),
                with_opener=False,
            )
            players_by_mid[alice.id].is_king = True
            ev.is_closed = True
            db.add(KingPrediction(
                club_id=club.id,
                evening_id=ev.id,
                predictor_member_id=bob.id,
                predicted_member_id=alice.id,
                created_by_user_id=u_bob.id,
            ))
            db.add(KingPrediction(
                club_id=club.id,
                evening_id=ev.id,
                predictor_member_id=alice.id,
                predicted_member_id=alice_pick,
                created_by_user_id=u_alice.id,
            ))
        db.commit()

        # Bob's achievements: king_tipper (bronze since 3 hits, progress=3) + oracle_streak earned!
        r_ach = client.get("/api/v1/stats/me/achievements", headers=h_bob)
        assert r_ach.status_code == 200
        ach_by_key = {b["key"]: b for b in r_ach.json()["achievements"]}
        assert ach_by_key["king_tipper"]["progress"] == 3
        assert ach_by_key["king_tipper"]["earned"] is True
        assert ach_by_key["king_tipper"]["tier"] == "bronze"
        assert ach_by_key["oracle_streak"]["earned"] is True
        assert ach_by_key["oracle_streak"]["progress"] == 1

        # Alice's achievements: 1 hit -> king_tipper bronze, oracle_streak not earned.
        r_ach_a = client.get("/api/v1/stats/me/achievements", headers=h_alice)
        ach_a = {b["key"]: b for b in r_ach_a.json()["achievements"]}
        assert ach_a["king_tipper"]["progress"] == 1
        assert ach_a["king_tipper"]["tier"] == "bronze"
        assert ach_a["oracle_streak"]["earned"] is False

        # Bob's Wrapped: prediction_tips=3, prediction_hits=3, prediction_points=9.
        # Ensure Bob gets the oracle title by checking prediction_* fields (Alice was king 3x, so
        # Bob wasn't monarch/sinner/beerbaron/champion unless loyal triggers; loyalty is >=80% attendance!).
        # Wait: let's add 1 evening where neither Bob nor Alice attended so loyal (80%) does NOT steal oracle!
        ev_extra = Evening(
            club_id=club.id,
            created_by=u_alice.id,
            date=datetime(year, 2, 1, 20, 0, tzinfo=UTC),
            venue="Kegelbahn",
            is_closed=True,
        )
        db.add(ev_extra)
        db.flush()
        db.add(EveningPlayer(evening_id=ev_extra.id, regular_member_id=carol.id, name=carol.name))
        db.commit()

        r_wrap = client.get(f"/api/v1/stats/me/wrapped/{year}", headers=h_bob)
        assert r_wrap.status_code == 200
        wrap = r_wrap.json()
        assert wrap["prediction_tips"] == 3
        assert wrap["prediction_hits"] == 3
        assert wrap["prediction_points"] == 9
        assert wrap["title_key"] == "oracle"
        assert wrap["title_icon"] == "🔮"

        # Leaderboard: Bob ranked #1 with 9 pts, Alice #2 with 3 pts.
        r_lb = client.get(f"/api/v1/stats/king-predictions/{year}", headers=h_bob)
        assert r_lb.status_code == 200
        lb = r_lb.json()
        assert lb["year"] == year
        assert lb["points_per_hit"] == 3
        assert [row["name"] for row in lb["leaderboard"]] == ["Bob", "Alice"]
        assert lb["leaderboard"][0]["hits"] == 3
        assert lb["leaderboard"][0]["points"] == 9
        assert lb["leaderboard"][0]["longest_streak"] == 3
        assert lb["leaderboard"][1]["hits"] == 1
        assert lb["leaderboard"][1]["points"] == 3
        assert lb["leaderboard"][1]["longest_streak"] == 1

    def test_skipped_evening_breaks_consecutive_streak(
        self,
        client: TestClient,
        db: Session,
        club: Club,
    ):
        alice = _make_member(db, club.id, "Alice")
        bob = _make_member(db, club.id, "Bob")
        u_alice, _ = _make_user_for_member(db, club.id, alice, "alice@streak.de", role=UserRole.admin)
        u_bob, h_bob = _make_user_for_member(db, club.id, bob, "bob@streak.de")

        # 4 chronological evenings with a king, Bob hits #1, skips #2, hits #3 and #4 -> 3 hits, streak=2.
        for idx, should_tip in enumerate([True, False, True, True], start=1):
            ev, players_by_mid, _ = _create_evening_with_opener(
                db,
                club_id=club.id,
                created_by=u_alice.id,
                members=[alice, bob],
                date=datetime(2026, 3, idx * 5, 20, 0, tzinfo=UTC),
                with_opener=False,
            )
            players_by_mid[alice.id].is_king = True
            ev.is_closed = True
            if should_tip:
                db.add(KingPrediction(
                    club_id=club.id,
                    evening_id=ev.id,
                    predictor_member_id=bob.id,
                    predicted_member_id=alice.id,
                    created_by_user_id=u_bob.id,
                ))
        db.commit()

        ach = {b["key"]: b for b in client.get("/api/v1/stats/me/achievements", headers=h_bob).json()["achievements"]}
        assert ach["king_tipper"]["progress"] == 3
        assert ach["oracle_streak"]["earned"] is False


class TestSwitchedOff:
    def test_nothing_shows_and_nobody_can_tip(self, client: TestClient, db: Session, club: Club):
        alice = _make_member(db, club.id, "Alice")
        user, headers = _make_user_for_member(db, club.id, alice, "alice@off.de")
        year = 2026
        for day in (1, 2, 3):
            ev, players, _ = _create_evening_with_opener(
                db, club_id=club.id, created_by=user.id, members=[alice], date=datetime(year, 3, day, tzinfo=UTC),
                with_opener=False)
            players[alice.id].is_king = True
            db.add(KingPrediction(club_id=club.id, evening_id=ev.id,
                                  predictor_member_id=alice.id, predicted_member_id=alice.id))
        se = ScheduledEvening(club_id=club.id, scheduled_at=datetime(year, 12, 1, 20, tzinfo=UTC), created_by=user.id)
        db.add(se)
        db.commit()
        db.add(KingPrediction(club_id=club.id, scheduled_evening_id=se.id,
                              predictor_member_id=alice.id, predicted_member_id=alice.id))
        db.commit()

        def seen() -> tuple:
            wrapped = client.get(f"/api/v1/stats/me/wrapped/{year}", headers=headers).json()
            badges = client.get("/api/v1/stats/me/achievements", headers=headers).json()["achievements"]
            row = next(s for s in client.get("/api/v1/schedule/", headers=headers).json() if s["id"] == se.id)
            return (wrapped["prediction_hits"], {b["key"] for b in badges} & {"king_tipper", "oracle_streak"},
                    row["king_tip_count"], row["my_king_prediction"] is not None, row["king_prediction_locked"])

        assert seen() == (3, {"king_tipper", "oracle_streak"}, 1, True, False)
        _switch_off(db, club)
        assert seen() == (0, set(), 0, False, True)

        for url in (f"/api/v1/evening/{ev.id}/king-prediction", f"/api/v1/schedule/{se.id}/king-prediction"):
            assert client.get(url, headers=headers).status_code == 404
            assert client.put(url, headers=headers, json={"predicted_member_id": alice.id}).status_code == 404
            assert client.delete(url, headers=headers).status_code == 404
        assert client.get(f"/api/v1/stats/king-predictions/{year}", headers=headers).status_code == 404
        # The tips are kept for when the club switches the game back on
        assert db.query(KingPrediction).filter(KingPrediction.club_id == club.id).count() == 4
