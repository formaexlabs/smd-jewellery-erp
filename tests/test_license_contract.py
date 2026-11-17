"""Pure, offline-only tests for manual cash renewals and tenant isolation."""
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import pytest

from license_contract import (
    LicenseContractError, normalize_email, next_anniversary,
    license_allows_access, tenant_local_directory,
)


UTC = timezone.utc


def when(year, month, day, hour=10):
    return datetime(year, month, day, hour, tzinfo=UTC)


def test_approved_email_is_normalized_and_not_an_automatic_login():
    assert normalize_email("  Owner@Jeweller.Example  ") == "owner@jeweller.example"
    for invalid in ("", "no-at-sign", "@example.com", "client@domain", "a b@example.com"):
        with pytest.raises(LicenseContractError):
            normalize_email(invalid)


def test_prepaid_renewal_preserves_remaining_year():
    assert next_anniversary(when(2027, 7, 1), as_of=when(2026, 11, 17)) == when(2028, 7, 1)


def test_expired_renewal_starts_from_payment_date():
    assert next_anniversary(when(2025, 7, 1), as_of=when(2026, 11, 17)) == when(2027, 11, 17)


def test_leap_day_anniversary():
    assert next_anniversary(when(2028, 2, 29), as_of=when(2027, 12, 1)) == when(2029, 2, 28)


def test_datetime_without_timezone_is_rejected():
    with pytest.raises(LicenseContractError):
        next_anniversary(datetime(2027, 1, 1), as_of=when(2026, 11, 17))


def test_verified_supabase_user_identity_is_required():
    bound = str(uuid4())
    now = when(2026, 11, 17)
    expiry = when(2027, 11, 17)
    assert license_allows_access(
        status="ACTIVE", expires_at=expiry, verified_auth_user_id=bound,
        bound_auth_user_id=bound, as_of=now,
    )
    for caller in (None, str(uuid4()), "owner@jeweller.example"):
        assert not license_allows_access(
            status="ACTIVE", expires_at=expiry, verified_auth_user_id=caller,
            bound_auth_user_id=bound, as_of=now,
        )


def test_expired_pending_and_suspended_licenses_never_grant_access():
    bound = str(uuid4())
    now = when(2026, 11, 17)
    for state, expiry in (
        ("ACTIVE", when(2026, 11, 16)),
        ("PENDING", when(2027, 11, 17)),
        ("SUSPENDED", when(2027, 11, 17)),
    ):
        assert not license_allows_access(
            status=state, expires_at=expiry, verified_auth_user_id=bound,
            bound_auth_user_id=bound, as_of=now,
        )


def test_local_profiles_for_two_jewellers_never_overlap(tmp_path):
    first, second = str(uuid4()), str(uuid4())
    a = tenant_local_directory(tmp_path, first)
    b = tenant_local_directory(tmp_path, second)
    assert a != b
    assert a.parent == b.parent == tmp_path / "tenant-profiles"
    assert a == tenant_local_directory(tmp_path, first)
    assert a.is_relative_to(tmp_path) and b.is_relative_to(tmp_path)
    assert not a.exists() and not b.exists()  # Pure calculation; no real data touched.


def test_tenant_path_traversal_rejected(tmp_path):
    for malicious in ("../", "../../other-client", "alice@example.com", "", "not-a-uuid"):
        with pytest.raises(LicenseContractError):
            tenant_local_directory(tmp_path, malicious)
