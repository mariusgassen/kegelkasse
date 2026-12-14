"""Regression tests ensuring the Alembic migration graph stays linear and collision-free."""
import warnings
from pathlib import Path

from alembic.config import Config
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
