"""Königs-Tippspiel helpers: lock rules, serialization, Wrapped bonus points, and career badges."""
from typing import Iterable, Optional

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from models.club import ClubSettings
from models.evening import Evening, KingPrediction, RegularMember
from models.schedule import ScheduledEvening

POINTS_PER_KING_HIT = 3


def king_tips_enabled(db: Session, club_id: Optional[int]) -> bool:
    """Whether the club plays the Königs-Tippspiel. Opt-in: off until an admin switches it on."""
    s = db.query(ClubSettings).filter(ClubSettings.club_id == club_id).first()
    return bool(s and (s.extra or {}).get("king_tips_enabled") is True)


def member_display_name(m: Optional[RegularMember]) -> str:
    if m is None:
        return "?"
    return m.nickname or m.name


def is_prediction_locked_for_evening(evening: Evening) -> bool:
    """Predictions lock as soon as the evening closes, any opener game starts/finishes, or a king is crowned."""
    if evening.is_closed:
        return True
    if any(p.is_king for p in evening.players):
        return True
    return any(
        bool(g.is_opener) and not bool(g.is_deleted) and g.status in ("running", "finished")
        for g in evening.games
    )


def _is_valid_prediction_target(
    db: Session,
    *,
    club_id: int,
    predicted_member_id: int,
    evening: Optional[Evening],
) -> Optional[RegularMember]:
    """Validate pick against the same roster shown in the UI: active non-guest members or tonight's evening players."""
    target = db.query(RegularMember).filter(
        RegularMember.id == predicted_member_id,
        RegularMember.club_id == club_id,
    ).first()
    if not target:
        return None
    if evening is not None:
        evening_member_ids = {p.regular_member_id for p in evening.players if p.regular_member_id is not None}
        if target.id in evening_member_ids:
            return target
    if target.is_active and not target.is_guest and target.deactivated_at is None:
        return target
    return None


def upsert_king_prediction(
    db: Session,
    *,
    club_id: int,
    predictor_member_id: Optional[int],
    predicted_member_id: int,
    user_id: int,
    evening: Optional[Evening] = None,
    scheduled_evening: Optional[ScheduledEvening] = None,
) -> dict:
    """Create or update a member's king prediction before the opening game starts."""
    if predictor_member_id is None:
        raise HTTPException(400, "No roster entry linked to your account")
    if evening is not None and is_prediction_locked_for_evening(evening):
        raise HTTPException(409, "King predictions are locked once the opening game starts")

    target = _is_valid_prediction_target(
        db,
        club_id=club_id,
        predicted_member_id=predicted_member_id,
        evening=evening,
    )
    if not target:
        raise HTTPException(404, "Member not found")

    if evening is not None:
        existing = db.query(KingPrediction).filter(
            KingPrediction.evening_id == evening.id,
            KingPrediction.predictor_member_id == predictor_member_id,
        ).first()
        if existing is None and evening.scheduled_evening_id is not None:
            orphan = db.query(KingPrediction).filter(
                KingPrediction.scheduled_evening_id == evening.scheduled_evening_id,
                KingPrediction.evening_id.is_(None),
                KingPrediction.predictor_member_id == predictor_member_id,
            ).first()
            if orphan is not None:
                orphan.evening_id = evening.id
                existing = orphan
    elif scheduled_evening is not None:
        existing = db.query(KingPrediction).filter(
            KingPrediction.scheduled_evening_id == scheduled_evening.id,
            KingPrediction.predictor_member_id == predictor_member_id,
        ).first()
    else:
        raise HTTPException(400, "Missing evening or scheduled_evening context")

    if existing:
        existing.predicted_member_id = target.id
    else:
        sched_link_id: Optional[int] = (
            scheduled_evening.id if scheduled_evening is not None
            else (evening.scheduled_evening_id if evening is not None else None)
        )
        # If an earlier evening from the same schedule slot already holds the schedule-member slot,
        # link this second evening solely by evening_id so it doesn't collide on uq_king_pred_schedule_member.
        if evening is not None and sched_link_id is not None:
            prior = db.query(KingPrediction.id).filter(
                KingPrediction.scheduled_evening_id == sched_link_id,
                KingPrediction.predictor_member_id == predictor_member_id,
            ).first()
            if prior is not None:
                sched_link_id = None
        db.add(KingPrediction(
            club_id=club_id,
            scheduled_evening_id=sched_link_id,
            evening_id=evening.id if evening is not None else None,
            predictor_member_id=predictor_member_id,
            predicted_member_id=target.id,
            created_by_user_id=user_id,
        ))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        q = db.query(KingPrediction).filter(KingPrediction.predictor_member_id == predictor_member_id)
        if evening is not None:
            row = q.filter(KingPrediction.evening_id == evening.id).first()
            if row is None and evening.scheduled_evening_id is not None:
                row = q.filter(
                    KingPrediction.scheduled_evening_id == evening.scheduled_evening_id,
                    KingPrediction.evening_id.is_(None),
                ).first()
                if row is not None:
                    row.evening_id = evening.id
        else:
            row = q.filter(KingPrediction.scheduled_evening_id == scheduled_evening.id).first()  # type: ignore[union-attr]
        if row is None:
            raise HTTPException(409, "Could not save king prediction")
        row.predicted_member_id = target.id
        db.commit()
    return build_prediction_context(
        db,
        club_id=club_id,
        my_member_id=predictor_member_id,
        evening=evening,
        scheduled_evening=scheduled_evening,
    )


