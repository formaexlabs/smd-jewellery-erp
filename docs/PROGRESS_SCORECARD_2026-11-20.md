# SMD Jewellery ERP — Engineering progress scorecard

**Updated 1 December 2026 | Source-only engineering update | Not a production approval**

**Approximate complete-product progress: 25% (roughly 26.3% weighted,
rounded to the nearest 5%).** This is a human engineering estimate,
NOT an automatic measurement of code volume, completed tickets, reliability,
or the quantity of tests passed. No deadline or delivery guarantee is
implied. Update when a domain passes an actual business acceptance scenario,
not when another unintegrated source file lands.

| Workstream | Share of product | Estimated implemented+validated portion | Weighted points |
| --- | ---: | ---: | ---: |
| Local architecture, data models and tenant/security foundations | 18% | 60% | 10.8 |
| Serialized jewellery inventory and stock trail | 16% | 45% | 7.2 |
| Bullion, stones, fine-weight and item composition workflows | 12% | 25% | 3.0 |
| Karigar, manufacturing, Jangad and custody lifecycle | 14% | 15% | 2.1 |
| Dual metal/INR accounting, GST, invoices and reporting | 14% | 10% | 1.4 |
| Offline-first local/Supabase operation sync and isolation | 12% | 5% | 0.6 |
| Native Windows operator UX, photography and hardware | 8% | 15% | 1.2 |
| Real database E2E, Windows QA, backup/recovery and release | 6% | 0% | 0.0 |
| **Total** | **100%** | | **26.3 / 100** |

## Evidence that the estimate is not zero

- Ten local SQL migration source files cover organisation/operator identities,
  serialized jewellery, gemstone packet records, bullion/karigar structures,
  manufacturing conservation, local sync, separate cloud-stock pilot views and
  an *isolated* exact-INR/fine-metal ledger.
- The operator React application has accessible inventory receive, movement,
  search, history, bullion, stone, karigar, role and Cloud Sync views.
- The embedded Electron shell enforces local API-only access, session checks,
  read-only schema-preflight and an initial Windows packaging workflow.
- Canonical posting validation uses exact integer atom amounts. An isolated
  ledger writer, guarded receipt seals, operation IDs, replay and read-only
  balance model have targeted isolated tests.
- The cloud design includes pilot audit/stock events, staged row-level policies,
  per-organisation cursors, and pending command recovery, but not live
  complete financial and inventory synchronization.

## Evidence that it is **not** 50%, 75% or production-ready

- **Manufacturing, Excel migration and Reports & insights** are not yet complete customer workflows. Jangad and Accounting now have **read-only local operator registers**, but the full signed issue/return, sale, compliance and financial posting workflows remain disabled. SQL schema or a pure helper does not make these finished features.
- The isolated local ledger `009` now has an administrator-only **read-only UI/API**, but it is not connected to source vouchers, invoice/GST compliance, actual stock movements or an authoritative cloud ledger.
- Cloud audit/pilot is deliberately isolated from sellable stock.
  Continuous local+Supabase business ledger/stock synchronization,
  multi-user isolation, power-loss and offline conflict recovery remain open.
- Jewellery entry/photo capture, printers, scanners, weighing scales,
  advanced sorting and manufacturer acceptance are not E2E certified.
- All real PostgreSQL migrations 001–010, their transaction/concurrency tests,
  isolated Supabase Auth/RLS cross-business tests, and Windows installer,
  backup/restore and clean uninstall are **unverified** in a disposable E2E
  environment. The draft is not merged or deployed.
- The app's two-workspace product architecture and iOS-inspired Windows-native
  visual language still require design consolidation and operator testing.

## Release gating and next verifiable milestones

1. Complete all eight pinned integration suites using a **fresh disposable
   local `smd_erp_test`**, with zero skipped cases and verified migrations
   001–010. Test conflicting account versions, idempotent replay, wrong
   tenant, journal tampering and rollback on real PostgreSQL.
2. In an approved isolated Supabase staging environment, prove two separate
   businesses cannot read or write each other's records, verify real Auth
   revocation and two-device event replay and offline restart.
3. Build and install an unsigned Windows developer EXE on an actual Windows
   machine, test packaging integrity, schema preflight, sign-in/out,
   crash/restoration, photo, barcode/print and weighing scale interactions.
4. Integrate remaining business source-voucher workflows, then close the
   accounting, manufacturing, Jangad and reporting acceptance matrices,
   with independent review and dual INR/metal reconciliation.

