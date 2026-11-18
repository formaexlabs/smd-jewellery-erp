"""SMD v2 experimental trade contracts: pure, offline and NOT production posting.

This module has no database access, API, licensing, or operational side effects.
Gold, diamond, INR and custody records remain independent and source-linked.
"""
from __future__ import annotations
from dataclasses import dataclass
from decimal import Decimal
from enum import Enum
from typing import Sequence


class TradeError(ValueError):
    pass


def decimal_amount(value: Decimal, *, places: int = 4, allow_zero: bool = False) -> Decimal:
    if not isinstance(value, Decimal) or not value.is_finite():
        raise TradeError('Use finite Decimal, not float or NaN')
    if value < 0 or (value == 0 and not allow_zero):
        raise TradeError('Quantity must be positive' if not allow_zero else 'Quantity cannot be negative')
    if value.as_tuple().exponent < -places and value != value.quantize(Decimal(1).scaleb(-places)):
        raise TradeError('Quantity exceeds supported decimal precision')
    return value


class Origin(str, Enum):
    NATURAL = 'NATURAL'
    LAB_GROWN = 'LAB_GROWN'
    UNKNOWN = 'UNKNOWN'
    MIXED = 'MIXED'


@dataclass(frozen=True)
class DiamondParcel:
    parcel_id: str
    owner_id: str
    holder_id: str
    origin: Origin
    pieces: int
    carats: Decimal
    source_cost_paise: int

    def __post_init__(self) -> None:
        if not self.parcel_id.strip() or not self.owner_id.strip() or not self.holder_id.strip():
            raise TradeError('Parcel ID, legal owner and holder are mandatory')
        if type(self.pieces) is not int or self.pieces <= 0:
            raise TradeError('Piece count must be a positive integer')
        decimal_amount(self.carats)
        if type(self.source_cost_paise) is not int or self.source_cost_paise < 0:
            raise TradeError('Source cost must be an integer count of paise')
        if not isinstance(self.origin, Origin):
            raise TradeError('Explicit diamond origin category required')


@dataclass(frozen=True)
class ParcelTransformation:
    """Parent IDs must be retired atomically if children become live.

    This is proof-of-invariants ONLY. A real database transaction must apply
    retired_parents and new_children in one idempotent audited commit.
    """
    retired_parents: tuple[str, ...]
    new_children: tuple[DiamondParcel, ...]
    evidence_ref: str

    def __post_init__(self) -> None:
        if not self.evidence_ref.strip() or not self.retired_parents or not self.new_children:
            raise TradeError('Source evidence, retired parents and new children required')
        ids = [c.parcel_id for c in self.new_children]
        if len(set(ids)) != len(ids) or set(ids).intersection(self.retired_parents):
            raise TradeError('Children must have unique new identities; parent cannot stay live')


def split_parcel(parent: DiamondParcel, children: Sequence[DiamondParcel], *, evidence_ref: str) -> ParcelTransformation:
    new = tuple(children)
    if len(new) < 2:
        raise TradeError('Split needs at least two separate resulting parcels')
    if any(c.owner_id != parent.owner_id or c.holder_id != parent.holder_id or c.origin != parent.origin for c in new):
        raise TradeError('Split cannot silently change owner, holder or origin')
    if sum(c.pieces for c in new) != parent.pieces:
        raise TradeError('Split must conserve exact piece count')
    if sum((c.carats for c in new), Decimal(0)) != parent.carats:
        raise TradeError('Split must conserve carats exactly')
    if sum(c.source_cost_paise for c in new) != parent.source_cost_paise:
        raise TradeError('Split must conserve recorded cost in paise')
    return ParcelTransformation((parent.parcel_id,), new, evidence_ref)


def merge_parcels(parents: Sequence[DiamondParcel], child: DiamondParcel, *, evidence_ref: str) -> ParcelTransformation:
    inputs = tuple(parents)
    if len(inputs) < 2 or len({x.parcel_id for x in inputs}) != len(inputs):
        raise TradeError('Merge needs unique live parents')
    if len({(x.owner_id,x.holder_id,x.origin) for x in inputs}) != 1:
        raise TradeError('Merge would lose owner, holder or origin distinctions')
    if (child.owner_id,child.holder_id,child.origin) != (inputs[0].owner_id,inputs[0].holder_id,inputs[0].origin):
        raise TradeError('Merged child changes owner, holder or origin')
    if (child.pieces != sum(x.pieces for x in inputs)
        or child.carats != sum((x.carats for x in inputs),Decimal(0))
        or child.source_cost_paise != sum(x.source_cost_paise for x in inputs)):
        raise TradeError('Merge must conserve pieces, carats and source cost')
    return ParcelTransformation(tuple(x.parcel_id for x in inputs), (child,), evidence_ref)


class BookUnit(str, Enum):
    INR = 'INR'
    GOLD_FINE_GRAM = 'GOLD_FINE_GRAM'
    SILVER_FINE_GRAM = 'SILVER_FINE_GRAM'
    PLATINUM_FINE_GRAM = 'PLATINUM_FINE_GRAM'
    DIAMOND_CARAT = 'DIAMOND_CARAT'


@dataclass(frozen=True)
class JournalLine:
    account_id: str
    unit: BookUnit
    side: str
    amount: Decimal

    def __post_init__(self) -> None:
        if not self.account_id.strip() or not isinstance(self.unit, BookUnit) or self.side not in ('DR','CR'):
            raise TradeError('Account, unit and debit/credit side required')
        decimal_amount(self.amount, places=2 if self.unit == BookUnit.INR else 4)


@dataclass(frozen=True)
class VerifiedJournalDraft:
    source_voucher_id: str
    lines: tuple[JournalLine, ...]
    requires_human_posting: bool = True


def verify_journal_draft(source_voucher_id: str, lines: Sequence[JournalLine]) -> VerifiedJournalDraft:
    if not source_voucher_id.strip() or len(lines) < 2:
        raise TradeError('Source voucher and at least two ledger lines required')
    actual = tuple(lines)
    if any(not isinstance(line, JournalLine) for line in actual):
        raise TradeError('All lines must be validated JournalLine records')
    units = {line.unit for line in actual}
    for unit in units:
        dr = sum((line.amount for line in actual if line.unit==unit and line.side=='DR'),Decimal(0))
        cr = sum((line.amount for line in actual if line.unit==unit and line.side=='CR'),Decimal(0))
        if dr != cr or dr == 0:
            raise TradeError(f'Unbalanced {unit.value} ledger: debit and credit must reconcile independently')
    return VerifiedJournalDraft(source_voucher_id,actual)


@dataclass(frozen=True)
class MetalStageEvidence:
    job_bag_id: str
    input_g: Decimal
    finished_g: Decimal
    recovered_g: Decimal
    proposed_loss_g: Decimal
    loss_evidence_ref: str = ''
    approved_by: str = ''

    def reconcile(self) -> None:
        if not self.job_bag_id.strip():
            raise TradeError('Job bag identity required')
        for x in (self.input_g,self.finished_g,self.recovered_g):
            decimal_amount(x,allow_zero=True)
        decimal_amount(self.proposed_loss_g,allow_zero=True)
        if self.input_g != self.finished_g+self.recovered_g+self.proposed_loss_g:
            raise TradeError('Unexplained metal variance: input must equal output + recovery + loss')
        if self.proposed_loss_g>0 and (not self.loss_evidence_ref.strip() or not self.approved_by.strip()):
            raise TradeError('Loss cannot be reconciled without source evidence and authorization')