def remove_king_prediction(
    db: Session,
    *,
    club_id: int,
    predictor_member_id: Optional[int],
    evening: Optional[Evening] = None,
    scheduled_evening: Optional[ScheduledEvening] = None,
) -> dict:
    """Withdraw the member's king prediction before the opening game starts."""
    if predictor_member_id is None:
        raise HTTPException(400, "No roster entry linked to your account")
    if evening is not None and is_prediction_locked_for_evening(evening):
        raise HTTPException(409, "King predictions are locked once the opening game starts")

    q = db.query(KingPrediction).filter(
        KingPrediction.club_id == club_id,
        KingPrediction.predictor_member_id == predictor_member_id,
    )
    if evening is not None:
        q = q.filter(KingPrediction.evening_id == evening.id)
    elif scheduled_evening is not None:
        q = q.filter(KingPrediction.scheduled_evening_id == scheduled_evening.id)
    q.delete(synchronize_session=False)
    db.commit()
    return build_prediction_context(
        db,
        club_id=club_id,
        my_member_id=predictor_member_id,
        evening=evening,
        scheduled_evening=scheduled_evening,
    )


def evening_king_member_id(evening: Evening) -> Optional[int]:
    """Return the crowned king's ``regular_member_id`` for this evening, or ``None`` if none/guest-only."""
    king = next((p for p in evening.players if p.is_king), None)
    return king.regular_member_id if king else None


