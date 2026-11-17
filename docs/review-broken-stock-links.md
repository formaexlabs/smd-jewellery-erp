# CodeRabbit review: diagnose broken stock and journal links

**Branch:** `review/diagnose-broken-stock-links` (not merged into `main`)

## Problem reproduced

The offline backup/restore validator rightly refuses SQLite databases containing
broken foreign-key references. However, the operator-facing read-only inventory
audit used the same strict helper, so it stopped without identifying which tag
or account reference was broken. Its inner join to `locations` would also
exclude an item whose location had been deleted by an unsafe external import.

## Narrow fix

- Keep default recovery validation **strict**. Only the diagnostic auditor opts
  into structural validation without rejecting foreign-key errors in advance.
- Run read-only `PRAGMA foreign_key_check` and report broken child/parent
  references as `BROKEN_FOREIGN_KEY` findings, with the affected table/rowid.
- Retain stock tags with missing locations in the audit and flag them as
  `UNKNOWN_STOCK_LOCATION`, instead of silently dropping them from the count.
- Never automatically repair stock, inventory owners, manufacturing records,
  posted accounting entries, or referenced photographs.

## Test evidence

- Full development suite: `python -m pytest -q` — **102 passed**.
- Targeted recovery tests: `python -m pytest -q tests/test_v14_recovery.py`
- Syntax: `python -m compileall -q app.py inventory_audit.py recovery.py tests`
- UI syntax: `node --check static/app.js`
- Patch: `git diff --check`

New regressions deliberately simulate a bad external tool disabling foreign-key
checking. They verify that (a) missing locations appear in findings while the
stock count stays correct; (b) orphaned accounting lines are reported; (c) the
audit leaves the database unchanged; and (d) backup creation still rejects
such corruption.

## CodeRabbit review checklist

- Is `allow_broken_references` accessible only to diagnostic calls?
- Can a broken reference still cause an audit SQL query to crash rather than
  present a useful finding? Suggest targeted test cases.
- Are no stock, ledger, or audit-event writes introduced?
- Is backup/restore still fail-closed on foreign-key violations?
- Do new tests cover at least one stock tag and one financial reference?

Do not merge solely because automated tests pass: review the PR first, then run
the suite again and have an operator validate the messages using demo data.
