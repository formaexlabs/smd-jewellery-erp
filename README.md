# SMD Jewellery ERP — Windows desktop software foundation

This is a **clean Windows desktop software rebuild**, not a public website, following the Zaveri Bazar / SJE+ functional specification. The former Flask/Python desktop experiments, fictional stock screens and prototype vouchers are not part of this tree. Their Git history is retained for recovery, but nothing here imports their implementation.

The approved transparent SMD navy-and-gold wordmark is the single reused application asset: `apps/operator/public/smd-logo.png`.

**Current foundation:** organisation-scoped jewellery and loose-stone registers; audited stone and bullion source allocations; a physical bullion-lot register; and karigar custody jobs with exact-weight issues, returns and outstanding-material reconciliation. An iOS-inspired operator UI uses only real database data. There is no demo data, simulated billing, imaginary metal balances, or false production-ready designation.

**Not implemented yet as complete customer workflows:** financial valuations, complete ghat/labour/manufacturing accounting, material reversal and scrap assay/refining, Jangad issuance/returns with photo evidence and signed vouchers (an isolated local custody writer and read-only operator register exist), monetary and fine-metal obligation ledgers, invoice/GST, Excel migration, multi-PC/offline replication, RFID, an automated local-database installer and a signed customer installer. These will require their own transactionally complete modules before customer release.

## Windows desktop application (not a hosted website)

The customer-facing product is **SMD Jewellery ERP for Windows**. The React operator screens are application UI rendered inside a locked-down native Electron window, **not** a hosted web application. An embedded Fastify business engine handles local IPC requests without listening on an HTTP port. In ordinary installed mode, the operator UI is loaded from packaged files and requires no Vercel deployment, browser tab, DNS, or internet connection.

**Development preview:** the desktop host and first-run local database connection are implemented in `apps/desktop`. The connection URL is restricted to loopback PostgreSQL and stored with Electron's Windows protected storage. The current inventory read model excludes pieces actively issued on Jangad, so the desktop requires **all ten local migrations 001–010**, including its custody-reservation table and triggers, before opening. PostgreSQL 16+ must still be provisioned separately. The EXE is **not self-contained yet**. Local sync migration `006_local_sync.sql` is additionally required for the audit-notice preview.

- `npm run dev:operator` + `npm run dev:desktop`: local development in the native desktop window (two terminals)
- `npm run test:desktop`: local desktop trust-boundary tests, no external services
- `npm run desktop:stage`: compile UI and assemble Electron + local API without secrets, databases or customer records
- `npm run desktop:win`: manual **Windows-only** NSIS installer build (requires installed dependencies); output targets `release/`

**Do not distribute the resulting setup EXE to customers yet.** It remains an unsigned preview until the icon, signed installer, PostgreSQL service provisioner, restore workflow and restore drills, migration/update safeguards, accessibility, real Windows build and end-to-end production UAT are complete. Manual administrator-only encrypted backup creation and offline archive verification are implemented. A non-destructive restore-to-staging flow is now merged into `main` as source-only code: it restores only into a new database, runs required schema/custody preflight, and requires a separate administrator activation/restart. Actual Windows/PostgreSQL restore drills, full ledger reconciliation, scheduled backups and retention remain incomplete. An optional authenticated Supabase audit-notice sync preview is included, but physical stock, accounting and manufacturing records are **not yet cloud-reconciled**. There is no remote PostgreSQL connection or Vercel requirement for the desktop ERP. For multi-terminal shop operations, a separately designed on-premise branch server and authenticated LAN architecture will be required; the current software is intentionally local-single-computer.

### Manual encrypted backup preview

An organisation administrator can open **Local backups** in the desktop UI and create an encrypted PostgreSQL custom-format backup. The dump is streamed from local `pg_dump` into an AES-256-GCM container using a separate recovery phrase; the phrase is not stored. A read-only verifier is also available from first-run setup and sign-in, even without a local database connection; it uses `pg_restore --list` to verify the archive structure without restoring anything. These previews require PostgreSQL client tools with `pg_dump` and `pg_restore` on PATH.

**Recovery preview only:** the read-only verifier checks the archive offline. The new restore flow verifies the file, creates a separate `smd_restore_stage_*` database using a local maintenance account plus a non-superuser app role, runs the required SMD schema preflight, and offers a separate administrator activation/restart. It never restores over the source database, preserves the prior connection in Windows-protected storage, and offers a schema-checked rollback to that prior database. An unused staging database can be explicitly discarded only after generated-name and ownership checks. This has not yet been tested against real Windows/PostgreSQL or full ledger reconciliation. Do not delete the working database or rely on a backup as the only copy until recovery drills pass. See `docs/LOCAL_BACKUP_PREVIEW.md`. A separate disposable local PostgreSQL round-trip test is available as `npm run test:backup:postgres`; it requires explicit test-mode opt-in and a local maintenance URL, creates uniquely named test databases, and drops only those databases.

