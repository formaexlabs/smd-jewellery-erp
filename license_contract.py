"""Offline-only white-label licence contracts.

A typed email is only a lookup key; it is NOT proof of identity.
Customer access requires an administrator-registered trusted device and
cryptographic possession verification on the future secure backend.
This module does not implement authentication or contact the cloud.
"""
from __future__ import annotations

from calendar import monthrange
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID


class LicenseContractError(ValueError):
    """Invalid licensing or tenant context."""


TERMS = {"6_MONTHS": 6, "12_MONTHS": 12, "PERMANENT": None}


def normalize_email(email: str) -> str:
    if not isinstance(email, str):
        raise LicenseContractError("Approved email is required")
    value = email.strip().lower()
    if (not value or len(value) > 254 or value.count("@") != 1
            or any(ch.isspace() for ch in value)
            or value.startswith("@") or value.endswith("@")
            or "." not in value.split("@", 1)[1]):
        raise LicenseContractError("Invalid approved email")
    return value


def _aware_utc(value: datetime) -> datetime:
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise LicenseContractError("Timezone-aware datetime required")
    return value.astimezone(timezone.utc)


def next_expiry(expires_at: datetime | None, *, as_of: datetime,
                term: str) -> datetime | None:
    """Add 6 or 12 calendar months in UTC; permanent access has no expiry.

    For existing fixed-term subscribers, any remaining paid time is preserved.
    February month-end is clamped to that month's last valid day.
    """
    if term not in TERMS:
        raise LicenseContractError("Choose 6_MONTHS, 12_MONTHS, or PERMANENT")
    now = _aware_utc(as_of)
    if term == "PERMANENT":
        return None
    base = max(_aware_utc(expires_at), now) if expires_at is not None else now
    months = TERMS[term]
    offset = base.year * 12 + base.month - 1 + months
    year, month0 = divmod(offset, 12)
    month = month0 + 1
    day = min(base.day, monthrange(year, month)[1])
    return base.replace(year=year, month=month, day=day)


def next_anniversary(expires_at: datetime, *, as_of: datetime) -> datetime:
    """Compatibility helper for an annual renewal."""
    result = next_expiry(expires_at, as_of=as_of, term="12_MONTHS")
    assert result is not None
    return result


def license_allows_access(*, status: str, term: str,
                          expires_at: datetime | None,
                          verified_device_id: str | None,
                          enrolled_device_id: str | None,
                          as_of: datetime) -> bool:
    """Validate a verified device binding and an active licence.

    The verified_device_id MUST originate from a server-side device signature
    check, not a client-supplied UUID. This does not implement such a check.
    """
    if status != "ACTIVE" or not verified_device_id or not enrolled_device_id:
        return False
    if term not in TERMS:
        return False
    try:
        caller = UUID(verified_device_id)
        enrolled = UUID(enrolled_device_id)
    except (ValueError, AttributeError, TypeError):
        return False
    if caller != enrolled:
        return False
    if term == "PERMANENT":
        return expires_at is None
    if expires_at is None:
        return False
    return _aware_utc(expires_at) > _aware_utc(as_of)


def tenant_local_directory(local_root: Path, tenant_id: str) -> Path:
    """Namespaced local profile path, never a raw email or user-supplied path."""
    try:
        ident = UUID(tenant_id)
    except (ValueError, AttributeError, TypeError) as exc:
        raise LicenseContractError("A valid tenant UUID is required") from exc
    return Path(local_root) / "tenant-profiles" / str(ident)