**Release verdict:** development only. No customer financial operations
until signed-off local DB, cloud isolation, Windows reliability, security,
and legal/accounting requirements are validated.

**New release check:** both the standard `npm run desktop:win` path and
the guarded PowerShell installer path now require the strict no-skips
`test:postgres:acceptance` gate, running each pinned integration file
separately. Eight isolated release-gate tests pass; the actual PostgreSQL
suites remain unexecuted in the current environment.

## Next complete business operation: Jangad → accounting

The next targeted increase in product progress is **not** another
standalone table or isolated test helper. It is the operator-usable,
tenant-scoped source-to-settlement scenario in
`docs/JANGAD_TO_ACCOUNTING_ACCEPTANCE.md`: 50 individually tagged
pieces issued for zero charge on one Jangad, 45 safely returned, five
reconciled outstanding, and explicit separate metal/INR accounting for
any later authorized sale. This includes immutable vouchers, tag-level
photo evidence, partial returns, duplicate/replay concurrency protection,
zero-charge semantics, exact unit conservation, two-business isolation,
Windows hardware, offline replay and authenticated cloud sync.

**The score is unchanged at approximately 25%** until those workflows
are actually implemented and verified against disposable PostgreSQL,
Supabase staging and Windows. Development-only SQL and mock tests alone
do not count as accepted product functionality.

## November 20 isolated custody implementation

An isolated local Jangad issue/return writer and migration `010` were authored.
Ten focused JavaScript contract/transaction tests were reported from the
earlier pass; the strict eight-file PostgreSQL acceptance runner now includes
a dedicated 50-issued/45-returned Jangad integration test.

**SQL migration source repair:** migration
`apps/api/db/010_isolated_jangad_custody.sql` originally contained three
malformed bare-dollar PL/pgSQL function delimiters. Those were corrected to
proper paired dollar-quote delimiters. New source-level tests check all eight
trigger functions and essential custody safeguards. Structural source
read-back succeeded; this is not proof PostgreSQL executed the migration.

The operator gained a **read-only Jangad register** in a subsequent pass,
not a complete issue/return workflow. The accounting ledger and cloud stock
pilot remain separate. Real PostgreSQL integration, photos, signed vouchers,
complete Windows UAT and cloud-authoritative reconciliation remain blocked.

The approximate complete-product score remains **25%**.

## November 20 inventory availability + custody-read development pass

The unmerged draft now distinguishes **physical availability** from ownership:
- Local inventory summary excludes pieces in `smd_jangad_active_items` from available item/metal totals and reports a separate outstanding Jangad count.
- Inventory search accepts `ON_JANGAD` as a *read-side projection*; it does not overwrite the underlying item status or remove source ownership.
- The Windows operator offers an **Out on Jangad** stock filter, disables normal move/void/BOM writes for those visible records, and labels available metrics accurately.
- The read-only `/v1/jangad/vouchers` and `/v1/jangad/vouchers/:id` API supports per-business committed vouchers, balances, cursor pagination and consistent, photograph-unverified source-tag snapshots. A new read-only Jangad operator panel uses these endpoints; it cannot issue or return vouchers yet.
- Desktop schema preflight checks 27 required local tables, 14 immutable-history triggers and nine additional Jangad lifecycle triggers. The disposable PostgreSQL preflight also demands the active-custody and issue-line tables.
- Source-level regression cases and additional real-PostgreSQL *test definitions* cover the 50/45/5 scenario, business isolation, custody visibility and read-only voucher details.

**Verification boundary:** these are committed changes and source-read-back checks,
not a successful Node/Vite build or a PostgreSQL migration/integration result.
The repository's current environment has not executed the entire test suite,
disposable local migrations 001–010, Windows installation or Supabase staging.
Photo evidence, signed vouchers, user-facing issue/return actions, actual
Jangad settlement, fiscal accounting and cloud-authoritative custody remain
unfinished. Keep the product score at **approximately 25%** and PR #29 unmerged.

## 20 November: Jangad concurrency and gated HTTP pilot

The review identified two important source-level race conditions:
a reservation reinsert could observe an old return snapshot, and a
`REPEATABLE READ` stock edit could miss a newly issued reservation.
Migration 010 now locks the inventory row before verifying return history,
and increments the SAME inventory `row_version` for every issue/return
custody transition. A strict nested trigger guard permits only version-only
transition writes; location, weight, ownership and status edits remain blocked.
Desktop schema preflight now requires all **nine** custody guard functions
and the new active-reservation version bump trigger.