A separate real PostgreSQL staged-restore acceptance command is available as `npm run test:backup:restore:postgres`; it requires `SMD_TEST_MODE=1`, `SMD_BACKUP_ACCEPTANCE_ADMIN_URL` and `SMD_BACKUP_ACCEPTANCE_APP_URL` for a disposable local PostgreSQL 16+ instance. It has not been run here.

See `docs/DESKTOP_ARCHITECTURE.md` for the explicit desktop security and release contract.

## Prerequisites
- Node.js 22.12+ and npm
- PostgreSQL 16+ with a separately provisioned database and application login
- Manual SQL migration and bootstrap (never use production data for development)

## Run in a NEW, EMPTY development database
1. `npm install` on Node.js 22.12+.
2. Create a **new, empty** dedicated PostgreSQL development database. Export its `DATABASE_URL` in the shell before running `psql`. Apply **local migrations 001–010** in filename order, with `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <migration>` (replace `<migration>` with the path). The current desktop fails closed when the Jangad custody schema is missing; do not point this setup at customer or legacy databases.
3. Copy `.env.example` to `apps/api/.env` and set the same `DATABASE_URL` plus `SMD_ALLOWED_ORIGIN`.
4. Set `SMD_ADMIN_EMAIL`, `SMD_ADMIN_PASSWORD` (minimum 12 characters), `SMD_ORG_NAME` in your local environment; run `npm run bootstrap:admin`. Then clear the password environment variable.
5. For **desktop UI development only**, start `npm run dev:operator` in one terminal and `npm run dev:desktop` in another. Vite serves only the local development UI; Electron is the product window. Set `DATABASE_URL` in the desktop process environment or enter the local connection in its first-run setup. For API-only debugging, `npm run dev:api` is available separately; do not expose it publicly.
6. Run `npm run test:desktop`, `npm test`, and `npm run build`. Database integration tests only run when configured as below.

There is no public self-registration. The backend checks roles and organisation ownership, and revalidates active write permissions within idempotent stock transactions. No remote services are provisioned automatically by this repository.

## Safety and release
This is **an initial production-oriented foundation, not production-ready business software**. See `docs/RELEASE_GATES.md`. It is intentionally not packaged into an EXE or deployed to customers. Do not migrate real books, open balances or inventory into this build.

## PostgreSQL integration tests (isolated database only)

Create a **separate disposable database named exactly `smd_erp_test`** and apply all ten local SQL migrations (001 through 010, in order) to that database. Set `SMD_TEST_DATABASE_URL` to a connection string whose database name is `smd_erp_test`, then run `npm test`. Tests deliberately retain records in that disposable database so append-only audit invariants remain intact. Destroy and recreate the entire test database between suites as desired. **Never point tests at a customer or production database.** If `SMD_TEST_DATABASE_URL` is absent the database suite reports a skip rather than implying success. The test database must have migrations `001` through `010` applied; use the database name `smd_erp_test` and a PostgreSQL URL, never a customer database.

## Operator access (first release)
- The first administrator is created once through `npm run bootstrap:admin`.
- An administrator can open **Team & access** to create a password-based operator and choose `ADMIN`, `STOCK_OPERATOR` or `VIEWER`. There is no public signup or automatic email delivery.
- Each operator can use **My account** to change their own password. Other sessions are revoked when that password changes.
- Administrators can deactivate/reactivate users. Deactivation also invalidates existing sessions; the final active administrator cannot be deactivated or demoted.
- An operator with one active business membership signs in normally. If the same email has multiple active business memberships, the operator must explicitly choose the business after password verification; the session is bound to that organisation. Invitation workflow remains separate work.

## New loose-stone packet workbench

Apply `apps/api/db/002_stone_packets.sql` after `apps/api/db/001_foundation.sql` on a **new dedicated database**. The stone packet register tracks natural or lab-grown diamonds, coloured stones, and simulants. It supports authenticated packet receipts, exact 0.001ct weight, integer pieces, audited relocation, split and merge with conservation and source retention. Certified single stones cannot be split or merged.

This module is **unvalued** and does not post purchases or invoice revenue. Subsequent isolated bullion and karigar custody routes are separately documented below. It must not be used for live financial stock before the accounting and valuation stages are finished.

## Phase 3: tagged-jewellery composition / stone BOM

The **Jewellery composition** action on each tag opens its measured gross, deduction, net and fine metal weights together with an audited list of sourced stone packets. Allocating stones is a real physical stock transfer: the loose packet quantity decreases and a permanent BOM allocation is added to the tagged piece in a single database transaction. The API validates piece versions, packet versions, exact carats and a maximum stone mass of the tag's recorded non-metal deductions; the same packet cannot be double-used through concurrent requests.

