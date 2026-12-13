"""Tests for R5: Birthdays & Anniversaries (celebrations, privacy/opt-out, schedule, iCal, reminders)."""
from datetime import date, datetime, timezone
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from core.reminders import get_reminder_settings, send_birthday_reminders
from core.security import create_access_token, get_password_hash
from models.club import Club, ClubSettings
from models.evening import Evening, RegularMember
from models.push import NotificationLog
from models.schedule import ScheduledEvening
from models.user import User, UserPasskey, UserRole
from services.celebrations import (
    celebration_date_for_year,
    celebration_window,
    collect_celebrations_in_window,
)


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    created_clubs: list[int] = []
    yield created_clubs
    db.query(ScheduledEvening).filter(ScheduledEvening.club_id == club.id).delete(synchronize_session=False)
    db.query(Evening).filter(Evening.club_id == club.id).delete(synchronize_session=False)
    db.query(NotificationLog).filter(
        NotificationLog.user_id.in_(db.query(User.id).filter(User.club_id == club.id))
    ).delete(synchronize_session=False)
    db.query(UserPasskey).filter(
        UserPasskey.user_id.in_(db.query(User.id).filter(User.club_id == club.id))
    ).delete(synchronize_session=False)
    db.query(User).filter(User.club_id == club.id).delete(synchronize_session=False)
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.query(ClubSettings).filter(ClubSettings.club_id == club.id).delete(synchronize_session=False)
    for oc_id in created_clubs:
        db.query(ScheduledEvening).filter(ScheduledEvening.club_id == oc_id).delete(synchronize_session=False)
        db.query(Evening).filter(Evening.club_id == oc_id).delete(synchronize_session=False)
        db.query(User).filter(User.club_id == oc_id).delete(synchronize_session=False)
        db.query(RegularMember).filter(RegularMember.club_id == oc_id).delete(synchronize_session=False)
        db.query(ClubSettings).filter(ClubSettings.club_id == oc_id).delete(synchronize_session=False)
        db.query(Club).filter(Club.id == oc_id).delete(synchronize_session=False)
    db.commit()


