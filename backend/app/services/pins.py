"""Who has a club pin and who had it before.

The holder of today is on the pin itself, everybody before is in ``past_holders``. Dates there may be
unknown: many a pin is older than the app, and earlier holders can be added by hand.
"""
from datetime import datetime
from typing import Optional

from core.clubtime import wall_now
from models.club import ClubPin, ClubPinHolder
from models.evening import RegularMember


def hand_over(pin: ClubPin, member: Optional[RegularMember], at: Optional[datetime],
              always_remember: bool = False) -> None:
    """Give the pin to a member, or to nobody, and remember who had it until then.

    ``always_remember``: said to be a real handover, even on the day it was given."""
    if pin.holder_name and pin.holder_regular_member_id != (member.id if member else None):
        start = pin.assigned_at.date() if pin.assigned_at else None
        end = at.date() if at else wall_now().date()
        # Moved on the day it was given: a correction, nobody carried it. Given on an earlier day than
        # the last time: the older date cannot be right
        if start != end or always_remember:
            pin.past_holders.append(ClubPinHolder(
                regular_member_id=pin.holder_regular_member_id, name=pin.holder_name,
                start=start if start and start <= end else None, end=end))
    pin.holder_regular_member_id = member.id if member else None
    pin.holder_name = member.name if member else None
    pin.assigned_at = at if member else None


def correct_holder(pin: ClubPin, member: Optional[RegularMember]) -> None:
    """Somebody else has the pin than recorded: replaced in place, the history does not change."""
    pin.holder_regular_member_id = member.id if member else None
    pin.holder_name = member.name if member else None
    if not member:
        pin.assigned_at = None


def take_back(pin: ClubPin) -> Optional[ClubPinHolder]:
    """Undo the last handover: nobody has the pin now. Returns who gave it away then, out of the past holders."""
    day = pin.assigned_at.date() if pin.assigned_at else None
    before = next((h for h in reversed(pin.past_holders) if day and h.end == day), None)
    if before:
        pin.past_holders.remove(before)
    pin.holder_regular_member_id = pin.holder_name = pin.assigned_at = None
    return before


def past_holders(pin: ClubPin) -> list[ClubPinHolder]:
    """Latest first, unknown dates last."""
    return sorted(pin.past_holders, key=lambda h: str(h.end or h.start or ""), reverse=True)