A development-only, disabled-by-default authenticated mutation pilot now
contains party registration, original-ID issue and verified-GOOD return
operations. It is restricted to explicitly opted-in Node test mode with
matched loopback `smd_erp_test` URLs; packaged Electron and normal
operator environments cannot activate it. The Windows Jangad workbench
remains read-only; photographic evidence and signed vouchers remain
mandatory unfinished product tasks.

Read-only custody reconciliation checks original issued/returned/active
counts, missing reservations and exact per-metal gross/net/fine weight.
Ten targeted source-module scenarios passed under an isolated JavaScript
evaluator. This is NOT a PostgreSQL integration result or a production
financial authorization.

**Mandatory remaining verification:** execute the real 001–010
migration suite on disposable PostgreSQL, the 50/45/5 test, the
concurrent return/reinsert negative case, the stale snapshot 40001
check, authenticated pilot requests, Windows UI builds and two-tenant
Supabase staging tests. PR #29 stays DRAFT and the overall progress
estimate stays **approximately 25%**.

## 20 November follow-up: reviewed Jangad race safety and evidence audit

Code review identified the risk of an active-custody reservation being recreated
concurrently with a return, and an old `REPEATABLE READ` stock transaction
missing a reservation inserted after its snapshot. The development migration
now takes the same inventory row lock before checking return history and
increments the inventory row version on every issue and return. The stock
edit trigger permits only the nested internal version-only transition; any
other write while actively reserved remains blocked. The desktop preflight
requires the corresponding ninth custody trigger.

The disposable PostgreSQL acceptance scenario now defines both concurrency
checks, as well as HTTP original-ID replays, wrong-key rejection, actor
spoofing rejection, and per-metal exact custody reconciliation. The read-only
audit also verifies each outstanding tag's `gross - deduction = net` and
purity-derived fine metal quantities. Nine targeted source-module scenarios
passed in the isolated JavaScript evaluator; **none** is a substitute for
running the actual SQL migration or the Windows/Node/PostgreSQL/Supabase
integration suites.

**No deployment or release approval. Approximate complete-product score:
25%, unchanged.**


## 20 November — Karigar, bullion, and preliminary Accounting read-side pass

The development branch now offers keyset pagination and server-side
search for **all karigars**, including more than 200 existing entries,
with a distinct `activeOnly=true` filter used for job assignment.
The metal-provenance picker requests exact metal and purity and
available quantity from PostgreSQL **before** applying the lot page
limit; it supports continuation and reloads post-allocation source data.
The eight-suite disposable acceptance contract has new synthetic
201+/110-lot tests, which are **not yet executed**.

An administrator-only read-only endpoint,
`GET /v1/accounting/local-ledger`, and its desktop register were
committed. They re-use the isolated local ledger's current-ADMIN,
single-snapshot integrity checks, expose signed immutable journal
evidence and present INR/metal/stone atomic units with **BigInt**
without floating-point precision loss. Four route-level tests and
operator formatting/UI tests were defined. A source-based isolated
JavaScript harness passed five authorization/integrity scenarios,
and seven exact-atom formatting cases; **no actual PostgreSQL or
React/Vite build was executed**.

Five stale PR review threads were answered and resolved based on
verified source changes (ignore private photos, mobile sign-out,
durable cloud ambiguity barrier, loopback URL guard and direct
installer acceptance gate). The **two Jangad concurrency review
threads remain open** pending actual PostgreSQL verification.

**The percentage remains ~25%.** The real next P0 acceptance gate is
PostgreSQL 001–010 / all eight pinned no-skip suites, Windows UAT,
isolated Supabase staging and fully integrated accounting/custody.

## November 21 — Per-tag history pagination and test correctness

The integration suite had an incorrect negative assertion that prohibited
**all** stock `RECEIVED` events after a Jangad return. That was fixed:
one original immutable receipt must remain, but a second fabricated
receipt is prohibited. The history API now supports deterministic,
tenant-scoped keyset pagination across stock movement, Jangad issuance
and Jangad return, with original source UUIDs and stable event types.
The Windows operator can retrieve earlier history while rejecting
stale session/dialog responses. A new disposable PostgreSQL acceptance
definition requires 108 historical events across five pages without
duplicates and without cross-organisation disclosure.