In a fresh development database, apply the five core migrations (001–005) in order:
1. `apps/api/db/001_foundation.sql`
2. `apps/api/db/002_stone_packets.sql`
3. `apps/api/db/003_jewellery_bom.sql`
4. `apps/api/db/004_bullion_karigar.sql`
5. `apps/api/db/005_manufacturing.sql`

The second migration was revised during the foundation rebuild to support fully allocated packets. If you previously ran an earlier schema on a disposable development database, recreate that database and apply the current required migrations in filename order rather than editing live data.

**Limitations:** a physical stone allocation is not a purchase, sale, ledger entry, or manufacturing production voucher. Gold/bullion-source links are implemented for measured, same-purity metal; reversing a posted allocation and tracking conversion from karigar work into finished goods are not implemented. Corrections to linked pieces are deliberately blocked until a controlled reverse-movement design has been audited.

## Interface direction
The operator UI uses a Cupertino/iOS-inspired design system: soft translucent toolbars, elevated surfaces, rounded sheets, familiar segmented mobile navigation, and comfortable touch targets, with the approved transparent SMD navy-and-gold logo. It preserves dense business tables and avoids decorative fake dashboards. No Apple proprietary fonts or graphical assets are bundled.

## Phase 4 — bullion provenance and karigar custody

**Bullion & metals** records verified source lots by metal, assay, gross weight and physical location. A metal-lot link inside **Jewellery composition** removes that quantity from *available bullion* and records a permanent source-genealogy link to the tagged jewellery piece. The API requires matching metal and measured purity and prevents allocations above the piece's measured net metal weight. Jewellery with linked material cannot be voided through the simple receipt-correction route.

**Karigar custody** registers craft units and custody jobs, issues exact gross quantities from available source lots, records partial returns of **unchanged same-assay** raw metal, and displays by-metal outstanding weights. Issuing reduces warehouse availability; verified returns restore the same source lot. A job can be marked `RECONCILED` only when every issued gram is accounted for by unchanged raw-metal return or a measured production voucher, with no QC-held outputs remaining. This closure does not settle labour, wastage charges or financial accounts.

**Conservation** is checked across exclusive physical states: `available bullion + issued but outstanding at karigar + metal attached to jewellery = original received source weight`, per lot, with an immutable movement trail. This contract requires actual PostgreSQL integration execution and a qualified operational review before use with real stock. Material movements are not rupee ledger postings and do not settle karigar labour, ghat, metal swaps, melting/refining, scrap, loss, shortages, or manufacturing-to-finished-stock conversions.

### Important release limitations
- No customer data migration, production deployment, installer, or existing database changes are performed here.
- The source foundation and tenant-aware login are merged into `main`, but the modules are not yet an audited or released ERP.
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

## Phase 6 — Local + Supabase synchronization foundation (NOT full stock sync)

The Windows operator has a **Cloud sync** workbench. Local PostgreSQL remains the authoritative business engine. `cloud/smd-cloud-public.json` contains the public URL/key configuration for an isolated SMD Supabase audit-notice preview; no service-role key, cloud PostgreSQL password, or Supabase refresh token is bundled into the EXE. On 1 December 2026, the configured SMD project was not visible in the currently connected Supabase organisation and access could not be verified. This is not proof of deletion; confirm the correct Supabase account/organisation before changing the project reference. Cloud sync must be treated as unavailable until access is restored or a separate disposable project is explicitly provisioned.

For an isolated development setup, apply local migration `apps/api/db/006_local_sync.sql` **after** 001–005. It records outbound audit notices *in the same local transaction* as inventory, stones, bullion, manufacturing and QC journal events. A Windows-side sync coordinator authenticates a separate Supabase Auth identity, requires matching verified operator email and the *same organisation UUID*, registers its device, then sends durable outbox notices and retrieves an ordered RLS-controlled cloud audit journal. It retries transient failures while the app runs, preserves conflicting notices for manual review, and never skips gaps in cloud commit sequence.

The server schema is staged in `cloud/smd_sync_foundation.sql`, separately from the legacy private Supabase `erp` and `erp_control` schemas. **It has NOT been deployed.** The SMD project was referenced in the 19 November access review, but the current connected Supabase organisation no longer lists it and the project cannot be accessed through the current connection. Before any live activation, first resolve account/project availability, then test RLS cross-tenant denials, device revocation, duplicate replays, sequence ordering, rate limits and release rollback in a separate isolated development environment. Provision each SMD cloud organisation and corresponding Supabase Auth memberships through an approved trusted administrator flow, using the exact local organisation UUID. Never permit a desktop user to create their own cloud membership or change their role.

