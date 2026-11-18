"""Experimental source-linked, event-replayed Jangad custody rules for SMD v2.

PURE/READ-ONLY CONTRACT ONLY. No production imports, SQL, filesystem, auth,
real money postings or customer stock effects. Real deployment must make event
append, source verification, audit and stock projection one authorized atomic
transaction with concurrency-safe idempotency.
"""
from __future__ import annotations

from dataclasses import dataclass, replace
from types import MappingProxyType
from typing import Mapping, Protocol, Sequence


class CustodyError(ValueError):
    """A proposed movement is inconsistent with tag ownership/custody evidence."""


class TaggedStock(Protocol):
    tag: str
    owner_id: str
    holder_id: str
    recorded_cost_paise: int


@dataclass(frozen=True)
class CustodyEvent:
    event_id: str
    voucher_id: str
    kind: str  # ISSUE or RETURN
    tag: str
    owner_id: str
    from_holder: str
    to_holder: str
    source_ref: str
    commercial_charge_paise: int = 0

    def __post_init__(self) -> None:
        if self.kind not in {"ISSUE", "RETURN"}:
            raise CustodyError("Only explicit returnable ISSUE or RETURN are modeled")
        for name in ("event_id", "voucher_id", "tag", "owner_id", "from_holder", "to_holder", "source_ref"):
            value = getattr(self, name)
            if not isinstance(value, str) or not value.strip():
                raise CustodyError(f"{name} must be a non-empty source-linked string")
        if self.from_holder == self.to_holder:
            raise CustodyError("Custody handover requires distinct physical holders")
        if type(self.commercial_charge_paise) is not int or self.commercial_charge_paise != 0:
            raise CustodyError("Returnable Jangad carries zero commercial charge; cost is separate")


@dataclass(frozen=True)
class CustodyProjection:
    items: Mapping[str, TaggedStock]
    outstanding_by_voucher: Mapping[str, tuple[str, ...]]
    accepted_event_ids: tuple[str, ...]
    # Not a financial journal: replay never creates a sale or receivable.

    def outstanding(self, voucher_id: str) -> tuple[str, ...]:
        return self.outstanding_by_voucher.get(voucher_id, ())


def replay_custody(
    original: Mapping[str, TaggedStock], events: Sequence[CustodyEvent]
) -> CustodyProjection:
    """Replay a source event stream without changing an original book snapshot.

    Exact duplicate event IDs/payloads are idempotent; contradictory reuse fails.
    Voucher issue/return identity must agree with actual holder, legal owner and
    the still-open tag. Unchanged recorded cost is part of the projection.
    """
    state = dict(original)
    normalized_tags = [tag.strip().casefold() for tag in state]
    if len(normalized_tags) != len(set(normalized_tags)):
        raise CustodyError("Duplicate case-insensitive tagged identities in opening book")
    for tag, item in state.items():
        if tag != item.tag or not item.owner_id or not item.holder_id:
            raise CustodyError("Opening stock identity, owner and holder must match")
        if type(item.recorded_cost_paise) is not int or item.recorded_cost_paise < 0:
            raise CustodyError("Opening recorded cost must be non-negative integer paise")
    seen: dict[str, CustodyEvent] = {}
    open_voucher: dict[str, str] = {}
    issued: dict[str, list[str]] = {}
    received: dict[str, set[str]] = {}
    voucher_party: dict[str, str] = {}

    for event in events:
        if not isinstance(event, CustodyEvent):
            raise CustodyError("Only validated CustodyEvent records may be replayed")
        earlier = seen.get(event.event_id)
        if earlier is not None:
            if earlier != event:
                raise CustodyError("Idempotency key reused with conflicting movement content")
            continue
        item = state.get(event.tag)
        if item is None:
            raise CustodyError(f"Movement refers to unknown tag {event.tag}")
        if item.owner_id != event.owner_id or item.holder_id != event.from_holder:
            raise CustodyError(f"Owner or holder evidence conflicts for {event.tag}")
        if event.kind == "ISSUE":
            if event.tag in open_voucher:
                raise CustodyError("A tagged item cannot be issued while a returnable issue is open")
            if item.holder_id != item.owner_id or event.to_holder == item.owner_id:
                raise CustodyError("Returnable issue must transfer owner's held item to another party")
            if event.voucher_id in voucher_party and voucher_party[event.voucher_id] != event.to_holder:
                raise CustodyError("One Jangad voucher cannot mix distinct receiving parties")
            if event.tag in issued.get(event.voucher_id, []):
                raise CustodyError("Same voucher cannot issue a tag twice")
            voucher_party[event.voucher_id] = event.to_holder
            issued.setdefault(event.voucher_id, []).append(event.tag)
            open_voucher[event.tag] = event.voucher_id
        else:
            if open_voucher.get(event.tag) != event.voucher_id:
                raise CustodyError("Return has no matching outstanding issue on this voucher")
            if event.to_holder != item.owner_id or voucher_party[event.voucher_id] != event.from_holder:
                raise CustodyError("Return party or owner does not match the issue")
            received.setdefault(event.voucher_id, set()).add(event.tag)
            del open_voucher[event.tag]
        # Only holder changes. No cost, owner, gold, carat or accounting mutation.
        state[event.tag] = replace(item, holder_id=event.to_holder)
        seen[event.event_id] = event

    outstanding = {
        voucher: tuple(tag for tag in tags if tag not in received.get(voucher, set()))
        for voucher, tags in issued.items()
    }
    return CustodyProjection(
        items=MappingProxyType(state),
        outstanding_by_voucher=MappingProxyType(outstanding),
        accepted_event_ids=tuple(seen),
    )