Source read-back confirmed the pagination path and its tenant filters.
**No actual PostgreSQL tests, UI/Vite build or Windows installation ran.**
Completion remains **approximately 25%** and the PR remains draft.

## 20 November follow-up: tenant-isolated per-tag custody history

The stock-history endpoint in the draft Windows rebuild now includes
the original issue and return records for a tagged piece, alongside its
physical inventory events, without fabricating an inventory receipt or
sale. Original Jangad party, voucher, timestamp and employee reference
are visible in the read-only audit timeline. All three query branches
are tenant-scoped and the migration 010 item-history index was added.

The operator history formatter passed seven isolated JavaScript source
cases, and the modified Fastify/Jangad test modules passed isolated
JavaScript syntax parsing. The PostgreSQL 50/45/5 acceptance definition
now requires correct custody read-backs and rejects cross-organisation
history access. **No actual PostgreSQL runtime, Vite build, or Windows
installation acceptance was executed here**.

The Jangad and Accounting panels are keyed by both organisation and
operator, and the Accounting panel clears old results when identity
changes. This is source-level protection pending actual multi-session
and Windows GUI tests. **Overall progress remains approximately 25%.
PR #29 remains draft, and all customer writes remain disabled.**

## November 21 — Source merge, website pause, and organisation-bound login

**Repository state:** user requested that the full Windows rebuild from
PR #29 be squash-merged into `main`; GitHub confirmed merge commit
`bbb12b6f8dd6fbec5bba2625ecf443cdf0c94a0a`. The separate
`jewellery-licence-admin` Vercel project was paused and preview
deployments disabled. No Supabase schema or customer books were touched.
Earlier entries in this scorecard that call PR #29 draft or unmerged
are historical snapshots before the merge, **not current Git state**.

**New local operator guard:** successful password authentication now
resolves all current active local memberships. When more than one
business is linked to an operator's email, the desktop demands an
explicit business selection and confirms the resulting session's
organisation before showing stock or accounting. A single-business
operator's sign-in remains unchanged. The selected membership is
rechecked under the original password/session transaction lock.
Cached choices are cleared on credential edits, sign-out and revoked
login. The Windows verification PowerShell script now verifies the
required desktop workspace source rather than rejecting `main`
or detached checkouts.

Seven targeted business-selection cases and six simulated HTTP login
cases passed in an isolated source evaluator. The disposable PostgreSQL
two-organisation login scenario is defined but **not run**. Real
PostgreSQL, offline Windows, signed installer, photos, financial
reconciliation and two-business Supabase staging remain release gates.

**Product completeness estimate: approximately 25%, unchanged.**

## December 1 — Incident investigation and encrypted local backup/recovery preview

**Recovery inspection (read-only):** the SMD licence-admin Vercel project
'jewellery-licence-admin' and its last known deployment are no longer
visible to the connected Vercel team (project and deployment lookups return
404). The website remains offline as requested; no new project or deployment
was created. The SMD ERP itself is a native Windows desktop application and
does not require Vercel.

The public cloud configuration references SMD Supabase project ref
'uvdsppbrlizdlgsncnvi'. The currently connected Supabase organisation lists
only Bankverto, and the SMD project is not visible; a direct lookup is denied.
This does **not** distinguish project deletion from an account/organisation
change or revoked access. No Supabase SQL, migrations, restore, or replacement
project creation was attempted. The previous 19 November read-only review
records that the SMD project had private legacy 'erp' and 'erp_control'
schemas. Supabase sync is optional and not the local ERP's authoritative DB.

**Manual backup preview added on feature branch**
'feat/verify-encrypted-backups':

- Admin-only Electron IPC and a native save dialog; local principal is
  rechecked in the main process.
- Local-only 'pg_dump' custom-format stream goes directly into a
  'SMDERP01' AES-256-GCM container; no plaintext dump file is created.
- Per-file random salt/nonce, scrypt key derivation, authentication tag,
  16–1024-byte recovery phrase, no stored phrase, fail-closed producer
  exit and no-overwrite atomic publication.
- Test-mode/disposable database guard, application exit deferred while
  backup runs, and a mobile/desktop admin-only UI entry.
- Setup screen corrected to require all ten local migrations 001–010.
- A read-only archive verifier streams decryption into `pg_restore --list`;
  it checks the GCM tag and archive table of contents without any database
  connection or writes. It is available from first-run setup and sign-in,
  including when the local business database is unavailable.

