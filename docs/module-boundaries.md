# SMD ERP — module ownership and API invariants

This document describes the **existing** production-hardening codebase. It is
not a claim that the Windows ERP, tenancy or owner subscriptions are customer-ready.

## Non-negotiable refactoring rules

- Extract one domain at a time. Never change a route, business transaction,
  precision rule, journal posting, custody rule or authorization dependency
  as an incidental part of moving files.
- Preserve the existing method/path/status/response semantics and CSRF/session
  validation. Freeze the API route catalogue before moving HTTP handlers.
- Each refactor must pass disposable regression, domain-specific failure tests,
  read-only stock audits, CodeRabbit review and native Windows acceptance
  where packaging or hardware is touched.
- Do not overwrite existing inventory, database files, photos or backups.
  Keep original SQL migrations, examples and audit history intact.

## Current domain ownership

| Business domain | Current entrypoints and internal modules | Essential invariant before restructuring |
| --- | --- | --- |
| **Inventory** | `app.py` handles `/api/items`, `/api/inventory/*`, photos, tags, search, diamonds, stock counts, movements and label APIs; `bulk_inventory.py`, `inventory_media.py`, `catalog_taxonomy.py`, `hardware_io.py` implement helpers | Unique physical tag identity, recorded measured units, photo integrity, ownership/location history, source-linked audit evidence |
| **Jangad / Custody** | `app.py` handles `/api/party-custody/issue`, `/return`, `/transfer`, `/outstanding`, `/summary` and vouchers; `operations_v10.py` provides lifecycle evidence | Temporary issue retains title and recorded value; **₹0 charge is not ₹0 stock valuation**; partial returns and party transfers preserve one-piece-per-tag custody |
| **Manufacturing** | `app.py` handles `/api/job-bags`; `operations_v09.py` handles `/api/production` and stage completion | Physical input/output, recovered metal, documented process loss, stage order and karigar custody remain verifiable and cannot create weight by accident |
| **Accounting** | `app.py` handles `/api/purchases`, `/api/orders`, `/api/sales-invoices`, `/api/ledger/*`; `operations_v09.py` adds settlements, purchase batches, trial balance and valuation; `operations_v10.py` covers customer returns | Double-entry INR balance, independent metal-unit balance, immutable source vouchers, atomic sales/returns, no claim of complete statutory/GST accounting |
| **Licensing** | `license-admin/` is the separate owner-only Vercel website; `license_contract.py` contains stand-alone validation helpers | 6/12-month/Permanent periods and renewals may be administered, but desktop customer sign-in and verified tenant isolation are **not implemented**; a typed email alone cannot authenticate |
| **Local core storage** | `smd_core/storage.py` (new shared pure module), imported by `desktop.py` and `recovery.py` | Exact existing Windows/macOS/Linux data paths; local-only environment; no stock or photo writes during import, no WebView2/FastAPI dependency during backup |

## First extracted dependency: GUI-free data location

Previously `backup.py → recovery.py → desktop.py` imported the desktop
window module simply to locate `smd.sqlite3` and `photos`. The refactor
now uses `backup.py → recovery.py → smd_core.storage`. Meanwhile
`desktop.py` **re-exports** `data_directory` and `configure_local_data`
for existing imports, so no user-facing API or data directory changes.

This is deliberately not a new cloud storage system. The desktop continues
to force local SQLite and photos; no migration, network call, licence bypass,
or database write was introduced by the extraction.

## Next safe changes (separate narrow PRs)

1. Freeze the FastAPI route contract (currently 64 `app.py` routes, 12
   `operations_v09.py` routes, and 4 `operations_v10.py` routes) using
   source-only tests for method/path coverage and duplicate detection.
2. Split request/response models into **inventory, custody, manufacturing,
   accounting and licensing** modules while preserving `from models import`
   compatibility and validating Pydantic data constraints.
3. Extract one area of `app.py` into a dedicated router and make every route,
   auth/CSRF dependency and transaction boundary pass the old API tests.
4. After domain boundaries are proven, reduce duplicate data-access logic;
   never merge custody, ownership and financial posting concepts together
   merely because they share an `item_id`.
5. Keep UI work in its own PR, with every advanced professional function
   discoverable instead of hidden behind inaccessible expert modes.

**Acceptance:** a smaller dependency surface, no customer-data changes, and
passing regression/Windows review are required; a lower raw file count is not.
