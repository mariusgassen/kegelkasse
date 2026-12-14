"""Tests for R6: Admin-Audit-Log (append-only, club isolation, secret redaction, filtering, export)."""
from datetime import datetime, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from core.security import create_access_token, get_password_hash
from models.audit import AuditLog, TreasuryAudit, TreasuryAuditSignature
from models.club import Club, ClubPin, ClubSettings
from models.committee import ClubTrip
from models.evening import ClubTeam, Evening, EveningPlayer, RegularMember
from models.game import Game, GameTemplate
from models.payment import ClubExpense, MemberPayment, PaymentRequest
from models.penalty import PenaltyLog, PenaltyType
from models.season import SeasonSnapshot
from models.user import InviteToken, User, UserRole


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    created_clubs: list[int] = []
    yield created_clubs
    for cid in [club.id, *created_clubs]:
        db.query(AuditLog).filter(AuditLog.club_id == cid).delete(synchronize_session=False)
        audit_ids = [aid for (aid,) in db.query(TreasuryAudit.id).filter(TreasuryAudit.club_id == cid).all()]
        if audit_ids:
            db.query(TreasuryAuditSignature).filter(TreasuryAuditSignature.audit_id.in_(audit_ids)).delete(synchronize_session=False)
        db.query(TreasuryAudit).filter(TreasuryAudit.club_id == cid).delete(synchronize_session=False)
        db.query(InviteToken).filter(InviteToken.club_id == cid).delete(synchronize_session=False)
        db.query(PaymentRequest).filter(PaymentRequest.club_id == cid).delete(synchronize_session=False)
        db.query(MemberPayment).filter(MemberPayment.club_id == cid).delete(synchronize_session=False)
        db.query(ClubExpense).filter(ClubExpense.club_id == cid).delete(synchronize_session=False)
        db.query(ClubTrip).filter(ClubTrip.club_id == cid).delete(synchronize_session=False)
        db.query(SeasonSnapshot).filter(SeasonSnapshot.club_id == cid).delete(synchronize_session=False)
        ev_ids = [eid for (eid,) in db.query(Evening.id).filter(Evening.club_id == cid).all()]
        if ev_ids:
            db.query(PenaltyLog).filter(PenaltyLog.evening_id.in_(ev_ids)).delete(synchronize_session=False)
            db.query(Game).filter(Game.evening_id.in_(ev_ids)).delete(synchronize_session=False)
            db.query(EveningPlayer).filter(EveningPlayer.evening_id.in_(ev_ids)).delete(synchronize_session=False)
        db.query(Evening).filter(Evening.club_id == cid).delete(synchronize_session=False)
        db.query(PenaltyType).filter(PenaltyType.club_id == cid).delete(synchronize_session=False)
        db.query(GameTemplate).filter(GameTemplate.club_id == cid).delete(synchronize_session=False)
        db.query(ClubTeam).filter(ClubTeam.club_id == cid).delete(synchronize_session=False)
        db.query(ClubPin).filter(ClubPin.club_id == cid).delete(synchronize_session=False)
        db.query(ClubSettings).filter(ClubSettings.club_id == cid).delete(synchronize_session=False)
        db.query(User).filter(User.club_id == cid).delete(synchronize_session=False)
        db.query(RegularMember).filter(RegularMember.club_id == cid).delete(synchronize_session=False)
        if cid != club.id:
            db.query(Club).filter(Club.id == cid).delete(synchronize_session=False)
    db.commit()