def _make_user_with_member(
    db: Session,
    club: Club,
    name: str,
    *,
    role: UserRole = UserRole.member,
    birth_date: date | None = None,
    joined_at: datetime | None = None,
    birthday_opt_out: bool = False,
    nickname: str | None = None,
) -> tuple[User, RegularMember, dict[str, str]]:
    rm = RegularMember(
        club_id=club.id,
        name=name,
        nickname=nickname,
        is_active=True,
        is_guest=False,
        birth_date=birth_date,
        joined_at=joined_at,
        birthday_opt_out=birthday_opt_out,
    )
    db.add(rm)
    db.flush()
    u = User(
        name=name,
        username=f"{name.lower().replace(' ', '_')}_{rm.id}",
        email=f"{name.lower().replace(' ', '_')}_{rm.id}@test.local",
        hashed_password=get_password_hash("secret123"),
        roles=[role.value],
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


class TestCelebrationCalculation:
    def test_leap_year_birthday_maps_to_feb_28_in_non_leap_year(self):
        bday = date(1992, 2, 29)
        assert celebration_date_for_year(bday, 2025) == date(2025, 2, 28)
        assert celebration_date_for_year(bday, 2024) == date(2024, 2, 29)

    def test_window_respects_prior_evening_and_cap(self):
        assert celebration_window(date(2026, 12, 18), date(2026, 12, 1)) == (date(2026, 12, 2), date(2026, 12, 18))
        assert celebration_window(date(2026, 12, 18), date(2026, 9, 1)) == (date(2026, 11, 18), date(2026, 12, 18))
        assert celebration_window(date(2026, 12, 18), None) == (date(2026, 12, 4), date(2026, 12, 18))

    def test_collect_celebrations_across_year_boundary_and_privacy(self, db: Session, club: Club):
        m1 = RegularMember(
            club_id=club.id,
            name="Max Mustermann",
            nickname="Mäx",
            is_active=True,
            is_guest=False,
            birth_date=date(1990, 12, 28),
            joined_at=datetime(2021, 1, 3, tzinfo=timezone.utc),
        )
        m2 = RegularMember(
            club_id=club.id,
            name="Geheim",
            is_active=True,
            is_guest=False,
            birth_date=date(1985, 1, 2),
            birthday_opt_out=True,
        )
        m3 = RegularMember(
            club_id=club.id,
            name="Gast",
            is_active=True,
            is_guest=True,
            birth_date=date(1995, 12, 30),
        )
        m4 = RegularMember(
            club_id=club.id,
            name="Ausgetreten",
            is_active=True,
            is_guest=False,
            deactivated_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
            birth_date=date(1995, 12, 31),
        )
        db.add_all([m1, m2, m3, m4])
        db.flush()
        items = collect_celebrations_in_window(
            [m1, m2, m3, m4],
            date(2026, 12, 20),
            date(2027, 1, 5),
            date(2026, 12, 28),
        )
        assert len(items) == 2
        assert items[0] == {
            "kind": "birthday",
            "member_id": m1.id,
            "member_name": "Mäx",
            "date": "2026-12-28",
            "month": 12,
            "day": 28,
            "is_today": True,
            "years": None,  # never expose birth year/age
            "is_milestone": False,
        }
        assert items[1] == {
            "kind": "anniversary",
            "member_id": m1.id,
            "member_name": "Mäx",
            "date": "2027-01-03",
            "month": 1,
            "day": 3,
            "is_today": False,
            "years": 6,
            "is_milestone": False,
        }


class TestPrivacyAndMemberEndpoints:
    def test_profile_updates_own_birthday_and_opt_out(self, client: TestClient, db: Session, club: Club):
        _, rm, headers = _make_user_with_member(db, club, "Lisa")
        resp = client.patch(
            "/api/v1/auth/profile",
            json={"birth_date": "1993-05-14", "birthday_opt_out": True},
            headers=headers,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["birth_date"] == "1993-05-14"
        assert data["birthday_opt_out"] is True

        me = client.get("/api/v1/auth/me", headers=headers).json()
        assert me["birth_date"] == "1993-05-14"
        assert me["birthday_opt_out"] is True

        # Future or pre-1900 birth dates are rejected
        bad = client.patch("/api/v1/auth/profile", json={"birth_date": "2099-01-01"}, headers=headers)
        assert bad.status_code == 400
        too_old = client.patch("/api/v1/auth/profile", json={"birth_date": "1899-12-31"}, headers=headers)
        assert too_old.status_code == 400

        # Clearing birth_date works
        cleared = client.patch("/api/v1/auth/profile", json={"birth_date": ""}, headers=headers)
        assert cleared.status_code == 200
        assert cleared.json()["birth_date"] is None

    def test_regular_members_hides_birth_date_from_non_admin_peers(self, client: TestClient, db: Session, club: Club):
        _, admin_rm, admin_headers = _make_user_with_member(
            db, club, "Admin", role=UserRole.admin, birth_date=date(1980, 4, 10)
        )
        _, peer_rm, peer_headers = _make_user_with_member(
            db, club, "Peer", role=UserRole.member, birth_date=date(1992, 6, 20), birthday_opt_out=True
        )
        # Peer sees their own birth_date, NOT Admin's birth_date
        peer_list = client.get("/api/v1/club/regular-members", headers=peer_headers).json()
        by_id = {m["id"]: m for m in peer_list}
        assert "birth_date" not in by_id[admin_rm.id]
        assert "birthday_opt_out" not in by_id[admin_rm.id]
        assert by_id[peer_rm.id]["birth_date"] == "1992-06-20"
        assert by_id[peer_rm.id]["birthday_opt_out"] is True

        # Admin sees everyone's birth_date and opt-out
        admin_list = client.get("/api/v1/club/regular-members", headers=admin_headers).json()
        admin_by_id = {m["id"]: m for m in admin_list}
        assert admin_by_id[peer_rm.id]["birth_date"] == "1992-06-20"
        assert admin_by_id[peer_rm.id]["birthday_opt_out"] is True

        # Non-admin cannot update peer's birth_date via PUT
        upd = client.put(
            f"/api/v1/club/regular-members/{admin_rm.id}",
            json={"name": "Admin", "birth_date": "1970-01-01", "birthday_opt_out": True},
            headers=peer_headers,
        )
        assert upd.status_code == 200
        db.refresh(admin_rm)
        assert admin_rm.birth_date == date(1980, 4, 10)
        assert admin_rm.birthday_opt_out is False

        # Admin can update birth_date and opt-out
        upd_admin = client.put(
            f"/api/v1/club/regular-members/{peer_rm.id}",
            json={"name": "Peer", "birth_date": "1992-06-21", "birthday_opt_out": False},
            headers=admin_headers,
        )
        assert upd_admin.status_code == 200
        assert upd_admin.json()["birth_date"] == "1992-06-21"
        assert upd_admin.json()["birthday_opt_out"] is False

    def test_merge_preserves_birth_date_and_opt_out(self, client: TestClient, db: Session, club: Club):
        _, admin_rm, admin_headers = _make_user_with_member(db, club, "Admin", role=UserRole.admin)
        keep = RegularMember(club_id=club.id, name="Keep", is_active=True, is_guest=False)
        discard = RegularMember(
            club_id=club.id,
            name="Discard",
            is_active=True,
            is_guest=True,
            birth_date=date(1991, 9, 12),
            birthday_opt_out=True,
        )
        db.add_all([keep, discard])
        db.commit()

        resp = client.post(
            f"/api/v1/club/regular-members/{discard.id}/merge-into/{keep.id}",
            headers=admin_headers,
        )
        assert resp.status_code == 200
        db.refresh(keep)
        assert keep.birth_date == date(1991, 9, 12)
        assert keep.birthday_opt_out is True

    def test_passkey_login_includes_birth_date_and_opt_out(self, client: TestClient, db: Session, club: Club):
        u, _, _ = _make_user_with_member(
            db, club, "PasskeyUser", birth_date=date(1988, 3, 19), birthday_opt_out=True
        )
        with patch("core.passkeys.finish_authentication", return_value=(u, None)):
            resp = client.post(
                "/api/v1/auth/passkeys/login/finish",
                json={"challenge_id": "dummy", "credential": {}},
            )
        assert resp.status_code == 200
        assert resp.json()["user"]["birth_date"] == "1988-03-19"
        assert resp.json()["user"]["birthday_opt_out"] is True


class TestCelebrationsApiScheduleEveningAndReminders:
    def test_club_celebrations_endpoint_isolation_and_opt_out(
        self, client: TestClient, db: Session, club: Club, cleanup
    ):
        _, _, headers = _make_user_with_member(
            db,
            club,
            "Lena",
            birth_date=date(1994, 5, 10),
            joined_at=datetime(2016, 5, 15, tzinfo=timezone.utc),
        )
        _make_user_with_member(
            db,
            club,
            "Versteckt",
            birth_date=date(1990, 5, 10),
            birthday_opt_out=True,
        )
        # Other club must never leak
        other = Club(name="Other Club", slug="other-club-celeb")
        db.add(other)
        db.commit()
        db.refresh(other)
        cleanup.append(other.id)
        _make_user_with_member(db, other, "Fremd", birth_date=date(1990, 5, 10))

        with patch("services.celebrations.wall_now", return_value=datetime(2026, 5, 10, 12, 0, tzinfo=timezone.utc)):
            resp = client.get("/api/v1/club/celebrations", headers=headers)
        assert resp.status_code == 200
        body = resp.json()
        assert [c["member_name"] for c in body["today"]] == ["Lena"]
        assert body["today"][0]["kind"] == "birthday"
        assert body["today"][0]["years"] is None
        assert len(body["upcoming"]) == 1
        assert body["upcoming"][0]["kind"] == "anniversary"
        assert body["upcoming"][0]["years"] == 10
        assert body["upcoming"][0]["is_milestone"] is True

    def test_schedule_evening_and_ical_include_celebrations_without_duplication(
        self, client: TestClient, db: Session, club: Club
    ):
        _, _, headers = _make_user_with_member(
            db,
            club,
            "Tim",
            birth_date=date(1991, 6, 10),
            joined_at=datetime(2021, 6, 20, tzinfo=timezone.utc),
        )
        _make_user_with_member(
            db,
            club,
            "Secret",
            birth_date=date(1988, 6, 11),
            birthday_opt_out=True,
        )
        se1 = ScheduledEvening(
            club_id=club.id,
            scheduled_at=datetime(2026, 6, 12, 19, 0, tzinfo=timezone.utc),
            venue="Bahnhof",
        )
        se2 = ScheduledEvening(
            club_id=club.id,
            scheduled_at=datetime(2026, 6, 26, 19, 0, tzinfo=timezone.utc),
            venue="Bahnhof",
        )
        db.add_all([se1, se2])
        db.commit()

        scheds = client.get("/api/v1/schedule/", headers=headers).json()
        by_id = {s["id"]: s for s in scheds}
        # June 10 birthday lands in se1 (June 12), NOT duplicated in se2 (June 26)
        assert [c["member_name"] for c in by_id[se1.id]["celebrations"]] == ["Tim"]
        assert by_id[se1.id]["celebrations"][0]["kind"] == "birthday"
        assert [c["kind"] for c in by_id[se2.id]["celebrations"]] == ["anniversary"]
        assert by_id[se2.id]["celebrations"][0]["years"] == 5

        # Personal iCal feed contains celebration line (RFC 5545 escapes commas), legacy club token does not
        personal_tok = client.get("/api/v1/schedule/ical-token", headers=headers).json()["ical_token"]
        ics = client.get(f"/api/v1/schedule/ical/{personal_tok}.ics").text.replace("\r\n ", "")
        assert "Tim (Geburtstag\\, 10.06.)" in ics
        assert "Secret (Geburtstag" not in ics

        db.add(ClubSettings(club_id=club.id, extra={"ical_token": "legacy-celeb-tok"}))
        db.commit()
        legacy_ics = client.get("/api/v1/schedule/ical/legacy-celeb-tok.ics").text.replace("\r\n ", "")
        assert "Tim" not in legacy_ics

    def test_active_evening_includes_celebrations(self, client: TestClient, db: Session, club: Club):
        _, _, headers = _make_user_with_member(db, club, "Klara", birth_date=date(1990, 7, 14))
        ev = Evening(club_id=club.id, date=datetime(2026, 7, 15, 20, 0, tzinfo=timezone.utc))
        db.add(ev)
        db.commit()

        data = client.get(f"/api/v1/evening/{ev.id}", headers=headers).json()
        assert len(data["celebrations"]) == 1
        assert data["celebrations"][0]["member_name"] == "Klara"

    def test_birthday_reminder_job(self, client: TestClient, db: Session, club: Club):
        u, _, admin_headers = _make_user_with_member(
            db, club, "Admin", role=UserRole.admin, birth_date=date(1989, 8, 10)
        )
        se = ScheduledEvening(
            club_id=club.id,
            scheduled_at=datetime(2026, 8, 11, 20, 0, tzinfo=timezone.utc),
        )
        db.add(se)
        db.add(ClubSettings(club_id=club.id, extra={"reminders": {"birthday_reminder": {"enabled": True, "days_before": 1}}}))
        db.commit()

        settings = get_reminder_settings(club)
        assert settings["birthday_reminder"]["enabled"] is True

        with patch("core.reminders.notify_user", return_value=True) as mock_notify:
            sent = send_birthday_reminders(db, club, settings, date(2026, 8, 10))
        assert sent == 1
        assert mock_notify.call_count == 1
        _, _, title, body, url = mock_notify.call_args[0]
        assert "Geburtstage" in title
        assert "Admin" in body
        assert f"/#schedule?event={se.id}" == url

        # Disabled -> 0
        assert send_birthday_reminders(db, club, {"birthday_reminder": {"enabled": False}}, date(2026, 8, 10)) == 0

        # Admin can patch birthday_reminder via /club/reminder-settings
        patch_resp = client.patch(
            "/api/v1/club/reminder-settings",
            json={"birthday_reminder": {"enabled": True, "days_before": 2}},
            headers=admin_headers,
        )
        assert patch_resp.status_code == 200
        assert client.get("/api/v1/club/reminder-settings", headers=admin_headers).json()["birthday_reminder"] == {
            "enabled": True,
            "days_before": 2,
        }
