"""Tests for api/v1/wrapped_prep.py: figures, manuscript and the conversation with Claude."""
import json
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

import core.ai as core_ai
from api.v1 import ai as ai_api
from api.v1 import wrapped_prep
from api.v1.wrapped_slides import tv_channel
from core.config import settings
from core.events import event_bus
from core.security import create_access_token, get_password_hash
from models.club import Club, ClubPin, ClubPinHolder, ClubSettings
from models.committee import ClubAnnouncement, ClubPoll, ClubTrip, PollOption, TripRsvp
from models.evening import Evening, EveningHighlight, EveningPlayer, KingPrediction, RegularMember
from models.game import Game
from models.payment import ClubExpense, MemberPayment
from models.penalty import PenaltyLog, PenaltyType
from models.season import WrappedDraft
from models.user import User, UserRole
from services import announcements

URL = "/api/v1/wrapped-prep/2026"
SECTION = {"heading": "Strafen", "position": 1}
TV_VIEW = {"slide": 1, "kind": "ranking", "title": "Teuerste Kegler", "rows": [{"name": None}, {"name": "Tina", "value": "2 €"}]}


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    ai_api._limiter.reset()
    yield
    db.rollback()
    for model in (WrappedDraft, ClubAnnouncement, KingPrediction, TripRsvp, ClubTrip, PollOption, ClubPoll, ClubExpense, MemberPayment,
                  PenaltyLog, Game, EveningHighlight, EveningPlayer, Evening, RegularMember):
        db.query(model).delete(synchronize_session=False)
    db.query(User).filter(User.email.like("%@prep.de")).delete(synchronize_session=False)
    db.commit()


@pytest.fixture(autouse=True)
def december(monkeypatch):
    _today(monkeypatch, 2026, 12, 1)


def _today(monkeypatch, *day: int) -> None:
    monkeypatch.setattr(wrapped_prep, "wall_now", lambda: datetime(*day, 12, tzinfo=timezone.utc))


