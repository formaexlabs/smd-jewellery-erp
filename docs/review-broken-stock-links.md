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

- **Combined PR #2 + PR #3 code revision `fa6c5dd670f4d1531485837b0a3e00b7a60a91c1`**, verified on **17 November 2026** in Windows PowerShell with **Python 3.14.7** using a disposable virtual environment and SQLite test data: **105 passed, 0 failed, 1 warning** (`StarletteDeprecationWarning` from the installed FastAPI/Starlette test-client dependency). Ran `python -m pytest -q --tb=short` using `Verify-SMD-Review.ps1`; Python compilation and `node --check static/app.js` also passed.
- **Earlier PR #2 code revision `72d3d5baaa7dc135440d96287e3abcfc3e11496c`**, independently verified on Windows with **103 passed, 0 failed, 1 dependency warning**, and Python/JavaScript syntax checks passed.
- Earlier **102 passed** was historical development evidence from before these review fixes; **do not treat it as validation of the combined revision**.
- Automated regression and syntax tests **do not certify the Windows packaged executable, real barcode scanners, digital scales, printer drivers, or user acceptance on actual stock**; those release checks remain pending.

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