**Precisely what is implemented:** append-only **audit notice metadata** moves local → Supabase, and the authenticated cloud journal pulls back into a separate local inbox. It does *not* copy or reconcile actual inventory rows, jewellery valuations, fine-metal obligations, karigar WIP, accounting, payments or device-specific stock writes. The cloud journal entries are device-submitted notices, **not verified cloud-authoritative financial vouchers**.

**To achieve the requested full product:** all material and monetary mutations must move to an authenticated, tenant-scoped **cloud-authoritative command service** with durable operation IDs, expected versions, central conflict/conservation checks, and ordered projection to local PostgreSQL. Devices may read cached records offline; unsafe cross-device inventory postings must remain disabled or explicitly provisional until the cloud accepts them. Realtime is a notification accelerator, never the sole source of missed changes; checkpointed pull/retry must recover after power or internet failure. No silent last-write-wins for grams, carats, karigar custody or rupees.

The pilot requires the desktop app to be open and a matched operator signed in. It does not yet synchronize while the EXE is closed, and cloud refresh tokens are not persisted across restarts. Do not represent the UI as proof of fully synchronized stock.

### November 2026 sync hardening

The desktop now serializes first-run database setup before any await and can reopen its operator UI after a transient Vite/page-load failure without switching the active database. IPC validation separates the local API pathname from search values so normal search terms containing periods or asterisks work. Authentication tokens are invalidated on failed verification or cancelled sign-in, refresh cannot switch accounts, and each sync cycle rechecks active local and Supabase membership.

Cloud event attribution has been clarified: `relay_user_id` identifies the Supabase member uploading a local notice. `local_actor_id` in the notice is **not** an independently verified cloud actor, so it is never a financial approval signature.

Supabase changed its Data API table exposure defaults in 2026. When validating this **unapplied** migration on a separate test project, explicitly confirm that only the four RLS-protected read tables and two authenticated RPCs are exposed as intended. SQL GRANTs and RLS alone must not be assumed sufficient for exposure. See https://supabase.com/changelog?types=breaking-change and https://supabase.com/docs/guides/api/securing-your-api.

## Stage 7 — Cloud-authoritative stock command PILOT (not deployed)

SMD now contains a **separate, disabled-by-default stock pilot** for the eventual local + Supabase architecture. The new cloud SQL in `cloud/smd_stock_command_pilot.sql` (run after the staged sync foundation, **isolated development project only**) introduces authenticated, tenant-scoped **RECEIVE** and **RELOCATE** commands. Their cloud transaction atomically validates operator/device membership, exact weights, optimistic `row_version`, idempotent `operation_id`, and a per-business ordered event sequence. Every fresh pilot receipt starts on **QC_HOLD**, never saleable stock; this stage cannot create invoices, transfer ownership, or post any money/fine-metal obligations.

Local migration `apps/api/db/007_cloud_stock_projection.sql` (after 001–006, disposable local development database only) stores a **separate preview register and immutable cloud inbox**, not changes to `inventory_items`. The Windows sync worker fetches cloud-committed item snapshots and advances the local cursor only after each full ordered batch commits. Weight, purity, net and fine mass are checked with exact integer arithmetic; cloud NUMERIC values are serialized as **decimal strings** to avoid JavaScript precision loss.

**Explicit opt-in for developers only:** run an unpackaged Windows desktop development build with `SMD_ENABLE_CLOUD_STOCK_PILOT=1`, apply both new migrations in their correct test environments, and pair a verified local operator with a trusted Supabase Auth membership and registered device. The installed/released EXE cannot enable this pilot through a user setting. The Cloud Sync screen shows QC-held pilot copies only when this flag is active; they are **not counted in real local inventory**. The cloud RPC is callable only with a properly authenticated, authorized Supabase user; no service-role key is bundled.

The staged modules and tests have not been verified against live PostgreSQL, Supabase RLS or a Windows installer. They are **not** production-ready and have **not** been applied to the existing SMD Supabase project. Next: a disposable-project tenant isolation test, conflict/rollback/idempotency verification, robust reconciliation and an authorized migration of actual local domain commands, followed by audit-safe accounting and manufacturing integration. Ordinary two-way stock/accounting sync remains disabled.

## Stage 8 — Recoverable offline stock requests (isolated development pilot)

Local migration `apps/api/db/008_cloud_stock_command_outbox.sql` follows 001–007 **only in a disposable test database**. It stores an immutable tenant/user/device-scoped command request and its **persistent operation ID**. The first state is `PENDING`: saving it does **not** receive a piece into business inventory, update weight balances, issue any jewellery or create an accounting entry. The request can be saved while the internet is unavailable by a locally authenticated writer with an existing verified cloud pairing.

