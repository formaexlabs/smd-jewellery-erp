"""SMD v2 *experimental* pure domain contracts.

No storage, credentials, posting API or production import path is provided.
Useful only for golden-reference tests while the real system remains untouched.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from decimal import Decimal
from enum import Enum
from typing import Mapping, Sequence


class DomainError(ValueError):
    """A proposed physical operation violates a defined invariant."""


class Unit(str, Enum):
    INR_PAISE = "INR_PAISE"
    GRAM = "g"
    CARAT = "ct"
    PIECE = "pcs"


@dataclass(frozen=True)
class Quantity:
    value: Decimal
    unit: Unit

    def __post_init__(self) -> None:
        if not isinstance(self.value, Decimal) or not self.value.is_finite():
            raise DomainError("Every quantity must be a finite Decimal, never binary float")

    def __add__(self, other: object) -> Quantity:
        if not isinstance(other, Quantity) or self.unit != other.unit:
            raise DomainError("A monetary, metal, carat or piece balance cannot be added across units")
        return Quantity(self.value + other.value, self.unit)


class ItemKind(str, Enum):
    JEWELLERY = "JEWELLERY"
    GOLD_LOT = "GOLD_LOT"
    DIAMOND_STONE = "DIAMOND_STONE"
    DIAMOND_PARCEL = "DIAMOND_PARCEL"


@dataclass(frozen=True)
class StockItem:
    tag: str
    kind: ItemKind
    owner_id: str
    holder_id: str
    recorded_cost_paise: int
    gross_grams: Decimal | None = None
    fine_gold_grams: Decimal | None = None
    diamond_carats: Decimal | None = None

    def __post_init__(self) -> None:
        if not self.tag.strip() or not self.owner_id.strip() or not self.holder_id.strip():
            raise DomainError("Tag, legal owner and physical holder must be explicit")
        if type(self.recorded_cost_paise) is not int or self.recorded_cost_paise < 0:
            raise DomainError("Recorded cost must be a non-negative integer count of paise")
        for name in ("gross_grams", "fine_gold_grams", "diamond_carats"):
            value = getattr(self, name)
            if value is not None and (
                not isinstance(value, Decimal) or not value.is_finite() or value < 0
            ):
                raise DomainError(f"{name} must be a non-negative finite Decimal or absent")
        if (self.gross_grams is not None and self.fine_gold_grams is not None
                and self.fine_gold_grams > self.gross_grams):
            raise DomainError("Fine gold mass cannot exceed gross article mass")
        # IMPORTANT: fine gold is a recorded metal component; NEVER infer it from
        # gross weight × nominal jewellery purity (gross can include stones).


@dataclass(frozen=True)
class Jangad:
    voucher_id: str
    party_id: str
    issued_tags: tuple[str, ...]
    returned_tags: tuple[str, ...] = ()
    commercial_charge_paise: int = 0

    @property
    def outstanding_tags(self) -> tuple[str, ...]:
        returned = set(self.returned_tags)
        return tuple(tag for tag in self.issued_tags if tag not in returned)

    def accept_return(self, tags: Sequence[str]) -> Jangad:
        chosen = tuple(tags)
        if not chosen or len(set(chosen)) != len(chosen):
            raise DomainError("Return must contain a unique nonempty selection of tags")
        if not set(chosen).issubset(self.outstanding_tags):
            raise DomainError("Returns must be previously issued and still outstanding")
        return replace(self, returned_tags=self.returned_tags + chosen)


def issue_returnable_jangad(
    items: Mapping[str, StockItem],
    *,
    voucher_id: str,
    party_id: str,
    selected_tags: Sequence[str],
    owner_id: str,
) -> tuple[dict[str, StockItem], Jangad]:
    """Pure proposal: update *physical holder only*. No sale or money posting."""
    selected = tuple(selected_tags)
    if not voucher_id.strip() or not party_id.strip() or not selected:
        raise DomainError("Voucher, party and at least one tag are required")
    if len(set(selected)) != len(selected):
        raise DomainError("Duplicate tags cannot be issued twice on one voucher")
    for tag in selected:
        item = items.get(tag)
        if item is None:
            raise DomainError(f"Unknown tag: {tag}")
        if item.owner_id != owner_id or item.holder_id != owner_id:
            raise DomainError(f"Tag is not currently available in owner's custody: {tag}")
    result = dict(items)
    for tag in selected:
        result[tag] = replace(items[tag], holder_id=party_id)
    return result, Jangad(voucher_id=voucher_id, party_id=party_id, issued_tags=selected)


def receive_jangad_return(
    items: Mapping[str, StockItem],
    jangad: Jangad,
    selected_tags: Sequence[str],
    *,
    owner_id: str,
) -> tuple[dict[str, StockItem], Jangad]:
    updated = jangad.accept_return(selected_tags)
    result = dict(items)
    for tag in selected_tags:
        item = items.get(tag)
        if item is None or item.owner_id != owner_id or item.holder_id != jangad.party_id:
            raise DomainError(f"Return tag custody is inconsistent: {tag}")
        result[tag] = replace(item, holder_id=owner_id)
    return result, updated
