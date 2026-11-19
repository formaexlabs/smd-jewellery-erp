# Transactional Jangad pilot — isolated SQLite implementation

**Do not use with real stock or production Windows profiles.** This experimental store lives exclusively under `v2/persistence` and has no import, route, server, licensing or installer connection to the legacy SMD application.

## Tested functionality

- Explicit `JangadPilotStore.create_new(path)` for a **new non-existing file**. The application refuses unrelated SQLite files and never overwrites a database.
- Synthetic stock seeding only, with per-tenant tag uniqueness and fixed precision numeric text (g and ct) plus integer paise cost.
- Draft → review with live tag/custody/owner/cost snapshot → commit with optimistic review digest; no stock movement or accounting effect at draft time.
- `BEGIN IMMEDIATE` SQLite transaction includes every piece, voucher state, custody event and idempotency record; a partial failure rolls all of them back.
- One active returnable Jangad per tagged piece (database partial unique index), no duplicate return/reissue, source-linked append-only custody events, operator/tenant scoping and role checks **inside the pilot**.
- Returning 45 of 50 sets 45 holders to the owner and leaves five holders with the party, keeping **all owner IDs, costs, fine-gold grams and diamond carats unchanged**; the charge remains ₹0, with **no journal or receivable generation**.
- Independent event replay audit compares opening custodian, current custodian, voucher outstanding lines and expected states. Read-only queries take a consistent SQLite snapshot.
- `backup_verified_new(path, tenant_id, actor_id)` uses the SQLite backup API and checks SQLite integrity, FK constraints, reopened audit and SHA-256. Destination must **not** already exist. A backup is allowed only for the seeded OWNER of a **single-tenant** pilot file; shared-tenant export is blocked pending tenant-specific encryption and access design. This pilot backup is **unencrypted**: store only inside protected disposable test directories.

## Local test

From repository root (using a normal non-admin Python terminal):

```powershell
python -m unittest -v v2.tests.test_jangad_store
```

Run the standalone end-to-end demonstration too:

```powershell
python -m v2.persistence.demo
```

It creates a disposable SQLite database in the system temporary directory, issues 50 fictional tags, receives 45 and prints the five outstanding tags, unchanged owned cost basis and an audited 95-event movement history. It automatically removes the temporary database after completion and never opens the installed ERP data path.

The 29 new tests run against isolated temporary files, cover a 2,000-piece stock book, concurrency, stale review, 50/45/5, duplicates, tenant limits, simulated mid-transaction failure, tampering detection, reopening and new-only backup. No external libraries, network or paid CI are needed. These tests passed in the development container and the exact GitHub blobs match; **native Windows verification still needs to run after review**.

## Security and production blockers

1. **No identity proof yet.** Pilot operator IDs/roles are seed data. A caller who can impersonate an operator ID could bypass these pilot permissions. Never connect this to a public API or a customer database until a verified licence/identity layer and tenant authorization exist.
2. **Backup isolation is deliberately strict.** Viewer access and multi-tenant SQLite exports are rejected. Tenant-by-tenant encrypted export and independent restore permissions still need engineering.
3. **No actual source signature verification.** `source_ref` is a nonempty string, not proof a signed physical memo or goods handover happened. Add approved document storage, sign-off and hash-linked evidence.
4. **No full accounting integration.** Returnable Jangad must preserve book cost without creating a sale; future conversions to sale are separate authorized workflows with independently balanced ledger effects.
5. **No production migrations.** Pilot schema and seed helpers are not a live stock importer. A versioned migration and dual-run reconciliation are required to move real stock.
6. **No multi-user business concurrency guarantee.** SQLite serializes pilot writes, but actual authenticated multi-device synchronization, offline conflict resolution, recovery, and record locking remain unimplemented.
7. **No portable signed installer.** This is a testable Python domain adapter only. Windows WebView2, printer/scales, photo lifecycle and installer acceptance are separate gates.

This is the first full **persisted** slice of the v2 architecture. Keep the existing ERP and draft PR #21 unchanged until all release gates pass.
