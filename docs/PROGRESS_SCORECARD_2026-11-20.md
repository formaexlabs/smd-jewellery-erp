# SMD Jewellery ERP — Engineering progress scorecard

**As of 20 November 2026 | Draft PR #29 | Not a production approval**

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

- In the actual operator navigation, **Manufacturing, Jangad & approvals,
  Accounting, Excel migration and Reports & insights are not yet enabled
  as complete user workflows**. SQL schema or a pure helper does not make
  these finished features.
- The local ledger `009` is internal and not available through a
  source-voucher, compliant tax/accounting or cloud-authoritative UI.
- Cloud audit/pilot is deliberately isolated from sellable stock.
  Continuous local+Supabase business ledger/stock synchronization,
  multi-user isolation, power-loss and offline conflict recovery remain open.
- Jewellery entry/photo capture, printers, scanners, weighing scales,
  advanced sorting and manufacturer acceptance are not E2E certified.
- All real PostgreSQL migrations 001–009, their transaction/concurrency tests,
  isolated Supabase Auth/RLS cross-business tests, and Windows installer,
  backup/restore and clean uninstall are **unverified** in a disposable E2E
  environment. The draft is not merged or deployed.
- The app's two-workspace product architecture and iOS-inspired Windows-native
  visual language still require design consolidation and operator testing.

## Release gating and next verifiable milestones

1. Complete all seven pinned integration suites using a **fresh disposable
   local `smd_erp_test`**, with zero skipped cases and verified migrations
   001–009. Test conflicting account versions, idempotent replay, wrong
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

A local Jangad issue/return writer and migration 010 have been authored, with
ten passing isolated JavaScript contract/transaction checks. A real PostgreSQL
integration suite for 50 issued / 45 returned is now included in the strict
eight-file acceptance runner but has **not** executed; there is no operator
UI, photo-backed signed voucher, ledger integration or Supabase sync.
**The approximate complete-product score remains 25%.**

## November 20 Jangad migration parse repair

Migration `010_isolated_jangad_custody.sql` contained **three invalid bare
`# SMD Jewellery ERP — Engineering progress scorecard

**As of 20 November 2026 | Draft PR #29 | Not a production approval**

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

- In the actual operator navigation, **Manufacturing, Jangad & approvals,
  Accounting, Excel migration and Reports & insights are not yet enabled
  as complete user workflows**. SQL schema or a pure helper does not make
  these finished features.
- The local ledger `009` is internal and not available through a
  source-voucher, compliant tax/accounting or cloud-authoritative UI.
- Cloud audit/pilot is deliberately isolated from sellable stock.
  Continuous local+Supabase business ledger/stock synchronization,
  multi-user isolation, power-loss and offline conflict recovery remain open.
- Jewellery entry/photo capture, printers, scanners, weighing scales,
  advanced sorting and manufacturer acceptance are not E2E certified.
- All real PostgreSQL migrations 001–009, their transaction/concurrency tests,
  isolated Supabase Auth/RLS cross-business tests, and Windows installer,
  backup/restore and clean uninstall are **unverified** in a disposable E2E
  environment. The draft is not merged or deployed.
- The app's two-workspace product architecture and iOS-inspired Windows-native
  visual language still require design consolidation and operator testing.

## Release gating and next verifiable milestones

1. Complete all seven pinned integration suites using a **fresh disposable
   local `smd_erp_test`**, with zero skipped cases and verified migrations
   001–009. Test conflicting account versions, idempotent replay, wrong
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

A local Jangad issue/return writer and migration 010 have been authored, with
ten passing isolated JavaScript contract/transaction checks. A real PostgreSQL
integration suite for 50 issued / 45 returned is now included in the strict
eight-file acceptance runner but has **not** executed; there is no operator
UI, photo-backed signed voucher, ledger integration or Supabase sync.
 PL/pgSQL function delimiters**. The active draft now uses proper `$`
quoting for all eight trigger functions. A new
`apps/api/test/jangad-migration-source.test.mjs` contains two static
regression tests for balanced quotations and the essential custody guards.
A read-back source inspection counted eight valid openings and closures and
no remaining malformed delimiters.

**Not executed:** the new Node tests, any actual PostgreSQL migration, the
50-issued/45-returned integration case, Supabase isolation, or Windows UAT.
The source-only fix does not justify an increased product-completeness score.



## November 20 inventory availability + custody-read development pass

The unmerged draft now distinguishes **physical availability** from ownership:
- Local inventory summary excludes pieces in `smd_jangad_active_items` from available item/metal totals and reports a separate outstanding Jangad count.
- Inventory search accepts `ON_JANGAD` as a *read-side projection*; it does not overwrite the underlying item status or remove source ownership.
- The Windows operator offers an **Out on Jangad** stock filter, disables normal move/void/BOM writes for those visible records, and labels available metrics accurately.
- The read-only `/v1/jangad/vouchers` and `/v1/jangad/vouchers/:id` API supports per-business committed vouchers, balances, cursor pagination and consistent photographed-*unverified* source-tag snapshots. A new read-only Jangad operator panel uses these endpoints; it cannot issue or return vouchers yet.
- Desktop schema preflight checks 27 required local tables, 14 immutable-history triggers and eight additional Jangad lifecycle triggers. The disposable PostgreSQL preflight also demands the active-custody and issue-line tables.
- Source-level regression cases and additional real-PostgreSQL *test definitions* cover the 50/45/5 scenario, business isolation, custody visibility and read-only voucher details.

**Verification boundary:** these are committed changes and source-read-back checks,
not a successful Node/Vite build or a PostgreSQL migration/integration result.
The repository's current environment has not executed the entire test suite,
disposable local migrations 001–010, Windows installation or Supabase staging.
Photo evidence, signed vouchers, user-facing issue/return actions, actual
Jangad settlement, fiscal accounting and cloud-authoritative custody remain
unfinished. Keep the product score at **approximately 25%** and PR #29 unmerged.
