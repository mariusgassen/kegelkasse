import enum

from sqlalchemy import Column, Integer, String, Float, Numeric, DateTime, ForeignKey, Enum, Boolean
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from core.database import Base


class PenaltyMode(str, enum.Enum):
    euro = "euro"
    count = "count"


# Synthesized Web Audio presets a penalty type's sound_key may reference (frontend lib/soundboard.ts
# holds the actual synthesis — this is just the server-side allowlist so a bad value 422s instead of
# silently no-op'ing client-side).
SOUND_PRESET_KEYS = (
    "buzzer", "bell", "cash_register", "sad_trombone", "drum_hit", "crowd_groan", "laser",
    "whistle", "air_horn", "applause", "record_scratch", "coin_drop", "boing",
    "alarm_clock", "ringtone", "bicycle_bell", "fanfare", "typewriter", "slide_down",
    "chicken", "chalk_squeak", "punch", "ball_clack", "glass_break", "splat",
    "jackhammer", "lighter", "splash", "trickle", "toilet_flush",
)


class PenaltyType(Base):
    """
    Club-level penalty type (e.g. "Late arrival", "Null", "Bank shot").
    Admins manage these; members use them to log penalties.
    """
    __tablename__ = "penalty_type"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    icon = Column(String, default="⚠️")
    name = Column(String, nullable=False)
    default_amount = Column(Numeric(10, 2, asdecimal=False), default=0.5)
    is_active = Column(Boolean, default=True)
    sound_key = Column(String, nullable=True)  # optional preset audio call-out, played when logged
    # Carries over or corrects a sum (from paper, say) instead of standing for an offence (migration 104)
    is_correction = Column(Boolean, nullable=False, default=False, server_default="false")
    club = relationship("Club", back_populates="penalty_types")


class CorrectionKind(str, enum.Enum):
    """What a sum booked by hand stands for (migration 108)."""
    opening = "opening"  # carried over from before the year: owed, but no penalty of the year
    paper = "paper"  # an evening kept on paper: counts on that evening
    correction = "correction"  # evens out app and paper: counts


CORRECTION_LABELS_DE = {
    "opening": "Übertrag (Anfangsstand)", "paper": "Papier-Nachtrag", "correction": "Korrektur",
}


class PenaltyLog(Base):
    """An individual penalty entry in an evening's log."""
    __tablename__ = "penalty_log"
    id = Column(Integer, primary_key=True, index=True)
    evening_id = Column(Integer, ForeignKey("evening.id"), nullable=False)
    player_id = Column(Integer, ForeignKey("evening_player.id"), nullable=True)
    team_id = Column(Integer, ForeignKey("team.id"), nullable=True)  # team penalty
    player_name = Column(String, nullable=False)  # denormalized
    penalty_type_name = Column(String, nullable=False)
    icon = Column(String, default="⚠️")
    amount = Column(Numeric(10, 2, asdecimal=False), nullable=False)
    mode = Column(Enum(PenaltyMode), default=PenaltyMode.euro)
    unit_amount = Column(Numeric(10, 2, asdecimal=False), nullable=True)  # default_amount at log time (count mode only)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id"), nullable=True)  # set for absence entries
    game_id = Column(Integer, ForeignKey("game.id", ondelete="SET NULL"), nullable=True)  # set for auto loser penalties
    correction_kind = Column(String(16), nullable=True)  # a CorrectionKind; None = no correction, or not sorted yet
    is_deleted = Column(Boolean, default=False)  # soft delete
    created_by = Column(Integer, ForeignKey("user.id"))
    client_timestamp = Column(Float, nullable=False)  # for offline sync
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    evening = relationship("Evening", back_populates="penalty_log")
    player = relationship("EveningPlayer")
    team = relationship("Team")

    @property
    def is_correction(self) -> bool:
        """A sum carried over or corrected by hand, see PenaltyType.is_correction.

        It counts in totals and rankings, but neither its kinds nor its evenings are known: as a single
        penalty or as part of that evening it would beat every record. Entries only know the name of
        their type. "Nachtrag" typed in freely, without a type of that name, counts as one, too.
        """
        if self.correction_kind:
            return True
        name = self.penalty_type_name.strip().lower()
        types = [t for t in self.evening.club.penalty_types if t.name.strip().lower() == name]
        return any(t.is_correction for t in types) if types else name == "nachtrag"

    @property
    def is_opening(self) -> bool:
        """Owed from before the year: counts in balances, but in no total, ranking or absence fee."""
        return self.correction_kind == CorrectionKind.opening.value

    @property
    def type_label(self) -> str:
        """The type as reports list it, with the kinds of corrections told apart."""
        return CORRECTION_LABELS_DE.get(self.correction_kind) or self.penalty_type_name
