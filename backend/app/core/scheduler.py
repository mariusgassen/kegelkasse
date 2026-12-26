"""APScheduler setup — daily reminder and database backup jobs."""
import logging
from datetime import datetime, timedelta, timezone

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

scheduler = AsyncIOScheduler()


def start_scheduler() -> None:
    scheduler.add_job(run_daily_reminders, CronTrigger(hour=9, minute=0), id="daily_reminders", replace_existing=True)
    scheduler.add_job(run_daily_digests, CronTrigger(hour=8, minute=0), id="daily_digests", replace_existing=True)
    scheduler.add_job(run_refresh_token_purge, CronTrigger(hour=3, minute=30),
                      id="refresh_token_purge", replace_existing=True)

    # A plain function, so it runs in a thread: sending the pushes must not hold up the app
    scheduler.add_job(run_publish_announcements, CronTrigger(minute="*"),
                      id="publish_announcements", replace_existing=True)
    logging.getLogger("apscheduler.executors.default").setLevel(logging.WARNING)  # else two lines a minute

    # Also right after the start, so a longer horizon or a missed night shows up without waiting.
    scheduler.add_job(run_extend_evening_series, CronTrigger(hour=4, minute=0),
                      next_run_time=datetime.now(timezone.utc) + timedelta(seconds=10),
                      id="extend_evening_series", replace_existing=True)

    from core.config import settings
    # One-off: announce this version by push if it is a new release (see core/releases.py).
    scheduler.add_job(run_release_announcement, "date",
                      run_date=datetime.now(timezone.utc) + timedelta(seconds=settings.RELEASE_ANNOUNCE_DELAY_SECONDS),
                      id="release_announcement", replace_existing=True)

    if settings.BACKUP_SCHEDULE:
        try:
            trigger = CronTrigger.from_crontab(settings.BACKUP_SCHEDULE)
            scheduler.add_job(run_scheduled_backup, trigger, id="db_backup", replace_existing=True)
            logger.info(f"Backup job scheduled: {settings.BACKUP_SCHEDULE}")
        except Exception as e:
            logger.warning(f"Invalid BACKUP_SCHEDULE '{settings.BACKUP_SCHEDULE}': {e} — backup job not scheduled")

    scheduler.start()
    logger.info("Scheduler started — daily reminders at 09:00, digests at 08:00")


def stop_scheduler() -> None:
    scheduler.shutdown(wait=False)
    logger.info("Scheduler stopped")


def claim_job_run(db: Session, job_id: str, now: datetime | None = None) -> bool:
    """True for exactly one app instance per job and minute.

    Two instances can overlap during a deploy, and each has its own scheduler. The row is locked
    while compared, so only the first one runs a job that must not happen twice.
    """
    from models.app_state import AppState
    key = f"job_run:{job_id}"
    slot = (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M")
    row = db.query(AppState).filter(AppState.key == key).with_for_update().first()
    if row is None:
        db.add(AppState(key=key, value=slot))
        try:
            db.commit()
        except IntegrityError:  # another instance has just claimed the first run
            db.rollback()
            return False
        return True
    if row.value >= slot:
        db.rollback()
        return False
    row.value = slot
    db.commit()
    return True


async def run_scheduled_backup() -> None:
    """Entry point for the scheduled pgbackrest full backup job."""
    from core.database import SessionLocal
    from services.backup import run_backup
    with SessionLocal() as db:
        if not claim_job_run(db, "db_backup"):
            logger.info("Scheduled backup already started by another instance")
            return
    logger.info("Running scheduled pgbackrest full backup")
    try:
        await run_backup("full")
        logger.info("Scheduled pgbackrest backup completed")
    except Exception as e:
        logger.error(f"Scheduled backup failed: {e}")


async def run_daily_reminders() -> None:
    """Entry point for the daily reminder job — runs all reminder checks."""
    from core.database import SessionLocal
    from core.reminders import send_all_reminders
    with SessionLocal() as db:
        if not claim_job_run(db, "daily_reminders"):
            logger.info("Daily reminders already sent by another instance")
            return
        logger.info("Running daily reminders")
        await send_all_reminders(db)
    logger.info("Daily reminders complete")


async def run_refresh_token_purge() -> None:
    """Entry point for the nightly cleanup of dead refresh-token rows."""
    from core.database import SessionLocal
    from core.refresh import purge_expired
    with SessionLocal() as db:
        purge_expired(db)


def run_publish_announcements() -> None:
    """Entry point for publishing the announcements whose time has come."""
    from core.database import SessionLocal
    from services.announcements import publish_due
    with SessionLocal() as db:
        publish_due(db)


async def run_extend_evening_series() -> None:
    """Entry point for the nightly top-up of recurring evenings."""
    from core.database import SessionLocal
    from services.evening_series import extend_all_series
    with SessionLocal() as db:
        logger.info("Evening series extended: %d new evenings", extend_all_series(db))


async def run_release_announcement() -> None:
    """Entry point for the post-start release announcement push."""
    from core.database import SessionLocal
    from core.releases import announce_release, current_version
    try:
        with SessionLocal() as db:
            announce_release(db, current_version())
    except Exception as e:
        logger.error(f"Release announcement failed: {e}")


async def run_daily_digests() -> None:
    """Entry point for the daily digest job — sends due personalized digests."""
    from core.database import SessionLocal
    from core.digest import send_all_digests
    with SessionLocal() as db:
        if not claim_job_run(db, "daily_digests"):
            logger.info("Daily digests already sent by another instance")
            return
        logger.info("Running daily digests")
        await send_all_digests(db)
    logger.info("Daily digests complete")