def _make_user(
    db: Session,
    club: Club,
    name: str,
    roles: list[UserRole],
    *,
    nickname: str | None = None,
) -> tuple[User, RegularMember, dict[str, str]]:
    rm = RegularMember(club_id=club.id, name=name, nickname=nickname, is_active=True, is_guest=False)
    db.add(rm)
    db.flush()
    u = User(
        name=name,
        username=f"{name.lower().replace(' ', '_')}_{rm.id}",
        email=f"{name.lower().replace(' ', '_')}_{rm.id}@audit.local",
        hashed_password=get_password_hash("secret123"),
        roles=[r.value for r in roles],
        club_id=club.id,
        regular_member_id=rm.id,
        is_active=True,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    db.refresh(rm)
    token = create_access_token({"sub": str(u.id)})
    return u, rm, {"Authorization": f"Bearer {token}"}


class TestAuditLogImmutabilityAndSecurity:
    def test_orm_update_and_delete_are_blocked(self, db: Session, club: Club):
        u, _, _ = _make_user(db, club, "Admin", [UserRole.admin])
        entry = AuditLog(
            club_id=club.id,
            actor_user_id=u.id,
            actor_name="Admin",
            category="settings",
            action="settings.update",
            entity_type="club_settings",
            entity_id=1,
            summary="Test",
        )
        db.add(entry)
        db.commit()

        entry.summary = "Tampered"
        with pytest.raises(ValueError, match="append-only"):
            db.flush()
        db.rollback()

        loaded = db.query(AuditLog).filter(AuditLog.id == entry.id).first()
        assert loaded is not None
        db.delete(loaded)
        with pytest.raises(ValueError, match="append-only"):
            db.flush()
        db.rollback()

    def test_auth_guards_and_club_isolation(self, client: TestClient, db: Session, club: Club, cleanup):
        _, _, member_headers = _make_user(db, club, "Member", [UserRole.member])
        _, _, treasurer_headers = _make_user(db, club, "Treasurer", [UserRole.treasurer])
        _, _, admin_headers = _make_user(db, club, "AdminA", [UserRole.admin])

        assert client.get("/api/v1/audit-log").status_code == 401
        assert client.get("/api/v1/audit-log/export").status_code == 401
        assert client.get("/api/v1/audit-log", headers=member_headers).status_code == 403
        assert client.get("/api/v1/audit-log", headers=treasurer_headers).status_code == 403
        assert client.get("/api/v1/audit-log/export", headers=member_headers).status_code == 403
        assert client.get("/api/v1/audit-log/export", headers=treasurer_headers).status_code == 403
        assert client.get("/api/v1/audit-log?limit=201", headers=admin_headers).status_code == 422
        assert client.post("/api/v1/audit-log", headers=admin_headers).status_code == 405

        # Create entry in Club B
        club_b = Club(name="Club B", slug="club-b-audit")
        db.add(club_b)
        db.commit()
        db.refresh(club_b)
        cleanup.append(club_b.id)
        _, _, admin_b_headers = _make_user(db, club_b, "AdminB", [UserRole.admin])

        client.patch("/api/v1/club/settings", json={"home_venue": "Bahn B"}, headers=admin_b_headers)
        client.patch("/api/v1/club/settings", json={"home_venue": "Bahn A"}, headers=admin_headers)

        res_a = client.get("/api/v1/audit-log", headers=admin_headers).json()
        res_b = client.get("/api/v1/audit-log", headers=admin_b_headers).json()
        assert res_a["total"] == 1
        assert res_a["items"][0]["after_data"]["home_venue"] == "Bahn A"
        assert res_b["total"] == 1
        assert res_b["items"][0]["after_data"]["home_venue"] == "Bahn B"

    def test_secrets_are_redacted_in_audit_snapshots(self, client: TestClient, db: Session, club: Club):
        _, _, it_admin_headers = _make_user(db, club, "ITAdmin", [UserRole.admin, UserRole.it_admin])

        r_email = client.patch(
            "/api/v1/club/email-settings",
            json={"enabled": True, "host": "smtp.test", "password": "super-secret-smtp-password"},
            headers=it_admin_headers,
        )
        assert r_email.status_code == 200

        with patch("core.telegram.get_bot_info", return_value={"username": "my_bot"}):
            r_tg = client.patch(
                "/api/v1/club/telegram-settings",
                json={"enabled": False, "bot_token": "123456:SUPERSECRET_BOT_TOKEN"},
                headers=it_admin_headers,
            )
        assert r_tg.status_code == 200

        r_ical = client.post("/api/v1/club/settings/regenerate-ical-token", headers=it_admin_headers)
        assert r_ical.status_code == 200
        ical_tok = r_ical.json()["ical_token"]

        entries = client.get("/api/v1/audit-log?category=settings", headers=it_admin_headers).json()["items"]
        serialized = str(entries)
        assert "super-secret-smtp-password" not in serialized
        assert "smtp.test" not in serialized
        assert "123456:SUPERSECRET_BOT_TOKEN" not in serialized
        assert ical_tok not in serialized
        email_entry = next(e for e in entries if e["action"] == "email_settings.update")
        assert email_entry["after_data"]["host_set"] is True


class TestAuditLogDomainCoverageAndQueries:
    def test_treasury_penalty_settings_and_member_mutations_are_logged(
        self, client: TestClient, db: Session, club: Club
    ):
        admin_u, admin_rm, admin_headers = _make_user(
            db, club, "Chef", [UserRole.admin, UserRole.treasurer], nickname="Cheffe"
        )
        target_u, target_rm, member_headers = _make_user(db, club, "Lukas", [UserRole.member])

        # 1. Treasury payment create -> update -> delete
        p_resp = client.post(
            "/api/v1/club/member-payments",
            json={"regular_member_id": target_rm.id, "amount": 20.0, "note": "Beitrag"},
            headers=admin_headers,
        )
        assert p_resp.status_code == 201
        pid = p_resp.json()["id"]

        assert client.patch(
            f"/api/v1/club/member-payments/{pid}",
            json={"amount": 25.0},
            headers=admin_headers,
        ).status_code == 200
        assert client.delete(
            f"/api/v1/club/member-payments/{pid}?reason=Tippfehler",
            headers=admin_headers,
        ).status_code == 204

        # 2. Expense + payment request confirm
        exp_resp = client.post(
            "/api/v1/club/expenses",
            json={"amount": 12.5, "description": "Kiste Bier"},
            headers=admin_headers,
        )
        assert exp_resp.status_code == 201
        req_resp = client.post(
            "/api/v1/club/payment-requests",
            json={"amount": 10.0, "note": "PayPal"},
            headers=member_headers,
        )
        assert req_resp.status_code == 201
        assert client.patch(
            f"/api/v1/club/payment-requests/{req_resp.json()['id']}/confirm",
            headers=admin_headers,
        ).status_code == 200

        # 3. Penalty create / update / delete
        ev = Evening(club_id=club.id, date=datetime(2026, 9, 10, 20, 0, tzinfo=timezone.utc), created_by=admin_u.id)
        db.add(ev)
        db.flush()
        ep = EveningPlayer(evening_id=ev.id, regular_member_id=target_rm.id, name="Lukas")
        db.add(ep)
        db.commit()

        pen_resp = client.post(
            f"/api/v1/evening/{ev.id}/penalties",
            json={
                "player_ids": [ep.id],
                "penalty_type_name": "Klingel",
                "amount": 1.5,
                "mode": "euro",
                "client_timestamp": 1000.0,
            },
            headers=admin_headers,
        )
        assert pen_resp.status_code == 200
        lid = pen_resp.json()[0]["id"]
        assert client.patch(
            f"/api/v1/evening/{ev.id}/penalties/{lid}",
            json={"amount": 3.0},
            headers=admin_headers,
        ).status_code == 200
        assert client.delete(
            f"/api/v1/evening/{ev.id}/penalties/{lid}",
            headers=admin_headers,
        ).status_code == 200

        # 4. Settings & member role
        assert client.patch(
            "/api/v1/club/settings",
            json={"home_venue": "Goldene Kugel", "guest_penalty_cap": 15.0},
            headers=admin_headers,
        ).status_code == 200
        assert client.patch(
            f"/api/v1/club/members/{target_u.id}/roles",
            json={"roles": ["committee"]},
            headers=admin_headers,
        ).status_code == 200

        # Query & verify snapshots
        all_logs = client.get("/api/v1/audit-log?limit=50", headers=admin_headers).json()
        assert all_logs["total"] >= 10
        assert any(a["name"] == "Cheffe" for a in all_logs["actors"])

        treasury_logs = client.get("/api/v1/audit-log?category=treasury", headers=admin_headers).json()
        pay_upd = next(i for i in treasury_logs["items"] if i["action"] == "payment.update")
        assert pay_upd["before_data"]["amount"] == 20.0
        assert pay_upd["after_data"]["amount"] == 25.0
        assert pay_upd["actor_name"] == "Cheffe"

        pen_logs = client.get("/api/v1/audit-log?category=penalty", headers=admin_headers).json()
        pen_upd = next(i for i in pen_logs["items"] if i["action"] == "penalty.update")
        assert pen_upd["before_data"]["amount"] == 1.5
        assert pen_upd["after_data"]["amount"] == 3.0

        set_logs = client.get("/api/v1/audit-log?category=settings", headers=admin_headers).json()
        assert set_logs["items"][0]["after_data"]["home_venue"] == "Goldene Kugel"

        mem_logs = client.get("/api/v1/audit-log?category=member", headers=admin_headers).json()
        assert mem_logs["items"][0]["action"] == "member.roles_update"
        assert mem_logs["items"][0]["after_data"]["roles"] == ["committee"]

        # Search + pagination + validation
        searched = client.get("/api/v1/audit-log?search=Klingel", headers=admin_headers).json()
        assert searched["total"] == 3  # create, update, delete
        paged = client.get("/api/v1/audit-log?limit=2&offset=1", headers=admin_headers).json()
        assert len(paged["items"]) == 2
        assert client.get("/api/v1/audit-log?category=bogus", headers=admin_headers).status_code == 400
        assert client.get("/api/v1/audit-log?date_from=not-a-date", headers=admin_headers).status_code == 400

    def test_csv_export_filters_and_formula_neutralization(self, client: TestClient, db: Session, club: Club):
        _, _, admin_headers = _make_user(db, club, "Admin", [UserRole.admin])
        client.post(
            "/api/v1/club/penalty-types",
            json={"name": "=CMD()", "icon": "⚠️", "default_amount": 1.0},
            headers=admin_headers,
        )

        resp = client.get("/api/v1/audit-log/export?category=settings", headers=admin_headers)
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/csv")
        text = resp.content.decode("utf-8-sig")
        assert "Zeitstempel;Akteur;Kategorie" in text
        assert "penalty_type.create" in text
        # Formula payload in summary is neutralized
        assert "';=CMD()" not in text  # summary doesn't start with '='
        assert "Strafenart angelegt: =CMD()" in text

        # Direct formula cell starting with '=' is prefixed with single quote
        db.add(AuditLog(
            club_id=club.id,
            actor_user_id=None,
            actor_name="=EVIL",
            category="settings",
            action="test.formula",
            entity_type="test",
            summary="=SUM(A1)",
        ))
        db.commit()
        text2 = client.get("/api/v1/audit-log/export", headers=admin_headers).content.decode("utf-8-sig")
        assert "'=EVIL" in text2
        assert "'=SUM(A1)" in text2

    def test_eur_preserves_dots_in_names_and_covers_games_trips_audits_invites_season(
        self, client: TestClient, db: Session, club: Club
    ):
        admin_u, _, admin_headers = _make_user(db, club, "Admin", [UserRole.admin, UserRole.treasurer])
        _, doc_rm, _ = _make_user(db, club, "Dr. Müller", [UserRole.member])
        _, auditor_rm, auditor_headers = _make_user(db, club, "Prüfer", [UserRole.member])

        # 1. Dotted member name + email change + invite link
        p_resp = client.post(
            "/api/v1/club/member-payments",
            json={"regular_member_id": doc_rm.id, "amount": 12.5, "note": "Kiste 3.OG"},
            headers=admin_headers,
        )
        assert p_resp.status_code == 201
        assert client.put(
            f"/api/v1/club/regular-members/{doc_rm.id}",
            json={
                "name": "Dr. Müller",
                "email": "dr.mueller@example.local",
                "birth_date": "1990-05-14",
                "birthday_opt_out": True,
            },
            headers=admin_headers,
        ).status_code == 200
        inv = client.post(f"/api/v1/club/regular-members/{doc_rm.id}/invite", headers=admin_headers)
        assert inv.status_code == 200
        inv_token = inv.json()["token"]

        # 2. Trip expense pair + trip_id update on linked expense
        trip = ClubTrip(
            club_id=club.id,
            destination="Willingen",
            date=datetime(2026, 9, 1, tzinfo=timezone.utc),
            created_by=admin_u.id,
        )
        db.add(trip)
        db.commit()
        db.refresh(trip)
        assert client.post(
            f"/api/v1/committee/trips/{trip.id}/expenses",
            json={"amount": 30.0, "description": "Hotel Dr. Best", "paid_by_member_id": doc_rm.id},
            headers=admin_headers,
        ).status_code == 201

        # 3. Auditor toggle + Kassenprüfung create/sign/unsign/delete
        assert client.patch(
            f"/api/v1/treasury-audits/auditors/{auditor_rm.id}",
            json={"is_auditor": True},
            headers=admin_headers,
        ).status_code == 200
        a_resp = client.post(
            "/api/v1/treasury-audits/",
            json={"period_start": "2026-01-01", "period_end": "2026-12-31", "title": "Check"},
            headers=admin_headers,
        )
        assert a_resp.status_code == 201
        aid = a_resp.json()["id"]
        assert client.post(
            f"/api/v1/treasury-audits/{aid}/sign",
            json={"approved": True},
            headers=auditor_headers,
        ).status_code == 200
        assert client.delete(f"/api/v1/treasury-audits/{aid}/sign", headers=auditor_headers).status_code == 204
        assert client.delete(f"/api/v1/treasury-audits/{aid}", headers=admin_headers).status_code == 204

        # 4. Game penalties + evening close atomic absence penalties
        ev = Evening(club_id=club.id, date=datetime(2026, 10, 1, 20, 0, tzinfo=timezone.utc), created_by=admin_u.id)
        db.add(ev)
        db.flush()
        ep = EveningPlayer(evening_id=ev.id, regular_member_id=doc_rm.id, name="Dr. Müller")
        db.add(ep)
        db.commit()
        g_resp = client.post(
            f"/api/v1/evening/{ev.id}/games",
            json={"name": "Sargkegeln", "winner_type": "individual", "loser_penalty": 2.0, "client_timestamp": 1000.0},
            headers=admin_headers,
        )
        assert g_resp.status_code == 200
        gid = g_resp.json()["id"]
        assert client.post(
            f"/api/v1/evening/{ev.id}/games/{gid}/finish",
            json={"winner_ref": f"p:{ep.id}", "player_penalties": {f"p:{ep.id}": 2.0}},
            headers=admin_headers,
        ).status_code == 200
        assert client.delete(f"/api/v1/evening/{ev.id}/games/{gid}", headers=admin_headers).status_code == 200
        assert client.patch(
            f"/api/v1/evening/{ev.id}",
            json={"is_closed": True},
            headers=admin_headers,
        ).status_code == 200

        # 5. Season close & reopen
        assert client.post("/api/v1/season/close", json={"year": 2026}, headers=admin_headers).status_code == 201
        assert client.delete("/api/v1/season/snapshots/2026", headers=admin_headers).status_code == 204

        logs = client.get("/api/v1/audit-log?limit=100", headers=admin_headers).json()["items"]
        actions = {l["action"] for l in logs}
        assert {
            "payment.create",
            "member.update",
            "member.invite_create",
            "expense.create",
            "member.role",
            "audit.create",
            "audit.sign",
            "audit.unsign",
            "audit.delete",
            "penalty.game_finish",
            "penalty.game_delete",
            "evening.close",
            "penalty.absence",
            "season.close",
            "season.reopen",
        }.issubset(actions)

        # Dots in names/descriptions are intact, money uses commas, email/invite token redacted
        pay_entry = next(
            l for l in logs
            if l["action"] == "payment.create" and "Dr. Müller" in l["summary"] and "Fahrt-Gutschrift" not in l["summary"]
        )
        assert "12,50 €" in pay_entry["summary"]
        assert "Dr, Müller" not in pay_entry["summary"]
        trip_entry = next(l for l in logs if l["action"] == "expense.create")
        assert "Hotel Dr. Best" in trip_entry["summary"]
        assert "30,00 €" in trip_entry["summary"]
        mem_entry = next(l for l in logs if l["action"] == "member.update")
        assert mem_entry["after_data"]["email_set"] is True
        assert mem_entry["after_data"]["birth_date_set"] is True
        assert mem_entry["after_data"]["birth_date_changed"] is True
        assert mem_entry["after_data"]["birthday_opt_out"] is True
        assert "dr.mueller@example.local" not in str(mem_entry)
        assert "1990-05-14" not in str(mem_entry)
        inv_entry = next(l for l in logs if l["action"] == "member.invite_create")
        assert inv_token not in str(inv_entry)
