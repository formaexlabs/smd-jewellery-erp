# SMD Jewellery ERP — Windows desktop software foundation

This is a **clean Windows desktop software rebuild**, not a public website, following the Zaveri Bazar / SJE+ functional specification. The former Flask/Python desktop experiments, fictional stock screens and prototype vouchers are not part of this tree. Their Git history is retained for recovery, but nothing here imports their implementation.

The approved transparent SMD navy-and-gold wordmark is the single reused application asset: `apps/operator/public/smd-logo.png`.

**Current foundation:** organisation-scoped jewellery and loose-stone registers; audited stone and bullion source allocations; a physical bullion-lot register; and karigar custody jobs with exact-weight issues, returns and outstanding-material reconciliation. An iOS-inspired operator UI uses only real database data. There is no demo data, simulated billing, imaginary metal balances, or false production-ready designation.

**Not implemented yet:** financial valuations, complete ghat/labour/manufacturing accounting, material reversal and scrap assay/refining, Jangad, monetary and fine-metal obligation ledgers, invoice/GST, Excel migration, multi-PC/offline replication, RFID, an automated local-database installer and a signed customer installer. These will require their own transactionally complete modules before customer release.

## Windows desktop application (not a hosted website)

The customer-facing product is **SMD Jewellery ERP for Windows**. The React operator screens are application UI rendered inside a locked-down native Electron window, **not** a hosted web application. An embedded Fastify business engine handles local IPC requests without listening on an HTTP port. In ordinary installed mode, the operator UI is loaded from packaged files and requires no Vercel deployment, browser tab, DNS, or internet connection.

**Development preview:** the desktop host and first-run local database connection are implemented in `apps/desktop`. The connection URL is restricted to loopback PostgreSQL and stored with Electron's Windows protected storage. PostgreSQL 16+ and the five SMD migrations must currently be installed/provisioned separately. The EXE is **not self-contained yet**.

- `npm run dev:operator` + `npm run dev:desktop`: local development in the native desktop window (two terminals)
- `npm run test:desktop`: local desktop trust-boundary tests, no external services
- `npm run desktop:stage`: compile UI and assemble Electron + local API without secrets, databases or customer records
- `npm run desktop:win`: manual **Windows-only** NSIS installer build (requires installed dependencies); output targets `release/`

**Do not distribute the resulting setup EXE to customers yet.** It remains an unsigned preview until the icon, signed installer, PostgreSQL service provisioner, encrypted/integrity-tested backups and restore drills, migration/update safeguards, accessibility, real Windows build and end-to-end production UAT are complete. There is no automatic cloud sync, remote database connection, or Vercel requirement for the desktop ERP. For multi-terminal shop operations, a separately designed on-premise branch server and authenticated LAN architecture will be required; the current software is intentionally local-single-computer.

See `docs/DESKTOP_ARCHITECTURE.md` for the explicit desktop security and release contract.

## Prerequisites
- Node.js 22.12+ and npm
- PostgreSQL 16+ with a separately provisioned database and application login
- Manual SQL migration and bootstrap (never use production data for development)

## Run in a NEW, EMPTY development database
1. `npm install` on Node.js 22.12+.
2. Create a **new, empty** dedicated PostgreSQL development database. Export its `DATABASE_URL` in the shell before running `psql`. Apply **all five** SQL migrations below, in order, with `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <migration>` (replace `<migration>` with the path). Never target an existing production or legacy ERP database.
3. Copy `.env.example` to `apps/api/.env` and set the same `DATABASE_URL` plus `SMD_ALLOWED_ORIGIN`.
4. Set `SMD_ADMIN_EMAIL`, `SMD_ADMIN_PASSWORD` (minimum 12 characters), `SMD_ORG_NAME` in your local environment; run `npm run bootstrap:admin`. Then clear the password environment variable.
5. For **desktop UI development only**, start `npm run dev:operator` in one terminal and `npm run dev:desktop` in another. Vite serves only the local development UI; Electron is the product window. Set `DATABASE_URL` in the desktop process environment or enter the local connection in its first-run setup. For API-only debugging, `npm run dev:api` is available separately; do not expose it publicly.
6. Run `npm run test:desktop`, `npm test`, and `npm run build`. Database integration tests only run when configured as below.