When the same operator pairs with Supabase again, the Windows sync loop checks local and cloud membership, submits pending pilot commands to the cloud-authoritative RPC, and uses the original operation ID for the initial cloud submission. Only a verified cloud confirmation may transition the request to `ACKED`. Once dispatch has been attempted, transient network failures preserve a durable **outcome-unconfirmed** hold; they do not authorize an automatic resend. Confirmed cloud version conflicts or cloud-side validation rejections may move it to `BLOCKED` for review, never last-write-wins. **Local role changes, expired cloud access, malformed local queue entries and ambiguous cloud acknowledgements do not prove cloud rejection:** the original request stays unresolved as `PENDING`, with the same operation ID, until an authorized reconciliation can establish the result. A lost local acknowledgement must be recovered by a scoped, read-only original-operation lookup before any new dispatch is considered. A command from one operator/device is **never automatically submitted as another operator**.

A development-only Cloud Sync view displays pending, accepted and rejected requests, including conflict reasons. The associated preview inventory remains `QC_HOLD` and separate from `inventory_items`. The pilot is still disabled in packaged Windows builds and does not synchronize business accounts or actual inventory. Pending, never-before-dispatched requests can be sent while the desktop app is running and its original operator is paired online. Dispatched but uncertain requests remain suspended for read-only reconciliation. No background/cloud service when the EXE is closed is implemented yet.

Run `npm run test:desktop` for pure JavaScript queue tests. The disposable database test `apps/api/test/cloud-stock-outbox.integration.test.mjs` requires migration 008 and `SMD_TEST_DATABASE_URL` pointing **exactly** to `smd_erp_test`; no real customer DB or live Supabase project may be used.

## Stage 9 — Read-only recovery of cloud-committed stock requests (staged, not deployed)

New cloud migration `cloud/smd_stock_operation_lookup.sql` is applied **after**
the un-applied `cloud/smd_stock_command_pilot.sql`, **only in an isolated test
Supabase project**. It creates a narrow authenticated RPC to inspect an
operation already committed in the canonical cloud command log. The RPC
verifies a live Supabase Auth session, active business membership, the
original operation's actor and original device. It accepts a downgraded
VIEWER only for reading their *own* original operation. No direct access
to `smd_pilot_stock_operations` is granted.

The Windows sync worker first searches for the original cloud operation ID.
A matching canonical cloud receipt can safely mark the original local
request `ACKED` without submitting any new stock command. A null result
means **unknown**, never rejected. If an initial command was dispatched,
the original immutable request stays held and is **not automatically submitted again**.
A revoked cloud session, ambiguous response, or unverified tenant remains
`PENDING` and requires reconciliation. Even after a local downgrade,
read-only reconciliation can confirm the original command, provided the
original user's current cloud membership remains valid.

This is **not** production multi-device stock sync. No customer Supabase
tables have been modified, and local pending requests still do not change
real jewellery stock or accounting. All new SQL/RLS, two-device concurrency,
power-loss recovery and Windows tests remain release blockers.

## Karigar custody screen reliability (development branch)

The Karigar production screen now treats job identity and response order as
financial safety checks. A late response for an earlier selected job cannot
replace the active job's custody details, and a job-bound action must match
the selected job's reconciliation ID before submission.

The bullion source selector now searches by lot code/storage location and
supports the API's cursor continuation rather than silently dropping source
lots beyond the first page. Stale search results cannot remain selected
after the filter changes. Pure selection/cursor regression tests are in
`apps/operator/test/karigar-selection.test.mjs`.

**Not verified on a Windows installer**: actual React build, keyboard/scroll
behavior and tests against a disposable PostgreSQL dataset with 101+ lots
remain release gates. Production remains untouched.

## Stage 10 — Recovery and operator polling safety

The cloud stock pilot now enforces ordered local command submission:
an earlier pending request cannot be overtaken while it is waiting for its
retry window. Read-only cloud recovery rotates through bounded pages of
the original operation IDs so a committed result behind several still
UNKNOWN entries remains discoverable. A malformed cloud command response
is explicitly classified as an ambiguous outcome and never posted as a
definitive rejection. Concurrent identical acknowledgement writes can be
confirmed idempotently.

Cloud audit results are owned by the connected session, not the most recent
ten-second poll. Viewing more rejected requests does not cancel an audit
read or start overlapping reads. All these changes remain staged on the
unmerged PR: **no live Supabase migration, true Windows installer build,
actual PostgreSQL integration or production enablement has been performed**.

### Stage 11 — Private cloud recovery function

