"""
Bootstrap script — creates the first superadmin user, default club,
and seeds the club with default penalty types and game templates.
Run via: python -m app.scripts.create_admin
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "../../.."))

from core.database import SessionLocal
from core.security import get_password_hash
from core.config import settings
from models.user import User, UserRole
from models.club import Club, ClubSettings
from models.penalty import PenaltyType
from models.game import GameTemplate, WinnerType

# Penalty types have no sort order — they are listed by amount, then name.
DEFAULT_PENALTY_TYPES = [
    ("⏰", "Zu spät", 0.50),
    ("🚫", "Gosse", 0.10),
    ("💥", "Bande", 0.50),
]

DEFAULT_GAME_TEMPLATES = [
    # name, description, winner_type, is_opener, default_loser_penalty, sort_order
    ("Große Hausnummer", "Eröffnungsspiel", "individual", True, 1.00, 0),
    ("Kleine Hausnummer", "Kleines Hausspiel", "individual", False, 0.50, 1),
    ("Fass", "Alle Kegel auf einmal abräumen", "team", False, 0.50, 2),
    ("Bunkern", "Verteidigungs-Kegelspiel", "team", False, 0.50, 3),
    ("Fußball", "Team-Spiel mit Fußball-Regeln", "team", False, 0.50, 4),
    ("Klassisch", "Standard-Kegelrunde", "individual", False, 0.00, 5),
]


def _restore_login(db, admin: User) -> None:
    """Keep the bootstrapped operator able to sign in.

    Migration 087 cleared generated ``@kegelkasse.internal`` addresses, which also removed the
    login of an operator created with such a FIRST_SUPERADMIN_EMAIL (it never had a username).
    The configured address becomes their username, so the same login keeps working without a
    fake email address coming back.
    """
    identifier = settings.FIRST_SUPERADMIN_EMAIL.strip().lower()
    if admin.email or admin.username or not identifier:
        return
    if db.query(User.id).filter(User.username == identifier).first():
        return
    admin.username = identifier
    db.commit()
    print(f"✅ Restored operator login: {identifier}")


def seed(db) -> None:
    """Create the first operator and default club — once. Safe to run on every start."""
    admins = sorted((u for u in db.query(User).all() if u.is_superadmin), key=lambda u: u.id)
    if admins:
        _restore_login(db, admins[0])
        print("Superadmin already exists")
        return

    club = db.query(Club).filter(Club.slug == "kegelkasse").first()
    if club is None:
        club = Club(name="Kegelkasse", slug="kegelkasse")
        db.add(club)
        db.flush()

        # Club settings with default brand colors
        db.add(ClubSettings(
            club_id=club.id,
            home_venue="Altes Schalthaus, Darmstadt",
            primary_color="#e8a020",
            secondary_color="#6b7c5a"
        ))

        # Default penalty types
        for icon, name, amount in DEFAULT_PENALTY_TYPES:
            db.add(PenaltyType(club_id=club.id, icon=icon, name=name, default_amount=amount))

        # Default game templates
        for name, desc, wtype, is_opener, penalty, order in DEFAULT_GAME_TEMPLATES:
            db.add(GameTemplate(
                club_id=club.id, name=name, description=desc,
                winner_type=WinnerType(wtype), is_opener=is_opener,
                default_loser_penalty=penalty, sort_order=order
            ))
        print(f"✅ Created club: {club.name}, seeded {len(DEFAULT_PENALTY_TYPES)} penalty types, "
              f"{len(DEFAULT_GAME_TEMPLATES)} game templates")

    # Superadmin
    db.add(User(
        email=settings.FIRST_SUPERADMIN_EMAIL.strip().lower(),
        name="Admin",
        hashed_password=get_password_hash(settings.FIRST_SUPERADMIN_PASSWORD),
        roles=[UserRole.superadmin.value],
        club_id=club.id
    ))
    db.commit()
    print(f"✅ Created superadmin: {settings.FIRST_SUPERADMIN_EMAIL}")


def main():
    db = SessionLocal()
    try:
        seed(db)
    finally:
        db.close()


if __name__ == "__main__":
    main()
