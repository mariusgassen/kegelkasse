"""Scheduled jobs run once, even while two app instances overlap during a deploy."""
import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest

from core import scheduler
from models.app_state import AppState

NOW = datetime(2026, 12, 26, 9, 0, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def cleanup(db):
    yield
    db.query(AppState).delete(synchronize_session=False)
    db.commit()


class TestClaimJobRun:
    def test_only_the_first_instance_gets_the_run(self, db):
        assert scheduler.claim_job_run(db, "job", NOW) is True
        assert scheduler.claim_job_run(db, "job", NOW + timedelta(milliseconds=300)) is False

    def test_next_run_is_claimed_again(self, db):
        scheduler.claim_job_run(db, "job", NOW)
        assert scheduler.claim_job_run(db, "job", NOW + timedelta(days=1)) is True
        assert scheduler.claim_job_run(db, "job", NOW + timedelta(days=1)) is False

    def test_jobs_do_not_block_each_other(self, db):
        assert scheduler.claim_job_run(db, "job", NOW) is True
        assert scheduler.claim_job_run(db, "other", NOW) is True


@pytest.mark.parametrize("entry_point, work", [
    (scheduler.run_daily_reminders, "core.reminders.send_all_reminders"),
    (scheduler.run_daily_digests, "core.digest.send_all_digests"),
    (scheduler.run_scheduled_backup, "services.backup.run_backup"),
])
@pytest.mark.parametrize("claimed, calls", [(True, 1), (False, 0)])
def test_job_only_works_when_claimed(entry_point, work, claimed, calls):
    with patch(work, new_callable=AsyncMock) as job, \
            patch("core.database.SessionLocal"), \
            patch("core.scheduler.claim_job_run", return_value=claimed):
        asyncio.run(entry_point())
    assert job.await_count == calls
