"""
Tests for the initial seed script (app/scripts/create_admin.py).

`docker/entrypoint.sh` runs this on every container start, so a mismatch between its DEFAULT_*
tuples and the models they construct breaks production boot — not just a test. That is exactly what
happened when `PenaltyType.sort_order` was dropped: the script still passed the keyword, and the
only thing that caught it was the e2e job.
"""

import pytest

from core.config import settings
from models.club import Club, ClubSettings
from models.game import GameTemplate, WinnerType
from models.penalty import PenaltyType
from models.user import User, UserRole


class TestSeedDefaults:
    def test_default_penalty_types_construct(self):
        from app.scripts.create_admin import DEFAULT_PENALTY_TYPES

        assert DEFAULT_PENALTY_TYPES
        for icon, name, amount in DEFAULT_PENALTY_TYPES:
            pt = PenaltyType(club_id=1, icon=icon, name=name, default_amount=amount)
            assert pt.name == name

    def test_default_game_templates_construct(self):
        from app.scripts.create_admin import DEFAULT_GAME_TEMPLATES

        assert DEFAULT_GAME_TEMPLATES
        for name, desc, wtype, is_opener, penalty, order in DEFAULT_GAME_TEMPLATES:
            gt = GameTemplate(
                club_id=1, name=name, description=desc, winner_type=WinnerType(wtype),
                is_opener=is_opener, default_loser_penalty=penalty, sort_order=order,
            )
            assert gt.name == name


class TestSeed:
    """`seed` runs on every container start and must never fail on an existing installation."""

    @pytest.fixture(autouse=True)
    def cleanup(self, db):
        yield
        db.rollback()
        club = db.query(Club).filter(Club.slug == "kegelkasse").first()
        db.query(User).filter(User.name == "Admin").delete(synchronize_session=False)
        if club:
            for model in (PenaltyType, GameTemplate, ClubSettings):
                db.query(model).filter(model.club_id == club.id).delete(synchronize_session=False)
            db.delete(club)
        db.commit()

    def _operators(self, db):
        return [u for u in db.query(User).filter(User.name == "Admin").all() if u.is_superadmin]

    def test_fresh_setup_creates_club_and_operator(self, db):
        from app.scripts.create_admin import seed

        seed(db)

        assert db.query(Club).filter(Club.slug == "kegelkasse").count() == 1
        [admin] = self._operators(db)
        assert admin.email == settings.FIRST_SUPERADMIN_EMAIL.lower()

    def test_second_run_is_a_no_op(self, db):
        from app.scripts.create_admin import seed

        seed(db)
        seed(db)

        assert db.query(Club).filter(Club.slug == "kegelkasse").count() == 1
        assert len(self._operators(db)) == 1

    def test_operator_without_address_gets_configured_login_as_username(self, db):
        """Migration 087 cleared `@kegelkasse.internal` addresses — the operator must not be locked out."""
        from app.scripts.create_admin import seed

        seed(db)
        [admin] = self._operators(db)
        admin.email = None
        db.commit()

        seed(db)

        assert db.query(Club).filter(Club.slug == "kegelkasse").count() == 1
        db.refresh(admin)
        assert admin.email is None
        assert admin.username == settings.FIRST_SUPERADMIN_EMAIL.lower()

    def test_existing_username_is_kept(self, db):
        from app.scripts.create_admin import seed

        seed(db)
        [admin] = self._operators(db)
        admin.email = None
        admin.username = "chef"
        db.commit()

        seed(db)

        db.refresh(admin)
        assert admin.username == "chef"

    def test_existing_club_is_reused(self, db):
        from app.scripts.create_admin import seed

        db.add(Club(name="Kegelkasse", slug="kegelkasse"))
        db.commit()

        seed(db)

        club = db.query(Club).filter(Club.slug == "kegelkasse").one()
        [admin] = self._operators(db)
        assert admin.club_id == club.id
        assert admin.roles == [UserRole.superadmin.value]