The 10 encrypted-container and 9 pg_dump/pg_restore verification tests passed
in an isolated Node 22 test workspace (19/19). A separate source read-back
assertion pass over current GitHub files passed 11/11, and 9/9 JavaScript
modules/test files passed syntax parsing. **These are not** a full repository
test run: no real PostgreSQL backup/restore, React/Vite build, Windows/Electron
GUI, installer, or power-loss test was executed.

**Still incomplete:** actual Windows/PostgreSQL staging-restore acceptance,
full journal/metal/stone and cross-module reconciliation of restored data,
scheduled backups, retention, external copies, recovery drills, cluster
roles/configuration and full Windows acceptance. The new restore path is
source-level and is not a production disaster-recovery guarantee.

**Product completeness remains approximately 25%.** Backup creation
was source-only squash-merged in PR #31 (commit
`d71bdba2d9d4d13db3f7e3eb72dd2efe9dc81f4d`); offline archive verification
was source-only squash-merged in PR #32 (commit
`9f7f081f28388ab6c49ac2e62704c6dfb36e4309`). A real disposable PostgreSQL
round-trip acceptance test and the `npm run test:backup:postgres` command
were merged into `main` in PR #33 (commit
`bd0bd9002038fbc5a96571ac34ef4d439a863370`). It requires explicit
`SMD_TEST_MODE=1` plus a loopback admin URL, creates uniquely named test
databases, restores into a separate database in one transaction, checks
exact per-metal totals and confirms the source is unchanged. It has
**not** been run against a real database here. The desktop stays unreleased
and no customer data was touched.


## 1 December 2026 — non-destructive staged restore source update

PR #34 merged source-only to `main` as commit `f94f1f6b5c54c864e13e1387af6433e9e49b4b0d` (branch: `feature/non-destructive-local-restore-2026-12-01`).

- Adds a staged restore engine that verifies the encrypted archive before
  contacting PostgreSQL, creates a fresh `smd_restore_stage_*` database,
  assigns it to an existing non-superuser app role, and restores from stdin
  with `--no-owner --no-acl --exit-on-error --single-transaction`.
- It never passes the current/source database to `pg_restore`, never uses
  `--clean` or `--create`, and drops only the newly created staging database
  when restore or schema preflight fails.
- Adds explicit administrator activation, a schema-only acknowledgement,
  encrypted preservation of the previous connection, and a preflight-checked
  rollback path.
- Adds an explicit discard path for an unused stage; it checks the generated
  database name, app-role ownership and maintenance permissions, and refuses
  to discard the active database.
- Adds a manual opt-in real PostgreSQL acceptance command:
  `npm run test:backup:restore:postgres`. It requires
  `SMD_TEST_MODE=1`, `SMD_BACKUP_ACCEPTANCE_ADMIN_URL`, and
  `SMD_BACKUP_ACCEPTANCE_APP_URL`. It has **not** been run here.
- Fourteen isolated Node 22 restore-engine and staging-discard tests passed with mocked PostgreSQL,
  pg_restore process and schema preflight (9/9). This is not a real database
  round-trip, a full repository test run, a Windows build, or a full business
  ledger validation.
- No Vercel project, deployment, domain or environment was accessed or changed.
  No GitHub Actions workflow was triggered.

**Product completeness remains approximately 25%.** The staged restore source
work does not increase the validated product-completeness estimate until real
PostgreSQL and Windows acceptance, plus full business-ledger reconciliation,
pass.


## 1 December 2026 — Jangad same-item issue race acceptance

- Added a deterministic two-transaction race to
  `apps/api/test/jangad.integration.test.mjs`: a blocker holds one inventory
  row, two independent issue attempts are confirmed waiting on that same row,
  then the lock is released. The acceptance asserts exactly one committed
  voucher/reservation and exactly one stock row-version increment.
- Updated the pinned PostgreSQL acceptance case name so an empty or skipped
  Jangad suite cannot be mistaken for passing this new scenario.
- The same named scenario now also asserts that a `DAMAGED` return is rejected
  and the item remains outstanding until an explicit QC/discrepancy workflow
  exists; it cannot be silently accepted as a clean return.
- The strict PostgreSQL gate's 12 source-level tests passed in an isolated
  Node 22 harness using mocked readiness/process results. This does **not**
  execute the Jangad SQL or prove the race on PostgreSQL.
- The real `npm run test:postgres:acceptance` remains unrun; all eight pinned
  PostgreSQL suites, migrations 001–010 and the Windows build remain release
  gates. Product completeness stays approximately **25%**.