The staged `cloud/smd_stock_operation_lookup.sql` now uses an invoker-only API wrapper calling `smd_internal.read_stock_operation` (SECURITY DEFINER, fixed empty search path). It preserves the existing tenant, original actor/device, live-session and active-membership checks. The private lookup and public wrapper both have explicit EXECUTE grants for `authenticated` only; the raw operations table is not exposed. `cloud/tests/stock_operation_lookup_security.sql` adds *read-only* catalog/grant assertions to run **only after deployment on a disposable Supabase staging project**. This test has not been run against Supabase; do not apply the staging SQL to the existing SMD or Bankverto projects.

## Windows verification entry point (draft rebuild)

From a PowerShell terminal in the SMD repository on `main` or a reviewed feature branch, install dependencies with `npm.cmd install --no-audit --no-fund` if needed, then run:

```powershell
.\scripts\Verify-SMD-Local.ps1
```

This checks Node >=22.12, the required Windows desktop source layout, the API unit tests, desktop unit tests, newly added karigar selection tests and a React/Vite operator build. Database suites may **skip** unless `SMD_TEST_DATABASE_URL` is defined. For integration tests, migrate an expendable local PostgreSQL database named exactly `smd_erp_test` through 001–010 and run `.\scripts\Verify-SMD-Local.ps1 -RequireDatabase`; the script rejects remote or production DB URLs. A local unsigned installer is an optional separate step: `-RequireDatabase -BuildInstaller`. No script applies cloud migrations, signs software, or deploys to a customer. Supabase isolation, Windows install/uninstall, backups and two-device financial correctness remain independent release gates.

## Stage 12 — Database test-target and indeterminate cloud-write safety (draft only)

**Production and customer records remain untouched.** The Windows verification
script rejects PostgreSQL connection-string URL query parameters and fragments,
including `?host=...` overrides that can redirect `pg` away from the apparent
loopback host. Crucially, **each of the eight pinned local PostgreSQL integration suites**
now invokes the same `assertDisposableDatabaseUrl` guard even when run
directly without the PowerShell script. Only a literal loopback PostgreSQL
host and the exact disposable database name `smd_erp_test` may be used.
`apps/api/test/test-database-url.test.mjs` covers accepted and rejected
connection strings.

In the development-only cloud-stock outbox, **before** submitting a command
over HTTPS, the desktop now commits a durable `SMD_OUTCOME_UNCONFIRMED:`
marker to its immutable operation record. If the app stops after the cloud
commits or receives an undecodable successful HTTP response, the next cycle
must **not** automatically submit that same request. The original operation
remains `PENDING` until a read-only, user/device/tenant-authorized cloud
operation lookup confirms it and safely records the original ACK. An HTTP timeout, rate limit or server error after a dispatch attempt is
**not** proof that the operation failed. The original request stays suspended
with the durable marker, even if the cloud lookup temporarily returns NULL;
only a verified original receipt can resolve it. A cloud response with HTTP 200 and invalid JSON
is now classified as `AMBIGUOUS_CLOUD_RECEIPT`, never as a confirmed
rejection. No pending request changes actual local jewellery stock.

The developer tests have not yet run against a real PostgreSQL instance,
Supabase staging database or installed Windows EXE. The cloud pilot remains
disabled in packaged builds and customer release remains blocked.


## P0 hardening and P1 shadow integrity audit (19 November 2026)

The first administrator is now created under a transaction-scoped advisory
lock. Windows first-run checks all 22 core database tables, 12 active immutable
history triggers and manufacturing status constraints before opening the
operator workspace. A dispatched cloud pilot command that loses its HTTP
response or local ACK retains a durable outcome-unconfirmed barrier; it is
never automatically resent merely because of a timeout.

The **development-only** Cloud Sync workbench includes an administrator
button that audits the separate `smd_cloud_stock_inbox` and
`smd_cloud_stock_projection` in one repeatable-read, read-only snapshot.
It checks consecutive commit sequences, per-item history versions, and
each latest exact-weight snapshot against the projected row. **This is
not genuine business-stock synchronization.** An empty or passing shadow
audit says nothing about real jewellery, bullion, or financial balances.

The isolated two-business staging check now refuses empty fixture tables:
both owners must first see known positive records in all six readable
cloud tables and their own committed original stock receipt. See
`docs/STAGING_ACCEPTANCE.md`, `docs/P0_FOUNDATION_PASS_2026-11-19.md`
and `docs/P1_SYNC_PASS_2026-11-19.md`. The Supabase session-revocation
checks and staging SQL are present in the merged main source tree but remain un-deployed; no cloud
migrations, customer database records or production settings were changed.