def build_prediction_context(
    db: Session,
    *,
    club_id: int,
    my_member_id: Optional[int],
    evening: Optional[Evening] = None,
    scheduled_evening: Optional[ScheduledEvening] = None,
) -> dict:
    """Serialize Tippspiel state for either a live/closed evening or an upcoming scheduled evening."""
    locked = is_prediction_locked_for_evening(evening) if evening is not None else False
    actual_king_member_id: Optional[int] = None
    actual_king_name: Optional[str] = None
    if evening is not None:
        king_player = next((p for p in evening.players if p.is_king), None)
        if king_player is not None:
            actual_king_member_id = king_player.regular_member_id
            actual_king_name = (
                member_display_name(king_player.regular_member)
                if king_player.regular_member is not None
                else king_player.name
            )

    if evening is not None:
        rows = (
            db.query(KingPrediction)
            .filter(KingPrediction.club_id == club_id, KingPrediction.evening_id == evening.id)
            .order_by(KingPrediction.created_at.asc(), KingPrediction.id.asc())
            .all()
        )
    elif scheduled_evening is not None:
        rows = (
            db.query(KingPrediction)
            .filter(
                KingPrediction.club_id == club_id,
                KingPrediction.scheduled_evening_id == scheduled_evening.id,
            )
            .order_by(KingPrediction.created_at.asc(), KingPrediction.id.asc())
            .all()
        )
    else:
        rows = []

    member_ids = {r.predictor_member_id for r in rows} | {r.predicted_member_id for r in rows}
    members_by_id: dict[int, RegularMember] = {}
    if member_ids:
        for m in db.query(RegularMember).filter(RegularMember.id.in_(member_ids)).all():
            members_by_id[m.id] = m

    my_prediction = None
    revealed_predictions = []

    for r in rows:
        predictor_name = member_display_name(members_by_id.get(r.predictor_member_id))
        predicted_name = member_display_name(members_by_id.get(r.predicted_member_id))
        is_correct: Optional[bool] = (
            r.predicted_member_id == actual_king_member_id
            if actual_king_member_id is not None
            else None
        )
        if my_member_id is not None and r.predictor_member_id == my_member_id:
            my_prediction = {
                "predicted_member_id": r.predicted_member_id,
                "predicted_name": predicted_name,
                "is_correct": is_correct,
            }
        if locked:
            revealed_predictions.append({
                "id": r.id,
                "predictor_member_id": r.predictor_member_id,
                "predictor_name": predictor_name,
                "predicted_member_id": r.predicted_member_id,
                "predicted_name": predicted_name,
                "is_correct": is_correct,
            })

    return {
        "evening_id": evening.id if evening is not None else None,
        "scheduled_evening_id": (
            scheduled_evening.id if scheduled_evening is not None
            else (evening.scheduled_evening_id if evening is not None else None)
        ),
        "locked": locked,
        "points_per_hit": POINTS_PER_KING_HIT,
        "total_tips": len(rows),
        "my_prediction": my_prediction,
        "actual_king_member_id": actual_king_member_id,
        "actual_king_name": actual_king_name,
        "predictions": revealed_predictions,
    }


def batch_prediction_summaries_for_schedules(
    db: Session,
    *,
    club_id: int,
    schedule_ids: list[int],
    my_member_id: Optional[int],
) -> dict[int, dict]:
    """Batch-load linked evening IDs, tip counts, lock state, and my pick across scheduled evenings."""
    if not schedule_ids:
        return {}
    enabled = king_tips_enabled(db, club_id)

    linked_evenings = (
        db.query(Evening)
        .options(selectinload(Evening.players), selectinload(Evening.games))
        .filter(
            Evening.club_id == club_id,
            Evening.scheduled_evening_id.in_(schedule_ids),
        )
        .order_by(Evening.is_closed.asc(), Evening.id.desc())
        .all()
    )
    linked_by_sid: dict[int, Evening] = {}
    for ev in linked_evenings:
        if ev.scheduled_evening_id is not None and ev.scheduled_evening_id not in linked_by_sid:
            linked_by_sid[ev.scheduled_evening_id] = ev

    linked_eids = [ev.id for ev in linked_by_sid.values()]
    pred_filters = [KingPrediction.scheduled_evening_id.in_(schedule_ids)]
    if linked_eids:
        pred_filters.append(KingPrediction.evening_id.in_(linked_eids))

    preds = (
        db.query(KingPrediction)
        .filter(KingPrediction.club_id == club_id, or_(*pred_filters))
        .all()
    ) if enabled else []

    by_eid: dict[int, list[KingPrediction]] = {}
    by_sid: dict[int, list[KingPrediction]] = {}
    needed_member_ids: set[int] = set()
    for p in preds:
        if p.evening_id is not None:
            by_eid.setdefault(p.evening_id, []).append(p)
        elif p.scheduled_evening_id is not None:
            by_sid.setdefault(p.scheduled_evening_id, []).append(p)
        if my_member_id is not None and p.predictor_member_id == my_member_id:
            needed_member_ids.add(p.predicted_member_id)

    members_by_id: dict[int, RegularMember] = {}
    if needed_member_ids:
        for m in db.query(RegularMember).filter(RegularMember.id.in_(needed_member_ids)).all():
            members_by_id[m.id] = m

    out: dict[int, dict] = {}
    for sid in schedule_ids:
        ev = linked_by_sid.get(sid)
        if ev is not None:
            rows = by_eid.get(ev.id, [])
            locked = is_prediction_locked_for_evening(ev)
            actual_king_id = evening_king_member_id(ev)
        else:
            rows = by_sid.get(sid, [])
            locked = False
            actual_king_id = None

        my_pred = None
        if my_member_id is not None:
            mine = next((r for r in rows if r.predictor_member_id == my_member_id), None)
            if mine is not None:
                is_correct: Optional[bool] = (
                    mine.predicted_member_id == actual_king_id
                    if actual_king_id is not None
                    else None
                )
                my_pred = {
                    "predicted_member_id": mine.predicted_member_id,
                    "predicted_name": member_display_name(members_by_id.get(mine.predicted_member_id)),
                    "is_correct": is_correct,
                }
        out[sid] = {
            "evening_id": ev.id if ev is not None else None,
            "king_tip_count": len(rows),
            "my_king_prediction": my_pred,
            "king_prediction_locked": locked or not enabled,
        }
    return out


