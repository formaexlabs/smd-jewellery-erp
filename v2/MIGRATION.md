# SMD v2 — migration and release contract

## Do not perform a big-bang rewrite

The current Windows installer and separate local SQLite/photo directory remain intact. PR #21 is an unfinished old-interface change; v2 starts from main in `rebuild/smd-v2-clean-foundation`. PR #22 is research only. Do not merge either just to make v2 look complete.

### Phase A — inventory evidence and reversible setup
1. Preserve the existing source SHA, tests, scripts and production-data directory contract. Take a verified archive of a **fictional disposable profile** first.
2. Inventory every route, SQL table, cron/backup, photo path, printer/scale integration and third-party licence action in the current project. Mark each as retained, replaced, migrated, or unsupported pending evidence.
3. Record independent golden examples for material weights, Jangad ownership, postings and photo hashes.
4. Build V2 read-only stock register and detail view with no writes.

### Phase B — domain-by-domain implementation
- Catalogue+photo storage → demonstrate identical tags/photo checksums, then enable intake drafts.
- Custody/Jangad → 50/45 partial returns with same value/owner; explicit approval.
- Diamond/parcel module → evidence-based units and conservations.
- Manufacturing → stage-by-stage issue/receipt, recovery and loss.
- Purchasing/sales → exact linked stock and accounting voucher impacts.
- Accounting → deterministic multi-unit posting, controlled reversal and period close.
- Identity and offline licences → independent tenant authorization/security audit.
- AI → optional explanatory/read-only features after security, then draft suggestions, **no autonomous posting**.

Each step requires both old/new read-only comparison and standalone financial acceptance before write capabilities. Uncertain records go to review, never coerced into an apparently valid posting.

### Phase C — Windows packaging
Build a separately named pilot EXE, isolated installation and data directory, no overwrite of current ERP. Test machine with synthetic stock, repeated install/upgrade/uninstall, power-interruption and restore into another new profile. Verify physical peripherals on the actual operators' systems. Sign distributable release.

### Phase D — release gate
Only a fully reconciled audited data copy migrates to a new production profile with explicit backup. Verify source counts and checksums before switching shortcuts. The original app remains available **read-only** until the operator accepts. Rollback must not create split-brain writes.

## No false acceptance
- A mock screen is not a functioning desktop.
- A passing syntax/UI test is not a financial reconciliation.
- A source hash is not proof the installed version matches.
- A successful installer is not a secure licence.
- An AI proposal is not evidence of actual diamond grading or metal purity.

## First vertical slice
Chosen pilot: **unique tag → inspect piece/photo and weights → add to returnable Jangad draft → review 50/45 outstanding → show source-linked custody, without any sale or value changes**. Build this testable slice before expanding the menu or implementing AI.