The optional **developer-only** cloud mirror check now fetches original
Supabase QC pilot events in bounded pages and compares each original event,
operator, device, exact measurement snapshot and source sequence to the local
immutable QC event inbox. Its Windows UI then separately verifies that the
local QC projection matches that inbox at the same cursor. Empty history,
an ahead-of-local cloud, inaccessible data and truncated audit history cannot
yield a successful mirror result. Local and cloud active ADMIN credentials
are checked before the cloud comparison. This **still does not** synchronize
or validate genuine jewellery and financial records. See
`docs/P1_SYNC_PASS_2026-11-19.md`.


### Supabase cloud operator session revocation (draft P0 safety gate)

The Windows application now requests `POST /auth/v1/logout?scope=local`
with the paired operator's JWT. Explicit Cloud Sync Disconnect and
local account switching require the server's **HTTP 204**, or a staged
read-only original-session RPC proving that the Auth session is absent,
before reporting secure sign-out. A failed or unavailable Auth request retains the pairing
for retry, rather than silently discarding the original remote session.
A new Supabase sign-in cannot replace an active cloud account without
first confirming logout.

**Important:** A forced offline shutdown cannot guarantee that the remote
Auth session was revoked. Unexpired access tokens can remain usable for
RLS reads until token expiration, even after server revocation;
sensitive staged RPCs separately require an active `auth.sessions` row.
Complete offline recovery, real two-device Auth session tests and
expiration-policy review remain mandatory release blockers. See
`docs/P0_CLOUD_SESSION_REVOCATION.md`.


## Isolated local journal (development)

Migration `009_local_ledger.sql` and `isolated-local-ledger.mjs` add an exact, transactionally sealed journal. The rebuild now also has a **local administrator-only, read-only** API and operator register; it displays exact balances and immutable posting references but **cannot create purchases, sales, GST invoices, live stock settlements or cloud-synchronized financial statements**. No externally exposed customer posting API or remote posting route uses it. The disposable PostgreSQL testing instructions and limitations are documented in `docs/P1_LOCAL_LEDGER_SLICE.md`.


## Database-backed release verification

An optional `npm test` run can return success while the PostgreSQL
integration suites are **SKIPPED**. For actual database acceptance, use
`npm run test:postgres:acceptance` with a fresh, local-only disposable
`SMD_TEST_DATABASE_URL` pointing to database `smd_erp_test`.
The command pins eight integration files and fails on **any**
skipped, failed, todo, cancelled or incomplete TAP test result.
It never connects to production Supabase or executes remote migrations.

On Windows, use `scripts/Verify-SMD-Local.ps1 -RequireDatabase` to
enforce the strict gate as part of the full source/build check.
`-BuildInstaller` now requires that flag **before** any build work starts.
These controls do not make the unsigned developer EXE suitable for
real jewellery inventory or financial operations.

See `docs/P1_LOCAL_LEDGER_SLICE.md` and `docs/RELEASE_GATES.md`
for the remaining real PostgreSQL, Supabase and Windows release gates.


### Installer safety verification

The supported Windows installer command is `npm run desktop:win`. It now
runs `test:postgres:acceptance` first, even if the PowerShell verification
wrapper was bypassed. Each of the eight pinned PostgreSQL integration files runs separately,
and Node TAP must report the specific code-reviewed integration case
for that file. The gate first opens a **read-only connection** to confirm
the real local `smd_erp_test` server and its required migrated tables.
Node 22's misleading file-level PASS for an empty test file is rejected.

This establishes real database availability and the named test execution,
but cannot by itself prove that every assertion inside an integration
test made a live database query. Manual test-body review, real concurrency
testing and Windows installer acceptance remain necessary.

These are development release gates; they do not yet establish that the
installer works on a Windows workstation or that cloud sync is safe for
customer accounting. Do not use the current preview for live stock.


## Isolated local Jangad custody (draft; not operator-enabled)

Local migration `010_isolated_jangad_custody.sql` and
`apps/api/src/isolated-jangad.mjs` introduce a first internal-only
issue/return transaction path for tagged pieces. Issued items acquire an
exclusive custody reservation, which prevents normal stock editing while
outstanding; returning a piece once releases that reservation. Voucher and
return history is immutable, and one unmodified operation ID can be replayed
after a lost response. This is **NOT** a sale, GST invoice, accounting
journal or cloud-confirmed stock movement.

The disposable `jangad.integration.test.mjs` exercises **50 issued /
45 clean returned / 5 outstanding** on real PostgreSQL, but has **not**
been executed in this environment. All eight pinned PostgreSQL suites,
migrations 001–010, Windows packaging, photography and Supabase staging
must pass before this is allowed to affect actual jewellery.

The operator UI shows a **read-only** Jangad custody register and the separate outstanding inventory filter. The isolated writer is not enabled for customer operations; its authenticated mutation pilot is restricted to an explicitly guarded disposable test database.
Do not interpret a source commit as an enabled feature. Full constraints
and limitations: `docs/P2_JANGAD_LOCAL_SLICE.md`.