def _headers(db: Session, club: Club, role: UserRole) -> dict:
    u = User(email=f"{role.value}@prep.de", name=role.value, hashed_password=get_password_hash("x"),
             roles=[role.value], club_id=club.id, is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


@pytest.fixture()
def treasurer(db: Session, club: Club) -> dict:
    return _headers(db, club, UserRole.treasurer)


@pytest.fixture()
def year_2026(db: Session, club: Club) -> None:
    karl = RegularMember(club_id=club.id, name="Karl Mustermann", nickname="Pudelkönig")
    tina = RegularMember(club_id=club.id, name="Tina Beispiel")
    db.add_all([karl, tina])
    db.flush()
    e = Evening(club_id=club.id, date=datetime(2026, 3, 10, 20, tzinfo=timezone.utc), venue="Eichhorn", is_closed=True)
    db.add(e)
    db.flush()
    p1 = EveningPlayer(evening_id=e.id, regular_member_id=karl.id, name=karl.name, is_king=True)
    p2 = EveningPlayer(evening_id=e.id, regular_member_id=tina.id, name=tina.name)
    guest = EveningPlayer(evening_id=e.id, name="Gustav Gans")
    db.add_all([p1, p2, guest])
    db.flush()
    db.add_all([
        PenaltyLog(evening_id=e.id, player_id=p1.id, player_name=karl.name, penalty_type_name="Pudel",
                   amount=0.5, client_timestamp=1),
        PenaltyLog(evening_id=e.id, player_id=p2.id, player_name=tina.name, penalty_type_name="Handy",
                   amount=2.0, client_timestamp=2),
        Game(evening_id=e.id, name="Präsident", is_president_game=True, winner_ref=f"p:{p2.id}",
             status="finished", client_timestamp=3),
        EveningHighlight(evening_id=e.id, text="Alle Neune"),
    ])
    db.commit()


class FakeClaude:
    def __init__(self, **payload):
        self.payload = {"reply": "Fertig.", "passage": None, "replaces": False, "suggestions": ["a", "b", "c", "d", "e"], **payload}
        self.calls: list[dict] = []

    def __call__(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(stop_reason="end_turn",
                               content=[SimpleNamespace(type="text", text=json.dumps(self.payload))])


@pytest.fixture()
def claude(monkeypatch) -> FakeClaude:
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key")
    fake = FakeClaude()
    monkeypatch.setattr(core_ai, "_create_message", fake)
    return fake


@pytest.fixture()
def draft(client: TestClient, treasurer: dict) -> str:
    """URL of a fresh draft."""
    r = client.post(f"{URL}/drafts", headers=treasurer, json={"title": "Entwurf 1", "text": "Meins"})
    return f"/api/v1/wrapped-prep/drafts/{r.json()['id']}"


class TestAccess:
    def test_requires_auth(self, client: TestClient):
        assert client.get(URL).status_code in (401, 403)

    def test_members_get_no_spoilers(self, client: TestClient, db: Session, club: Club, year_2026, draft, claude):
        for role in (UserRole.member, UserRole.admin):
            headers = _headers(db, club, role)
            assert client.get(URL, headers=headers).status_code == 403
            assert client.post(f"{URL}/drafts", headers=headers, json={"title": "x"}).status_code == 403
            assert client.patch(draft, headers=headers, json={"text": "x"}).status_code == 403
            assert client.delete(draft, headers=headers).status_code == 403
            assert client.post(f"{draft}/ask", headers=headers, json={"message": "x"}).status_code == 403
            assert client.post(f"{draft}/suggestions", headers=headers, json={}).status_code == 403
            assert client.post(f"{draft}/slides/suggest", headers=headers, json={"sections": [SECTION]}).status_code == 403
            assert client.put(f"{draft}/tv", headers=headers, json=TV_VIEW).status_code == 403
            assert client.delete(f"{draft}/tv", headers=headers).status_code == 403
        assert claude.calls == []

    def test_operator_may(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        assert client.get(URL, headers=_headers(db, club, UserRole.superadmin)).status_code == 200

    def test_opens_in_december(self, client: TestClient, treasurer, year_2026, monkeypatch):
        _today(monkeypatch, 2026, 11, 30)
        assert client.get(URL, headers=treasurer).status_code == 403
        assert client.post(f"{URL}/drafts", headers=treasurer, json={"title": "x"}).status_code == 403
        _today(monkeypatch, 2027, 1, 5)
        assert client.get(URL, headers=treasurer).status_code == 200

    def test_drafts_of_other_clubs_stay_hidden(self, client: TestClient, db: Session, club: Club, treasurer, claude):
        other = Club(name="Andere", slug="andere-prep")
        db.add(other)
        db.flush()
        foreign = WrappedDraft(club_id=other.id, year=2026, title="Geheim", text="x", messages=[])
        db.add(foreign)
        db.commit()
        url = f"/api/v1/wrapped-prep/drafts/{foreign.id}"
        assert client.patch(url, headers=treasurer, json={"text": "y"}).status_code == 404
        assert client.delete(url, headers=treasurer).status_code == 404
        assert client.post(f"{url}/ask", headers=treasurer, json={"message": "x"}).status_code == 404
        db.delete(foreign)
        db.delete(other)
        db.commit()


class TestFigures:
    def test_details(self, client: TestClient, treasurer, year_2026):
        data = client.get(URL, headers=treasurer).json()
        facts = data["facts"]
        assert data["drafts"] == []
        assert (facts["club"]["evening_count"], facts["club"]["president"]) == (1, "Tina")
        assert facts["previous_year"] is None
        assert [(m["name"], m["penalty_total"], m["king_count"], m["game_wins"]) for m in facts["members"]] == [
            ("Tina", 2.0, 0, 1), ("Pudelkönig", 0.5, 1, 0)]
        evening = facts["evenings"][0]
        assert (evening["date"], evening["venue"], evening["king"], evening["penalty_total"], evening["highlights"]) == (
            "2026-03-10", "Eichhorn", "Pudelkönig", 2.5, ["Alle Neune"])
        assert [(p["name"], p["guest"], p["penalties"], p["wins"]) for p in evening["players"]] == [
            ("Tina", False, 2.0, 1), ("Pudelkönig", False, 0.5, 0), ("Gustav", True, 0.0, 0)]
        assert [(g["name"], g["winners"]) for g in evening["games"]] == [("Präsident", ["Tina"])]
        assert facts["guests"] == [
            {"name": "Gustav", "evenings": ["2026-03-10"], "penalty_total": 0.0, "pays_total": 0.0}]

    def test_absences_are_told_apart(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        eileen = RegularMember(club_id=club.id, name="Eileen Neu", joined_at=datetime(2026, 2, 1))
        db.add(eileen)
        db.flush()
        april = Evening(club_id=club.id, date=datetime(2026, 4, 14, 20, tzinfo=timezone.utc), is_closed=True)
        march = db.query(Evening).one()
        db.add(april)
        db.flush()
        db.add_all([
            EveningPlayer(evening_id=april.id, regular_member_id=eileen.id, name=eileen.name),
            PenaltyLog(evening_id=march.id, regular_member_id=eileen.id, player_name="Eileen",
                       penalty_type_name="Abwesenheit", amount=1.25, client_timestamp=4),
        ])
        db.commit()
        facts = client.get(URL, headers=treasurer).json()["facts"]
        row = next(m for m in facts["members"] if m["name"] == "Eileen")
        assert (row["memberships"], row["absence_total"], row["absence_count"],
                row["penalties_by_type"]) == ([{"from": "2026-02-01", "to": None}], 1.25, 1, [])
        assert next(m for m in facts["members"] if m["name"] == "Tina")["memberships"] == [
            {"from": None, "to": None}]
        assert (facts["club"]["absence_total"], facts["club"]["penalty_total"]) == (1.25, 3.75)
        assert facts["club"]["penalties_by_type"] == [
            {"name": "Handy", "count": 1, "amount": 2.0, "correction": False},
            {"name": "Pudel", "count": 1, "amount": 0.5, "correction": False}]
        assert facts["evenings"][0]["absences"] == [{"name": "Eileen", "amount": 1.25, "cancelled": False}]
        assert facts["evenings"][0]["penalty_total"] == 2.5

    def test_whoever_left_was_a_member_until_then(self, client: TestClient, db: Session, club: Club, treasurer,
                                                  year_2026):
        tina = db.query(RegularMember).filter_by(name="Tina Beispiel").one()
        tina.is_guest, tina.deactivated_at = True, datetime(2026, 4, 1)
        later = Evening(club_id=club.id, date=datetime(2026, 5, 12, 20, tzinfo=timezone.utc), is_closed=True)
        db.add(later)
        db.flush()
        db.add(EveningPlayer(evening_id=later.id, regular_member_id=tina.id, name=tina.name))
        db.commit()
        facts = client.get(URL, headers=treasurer).json()["facts"]
        row = next(m for m in facts["members"] if m["name"] == "Tina")
        assert (row["status"], row["memberships"], row["penalty_rank"]) == (
            "former", [{"from": None, "to": "2026-04-01"}], 1)
        assert {g["name"]: g["evenings"] for g in facts["guests"]} == {
            "Gustav": ["2026-03-10"], "Tina": ["2026-05-12"]}
        assert facts["club"]["guest_count"] == 2

    def test_guest_cap(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        """Guests pay up to the cap, but the absence fee is the average of everything booked."""
        limits = ClubSettings(club_id=club.id, extra={"guest_penalty_cap": 5})
        gustav = db.query(EveningPlayer).filter_by(name="Gustav Gans").one()
        db.add_all([
            limits,
            PenaltyLog(evening_id=gustav.evening_id, player_id=gustav.id, player_name="Gustav",
                       penalty_type_name="Pudel", amount=20, client_timestamp=6),
            PenaltyLog(evening_id=gustav.evening_id, regular_member_id=1, player_name="Fehlt",
                       penalty_type_name="Abwesenheit", amount=7.5, client_timestamp=7),
        ])
        db.commit()
        facts = client.get(URL, headers=treasurer).json()["facts"]
        assert (facts["guests"][0]["penalty_total"], facts["guests"][0]["pays_total"]) == (20, 5)
        assert [p.get("pays") for p in facts["evenings"][0]["players"]] == [5, None, None]
        assert [facts["club"][k] for k in ("guest_cap", "guests_waived", "absence_extra")] == [5, 15, 5]
        db.delete(limits)
        db.commit()

    def test_corrections_count_but_set_no_records(self, client: TestClient, db: Session, treasurer, year_2026):
        tina = db.query(EveningPlayer).filter_by(name="Tina Beispiel").one()
        db.add(PenaltyLog(evening_id=tina.evening_id, player_id=tina.id, player_name=tina.name,
                          penalty_type_name="Nachtrag", amount=40, client_timestamp=5))
        db.commit()
        facts = client.get(URL, headers=treasurer).json()["facts"]
        row = facts["members"][0]
        assert (row["name"], row["penalty_total"], row["biggest_penalty"]["name"], row["top_penalty_type"]["name"]) == (
            "Tina", 42, "Handy", "Handy")
        assert facts["club"]["penalty_total"] == 42.5
        assert facts["club"]["top_penalty_type"]["name"] != "Nachtrag"
        evening = facts["evenings"][0]
        assert (evening["penalty_total"], evening["correction_total"], evening["players"][0]["penalties"]) == (2.5, 40, 2)

        records = client.get("/api/v1/stats/records", headers=treasurer).json()
        values = {r["key"]: r["value"] for r in records["records"]}
        assert (values["biggest_single_penalty"], values["most_expensive_evening"], values["worst_evening_member"]) == (
            2, 2.5, 2)
        assert records["seasons"][0]["penalty_total"] == 42.5

    def test_marked_types_are_corrections(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        """The mark on the type decides, for entries made before as well."""
        kind = PenaltyType(club_id=club.id, name="Handy", is_correction=True)
        db.add(kind)
        db.commit()
        tina = client.get(URL, headers=treasurer).json()["facts"]["members"][0]
        assert (tina["penalty_total"], tina["biggest_penalty"], tina["penalties_by_type"][0]["correction"]) == (
            2, None, True)
        db.delete(kind)
        db.commit()

    def test_treasury_trips_and_polls(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        tina = db.query(RegularMember).filter_by(name="Tina Beispiel").one()
        trip = ClubTrip(club_id=club.id, date=datetime(2026, 6, 5), destination="Pilsen")
        poll = ClubPoll(club_id=club.id, title="Wohin?", created_at=datetime(2026, 2, 1))
        db.add_all([trip, poll])
        db.flush()
        db.add_all([
            TripRsvp(trip_id=trip.id, regular_member_id=tina.id, status="attending"),
            PollOption(poll_id=poll.id, text="Pilsen"),
            MemberPayment(club_id=club.id, regular_member_id=tina.id, amount=50, date=date(2025, 12, 1)),
            MemberPayment(club_id=club.id, regular_member_id=tina.id, amount=30, date=date(2026, 5, 1)),
            ClubExpense(club_id=club.id, amount=20, description="Bahn Mai", category="lane", date=date(2026, 5, 2)),
        ])
        db.commit()
        facts = client.get(URL, headers=treasurer).json()["facts"]
        treasury = facts["treasury"]
        assert (treasury["opening_cash"], treasury["deposits"], treasury["closing_cash"]) == (50, 30, 60)
        assert treasury["expenses_by_category"] == [{"category": "lane", "amount": 20}]
        assert treasury["biggest_expenses"] == [{"date": "2026-05-02", "description": "Bahn Mai", "amount": 20}]
        assert treasury["open_now"] == 0.5  # Karl's penalty
        assert [(tr["destination"], tr["participants"]) for tr in facts["trips"]] == [("Pilsen", ["Tina"])]
        assert facts["polls"] == [{"question": "Wohin?", "closed": False, "results": {"Pilsen": 0}}]

    def test_pins(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        karl = db.query(RegularMember).filter_by(name="Karl Mustermann").one()
        pins = [ClubPin(club_id=club.id, name="Pechvogel", icon="🐦", description="Für die meisten Pudel", past_holders=[
                    ClubPinHolder(name="Heinz Alt", end=date(2024, 1, 5))]),
                ClubPin(club_id=club.id, name="Präsident", icon="🎩", is_president_pin=True, holder_regular_member_id=karl.id,
                        holder_name=karl.name, assigned_at=datetime(2026, 1, 9, 20, tzinfo=timezone.utc))]
        db.add_all(pins)
        db.commit()
        try:
            assert client.get(URL, headers=treasurer).json()["facts"]["pins"] == [
                {"name": "Präsident", "icon": "🎩", "description": None, "president": True, "holder": "Pudelkönig",
                 "since": "2026-01-09", "past_holders": []},
                {"name": "Pechvogel", "icon": "🐦", "description": "Für die meisten Pudel", "president": False,
                 "holder": None, "since": None, "past_holders": [{"name": "Heinz", "from": None, "to": "2024-01-05"}]}]
        finally:
            for pin in pins:
                db.delete(pin)
            db.commit()

    def test_king_tips(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        karl, tina = (db.query(RegularMember).filter_by(name=n).one() for n in ("Karl Mustermann", "Tina Beispiel"))
        db.add(KingPrediction(club_id=club.id, evening_id=db.query(Evening).one().id,
                              predictor_member_id=tina.id, predicted_member_id=karl.id))
        db.commit()
        # The club does not play it: nothing shows, not even to Claude
        facts = client.get(URL, headers=treasurer).json()["facts"]
        assert facts["club"]["prediction_tips"] is None
        assert facts["evenings"][0]["tips"] == []

        settings = ClubSettings(club_id=club.id, extra={"king_tips_enabled": True})
        db.add(settings)
        db.commit()
        facts = client.get(URL, headers=treasurer).json()["facts"]
        db.delete(settings)
        db.commit()
        assert facts["club"]["prediction_tips"] == 1
        assert facts["evenings"][0]["tips"] == [{"name": "Tina", "tip": "Pudelkönig", "hit": True}]

    def test_404_without_evenings(self, client: TestClient, treasurer):
        assert client.get(URL, headers=treasurer).status_code == 404


class TestDrafts:
    def test_keeps_several(self, client: TestClient, treasurer, year_2026, draft):
        client.post(f"{URL}/drafts", headers=treasurer, json={"title": "Kurzfassung"})
        assert client.patch(draft, headers=treasurer, json={"text": "Neu"}).status_code == 200
        assert client.patch(draft, headers=treasurer, json={"title": "Lang"}).status_code == 200
        drafts = client.get(URL, headers=treasurer).json()["drafts"]
        assert {(d["title"], d["text"]) for d in drafts} == {("Lang", "Neu"), ("Kurzfassung", "")}
        assert client.delete(draft, headers=treasurer).status_code == 204
        assert [d["title"] for d in client.get(URL, headers=treasurer).json()["drafts"]] == ["Kurzfassung"]

    def test_names_the_author(self, client: TestClient, db: Session, club: Club, treasurer, year_2026, draft):
        drafts = client.get(URL, headers=_headers(db, club, UserRole.superadmin)).json()["drafts"]
        assert drafts[0]["created_by_name"] == "treasurer"
        client.patch(draft, headers=treasurer, json={"text": "Neu"})
        assert client.get(URL, headers=treasurer).json()["drafts"][0]["created_by_name"] == "treasurer"

    def test_whoever_continues_an_old_draft_becomes_its_author(self, client: TestClient, db: Session, treasurer,
                                                               year_2026, draft):
        db.query(WrappedDraft).update({"created_by": None})
        db.commit()
        assert client.get(URL, headers=treasurer).json()["drafts"][0]["created_by_name"] is None
        assert client.patch(draft, headers=treasurer, json={"text": "Neu"}).json()["created_by_name"] == "treasurer"

    def test_text_can_be_emptied(self, client: TestClient, treasurer, draft):
        assert client.patch(draft, headers=treasurer, json={"text": ""}).json()["text"] == ""

    def test_validates(self, client: TestClient, treasurer, draft):
        assert client.patch(draft, headers=treasurer, json={"text": "x" * 20001}).status_code == 422
        assert client.patch(draft, headers=treasurer, json={"title": " "}).status_code == 422


class TestAsk:
    def test_offers_a_passage_and_leaves_the_manuscript_alone(self, client: TestClient, treasurer, year_2026,
                                                              draft, claude):
        claude.payload.update(passage="# Unser Jahr", replaces=True)
        r = client.post(f"{draft}/ask", headers=treasurer, json={"message": "Mach es kürzer"})
        assert r.json()["messages"] == [
            {"role": "user", "text": "Mach es kürzer"},
            {"role": "assistant", "text": "Fertig.", "passage": "# Unser Jahr", "replaces": True,
             "suggestions": ["a", "b", "c", "d"]},
        ]
        saved = client.get(URL, headers=treasurer).json()["drafts"][0]
        assert saved["text"] == "Meins"
        assert saved["messages"] == r.json()["messages"]

    def test_claude_sees_figures_manuscript_and_conversation(self, client: TestClient, treasurer, year_2026,
                                                             draft, claude):
        client.post(f"{draft}/ask", headers=treasurer, json={"message": "Erste Frage"})
        r = client.post(f"{draft}/ask", headers=treasurer, json={"message": "Zweite Frage"})
        assert len(r.json()["messages"]) == 4
        assert r.json()["messages"][3]["replaces"] is False
        sent = claude.calls[1]["messages"][0]["content"]
        assert all(s in sent for s in ("Erste Frage", "Zweite Frage", "Meins", "Alle Neune"))
        # Kegelname or first name only
        assert "Mustermann" not in sent and "Beispiel" not in sent and "Gans" not in sent

    def test_whole_manuscripts_are_not_sent_again(self, client: TestClient, treasurer, year_2026, draft, claude):
        claude.payload |= {"passage": "Ganzes Manuskript", "replaces": True}
        for _ in range(2):
            client.post(f"{draft}/ask", headers=treasurer, json={"message": "Kürzen"})
        sent = json.dumps(claude.calls[1]["messages"], ensure_ascii=False)
        assert "Fertig." in sent and "Ganzes Manuskript" not in sent

    def test_more_suggestions(self, client: TestClient, treasurer, year_2026, draft, claude):
        r = client.post(f"{draft}/suggestions", headers=treasurer, json={"shown": ["Schon gesehen"]})
        assert r.json() == {"suggestions": ["a", "b", "c", "d"]}
        assert "Schon gesehen" in claude.calls[0]["messages"][0]["content"]
        assert client.get(URL, headers=treasurer).json()["drafts"][0]["messages"] == []

    def test_needs_a_message(self, client: TestClient, treasurer, year_2026, draft, claude):
        assert client.post(f"{draft}/ask", headers=treasurer, json={"message": "  "}).status_code == 422

    def test_without_key(self, client: TestClient, treasurer, year_2026, draft, monkeypatch):
        monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
        assert client.post(f"{draft}/ask", headers=treasurer, json={"message": "Hallo"}).status_code == 503

    def test_404_without_evenings(self, client: TestClient, treasurer, draft, claude):
        assert client.post(f"{draft}/ask", headers=treasurer, json={"message": "Hallo"}).status_code == 404


class TestMerge:
    def test_works_the_text_in_without_saving(self, client: TestClient, treasurer, year_2026, draft, claude):
        claude.payload = {"manuscript": "Meins, jetzt mit Pudel\n"}
        r = client.post(f"{draft}/merge", headers=treasurer, json={"text": "Es gab Pudel"})
        assert r.json() == {"text": "Meins, jetzt mit Pudel"}
        sent = claude.calls[0]["messages"][0]["content"]
        assert "Meins" in sent and "Es gab Pudel" in sent
        assert client.get(URL, headers=treasurer).json()["drafts"][0]["text"] == "Meins"

    def test_an_empty_manuscript_needs_no_ai(self, client: TestClient, treasurer, draft, claude):
        client.patch(draft, headers=treasurer, json={"text": ""})
        r = client.post(f"{draft}/merge", headers=treasurer, json={"text": "Es gab Pudel"})
        assert (r.json(), claude.calls) == ({"text": "Es gab Pudel"}, [])

    def test_never_returns_a_broken_manuscript(self, client: TestClient, treasurer, draft, claude):
        for manuscript, status in ((" ", 503), ("x" * 20001, 422)):
            claude.payload = {"manuscript": manuscript}
            assert client.post(f"{draft}/merge", headers=treasurer, json={"text": "Neu"}).status_code == status

    def test_access(self, client: TestClient, db: Session, club: Club, draft, claude):
        assert client.post(f"{draft}/merge", json={"text": "x"}).status_code in (401, 403)
        admin = _headers(db, club, UserRole.admin)
        assert client.post(f"{draft}/merge", headers=admin, json={"text": "x"}).status_code == 403

    def test_remembers_what_was_taken(self, client: TestClient, treasurer, year_2026, draft, claude):
        claude.payload.update(passage="# Unser Jahr")
        client.post(f"{draft}/ask", headers=treasurer, json={"message": "Los"})
        for taken in (True, False):
            r = client.patch(draft, headers=treasurer, json={"taken": {"text": "# Unser Jahr", "taken": taken}})
            assert r.json()["messages"][1]["taken"] is taken
            assert "taken" not in r.json()["messages"][0]


LATER = "2099-01-05T20:00:00+01:00"
NEWS = "/api/v1/committee/announcements"


@pytest.fixture()
def pushes(monkeypatch) -> list:
    sent: list = []
    monkeypatch.setattr(announcements, "push_to_club", lambda db, club_id, title, *rest: sent.append(title))
    return sent


class TestPost:
    def test_waits_and_follows_the_manuscript(self, client: TestClient, db: Session, treasurer, draft, pushes):
        r = client.put(f"{draft}/post", headers=treasurer, json={"title": "Kegeljahr", "publish_at": LATER})
        post = r.json()["post"]
        assert (post["title"], post["published"], post["at"]) == ("Kegeljahr", False, "2099-01-05T19:00:00+00:00")
        client.patch(draft, headers=treasurer, json={"text": "Letzter Schliff"})
        assert announcements.publish_due(db) == 0
        assert (client.get(NEWS, headers=treasurer).json(), pushes) == ([], [])

        db.query(ClubAnnouncement).update({"publish_at": datetime(2020, 1, 5, 19, tzinfo=timezone.utc)})
        db.commit()
        assert (announcements.publish_due(db), announcements.publish_due(db)) == (1, 0)
        assert pushes == ["📣 Kegeljahr"]
        # Out is out
        client.patch(draft, headers=treasurer, json={"text": "Zu spät"})
        news = client.get(NEWS, headers=treasurer).json()
        assert (news[0]["text"], news[0]["created_at"][:10]) == ("Letzter Schliff", "2020-01-05")
        assert client.put(f"{draft}/post", headers=treasurer, json={"title": "x"}).status_code == 409

    def test_at_once(self, client: TestClient, treasurer, draft, pushes):
        r = client.put(f"{draft}/post", headers=treasurer, json={"title": "Kegeljahr"})
        assert r.json()["post"]["published"] is True
        assert [a["title"] for a in client.get(NEWS, headers=treasurer).json()] == ["Kegeljahr"]
        assert pushes == ["📣 Kegeljahr"]

    def test_only_one_draft_is_final(self, client: TestClient, treasurer, year_2026, draft, pushes):
        other = client.post(f"{URL}/drafts", headers=treasurer, json={"title": "Zwei", "text": "Anders"}).json()["id"]
        for url in (draft, f"/api/v1/wrapped-prep/drafts/{other}"):
            client.put(f"{url}/post", headers=treasurer, json={"title": "Kegeljahr", "publish_at": LATER})
        drafts = client.get(URL, headers=treasurer).json()["drafts"]
        assert [d["id"] for d in drafts if d["post"]] == [other]
        assert [a["text"] for a in client.get(f"{NEWS}/scheduled", headers=treasurer).json()] == ["Anders"]

    def test_can_be_withdrawn(self, client: TestClient, treasurer, draft, pushes):
        for undo in (f"{draft}/post", draft):
            client.put(f"{draft}/post", headers=treasurer, json={"title": "Kegeljahr", "publish_at": LATER})
            assert client.delete(undo, headers=treasurer).status_code in (200, 204)
            assert client.get(f"{NEWS}/scheduled", headers=treasurer).json() == []

    def test_changes_in_the_news_reach_the_draft(self, client: TestClient, treasurer, year_2026, draft, pushes):
        post = client.put(f"{draft}/post", headers=treasurer, json={"title": "x", "publish_at": LATER}).json()["post"]
        client.patch(f"{NEWS}/{post['id']}", headers=treasurer, json={"text": "Von dort"})
        assert client.get(URL, headers=treasurer).json()["drafts"][0]["text"] == "Von dort"

    def test_errors(self, client: TestClient, db: Session, club: Club, treasurer, draft):
        admin = _headers(db, club, UserRole.admin)
        assert client.put(f"{draft}/post", json={"title": "x"}).status_code in (401, 403)
        assert client.put(f"{draft}/post", headers=admin, json={"title": "x"}).status_code == 403
        assert client.delete(f"{draft}/post", headers=admin).status_code == 403
        assert client.put(f"{draft}/post", headers=treasurer, json={
            "title": "x", "publish_at": "2099-01-05T20:00"}).status_code == 422
        client.patch(draft, headers=treasurer, json={"text": ""})
        assert client.put(f"{draft}/post", headers=treasurer, json={"title": "x"}).status_code == 400


def _slide(**kw) -> dict:
    return {**SECTION, "kind": "number", "title": "Pudel", "value": "90", **kw}


class TestSlides:
    def test_saves_and_copies(self, client: TestClient, treasurer, year_2026, draft):
        saved = client.patch(draft, headers=treasurer, json={"slides": [_slide()]}).json()["slides"]
        assert saved == [{**_slide(), "caption": "", "rows": [], "media_url": None, "suggested": False,
                          "basis": "", "replaces": None, "detached": False}]
        assert client.patch(draft, headers=treasurer, json={"text": "Neu"}).json()["slides"] == saved
        copy = client.post(f"{URL}/drafts", headers=treasurer, json={"title": "Kopie", "slides": saved}).json()
        assert copy["slides"] == saved

    @pytest.mark.parametrize("wrong, status", [
        ({"kind": "video"}, 422), ({"rows": [{"name": "x"}] * 9}, 422),
        ({"replaces": {**SECTION, "kind": "photo", "title": "x", "media_url": "https://example.com/x.jpg"}}, 400),
        ({"media_url": "https://example.com/x.jpg"}, 400), ({"media_url": "/uploads/media/media_999999_ab.jpg"}, 400),
    ])
    def test_validates(self, client: TestClient, treasurer, draft, wrong, status):
        assert client.patch(draft, headers=treasurer, json={"slides": [_slide(**wrong)]}).status_code == status

    def test_photos_to_choose_from(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        url = f"/uploads/media/media_{club.id}_ab.jpg"
        e = db.query(Evening).first()
        db.add_all([EveningHighlight(evening_id=e.id, text="Pokal", media_url=url),
                    EveningHighlight(evening_id=e.id, media_url="https://example.com/x.jpg")])
        db.commit()
        assert client.get(URL, headers=treasurer).json()["photos"] == [
            {"url": url, "caption": "Pokal", "date": "2026-03-10"}]

    def test_claude_suggests_without_saving(self, client: TestClient, treasurer, year_2026, draft, claude):
        def raw(section, kind, **kw):
            return {"section": section, "kind": kind, "title": "T", "value": "", "caption": "", "rows": [], "photo": None, **kw}
        claude.payload = {"reply": "", "slides": [
            raw(1, "question", value="Tina", rows=[{"name": "Wann?", "value": "Mai"}, {"name": "Wo?", "value": ""}]),
            raw(1, "number", value="7"),  # one per section
            raw(0, "ranking", rows=[{"name": "Tina", "value": "2 €"}]),
            raw(2, "photo", photo=4), raw(3, "number"), raw(9, "number", value="1"),  # no such photo, no figure, no such section
        ]}
        sections = [{"heading": h, "position": i} for i, h in enumerate(["", "Strafen", "Fahrt", "Ende"])]
        r = client.post(f"{draft}/slides/suggest", headers=treasurer, json={"sections": sections})
        assert [(s["heading"], s["kind"], s["suggested"]) for s in r.json()["slides"]] == [
            ("", "ranking", True), ("Strafen", "question", True)]
        assert r.json()["slides"][1]["rows"] == [{"name": "Wann?", "value": "Mai"}]  # the other has no answer
        assert "Strafen" in json.dumps(claude.calls[0]["messages"], ensure_ascii=False)
        drafts = client.get(URL, headers=treasurer).json()["drafts"]
        assert drafts[0]["slides"] == []

    def test_claude_changes_slides_on_request(self, client: TestClient, treasurer, year_2026, draft, claude):
        claude.payload = {"reply": "Jetzt als Frage.", "slides": [
            {"section": 0, "kind": "question", "title": "Wie viele Pudel?", "value": "90", "caption": "", "rows": [], "photo": None}]}
        r = client.post(f"{draft}/slides/suggest", headers=treasurer, json={
            "sections": [{**SECTION, "slide": _slide()}], "wish": "Mach eine Ratefrage daraus"})
        assert r.json()["reply"] == "Jetzt als Frage."
        assert [(s["heading"], s["kind"], s["suggested"]) for s in r.json()["slides"]] == [(SECTION["heading"], "question", True)]
        sent = json.dumps(claude.calls[0]["messages"], ensure_ascii=False)
        assert "Mach eine Ratefrage daraus" in sent
        assert "Pudel" in sent
        too_long = {"sections": [SECTION], "wish": "x" * 1501}
        assert client.post(f"{draft}/slides/suggest", headers=treasurer, json=too_long).status_code == 422


class TestTv:
    @pytest.fixture()
    def board(self, client: TestClient, db: Session, club: Club):
        db.add(ClubSettings(club_id=club.id, extra={"scoreboard_token": "tv-prep"}))
        db.commit()
        yield lambda: client.get("/api/v1/scoreboard/tv-prep").json()["presentation"]
        db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
        db.commit()

    def test_shows_what_the_presenter_uncovers(self, client: TestClient, treasurer, draft, board):
        assert board() is None
        assert client.put(f"{draft}/tv", headers=treasurer, json=TV_VIEW).status_code == 204
        assert board()["rows"] == [{"name": None, "value": None}, {"name": "Tina", "value": "2 €"}]
        assert client.delete(f"{draft}/tv", headers=treasurer).status_code == 204
        assert board() is None

    def test_returns_to_the_evening_when_the_phone_falls_silent(self, client: TestClient, db: Session, treasurer,
                                                                draft, board):
        client.put(f"{draft}/tv", headers=treasurer, json=TV_VIEW)
        db.query(WrappedDraft).update({WrappedDraft.on_tv_at: datetime.now(timezone.utc) - timedelta(minutes=6)})
        db.commit()
        assert board() is None

    def test_only_photos_of_the_club(self, client: TestClient, treasurer, draft):
        url = "https://example.com/x.jpg"
        for photo in ({"media_url": url}, {"preload": [url]}):
            view = {**TV_VIEW, **photo}
            assert client.put(f"{draft}/tv", headers=treasurer, json=view).status_code == 400

    def test_tells_the_board_only_about_changes(self, client: TestClient, club: Club, treasurer, draft):
        q = event_bus.subscribe(tv_channel(club.id), 4711)
        for _ in range(2):
            client.put(f"{draft}/tv", headers=treasurer, json=TV_VIEW)
        assert q.qsize() == 1
        for channel in (tv_channel(club.id), 4711):
            event_bus.unsubscribe(channel, q)