def compute_member_prediction_stats(
    predictions: Iterable[KingPrediction],
    evenings_by_id: dict[int, Evening],
    member_id: int,
) -> dict:
    """Compute resolved prediction totals, points, and longest consecutive-evening hit streak."""
    pred_by_evening: dict[int, KingPrediction] = {}
    for pred in predictions:
        if pred.predictor_member_id == member_id and pred.evening_id is not None:
            pred_by_evening[pred.evening_id] = pred

    resolved_evenings = sorted(
        (ev for ev in evenings_by_id.values() if evening_king_member_id(ev) is not None),
        key=lambda ev: (ev.date, ev.id),
    )

    tips = 0
    hits = 0
    best_streak = 0
    cur_streak = 0
    for ev in resolved_evenings:
        pred = pred_by_evening.get(ev.id)
        if pred is None:
            # Missing an evening breaks consecutive-evening streak ("3 evenings in a row").
            cur_streak = 0
            continue
        tips += 1
        if pred.predicted_member_id == evening_king_member_id(ev):
            hits += 1
            cur_streak += 1
            if cur_streak > best_streak:
                best_streak = cur_streak
        else:
            cur_streak = 0

    return {
        "tips": tips,
        "hits": hits,
        "points": hits * POINTS_PER_KING_HIT,
        "longest_streak": best_streak,
    }


def compute_king_prediction_leaderboard(
    db: Session,
    *,
    club_id: int,
    year: int,
    evenings: list[Evening],
) -> dict:
    """Yearly club ranking for resolved king predictions."""
    evenings_by_id = {e.id: e for e in evenings}
    if not evenings_by_id:
        return {"year": year, "points_per_hit": POINTS_PER_KING_HIT, "leaderboard": []}

    preds = db.query(KingPrediction).filter(
        KingPrediction.club_id == club_id,
        KingPrediction.evening_id.in_(evenings_by_id.keys()),
    ).all()

    by_member: dict[int, list[KingPrediction]] = {}
    for p in preds:
        by_member.setdefault(p.predictor_member_id, []).append(p)

    member_ids = set(by_member.keys())
    members_by_id: dict[int, RegularMember] = {}
    if member_ids:
        for m in db.query(RegularMember).filter(RegularMember.id.in_(member_ids)).all():
            members_by_id[m.id] = m

    rows = []
    for mid, m_preds in by_member.items():
        stats = compute_member_prediction_stats(m_preds, evenings_by_id, mid)
        if stats["tips"] == 0:
            continue
        rows.append({
            "regular_member_id": mid,
            "name": member_display_name(members_by_id.get(mid)),
            "tips": stats["tips"],
            "hits": stats["hits"],
            "points": stats["points"],
            "longest_streak": stats["longest_streak"],
        })

    rows.sort(key=lambda r: (-r["points"], -r["hits"], r["tips"], r["name"].lower()))
    return {"year": year, "points_per_hit": POINTS_PER_KING_HIT, "leaderboard": rows}