## Jangad inventory availability (draft-only)

The local inventory summary now excludes pieces with active Jangad custody reservations from physically **available** counts and metal weights; its separate `on_jangad.item_count` records outstanding pieces. Inventory search can filter `status=ON_JANGAD` as a computed read-side state; underlying ownership, stored stock status, measured metal and acquisition cost are unchanged. The new Windows Jangad custody panel provides **read-only** committed voucher/partial-return detail. It cannot issue, accept, sign, photograph, sell or settle custody. This requires local migration 010 and its triggers, so the desktop fails closed if the full 001–010 schema is missing. The read-side code and integration tests have not passed real PostgreSQL/Windows acceptance; do not use for customer operations.

### Custody concurrency and local-only mutation pilot

Draft migration 010 now writes the stock row's version on each Jangad
issue and return, and locks that row before allowing reservation creation
after an earlier return. This protects against stale
`REPEATABLE READ` updates and concurrent return/reinsert races; those
real PostgreSQL cases are pinned in the disposable integration suite but
have **not yet been executed**. The three `/v1/jangad/pilot/*`
mutation endpoints are disabled unless the test process explicitly opts
in and uses the dedicated loopback `smd_erp_test`. They are not Windows
operator functionality or customer release approval. The end-user Jangad
panel remains read-only until the photo-backed signed-custody workflow,
financial settlement and cloud authentication are completed.


## Karigar and bullion catalogue discovery (draft-only)

The operator can now search and paginate the full organisation-specific
karigar register when assigning a work order; inactive artisans are filtered
before the page limit. The bullion source selector filters exact metal,
assay and positive remaining weight **in PostgreSQL**, so a valid older
lot cannot disappear behind one hundred newer incompatible lots. Both
selectors support continuation, and the bullion selector refreshes after
a successful metal-source allocation. Synthetic >200-name and 110-lot
PostgreSQL acceptance cases are authored but **not executed**.

## Preliminary local Accounting register (draft-only)

The Windows operator includes an **administrator-only read-only**
`Accounting register` sourced from the separate migration-009 ledger.
`GET /v1/accounting/local-ledger` uses a repeatable-read PostgreSQL
snapshot, rechecks current administrator membership and rejects incomplete,
unbalanced or canonical-source-inconsistent journal evidence. Balances
are exact signed atom strings, formatted with `BigInt` for INR paise,
fine gold/silver/platinum milligrams and stone 1/10,000 carats. This panel
cannot post, approve, settle, invoice, file GST or reconcile with
Supabase or physically traded stock. The integration suite includes a
two-business authenticated HTTP test definition; it has **not** passed
actual PostgreSQL acceptance. No production books were changed.

## Per-tag custody evidence in stock history (draft-only)

The authenticated local stock-history endpoint now combines physical stock
receipt/relocation/void events with immutable **Jangad issue and verified GOOD
return** evidence. Each branch is organisation-scoped; the custody events
carry the original voucher code, party, actor and timestamp. The UI clearly
distinguishes `Issued on Jangad` and `Returned from Jangad`: these are
**not** sales, ownership transfers, new stock receipts or ledger postings.
A tenant-prefixed item-history index was added to draft migration 010.

The per-tag stock/custody timeline now uses a stable event cursor
`(occurred_at, source_rank, event_id)` across all three immutable
record sources. The desktop supports **Load earlier history**, so a busy
tag with more than 100 movements is not silently truncated. Queries
remain organisation-scoped and changing the operator, page or dialog
invalidates stale history responses. The disposable PostgreSQL test
now requires 108 events to appear exactly once across five pages;
**that actual database test has not yet run**.

The existing disposable PostgreSQL 50/45/5 scenario now includes read-back
checks for an issued tag, returned tag, outstanding tag and another business.
The actual PostgreSQL migration and acceptance suites have **not been run**
in this environment, and the Jangad write workbench remains disabled.
The Jangad and preliminary Accounting screens are also remounted on a
business/operator identity change so an old tenant's cached detail cannot
be reused by a different local session.

## Current local operator login and business isolation

An operator with **one active business membership** signs in normally.
After a valid password, an operator who belongs to **multiple businesses**
must explicitly choose one organisation; no first-match selection is
permitted. The issued session token is bound to that membership and
rechecked for revocation within the local PostgreSQL transaction.
The operator screen displays the chosen business and requires sign-out
and reauthentication to switch. Business names are returned **only
after password verification**, not to anonymous clients. See
`apps/api/test/login-organisation.test.mjs` for deterministic source
checks and the disposable PostgreSQL inventory integration test for
scope and role verification.

**Do not infer full multi-device/remote-cloud tenant isolation from this
local sign-in fix.** That remains a separate release gate.
