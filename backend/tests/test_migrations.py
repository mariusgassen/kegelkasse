"""Regression tests ensuring the Alembic migration graph stays linear and collision-free."""
import warnings
from datetime import date
from pathlib import Path

import sqlalchemy as sa
from alembic.config import Config
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory


def _load_script_directory() -> tuple[ScriptDirectory, list[warnings.WarningMessage]]:
    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        sd = ScriptDirectory.from_config(cfg)
        # Touch head/revision walk inside the warning trap to surface any lazy duplicate checks.
        _ = list(sd.walk_revisions())
    return sd, caught


def test_alembic_has_single_head_and_unique_revisions():
    sd, caught = _load_script_directory()

    duplicate_warnings = [str(w.message) for w in caught if "present more than once" in str(w.message)]
    assert not duplicate_warnings, f"Duplicate Alembic revision warning(s): {duplicate_warnings}"

    heads = sd.get_heads()
    assert len(heads) == 1, f"Expected single Alembic head, got: {heads}"

    seen_revisions: set[str] = set()
    for rev in sd.walk_revisions():
        assert rev.revision not in seen_revisions, f"Duplicate revision ID: {rev.revision}"
        seen_revisions.add(rev.revision)
        filename = Path(rev.path).name
        assert filename.startswith(f"{rev.revision}_"), (
            f"Migration filename {filename!r} does not start with revision ID {rev.revision!r}"
        )


def test_pin_history_is_recovered_from_the_audit_log():
    sd, _ = _load_script_directory()
    spells = sd.get_revision("108").module.past_spells
    d = date
    nobody, tina, udo, eva = (None, "?"), (1, "Tina"), (2, "Udo"), (3, "Eva")
    # Tina had it before the log began, Udo left with it, then Eva got it and still has it
    changes = [(d(2025, 1, 10), tina, udo), (d(2026, 1, 9), nobody, eva)]
    assert spells(changes, 3, d(2026, 1, 9), {2: d(2025, 6, 30)}) == [
        (1, "Tina", None, d(2025, 1, 10)), (2, "Udo", d(2025, 1, 10), d(2025, 6, 30))]
    # Corrected on the same day; taken over later by a president game, which leaves no entry
    changes = [(d(2025, 1, 10), nobody, tina), (d(2025, 1, 10), tina, udo), (d(2025, 2, 1), udo, udo)]
    assert spells(changes, 3, d(2026, 1, 9), {}) == [(2, "Udo", d(2025, 1, 10), d(2026, 1, 9))]
    assert spells([], 3, None, {}) == []


def test_pin_history_migration_runs():
    sd, _ = _load_script_directory()
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        for sql in (
            "CREATE TABLE regular_member (id INTEGER PRIMARY KEY, deactivated_at DATETIME)",
            "CREATE TABLE club_pin (id INTEGER PRIMARY KEY, club_id INTEGER, holder_regular_member_id INTEGER, assigned_at DATETIME)",
            "CREATE TABLE audit_log (id INTEGER PRIMARY KEY, club_id INTEGER, entity_type VARCHAR, entity_id INTEGER, "
            "before_data JSON, after_data JSON, created_at DATETIME)",
            "INSERT INTO regular_member VALUES (1, '2025-06-30 00:00:00')",
            "INSERT INTO club_pin VALUES (7, 1, NULL, NULL)",
            """INSERT INTO audit_log VALUES (1, 1, 'club_pin', 7, '{"holder_regular_member_id": null}',
               '{"holder_regular_member_id": 1, "holder_name": "Tina"}', '2025-01-10 20:00:00')""",
        ):
            conn.exec_driver_sql(sql)
        with Operations.context(MigrationContext.configure(conn)):
            sd.get_revision("108").module.upgrade()
        rows = conn.exec_driver_sql('SELECT pin_id, regular_member_id, name, start, "end" FROM club_pin_holder').all()
    assert rows == [(7, 1, "Tina", "2025-01-10", "2025-06-30")]
