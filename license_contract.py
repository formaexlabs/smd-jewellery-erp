"""Pure contracts for future white-label licensing and isolated desktop profiles.

These functions do not perform authentication, contact Supabase, or grant access.
A secure server must validate the Supabase Auth identity BEFORE calling
`license_allows_access`. Customer EXEs must not hold admin/database secrets.
"""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID


class LicenseContractError(ValueError):
    """Invalid licensing or tenant context."""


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


def next_anniversary(expires_at: datetime, *, as_of: datetime) -> datetime:
    """Extend by one calendar year from the later of current expiry or now.

    Mirrors the private PostgreSQL renewal function. For February 29 the
    non-leap-year anniversary is February 28.
    """
    start = max(_aware_utc(expires_at), _aware_utc(as_of))
    try:
        return start.replace(year=start.year + 1)
    except ValueError:
        return start.replace(year=start.year + 1, day=28)


def license_allows_access(
    *,
    status: str,
    expires_at: datetime,
    verified_auth_user_id: str | None,
    bound_auth_user_id: str | None,
    as_of: datetime,
) -> bool:
    """Never authorize from a typed email or licence status alone.

    The verified user ID must originate from a backend-validated Auth session,
    never from a client parameter or editable user metadata.
    """
    if status != "ACTIVE" or not verified_auth_user_id or not bound_auth_user_id:
        return False
    try:
        caller = UUID(verified_auth_user_id)
        bound = UUID(bound_auth_user_id)
    except (ValueError, AttributeError, TypeError):
        return False
    return caller == bound and _aware_utc(expires_at) > _aware_utc(as_of)


def tenant_local_directory(local_root: Path, tenant_id: str) -> Path:
    """Namespaced local profile path, never a raw email or user-supplied path."""
    try:
        ident = UUID(tenant_id)
    except (ValueError, AttributeError, TypeError) as exc:
        raise LicenseContractError("A valid tenant UUID is required") from exc
    return Path(local_root) / "tenant-profiles" / str(ident)