There is no public self-registration. The backend checks roles and organisation ownership, and revalidates active write permissions within idempotent stock transactions. No remote services are provisioned automatically by this repository.

## Safety and release
This is **an initial production-oriented foundation, not production-ready business software**. See `docs/RELEASE_GATES.md`. It is intentionally not packaged into an EXE or deployed to customers. Do not migrate real books, open balances or inventory into this build.

## PostgreSQL integration tests (isolated database only)

Create a **separate disposable database named exactly `smd_erp_test`** and apply all five SQL migrations (001 through 005, in order) to that database. Set `SMD_TEST_DATABASE_URL` to a connection string whose database name is `smd_erp_test`, then run `npm test`. Tests deliberately retain records in that disposable database so append-only audit invariants remain intact. Destroy and recreate the entire test database between suites as desired. **Never point tests at a customer or production database.** If `SMD_TEST_DATABASE_URL` is absent the database suite reports a skip rather than implying success. The test database must have migrations `001` through `005` applied; use the database name `smd_erp_test` and a PostgreSQL URL, never a customer database.

## Operator access (first release)
- The first administrator is created once through `npm run bootstrap:admin`.
- An administrator can open **Team & access** to create a password-based operator and choose `ADMIN`, `STOCK_OPERATOR` or `VIEWER`. There is no public signup or automatic email delivery.
- Each operator can use **My account** to change their own password. Other sessions are revoked when that password changes.
- Administrators can deactivate/reactivate users. Deactivation also invalidates existing sessions; the final active administrator cannot be deactivated or demoted.
- This early release allows one organisation per user email. Multi-organisation sign-in and any invitation workflow will require their own security design.

## New loose-stone packet workbench

Apply `apps/api/db/002_stone_packets.sql` after `apps/api/db/001_foundation.sql` on a **new dedicated database**. The stone packet register tracks natural or lab-grown diamonds, coloured stones, and simulants. It supports authenticated packet receipts, exact 0.001ct weight, integer pieces, audited relocation, split and merge with conservation and source retention. Certified single stones cannot be split or merged.

This module is **unvalued** and does not post purchases or invoice revenue. Subsequent isolated bullion and karigar custody routes are separately documented below. It must not be used for live financial stock before the accounting and valuation stages are finished.

## Phase 3: tagged-jewellery composition / stone BOM

The **Jewellery composition** action on each tag opens its measured gross, deduction, net and fine metal weights together with an audited list of sourced stone packets. Allocating stones is a real physical stock transfer: the loose packet quantity decreases and a permanent BOM allocation is added to the tagged piece in a single database transaction. The API validates piece versions, packet versions, exact carats and a maximum stone mass of the tag's recorded non-metal deductions; the same packet cannot be double-used through concurrent requests.

In a fresh development database, apply all five migrations in order:
1. `apps/api/db/001_foundation.sql`
2. `apps/api/db/002_stone_packets.sql`
3. `apps/api/db/003_jewellery_bom.sql`
4. `apps/api/db/004_bullion_karigar.sql`
5. `apps/api/db/005_manufacturing.sql`

The second migration was revised within this **unreleased draft branch** to support fully allocated packets. If you previously ran an earlier draft schema on a disposable development database, recreate that database and apply all three latest migration files rather than editing live data.

**Limitations:** a physical stone allocation is not a purchase, sale, ledger entry, or manufacturing production voucher. Gold/bullion-source links are implemented for measured, same-purity metal; reversing a posted allocation and tracking conversion from karigar work into finished goods are not implemented. Corrections to linked pieces are deliberately blocked until a controlled reverse-movement design has been audited.

