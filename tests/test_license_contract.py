"""Offline-only fixtures: no email delivery, privileged database or real stock."""
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from license_contract import (
    LicenseContractError, normalize_email, next_anniversary, next_expiry,
    license_allows_access, tenant_local_directory,
)


UTC = timezone.utc


def when(year, month, day, hour=10):
    return datetime(year, month, day, hour, tzinfo=UTC)


def access(state, term, expiry, caller, bound, at):
    return license_allows_access(
        status=state, term=term, expires_at=expiry,
        verified_device_id=caller, enrolled_device_id=bound, as_of=at,
    )


def test_approved_email_is_normalized_but_not_authenticated():
    assert normalize_email("  Owner@Jeweller.Example  ") == "owner@jeweller.example"
    for invalid in ("", "no-at-sign", "@example.com", "client@domain", "a b@example.com"):
        with pytest.raises(LicenseContractError):
            normalize_email(invalid)


def test_six_months_renews_from_existing_expiry():
    assert next_expiry(when(2027, 1, 17), as_of=when(2026, 11, 17), term="6_MONTHS") == when(2027, 7, 17)


def test_twelve_months_preserves_prepaid_period():
    assert next_expiry(when(2027, 7, 1), as_of=when(2026, 11, 17), term="12_MONTHS") == when(2028, 7, 1)
    assert next_anniversary(when(2027, 7, 1), as_of=when(2026, 11, 17)) == when(2028, 7, 1)


def test_expired_renewal_starts_from_today():
    assert next_expiry(when(2025, 7, 1), as_of=when(2026, 11, 17), term="12_MONTHS") == when(2027, 11, 17)


def test_leap_day_and_month_end_are_clamped():
    assert next_expiry(when(2028, 2, 29), as_of=when(2027, 12, 1), term="12_MONTHS") == when(2029, 2, 28)
    assert next_expiry(when(2027, 8, 31), as_of=when(2027, 7, 1), term="6_MONTHS") == when(2028, 2, 29)


def test_permanent_subscription_has_no_expiry():
    assert next_expiry(when(2027, 1, 1), as_of=when(2026, 11, 17), term="PERMANENT") is None


def test_invalid_terms_or_naive_dates_rejected():
    with pytest.raises(LicenseContractError):
        next_expiry(when(2027, 1, 1), as_of=when(2026, 11, 17), term="LIFETIME-PLUS")
    with pytest.raises(LicenseContractError):
        next_expiry(datetime(2027, 1, 1), as_of=when(2026, 11, 17), term="6_MONTHS")


def test_no_access_from_email_string_or_unauthorized_device():
    bound = str(uuid4())
    now = when(2026, 11, 17)
    expiry = when(2027, 11, 17)
    assert access("ACTIVE", "12_MONTHS", expiry, bound, bound, now)
    for caller in (None, str(uuid4()), "someone@jeweller.example"):
        assert not access("ACTIVE", "12_MONTHS", expiry, caller, bound, now)


def test_permanent_requires_valid_verified_device():
    bound = str(uuid4())
    now = when(2026, 11, 17)
    assert access("ACTIVE", "PERMANENT", None, bound, bound, now)
    assert not access("ACTIVE", "PERMANENT", None, None, bound, now)
    assert not access("ACTIVE", "PERMANENT", when(2027, 1, 1), bound, bound, now)


def test_expired_pending_and_suspended_licences_never_grant_access():
    bound = str(uuid4())
    now = when(2026, 11, 17)
    for state, term, expiry in (
        ("ACTIVE", "6_MONTHS", when(2026, 11, 16)),
        ("PENDING", "12_MONTHS", when(2027, 11, 17)),
        ("SUSPENDED", "PERMANENT", None),
        ("ACTIVE", "INVALID", None),
    ):
        assert not access(state, term, expiry, bound, bound, now)


def test_local_profiles_for_two_jewellers_never_overlap(tmp_path):
    first, second = str(uuid4()), str(uuid4())
    a = tenant_local_directory(tmp_path, first)
    b = tenant_local_directory(tmp_path, second)
    assert a != b
    assert a.parent == b.parent == tmp_path / "tenant-profiles"
    assert a == tenant_local_directory(tmp_path, first)
    assert a.is_relative_to(tmp_path) and b.is_relative_to(tmp_path)
    assert not a.exists() and not b.exists()


def test_tenant_path_traversal_rejected(tmp_path):
    for malicious in ("../", "../../other-client", "alice@example.com", "", "not-a-uuid"):
        with pytest.raises(LicenseContractError):
            tenant_local_directory(tmp_path, malicious)
