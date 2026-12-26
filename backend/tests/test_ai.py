"""Tests for the optional Claude-powered features (api/v1/ai.py, core/ai.py).

The Anthropic API is never called: ``core.ai._create_message`` is replaced by a fake that
records the request and returns a canned structured-output response.
"""
import json
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import anthropic
import httpx2 as httpx
import pytest
from sqlalchemy.orm import Session

import core.ai as core_ai
from api.v1 import ai as ai_api
from core.config import settings
from core.security import create_access_token, get_password_hash
from models.club import Club, ClubSettings
from models.drink import DrinkRound
from models.evening import Evening, EveningHighlight, EveningPlayer, RegularMember, Team
from models.game import Game
from models.payment import ClubExpense, MemberPayment
from models.penalty import PenaltyLog, PenaltyType
from models.user import User, UserRole


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    ai_api._limiter.reset()
    yield
    db.rollback()
    for e in db.query(Evening).filter(Evening.club_id == club.id).all():
        db.query(PenaltyLog).filter(PenaltyLog.evening_id == e.id).delete(synchronize_session=False)
        db.query(DrinkRound).filter(DrinkRound.evening_id == e.id).delete(synchronize_session=False)
        db.query(Game).filter(Game.evening_id == e.id).delete(synchronize_session=False)
        db.query(EveningHighlight).filter(EveningHighlight.evening_id == e.id).delete(synchronize_session=False)
        db.query(EveningPlayer).filter(EveningPlayer.evening_id == e.id).delete(synchronize_session=False)
    db.query(Evening).filter(Evening.club_id == club.id).delete(synchronize_session=False)
    db.query(MemberPayment).filter(MemberPayment.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubExpense).filter(ClubExpense.club_id == club.id).delete(synchronize_session=False)
    db.query(PenaltyType).filter(PenaltyType.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def admin_headers(db: Session, club: Club):
    u = User(email="admin_ai@test.de", name="AI Admin", hashed_password=get_password_hash("x"),
             roles=[UserRole.admin.value, UserRole.it_admin.value], club_id=club.id, is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


class FakeClaude:
    """Stands in for the network call; records every request."""

    def __init__(self, payload=None, stop_reason="end_turn", error=None):
        self.payload = payload or {}
        self.stop_reason = stop_reason
        self.error = error
        self.calls: list[dict] = []

    def __call__(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(stop_reason=self.stop_reason,
                               content=[SimpleNamespace(type="text", text=json.dumps(self.payload))])

    @property
    def data(self) -> str:
        return self.calls[-1]["messages"][0]["content"]


@pytest.fixture()
def claude(monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key")
    fake = FakeClaude()
    monkeypatch.setattr(core_ai, "_create_message", fake)
    return fake


@pytest.fixture()
def evening(db: Session, club: Club):
    rm = RegularMember(club_id=club.id, name="Marius Mustermann", nickname="Pudelkönig")
    rm2 = RegularMember(club_id=club.id, name="Tina Beispiel")
    db.add_all([rm, rm2])
    db.flush()
    e = Evening(club_id=club.id, date=datetime(2026, 3, 10, 20, tzinfo=timezone.utc), venue="Zum Eichhorn",
                is_closed=True)
    db.add(e)
    db.flush()
    p1 = EveningPlayer(evening_id=e.id, regular_member_id=rm.id, name="Marius Mustermann", is_king=True)
    p2 = EveningPlayer(evening_id=e.id, regular_member_id=rm2.id, name="Tina Beispiel")
    g = EveningPlayer(evening_id=e.id, name="Gast Gustav Gans")
    db.add_all([p1, p2, g])
    db.flush()
    db.add_all([
        PenaltyLog(evening_id=e.id, player_id=p1.id, player_name="Marius Mustermann", penalty_type_name="Pudel",
                   amount=0.5, client_timestamp=1),
        PenaltyLog(evening_id=e.id, player_id=p2.id, player_name="Tina Beispiel", penalty_type_name="Handy",
                   amount=2.0, client_timestamp=2),
        Game(evening_id=e.id, name="Große Hausnummer", is_opener=True, winner_ref=f"p:{p1.id}",
             status="finished", client_timestamp=3),
        DrinkRound(evening_id=e.id, drink_type="beer", participant_ids=[p1.id, g.id], client_timestamp=4),
        EveningHighlight(evening_id=e.id, text="Alle Neune im dritten Wurf"),
    ])
    db.commit()
    return e


# --- status / disabled ----------------------------------------------------

def test_status_disabled_without_key(client, auth_headers, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    assert client.get("/api/v1/ai/status", headers=auth_headers).json() == {
        "enabled": False, "recaps": False, "suggestions": False, "booking_review": False, "search": False, "receipts": False}


def test_status_enabled_with_key(client, auth_headers, claude):
    assert client.get("/api/v1/ai/status", headers=auth_headers).json() == {
        "enabled": True, "recaps": True, "suggestions": True, "booking_review": True, "search": True, "receipts": True}


def test_status_requires_auth(client):
    assert client.get("/api/v1/ai/status").status_code in (401, 403)


def test_recap_503_without_key(client, auth_headers, evening, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert r.status_code == 503
    assert r.json()["detail"] == "ai_disabled"


# --- core wrapper -----------------------------------------------------------

def test_wrapper_sends_structured_output_and_fallbacks(client, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    call = claude.calls[0]
    assert call["model"] == settings.ANTHROPIC_MODEL
    assert call["output_config"]["format"]["type"] == "json_schema"
    assert call["fallbacks"] == "default"
    assert "server-side-fallback-2026-07-01" in call["betas"]


def test_refusal_returns_503(client, auth_headers, evening, claude):
    claude.stop_reason = "refusal"
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert r.status_code == 503
    assert r.json()["detail"] == "ai_unavailable:refused"


def test_schema_failure_returns_503(client, auth_headers, evening, claude):
    claude.stop_reason = "schema_enforcement_failed"
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert r.status_code == 503
    assert r.json()["detail"] == "ai_unavailable:invalid_json"


@pytest.mark.parametrize("saved,expected", [
    ("claude-opus-5-5", "claude-opus-5-6"),
    ("claude-sonnet-5-5", "claude-sonnet-5-6"),
    ("claude-unknown", None),  # falls back to the server defaults
])
def test_saved_older_model_moves_to_successor(client, admin_headers, db, club, saved, expected):
    db.add(ClubSettings(club_id=club.id, extra={"ai": {"model": saved, "search_model": saved}}))
    db.commit()
    body = client.get("/api/v1/ai/settings", headers=admin_headers).json()
    assert body["model"] == (expected or settings.ANTHROPIC_MODEL)
    assert body["search_model"] == (expected or ai_api.SEARCH_MODEL)


def test_api_error_returns_503(client, auth_headers, evening, claude):
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    claude.error = anthropic.InternalServerError("boom", response=httpx.Response(500, request=req), body=None)
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert r.status_code == 503


def test_rate_limit_per_club(client, auth_headers, evening, claude, monkeypatch):
    claude.payload = {"title": "t", "text": "x"}
    monkeypatch.setattr(ai_api, "AI_CALLS_PER_HOUR", 2)
    for _ in range(2):
        assert client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers).status_code == 200
    assert client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers).status_code == 429


# --- recaps -----------------------------------------------------------------

def test_evening_recap_returns_text(client, auth_headers, evening, claude):
    claude.payload = {"title": "👑 Pudelkönig regiert", "text": "Was ein Abend!"}
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert r.status_code == 200
    assert r.json() == {"title": "👑 Pudelkönig regiert", "text": "Was ein Abend!"}


def test_evening_recap_passes_user_hint(client, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers,
                    json={"hint": "Karls Geburtstag erwähnen"})
    assert r.status_code == 200
    assert "zusaetzliche_hinweise" in claude.data
    assert "Karls Geburtstag erwähnen" in claude.data
    claude.calls.clear()
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert "zusaetzliche_hinweise" not in claude.data


def test_evening_recap_marks_king_game(client, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    facts = json.loads(claude.data.split("<daten>\n")[1].split("</daten>")[0])
    assert facts["spiele"][0]["koenigsspiel"] is True


def test_evening_recap_sends_first_name_only_for_nicknamed(client, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    facts = json.loads(claude.data.split("<daten>\n")[1].split("</daten>")[0])
    assert facts["vornamen_fuer_anrede"] == {"Pudelkönig": "Marius"}
    assert "Mustermann" not in claude.data


def test_evening_recap_sends_only_aliases(client, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    data = claude.data
    assert "Pudelkönig" in data            # Kegelname
    assert "Tina" in data                  # first name when no Kegelname
    assert "Mustermann" not in data        # never the full name
    assert "Beispiel" not in data
    assert "Gans" not in data              # guests by first name only
    assert "Alle Neune im dritten Wurf" in data
    assert "Große Hausnummer" in data


def test_evening_recap_resolves_team_winner_to_members(client, auth_headers, db, evening, claude):
    t = Team(evening_id=evening.id, name="Fenster")
    db.add(t)
    db.flush()
    for p in evening.players:
        if p.regular_member_id:
            p.team_id = t.id
    db.add(Game(evening_id=evening.id, name="Fässer", winner_ref=f"t:{t.id}", winner_name="Fenster",
                status="finished", client_timestamp=9))
    db.commit()
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    facts = json.loads(claude.data.split("<daten>\n")[1].split("</daten>")[0])
    assert facts["teams"] == [{"team": "Fenster", "mitglieder": ["Pudelkönig", "Tina"]}]
    game = next(g for g in facts["spiele"] if g["spiel"] == "Fässer")
    assert game["sieger"] == {"team": "Fenster", "mitglieder": ["Pudelkönig", "Tina"]}


def test_evening_recap_states_empty_highlights(client, auth_headers, db, evening, claude):
    db.query(EveningHighlight).filter(EveningHighlight.evening_id == evening.id).delete()
    db.commit()
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert "KEINE ERFASST" in claude.data
    assert "gab es kein Highlight" in claude.data


def test_evening_recap_marks_guests(client, auth_headers, db, evening, claude):
    tina = db.query(RegularMember).filter(RegularMember.name == "Tina Beispiel").first()
    tina.is_guest = True
    db.commit()
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    facts = json.loads(claude.data.split("<daten>\n")[1].split("</daten>")[0])
    assert facts["gaeste"] == ["Gast", "Tina"]  # "Gast" = fixture player without roster link
    assert "Pudelkönig" in facts["spieler"]


def test_evening_recap_includes_history(client, auth_headers, db, club, evening, claude):
    prev = Evening(club_id=club.id, date=datetime(2026, 3, 3, 20, tzinfo=timezone.utc), is_closed=True)
    db.add(prev)
    db.flush()
    rm = db.query(RegularMember).filter(RegularMember.club_id == club.id, RegularMember.nickname == "Pudelkönig").first()
    pp = EveningPlayer(evening_id=prev.id, regular_member_id=rm.id, name=rm.name, is_king=True)
    db.add(pp)
    db.flush()
    db.add(PenaltyLog(evening_id=prev.id, player_id=pp.id, player_name=rm.name, penalty_type_name="Pudel",
                      amount=40.0, client_timestamp=1))
    db.commit()
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    facts = json.loads(claude.data.split("<daten>\n")[1].split("</daten>")[0])
    h = facts["historie"]
    assert h["abend_nr_im_jahr"] == 2
    assert h["rekord_abend_strafen_euro"]["euro"] == 40.0
    assert h["koenig_letzter_abend"] == "Pudelkönig"
    assert h["koenig_titel_zuvor_dieses_jahr"] == 1
    assert "Mustermann" not in claude.data


def test_evening_recap_other_club_404(client, auth_headers, db, claude):
    other = Club(name="Other", slug="other-ai")
    db.add(other)
    db.flush()
    e = Evening(club_id=other.id, date=datetime(2026, 1, 1, tzinfo=timezone.utc))
    db.add(e)
    db.commit()
    try:
        assert client.post(f"/api/v1/ai/recap/evening/{e.id}", headers=auth_headers).status_code == 404
    finally:
        db.delete(e)
        db.delete(other)
        db.commit()


def test_season_recap(client, auth_headers, evening, claude, db, club):
    claude.payload = {"title": "Saison 2026", "text": "Hoch die Tassen"}
    db.add(Evening(club_id=club.id, date=datetime(2027, 1, 8, 20, tzinfo=timezone.utc), is_closed=True))
    db.commit()
    r = client.post("/api/v1/ai/recap/season/2026", headers=auth_headers)
    assert r.status_code == 200
    facts = claude.data
    assert '"jahr": 2026' in facts and "Pudelkönig" in facts and "Mustermann" not in facts


def test_season_recap_waits_for_the_next_year(client, auth_headers, evening, claude, db, club):
    claude.payload = {"title": "Saison 2026", "text": "Hoch die Tassen"}
    db.add(Evening(club_id=club.id, date=datetime(2027, 1, 8, 20, tzinfo=timezone.utc), is_closed=False))
    treasurer = User(email="treasurer_ai@test.de", name="Kasse", hashed_password=get_password_hash("x"),
                     roles=[UserRole.treasurer.value], club_id=club.id, is_active=True)
    db.add(treasurer)
    db.commit()
    try:
        assert client.post("/api/v1/ai/recap/season/2026", headers=auth_headers).status_code == 403
        assert claude.calls == []
        headers = {"Authorization": f"Bearer {create_access_token({'sub': str(treasurer.id)})}"}
        assert client.post("/api/v1/ai/recap/season/2026", headers=headers).status_code == 200
    finally:
        db.delete(treasurer)
        db.commit()


def test_season_recap_empty_year_404(client, auth_headers, claude):
    assert client.post("/api/v1/ai/recap/season/1999", headers=auth_headers).status_code == 404
    assert claude.calls == []


# --- suggestions --------------------------------------------------------------

def test_penalty_suggestions_admin_only(client, auth_headers, claude):
    assert client.post("/api/v1/ai/suggest/penalty-types", headers=auth_headers).status_code == 403


def test_penalty_suggestions_filter_duplicates_and_clamp(client, admin_headers, db, club, evening, claude):
    db.add(PenaltyType(club_id=club.id, name="Pudel", icon="🐩", default_amount=0.5))
    db.commit()
    claude.payload = {"suggestions": [
        {"icon": "🐩", "name": "pudel", "amount": 1, "reason": "dup"},
        {"icon": "📱", "name": "Handy", "amount": 2, "reason": "oft frei eingetragen"},
        {"icon": "💸", "name": "Teuer", "amount": 9999, "reason": "zu hoch"},
    ]}
    r = client.post("/api/v1/ai/suggest/penalty-types", headers=admin_headers)
    assert r.status_code == 200
    names = [s["name"] for s in r.json()["suggestions"]]
    assert names == ["Handy", "Teuer"]
    assert r.json()["suggestions"][1]["amount"] == 100.0
    # "Handy" was free-text, so it's offered to Claude as a candidate; member names are not sent
    assert '"Handy"' in claude.data and "Tina" not in claude.data


def test_nickname_suggestions(client, admin_headers, db, club, evening, claude):
    rm = db.query(RegularMember).filter(RegularMember.name == "Tina Beispiel").first()
    claude.payload = {"suggestions": [
        {"nickname": "Pudelkönig", "reason": "vergeben"},
        {"nickname": "Handy-Tina", "reason": "generisch"},
        {"nickname": "Beispiel Boss", "reason": "Nachname"},
        {"nickname": "Tinamite", "reason": "Wortspiel"},
    ]}
    r = client.post(f"/api/v1/ai/suggest/nickname/{rm.id}", headers=admin_headers,
                    json={"hint": "etwas mit Angeln"})
    assert r.status_code == 200
    # taken names and the "X-Name" / full-name patterns are dropped; a name fragment is fine
    assert [s["nickname"] for s in r.json()["suggestions"]] == ["Tinamite"]
    assert "etwas mit Angeln" in claude.data
    assert "Beispiel" not in claude.data  # last name never sent


def test_nickname_suggestions_without_body(client, admin_headers, db, club, evening, claude):
    rm = db.query(RegularMember).filter(RegularMember.name == "Tina Beispiel").first()
    claude.payload = {"suggestions": [{"nickname": "Tinamite", "reason": "x"}]}
    assert client.post(f"/api/v1/ai/suggest/nickname/{rm.id}", headers=admin_headers).status_code == 200
    # The prompt text mentions the key, so check for the JSON key in the data block.
    assert '"wunsch_des_anfragenden":' not in claude.data


def test_nickname_unknown_member_404(client, admin_headers, claude):
    assert client.post("/api/v1/ai/suggest/nickname/999999", headers=admin_headers).status_code == 404


# --- booking review -----------------------------------------------------------

@pytest.fixture()
def bookings(db: Session, club: Club):
    m = RegularMember(club_id=club.id, name="Klaus Kasse", nickname="Klausi")
    db.add(m)
    db.flush()
    d = date(2026, 4, 1)
    rows = [MemberPayment(club_id=club.id, regular_member_id=m.id, amount=10.0, date=d + timedelta(days=i * 7))
            for i in range(5)]
    rows += [
        MemberPayment(club_id=club.id, regular_member_id=m.id, amount=25.0, date=date(2026, 5, 10)),
        MemberPayment(club_id=club.id, regular_member_id=m.id, amount=25.0, date=date(2026, 5, 11)),  # duplicate
        MemberPayment(club_id=club.id, regular_member_id=m.id, amount=400.0, date=date(2026, 6, 1)),  # unusual
        MemberPayment(club_id=club.id, regular_member_id=m.id, amount=-30.0, date=date(2026, 6, 2)),  # payout, no note
        MemberPayment(club_id=club.id, regular_member_id=m.id, amount=15.0, date=date(2026, 6, 3),
                      is_deleted=True),
        ClubExpense(club_id=club.id, amount=50.0, description="Bahnmiete", date=date(2026, 5, 1)),
    ]
    db.add_all(rows)
    db.commit()
    return m


def test_booking_review_rules_without_key(client, admin_headers, bookings, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    r = client.post("/api/v1/ai/booking-review", headers=admin_headers,
                    json={"start": "2026-01-01", "end": "2026-12-31"})
    assert r.status_code == 200
    body = r.json()
    assert body["ai"] is False and body["booking_count"] == 10
    kinds = [f["kind"] for f in body["flags"]]
    assert kinds[0] == "duplicate"  # high severity first
    assert "unusual_amount" in kinds and "payout_without_note" in kinds
    dup = body["flags"][0]
    assert {b["amount"] for b in dup["bookings"]} == {25.0}


def test_booking_review_ai_notes(client, admin_headers, bookings, claude):
    claude.payload = {"summary": "Eine Doppelbuchung prüfen.",
                      "notes": [{"id": 0, "severity": "high", "note": "Beleg anfordern."},
                                {"id": 99, "severity": "low", "note": "ignored"}]}
    r = client.post("/api/v1/ai/booking-review", headers=admin_headers,
                    json={"start": "2026-01-01", "end": "2026-12-31"})
    body = r.json()
    assert body["ai"] is True and body["summary"] == "Eine Doppelbuchung prüfen."
    assert body["flags"][0]["ai_note"] == "Beleg anfordern."
    # only flagged bookings go to Claude, with Kegelname, not the full name
    assert "Klausi" in claude.data and "Klaus Kasse" not in claude.data
    assert "Bahnmiete" not in claude.data


def test_booking_review_ai_failure_keeps_rule_flags(client, admin_headers, bookings, claude):
    claude.stop_reason = "refusal"
    r = client.post("/api/v1/ai/booking-review", headers=admin_headers, json={})
    assert r.status_code == 200
    assert r.json()["ai"] is False and r.json()["flags"]


def test_booking_review_transfer_twins_not_duplicates(client, admin_headers, db, club, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    m = RegularMember(club_id=club.id, name="Max")
    db.add(m)
    db.flush()
    db.add_all([MemberPayment(club_id=club.id, regular_member_id=m.id, amount=20.0, date=date(2026, 2, 1),
                              transfer_group_id="g1", note="x"),
                MemberPayment(club_id=club.id, regular_member_id=m.id, amount=20.0, date=date(2026, 2, 1),
                              transfer_group_id="g1", note="x")])
    db.commit()
    r = client.post("/api/v1/ai/booking-review", headers=admin_headers,
                    json={"start": "2026-01-01", "end": "2026-12-31"})
    assert [f["kind"] for f in r.json()["flags"]] == []


def test_booking_review_admin_only_and_range(client, auth_headers, admin_headers):
    assert client.post("/api/v1/ai/booking-review", headers=auth_headers, json={}).status_code == 403
    r = client.post("/api/v1/ai/booking-review", headers=admin_headers,
                    json={"start": "2026-05-01", "end": "2026-04-01"})
    assert r.status_code == 400


def test_booking_review_allowed_for_auditor(client, db, club, monkeypatch):
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    m = RegularMember(club_id=club.id, name="Petra Prüfer")
    db.add(m)
    db.flush()
    u = User(email="auditor_ai@test.de", name="Petra", hashed_password=get_password_hash("x"),
             roles=[UserRole.auditor.value, UserRole.member.value], club_id=club.id, is_active=True,
             regular_member_id=m.id)
    db.add(u)
    db.commit()
    headers = {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}
    r = client.post("/api/v1/ai/booking-review", headers=headers, json={})
    assert r.status_code == 200
    db.delete(u)
    db.commit()


# --- settings ---------------------------------------------------------------

def test_settings_defaults_never_expose_key(client, admin_headers, claude):
    r = client.get("/api/v1/ai/settings", headers=admin_headers)
    assert r.status_code == 200
    body = r.json()
    assert body["recaps"] and body["suggestions"] and body["booking_review"]
    assert body["model"] == settings.ANTHROPIC_MODEL
    assert body["calls_per_hour"] == ai_api.AI_CALLS_PER_HOUR
    assert body["key_configured"] is True
    assert "test-key" not in r.text


def test_settings_it_admin_only(client, db, club, auth_headers):
    assert client.get("/api/v1/ai/settings", headers=auth_headers).status_code == 403
    assert client.patch("/api/v1/ai/settings", json={"recaps": False}, headers=auth_headers).status_code == 403
    plain_admin = User(email="plain_admin_ai@test.de", name="Plain Admin", hashed_password=get_password_hash("x"),
                       roles=[UserRole.admin.value], club_id=club.id, is_active=True)
    db.add(plain_admin)
    db.commit()
    pa_headers = {"Authorization": f"Bearer {create_access_token({'sub': str(plain_admin.id)})}"}
    assert client.get("/api/v1/ai/settings", headers=pa_headers).status_code == 403
    assert client.patch("/api/v1/ai/settings", json={"recaps": False}, headers=pa_headers).status_code == 403
    db.delete(plain_admin)
    db.commit()


def test_settings_validation(client, admin_headers):
    assert client.patch("/api/v1/ai/settings", json={"model": "gpt-4"}, headers=admin_headers).status_code == 400
    assert client.patch("/api/v1/ai/settings", json={"calls_per_hour": 0}, headers=admin_headers).status_code == 400
    assert client.patch("/api/v1/ai/settings", json={"calls_per_hour": 9999},
                        headers=admin_headers).status_code == 400


def test_custom_recap_prompts_are_per_type_and_resettable(client, admin_headers, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    r = client.get("/api/v1/ai/settings", headers=admin_headers).json()
    assert r["recap_evening_prompt"] == ai_api.RECAP_EVENING_PROMPT
    assert r["default_prompts"]["recap_season_prompt"] == ai_api.RECAP_SEASON_PROMPT
    r = client.patch("/api/v1/ai/settings", json={"recap_evening_prompt": "Schreib wie ein Pirat"},
                     headers=admin_headers).json()
    assert r["recap_evening_prompt"] == "Schreib wie ein Pirat"
    assert r["recap_season_prompt"] == ai_api.RECAP_SEASON_PROMPT
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers, json={"hint": "Karl"})
    assert "Schreib wie ein Pirat" in claude.data and "zusaetzliche_hinweise" in claude.data
    assert ai_api.RECAP_EVENING_PROMPT not in claude.data
    r = client.patch("/api/v1/ai/settings", json={"recap_evening_prompt": ""}, headers=admin_headers).json()
    assert r["recap_evening_prompt"] == ai_api.RECAP_EVENING_PROMPT


def test_recap_prompt_too_long_rejected(client, admin_headers):
    r = client.patch("/api/v1/ai/settings", json={"recap_season_prompt": "x" * 3001}, headers=admin_headers)
    assert r.status_code == 400


def test_disabled_feature_is_blocked_and_hidden(client, admin_headers, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    r = client.patch("/api/v1/ai/settings", json={"recaps": False}, headers=admin_headers)
    assert r.json()["recaps"] is False
    assert client.get("/api/v1/ai/status", headers=auth_headers).json()["recaps"] is False
    r = client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    assert r.status_code == 403
    assert r.json()["detail"] == "ai_feature_disabled"
    assert claude.calls == []


def test_chosen_model_and_limit_are_used(client, admin_headers, auth_headers, evening, claude):
    claude.payload = {"title": "t", "text": "x"}
    client.patch("/api/v1/ai/settings", json={"model": "claude-haiku-5-5", "calls_per_hour": 1},
                 headers=admin_headers)
    assert client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers).status_code == 200
    assert claude.calls[-1]["model"] == "claude-haiku-5-5"
    assert client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers).status_code == 429


def test_booking_review_ai_switch_off_keeps_rule_flags(client, admin_headers, bookings, claude):
    client.patch("/api/v1/ai/settings", json={"booking_review": False}, headers=admin_headers)
    r = client.post("/api/v1/ai/booking-review", json={"start": "2026-01-01", "end": "2026-12-31"},
                    headers=admin_headers)
    assert r.status_code == 200
    assert r.json()["ai"] is False and r.json()["flags"]
    assert claude.calls == []


def test_evening_recap_notes_first_timers_and_president_game(client, auth_headers, db, club, evening, claude):
    prev = Evening(club_id=club.id, date=datetime(2026, 3, 3, 20, tzinfo=timezone.utc), is_closed=True)
    db.add(prev)
    db.flush()
    rm = db.query(RegularMember).filter(RegularMember.club_id == club.id, RegularMember.nickname == "Pudelkönig").first()
    db.add(EveningPlayer(evening_id=prev.id, regular_member_id=rm.id, name=rm.name))
    db.add(Game(evening_id=evening.id, name="Präsi", is_president_game=True, status="finished", client_timestamp=7))
    db.commit()
    claude.payload = {"title": "t", "text": "x"}
    client.post(f"/api/v1/ai/recap/evening/{evening.id}", headers=auth_headers)
    facts = json.loads(claude.data.split("<daten>\n")[1].split("</daten>")[0])
    assert [f["name"] for f in facts["historie"]["erstmals_dabei_seit_2_jahren"]] == ["Tina"]
    assert next(g for g in facts["spiele"] if g["spiel"] == "Präsi")["praesidentenspiel"] is True