## Interface direction
The operator UI uses a Cupertino/iOS-inspired design system: soft translucent toolbars, elevated surfaces, rounded sheets, familiar segmented mobile navigation, and comfortable touch targets, with the approved transparent SMD navy-and-gold logo. It preserves dense business tables and avoids decorative fake dashboards. No Apple proprietary fonts or graphical assets are bundled.

## Phase 4 — bullion provenance and karigar custody

**Bullion & metals** records verified source lots by metal, assay, gross weight and physical location. A metal-lot link inside **Jewellery composition** removes that quantity from *available bullion* and records a permanent source-genealogy link to the tagged jewellery piece. The API requires matching metal and measured purity and prevents allocations above the piece's measured net metal weight. Jewellery with linked material cannot be voided through the simple receipt-correction route.

**Karigar custody** registers craft units and custody jobs, issues exact gross quantities from available source lots, records partial returns of **unchanged same-assay** raw metal, and displays by-metal outstanding weights. Issuing reduces warehouse availability; verified returns restore the same source lot. A job can be marked `RECONCILED` only when every issued gram is accounted for by unchanged raw-metal return or a measured production voucher, with no QC-held outputs remaining. This closure does not settle labour, wastage charges or financial accounts.

**Conservation** is checked across exclusive physical states: `available bullion + issued but outstanding at karigar + metal attached to jewellery = original received source weight`, per lot, with an immutable movement trail. This contract requires actual PostgreSQL integration execution and a qualified operational review before use with real stock. Material movements are not rupee ledger postings and do not settle karigar labour, ghat, metal swaps, melting/refining, scrap, loss, shortages, or manufacturing-to-finished-stock conversions.

### Important release limitations
- No customer data migration, production deployment, installer, or existing database changes are performed here.
- All modules remain in a draft PR and are not yet an audited released ERP.
- Source/stone deallocation, transformation and return processes require separate compensating transactions and approvals; deleting or editing recorded events is forbidden.
- Physical reports are grouped by metal. Do not mix gold, silver and platinum fine weight into one financial balance.
- A real Vite build, multi-user tests against PostgreSQL and hardware/UAT remain outstanding.

## Phase 5 — measured manufacturing (draft)

Apply `apps/api/db/005_manufacturing.sql` **after** migrations 001, 002, 003 and 004 on a new, empty PostgreSQL 16+ development database. The test suite requires all five migrations in the disposable database named `smd_erp_test`. Do not attempt this schema against an existing customer database or partially migrated legacy installation.

**Actual implemented physical flow:** an operator records production against one existing karigar issue. The transaction locks the job and issue, ensures the unused source weight covers the conversion, and creates a newly tagged finished jewellery piece in `QC_HOLD`. Its measured net metal is the input weight allocated to finished product; optional recovered scrap is recorded in a separate `QUARANTINED` register and is **not reusable bullion**. A separately recorded process variance is permitted only when the acting user is an active administrator. The core equation per voucher is:

`metal consumed from outstanding karigar issue = finished jewellery net metal + quarantined scrap + approved physical variance`

Each production creates an append-only voucher and stock audit event; it does **not** consume the bullion lot's available stock a second time. Manufactured jewellery shows the originating bullion lot through its karigar issue in **Jewellery composition**, and direct manual bullion allocation is blocked for that manufactured tag.

**QC and closure:** an administrator records a QC-release reason to move `QC_HOLD` jewellery to `AVAILABLE`. A custody job can close only after all issued metal is accounted for through unchanged-material returns or production conversion and every manufactured output has cleared QC. Receipts, output and scrap records are never overwritten to fake reconciliation.

**Still not provided:** independent dual approval for process variance, karigar labour rates and accruals, melt/scrap assay and refinery settlement, ghat/wastage contract terms, multi-source alloy blending, stone mounting during manufacturing, monetary/fine-metal obligation accounting, GST invoices, Jangad, returns/deallocation of an existing completed voucher, offline Windows installer and hardware integration. Recording loss is not a rupee expense, deduction, tax posting or inventory valuation. Separate controlled transactions and professional sign-off are needed before any real financial use.
