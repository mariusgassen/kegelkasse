from sqlalchemy import Column, Integer, Numeric, String, Date, DateTime, ForeignKey, Enum, Boolean
from sqlalchemy.sql import func
import enum

from core.database import Base


class PaymentRequestStatus(str, enum.Enum):
    pending = "pending"
    confirmed = "confirmed"
    rejected = "rejected"


class MemberPayment(Base):
    """Cash payment recorded by admin for a regular member.

    `amount` is signed: deposits/credits are positive, payouts/transfer-debits
    (see treasury-payout, guest-cost-transfer) are negative.
    """
    __tablename__ = "member_payment"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id"), nullable=False)
    amount = Column(Numeric(10, 2, asdecimal=False), nullable=False)
    note = Column(String, nullable=True)
    created_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=True)  # last admin edit
    updated_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    is_deleted = Column(Boolean, default=False, nullable=False)  # soft delete
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    delete_reason = Column(String, nullable=True)
    idempotency_key = Column(String, nullable=True, unique=True)  # client-generated, prevents double-submit
    transfer_group_id = Column(String, nullable=True, index=True)  # links paired rows (guest-cost-transfer, season carry-over)
    date = Column(Date(), nullable=True)  # optional backdated date for the entry
    # Write-off of an open debt (e.g. on club exit): settles the member's balance but no money
    # moved, so it is excluded from deposits / cash on hand.
    is_writeoff = Column(Boolean, default=False, nullable=False, server_default="false")


class PaymentRequest(Base):
    """Member-initiated payment request — reports a PayPal.me or bank transfer, confirmed by admin."""
    __tablename__ = "payment_request"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    regular_member_id = Column(Integer, ForeignKey("regular_member.id"), nullable=False)
    amount = Column(Numeric(10, 2, asdecimal=False), nullable=False)   # debt at time of request
    note = Column(String, nullable=True)
    status = Column(Enum(PaymentRequestStatus), default=PaymentRequestStatus.pending, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    resolved_by = Column(Integer, ForeignKey("user.id"), nullable=True)


class ClubExpense(Base):
    """Club-level expense not tied to any member (e.g. lane rental, bowling trip)."""
    __tablename__ = "club_expense"
    id = Column(Integer, primary_key=True, index=True)
    club_id = Column(Integer, ForeignKey("club.id"), nullable=False)
    amount = Column(Numeric(10, 2, asdecimal=False), nullable=False)   # positive = money going out of treasury
    description = Column(String, nullable=False)
    created_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=True)  # last admin edit
    updated_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    date = Column(Date(), nullable=True)  # optional backdated date for the entry
    is_deleted = Column(Boolean, default=False, nullable=False)  # soft delete
    deleted_at = Column(DateTime(timezone=True), nullable=True)
    deleted_by = Column(Integer, ForeignKey("user.id"), nullable=True)
    delete_reason = Column(String, nullable=True)
    idempotency_key = Column(String, nullable=True, unique=True)  # client-generated, prevents double-submit
    transfer_group_id = Column(String, nullable=True, index=True)  # links the expense to the member deposit that covers it
    trip_id = Column(Integer, ForeignKey("club_trip.id", ondelete="SET NULL"), nullable=True, index=True)  # Kegelfahrt this paid for
