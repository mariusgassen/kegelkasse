"""Tests for api/v1/wrapped_prep.py: figures, manuscript and the conversation with Claude."""
import json
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

import core.ai as core_ai
from api.v1 import ai as ai_api
from api.v1 import wrapped_prep
from core.config import settings
from core.security import create_access_token, get_password_hash
from models.club import Club
from models.evening import Evening, EveningHighlight, EveningPlayer, RegularMember
from models.game import Game
from models.penalty import PenaltyLog
from models.season import WrappedDraft
from models.user import User, UserRole

URL = "/api/v1/wrapped-prep/2026"


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    ai_api._limiter.reset()
    yield
    db.rollback()
    for model in (WrappedDraft, PenaltyLog, Game, EveningHighlight, EveningPlayer, Evening, RegularMember):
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
        self.payload = {"reply": "Fertig.", "text": None, "suggestions": ["a", "b", "c", "d", "e"], **payload}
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


class TestAccess:
    def test_requires_auth(self, client: TestClient):
        assert client.get(URL).status_code in (401, 403)

    def test_members_get_no_spoilers(self, client: TestClient, db: Session, club: Club, treasurer, year_2026, claude):
        for role in (UserRole.member, UserRole.admin):
            headers = _headers(db, club, role)
            assert client.get(URL, headers=headers).status_code == 403
            assert client.put(URL, headers=headers, json={"text": "x"}).status_code == 403
            assert client.post(f"{URL}/ask", headers=headers, json={"message": "x"}).status_code == 403
        assert claude.calls == []

    def test_operator_may(self, client: TestClient, db: Session, club: Club, treasurer, year_2026):
        assert client.get(URL, headers=_headers(db, club, UserRole.superadmin)).status_code == 200

    def test_opens_in_december(self, client: TestClient, treasurer, year_2026, monkeypatch):
        _today(monkeypatch, 2026, 11, 30)
        assert client.get(URL, headers=treasurer).status_code == 403
        assert client.put(URL, headers=treasurer, json={"text": "x"}).status_code == 403
        _today(monkeypatch, 2027, 1, 5)
        assert client.get(URL, headers=treasurer).status_code == 200


class TestFigures:
    def test_details(self, client: TestClient, treasurer, year_2026):
        data = client.get(URL, headers=treasurer).json()
        facts = data["facts"]
        assert data["text"] == ""
        assert (facts["club"]["evening_count"], facts["club"]["president"]) == (1, "Tina")
        assert facts["previous_year"] is None
        assert [(m["name"], m["penalty_total"], m["king_count"], m["game_wins"]) for m in facts["members"]] == [
            ("Tina", 2.0, 0, 1), ("Pudelkönig", 0.5, 1, 0)]
        assert facts["evenings"] == [{
            "date": "2026-03-10", "venue": "Eichhorn", "player_count": 3, "king": "Pudelkönig", "penalty_total": 2.5,
            "top_payer": {"name": "Tina", "amount": 2.0}, "highlights": ["Alle Neune"]}]

    def test_404_without_evenings(self, client: TestClient, treasurer):
        assert client.get(URL, headers=treasurer).status_code == 404


class TestManuscript:
    def test_saves_and_replaces(self, client: TestClient, treasurer, year_2026):
        for text in ("Erster", "Zweiter"):
            assert client.put(URL, headers=treasurer, json={"text": text}).status_code == 200
            assert client.get(URL, headers=treasurer).json()["text"] == text

    def test_rejects_overlong_text(self, client: TestClient, treasurer):
        assert client.put(URL, headers=treasurer, json={"text": "x" * 20001}).status_code == 422


class TestAsk:
    def test_question_leaves_the_manuscript_alone(self, client: TestClient, treasurer, year_2026, claude):
        client.put(URL, headers=treasurer, json={"text": "Meins"})
        r = client.post(f"{URL}/ask", headers=treasurer, json={"message": "Wer war am teuersten?"})
        assert r.json() == {"reply": "Fertig.", "text": None, "suggestions": ["a", "b", "c", "d"]}
        assert client.get(URL, headers=treasurer).json()["text"] == "Meins"

    def test_new_manuscript_is_saved(self, client: TestClient, treasurer, year_2026, claude):
        claude.payload["text"] = "# Unser Jahr"
        r = client.post(f"{URL}/ask", headers=treasurer, json={
            "message": "Kürzer bitte", "text": "Alter Entwurf", "history": [{"role": "assistant", "text": "Vorherige"}]})
        assert r.json()["text"] == "# Unser Jahr"
        assert client.get(URL, headers=treasurer).json()["text"] == "# Unser Jahr"
        sent = claude.calls[0]["messages"][0]["content"]
        assert all(s in sent for s in ("Kürzer bitte", "Alter Entwurf", "Vorherige", "Alle Neune"))
        # Kegelname or first name only
        assert "Mustermann" not in sent and "Beispiel" not in sent and "Gans" not in sent

    def test_needs_a_message(self, client: TestClient, treasurer, year_2026, claude):
        assert client.post(f"{URL}/ask", headers=treasurer, json={"message": "  "}).status_code == 422

    def test_without_key(self, client: TestClient, treasurer, year_2026, monkeypatch):
        monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
        assert client.post(f"{URL}/ask", headers=treasurer, json={"message": "Hallo"}).status_code == 503

    def test_404_without_evenings(self, client: TestClient, treasurer, claude):
        assert client.post(f"{URL}/ask", headers=treasurer, json={"message": "Hallo"}).status_code == 404
