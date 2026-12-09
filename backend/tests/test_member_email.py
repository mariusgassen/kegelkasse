"""Contact email on roster entries: only club admins see and change it."""
import pytest
from sqlalchemy.orm import Session

from core.email import normalize_contact_email, real_email
from core.security import create_access_token, get_password_hash
from models.club import Club
from models.evening import RegularMember
from models.user import User, UserRole

URL = "/api/v1/club/regular-members"


@pytest.fixture(autouse=True)
def cleanup(db: Session, club: Club):
    yield
    db.rollback()
    db.query(User).filter(User.club_id == club.id).update({User.regular_member_id: None})
    db.query(RegularMember).filter(RegularMember.club_id == club.id).delete(synchronize_session=False)
    db.commit()


@pytest.fixture()
def admin_headers(db: Session, club: Club):
    u = User(email="admin-email@test.de", name="Admin", hashed_password=get_password_hash("x"),
             role=UserRole.admin, club_id=club.id, is_active=True)
    db.add(u)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token({'sub': str(u.id)})}"}


def _guest(db: Session, club: Club, **kw) -> RegularMember:
    m = RegularMember(club_id=club.id, name="Anna Gast", is_guest=True, is_active=True, **kw)
    db.add(m)
    db.commit()
    db.refresh(m)
    return m


class TestEmailHelpers:
    def test_normalize(self):
        assert normalize_contact_email("  Anna@Example.COM ") == "anna@example.com"
        assert normalize_contact_email("") is None
        assert normalize_contact_email(None) is None

    @pytest.mark.parametrize("bad", ["no-at", "a@b", "x y@z.de", "member_1@kegelkasse.internal"])
    def test_normalize_rejects(self, bad):
        with pytest.raises(ValueError):
            normalize_contact_email(bad)

    def test_real_email_hides_placeholders(self):
        assert real_email("member_1@kegelkasse.internal") is None
        assert real_email("a@b.de") == "a@b.de"
        assert real_email(None) is None


class TestMemberEmail:
    def test_admin_sees_email_member_does_not(self, client, db, club, admin_headers, auth_headers):
        _guest(db, club, email="anna@example.com")
        admin_row = client.get(URL, headers=admin_headers).json()[0]
        assert admin_row["email"] == "anna@example.com"
        member_row = client.get(URL, headers=auth_headers).json()[0]
        assert "email" not in member_row and "account_email" not in member_row

    def test_admin_sets_and_clears_email(self, client, db, club, admin_headers):
        m = _guest(db, club)
        r = client.put(f"{URL}/{m.id}", headers=admin_headers,
                       json={"name": "Anna Gast", "is_guest": True, "email": " Anna@Example.com "})
        assert r.status_code == 200
        assert r.json()["email"] == "anna@example.com"
        # omitted = unchanged
        r = client.put(f"{URL}/{m.id}", headers=admin_headers, json={"name": "Anna G.", "is_guest": True})
        assert r.json()["email"] == "anna@example.com"
        # empty = removed
        r = client.put(f"{URL}/{m.id}", headers=admin_headers,
                       json={"name": "Anna G.", "is_guest": True, "email": ""})
        assert r.json()["email"] is None

    def test_invalid_or_placeholder_address_is_400(self, client, db, club, admin_headers):
        m = _guest(db, club)
        for bad in ("nope", "member_1@kegelkasse.internal"):
            r = client.put(f"{URL}/{m.id}", headers=admin_headers,
                           json={"name": "Anna Gast", "is_guest": True, "email": bad})
            assert r.status_code == 400

    def test_member_cannot_set_email(self, client, db, club, auth_headers):
        m = _guest(db, club)
        r = client.put(f"{URL}/{m.id}", headers=auth_headers,
                       json={"name": "Anna Gast", "is_guest": True, "email": "x@example.com"})
        assert r.status_code == 200
        db.refresh(m)
        assert m.email is None

    def test_create_with_email_as_admin(self, client, admin_headers):
        r = client.post(URL, headers=admin_headers, json={"name": "Neu Gast", "is_guest": True, "email": "neu@example.com"})
        assert r.status_code == 200
        assert r.json()["email"] == "neu@example.com"

    def _with_account(self, db, club, email="real@example.com"):
        m = _guest(db, club)
        m.is_guest = False
        acct = User(email=email, name="Acc", hashed_password="x", role=UserRole.member,
                    club_id=club.id, is_active=True, regular_member_id=m.id)
        db.add(acct)
        db.commit()
        return m, acct

    def test_one_address_for_people_with_account(self, client, db, club, admin_headers):
        """With an account the field is the login address — no second address field."""
        m, acct = self._with_account(db, club)
        row = next(r for r in client.get(URL, headers=admin_headers).json() if r["id"] == m.id)
        assert row["email"] == "real@example.com"
        assert "account_email" not in row
        r = client.put(f"{URL}/{m.id}", headers=admin_headers,
                       json={"name": m.name, "is_guest": False, "email": "neu@example.com"})
        assert r.status_code == 200
        assert r.json()["email"] == "neu@example.com"
        db.refresh(acct)
        db.refresh(m)
        assert acct.email == "neu@example.com"
        assert m.email is None

    def test_placeholder_account_shows_empty_and_clearing_restores_placeholder(self, client, db, club, admin_headers):
        m, acct = self._with_account(db, club, email="member_ab@kegelkasse.internal")
        row = next(r for r in client.get(URL, headers=admin_headers).json() if r["id"] == m.id)
        assert row["email"] is None
        client.put(f"{URL}/{m.id}", headers=admin_headers, json={"name": m.name, "email": "x@example.com"})
        r = client.put(f"{URL}/{m.id}", headers=admin_headers, json={"name": m.name, "email": ""})
        assert r.json()["email"] is None
        db.refresh(acct)
        assert acct.email.endswith("@kegelkasse.internal")

    def test_address_of_another_account_is_400(self, client, db, club, admin_headers):
        m, _ = self._with_account(db, club)
        r = client.put(f"{URL}/{m.id}", headers=admin_headers,
                       json={"name": m.name, "email": "admin-email@test.de"})
        assert r.status_code == 400

    def test_unauthenticated_is_401(self, client):
        assert client.get(URL).status_code == 401
