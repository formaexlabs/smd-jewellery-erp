# Release gates — do not call this software production-ready until passed

- [ ] Exact metal/piece/carats, valuation, BOM and cross-module event conservation proven with adversarial tests
- [ ] Atomic end-to-end workflows for purchase, sale, Jangad, returns, karigar WIP, melting and split/merge
- [ ] INR accounting and separate fine-metal obligations reconciled against physical stock
- [ ] GST/HSN, HUID, IRN, E-way and KYC logic reviewed with qualified India tax/compliance professionals
- [ ] Authorisation verified per organisation, operator role, resource and every mutation; MFA, recovery and login abuse controls reviewed
- [ ] Immutable postings, approvals, audit retention and reversal workflows verified
- [ ] Migration dry-run plus rollback and real-world Excel files tested without duplicate tags/stock
- [ ] Concurrency tests (two simultaneous operators allocate the same piece), race retry/idempotency tests
- [ ] Actual Windows installer, serial scale, barcode/RFID printer/scanner and physical print testing
- [ ] Offline operation and reconnect conflict policy verified with real power/network failures
- [ ] Backups/restores, disaster recovery, monitoring, security review and penetration testing complete
- [ ] Named production reviewer signs an end-to-end UAT run using reconciliation examples

Current status: foundation phase. A login and working internal inventory register are **not** sufficient to clear any broader release claim.

- [ ] Stones: PostgreSQL integration demonstrates atomic receipt, partial split, same-grade merge, relocation, tenant isolation, repeated-request idempotency, stale-version rejection and event conservation
- [ ] Stone cost valuation, certified stone lifecycle and jewellery BOM issuance reconciled with genuine accounting before a production release

- [ ] Jewellery BOM: prove conserved loose and attached stones in a disposable PostgreSQL environment, including conflicting allocations, whole certified stones and constrained deductions
- [ ] Implement and verify auditable material return/deallocation, replacing no postings silently
- [ ] Verify the finished jewellery's metal-source lot genealogy and multi-metal BOM, separately from measured net/fine values
- [ ] iOS-style UI: verify contrast, keyboard focus, mobile bottom navigation, dialog accessibility, pointer and touch interactions on representative phones and Windows
- [ ] Run a real frontend build; static syntax checks alone are insufficient for JSX

- [ ] Run all migrations 001-004 on a disposable PostgreSQL 16+ instance and execute materials.integration.test.mjs for conservation, issue/return concurrency, idempotency and organisation isolation
- [ ] Reconcile a fully traceable jewellery tag's source net metal and fine weight across lots and compare physical weights against independent assay evidence
- [ ] Add real karigar-produced finished stock, multi-stage WIP, partial production returns, wastage/ghat approvals, scrap/dust recoveries and enforce exact metal conservation during conversion
- [ ] Introduce controlled compensating returns for both stone and bullion BOM attachments; do not edit immutable audit history
- [ ] Validate stock ownership, double-issue prevention and customer-operation permission changes under concurrent database transactions
- [ ] User-test the iOS-inspired bullion/karigar screens on Windows and touch devices, including keyboard, reader, focus containment and responsive stock tables

- [ ] Apply 005 manufacturing migration to isolated PostgreSQL after migrations 001-004 and execute manufacturing.integration.test.mjs without skips
- [ ] Check duplicate and simultaneous production submissions under actual PostgreSQL locks, plus issue raw returns racing against production
- [ ] Verify per-issue conservation: issued = unchanged raw returns + finished net + quarantined scrap + approved variance + outstanding WIP
- [ ] Verify manufactured jewellery never incurs a second direct bullion debit; production outputs stay QC held until permitted admin release
- [ ] Define truly independent process-loss approval, maximum tolerances, maker-checker, documented scrap assaying and reconciliation ownership
- [ ] Integrate production labour, karigar rates, contractual ghat/wastage, melting, alloy mixing, stone BOM, net/fine metal obligations and INR journals
- [ ] Run real Vite/React production build plus screen-reader/keyboard/touch UAT on the latest iOS-inspired materials and manufacturing interfaces

## Windows desktop software release gates

- [ ] Run `npm run test:desktop` and actual Electron smoke tests in a clean Windows 11 user profile, not only a browser preview
- [ ] Run `npm run desktop:win` on Windows and verify signed installer install, upgrade, uninstall, rollback and branded taskbar/EXE icon
- [ ] Package a supported local PostgreSQL provisioning workflow and restricted service account without relying on separate manual SQL instructions
- [ ] Complete encrypted, integrity-verified, scheduled local backups and restore drills, with explicit customer ownership and offline retention settings (manual creation and source-level staged restore previews exist but are not yet accepted for production)
- [ ] Run the manual `SMDERP01` backup, read-only verifier and new non-destructive staging restore on actual Windows + PostgreSQL 16+, including maintenance/app-role permissions, compatible client tools, failure cleanup and restart behavior
- [ ] Validate migrations 001–010, immutable journal history, exact per-metal and per-stone conservation, operator memberships, record counts/hashes and cross-module ledger reconciliation on the restored database before any connection switch
- [ ] Prove the current live database remains untouched throughout restore validation; require a separately approved connection switch only after both schema and business-ledger checks pass; verify the encrypted previous-connection rollback and failed-rollback behavior
- [ ] Test wrong recovery phrase, modified authentication tag, truncated archive, empty dump, failed `pg_dump`, insufficient disk, interrupted process, power loss, existing target, removable volume and cross-Windows-user recovery
- [ ] Include database roles/permissions, extensions, external media, Windows PostgreSQL service configuration and restore prerequisites in a documented full-system recovery plan
- [ ] Implement scheduled backup lifecycle, retention rotation, verified off-device copies and recovery phrase/ownership procedures; never store the recovery phrase in SMD
- [ ] Verify Electron isolation: no Node in renderer, safe IPC allowlist, no external URLs, no HTTP listener, permissions denied and safe encrypted configuration
- [ ] Verify offline startup and CRUD, power-loss recovery, interrupted transaction rollback, concurrent local operators and negative authentication cases
- [ ] Decide whether to support on-premise multi-terminal LAN access; current host deliberately rejects remote database connections
- [ ] Test Windows printers, thermal labels, barcode/HUID scanners, display scaling, keyboard shortcuts, touch targets and accessibility
- [ ] Never promote any hosted Vercel preview as the released SMD ERP application

- [ ] Reject any ordinary receipt void of a QC-released manufactured item with an immutable production voucher
- [ ] Reject direct SQL scrap receipts that do not match the referenced production voucher's exact scrap_id

## Tenant-isolated Supabase synchronization release gates

- [ ] Run staged `cloud/smd_sync_foundation.sql` only in a disposable isolated SMD Supabase environment first; no modification of existing `erp` or `erp_control` tables
- [ ] Verify RLS and grants: anonymous users read/write nothing; tenant A cannot read or post tenant B; deactivated membership loses access; viewer can read only, never append
- [ ] Test cloud Auth user identity and local-to-cloud exact organisation mapping; reject email mismatches, device hijack and role escalation
- [ ] Test idempotent event replay, conflicting reuse of event IDs, clock/commit ordering, long offline periods, missing sequences, duplicated inbound notices and connectivity failures
- [ ] Run `npm run test:desktop` with the new cloud transport tests, and end-to-end SQL tests using local migration 006 and cloud schema staging
- [ ] Implement actual cloud-authoritative validated stock, stone and manufacturing commands; safely project full records back into local PostgreSQL with strict versioning and conservation
- [ ] Add INR and fine-metal obligation cloud command processing and finance-grade reconciliation reports; no last-write-wins on physical or financial values
- [ ] Design multi-PC permission revocation, durable device sync while the application is closed, and encrypted Windows refresh-token lifecycle
- [ ] Test locally cached offline reads, prohibit unsafe offline postings, and demonstrate queued operations either accepted or clearly rejected when connectivity returns
- [ ] Run Supabase security and performance advisors after cloud migration, verify RLS with real authenticated role tests and no service-role key in the desktop package

- [ ] Verify concurrent Windows database setup uses a single active service and saved connection, and retries failed operator-page loading without a restart
- [ ] Run desktop IPC search-query/traversal tests and Supabase token cancellation/refresh identity tests on Node 22+
- [ ] Test cloud sync loop against mid-session local user deactivation, email change, role downgrade, cloud membership removal and device revocation
- [ ] Verify relayer identity attribution is distinct from the unverified original local stock operator ID
- [ ] Verify 2026 Supabase Data API opt-in exposure settings for sync tables, RPCs, explicit GRANTs and RLS after deployment to an isolated development project
- [ ] Review current SMD Supabase Auth leaked-password protection warning before inviting production operators

## Stage 7 cloud stock pilot release blockers

- [ ] Deploy pilot SQL to a disposable test Supabase project (not the connected production project) and execute real RLS and RPC tests with 2+ independent jewellers
- [ ] Apply local migration 007 to a disposable PostgreSQL database after 001–006 and execute cloud-stock-pilot.test.mjs plus SQL integration tests
- [ ] Verify simultaneous receipt/move operations, idempotent replay, sequence ordering and stale-version rejection with real concurrent clients
- [ ] Verify cloud NUMERIC values round-trip as exact strings and BigInt fine-metal conservation matches PostgreSQL
- [ ] Test suspended/offline app, missing cloud event, duplicate event, corrupted projection and transactional cursor rollback
- [ ] Confirm pilot records are QC_HOLD and never counted as real local stock, money, gold obligations, karigar WIP, Jangad or GST
- [ ] Add actual canonical cloud commands for every material/accounting domain and reconcile them to genuine local operational data before multi-device production enablement

## Stage 8 — Offline cloud stock command queue (NOT customer-ready)

- [ ] Apply local 008 migration after 001–007 to disposable `smd_erp_test`, run the outbox SQL integration suite and validate immutability/foreign-key failures
- [ ] Run `apps/desktop/test/cloud-stock-outbox.test.mjs` on Node 22+, plus a real Windows/Electron smoke test
- [ ] Simulate abrupt power loss between cloud command acceptance and local ACK; verify idempotent recovery of the same operation ID and no duplicate jewellery
- [ ] Simulate cloud 409 conflicts versus 401/403/404 access failures, lost internet, long backoff and local/cloud role revocation: only confirmed rejections become BLOCKED; ambiguous/lost-ACK commands remain PENDING with their original operation IDs
- [ ] Verify cloud operations queued by one operator never execute under another operator's Supabase Auth session
- [ ] Review blocked requests with an authorized, auditable compensation/requeue process; there is no automatic conflict overwrite
- [ ] Verify pending commands never alter genuine inventory/ledger balances or present as sellable stock
- [ ] Implement signed offline backup/restore and durable background sync for closed desktop app as separate Windows release work

- [ ] Verify state-filtered, paginated BLOCKED command retrieval beyond the latest 25 rows, including independent local rendering during cloud audit errors
- [ ] Test local writer-role revocation immediately before each pilot stock command within a long-running sync cycle; cloud dispatch must stop
- [ ] Ensure test instructions and schema guards explicitly require local migrations 001–008, in correct order, on the disposable `smd_erp_test` database

- [ ] Implement authoritative read-only reconciliation by original cloud `operation_id` after local/cloud role revocation and lost ACK; never solve ambiguous outcomes by creating a replacement receipt
- [ ] Validate that slow/hung cloud audit requests do not delay local pending/conflict list or accumulate overlapping network requests

## Stage 9 — Read-only cloud operation recovery release gates

- [ ] Apply `cloud/smd_stock_operation_lookup.sql` AFTER the pilot stock
      cloud migration to an isolated disposable Supabase project only
- [ ] Run genuine Supabase Auth user/VIEWER/device/session revocation,
      cross-tenant and cross-operator status lookup tests
- [ ] Confirm RLS/GRANTs do not expose raw `smd_pilot_stock_operations`
      to authenticated users, while the scoped RPC returns only original
      operations
- [ ] Verify lost-ACK recovery on two Windows clients using the original
      immutable operation ID and exact cloud receipt without reposting stock
- [ ] Verify unknown, unauthorized or malformed lookup results never
      transition PENDING to BLOCKED or ACKED
- [ ] Run the new desktop reconciliation tests and disposable PostgreSQL
      integration; complete a real Windows/Electron build and restart test

## Karigar operator-screen release blockers — custody integrity

- [ ] Start recording an issue for job A, then select job B while A's
      request is in flight; neither A's reconciliation response nor the
      submitted form state may overwrite B's selected detail
- [ ] Open an issue form for job A, switch to job B, and verify no action
      can combine job A's version/details with job B's issue endpoint
- [ ] Create at least 101 distinct bullion source lots; confirm the
      karigar Issue metal dialog can search by code/location and reach
      lots beyond the first page through the server's `nextCursor`
- [ ] Search source lots while a previous page is loading; ensure the
      old lot selection is cleared, stale responses are ignored, and
      the current result/version must be explicitly reselected
- [ ] Run `apps/operator/test/karigar-selection.test.mjs` and compile
      the actual React/Vite Windows operator build before merging

## Stage 10 — Ordered cloud command and recovery-poll safety

- [ ] Test two queued requests when the earlier PENDING request has a future
  `next_attempt_at`. The later request must not be sent or ACKed.
- [ ] Test twelve UNKNOWN receipts preceding a thirteenth committed operation.
  Bounded read-only recovery must reach and acknowledge that thirteenth ID
  within subsequent polling cycles even for a VIEWER.
- [ ] Test original retry ID with malformed/mismatched cloud acknowledgement.
  Keep PENDING and suspend dispatch, with no automatic retry, replacement ID
  or false BLOCKED status.
- [ ] Race two authorized local sync loops accepting the same cloud ACK.
  A verified identical ACK is idempotent; a different sequence must fail.
- [ ] Verify cloud audit fetch finishing after a ten-second poll updates audit
  notices for the same pairing, and conflict pagination does not cancel or
  duplicate in-flight audit reads.
- [ ] Filter karigar work orders while a selected job detail fetch is in
  flight; the chosen job must still render after the filter change.
- [ ] Run all Node, PostgreSQL, Supabase RLS and Windows/Electron UI checks on
  disposable test environments before merging or enabling synchronization.

## Supabase legacy-access inspection and staging gates (19 November 2026)

- [x] Verified that 30 legacy erp tables lack RLS but have no anon/authenticated schema USAGE or direct SELECT grants
- [x] Verified that five erp_control tables have RLS enabled and no direct client schema grants
- [ ] Establish a disposable, independent SMD Supabase staging project for all canonical cloud-sync integration tests
- [ ] Review leaked-password protection for SMD Supabase Auth
- [ ] Design per-tenant legacy RLS and test policies BEFORE any access-grant migration
- [ ] Verify Windows installer/renderer never contains service-role keys or direct production database credentials

- [ ] Execute `cloud/tests/stock_operation_lookup_security.sql` on a separate disposable staging project; verify INVOKER/DEFINER, anonymous denial, raw receipt grants and RLS catalog settings
- [ ] Use genuine signed-in tenant A/B users to test RPC data isolation; static catalog checks are insufficient

## Windows reproducible source build gate

- [ ] Run `scripts/Verify-SMD-Local.ps1 -RequireDatabase` against a disposable LOCAL PostgreSQL `smd_erp_test` with migrations 001–008 and record all passing/failed/skipped counts
- [ ] Run `scripts/Verify-SMD-Local.ps1 -RequireDatabase -BuildInstaller` on actual Windows 10/11; verify unsigned EXE installer setup/first-run/local account/logout/restart/uninstall
- [ ] Never treat tests with skipped PostgreSQL suites as full ERP readiness; Supabase staging and actual two-device tests are separate

## Stage 12 — Required local test and cloud write-ahead safety checks

- [ ] Run all five API PostgreSQL integration suites on a disposable
      loopback `smd_erp_test`; confirm the shared guard rejects remote
      host overrides even when PowerShell is bypassed
- [ ] Run `apps/api/test/test-database-url.test.mjs` with Node 22+
- [ ] Run `cloud/tests/stock_operation_lookup_security.sql` in an isolated
      staging Supabase project, confirming its search_path guard accepts
      safe PostgreSQL proconfig encodings but no nonempty paths
- [ ] Crash an actual Windows process after remote commit/before local ACK;
      verify persisted local uncertainty and zero repeat commands until
      authoritative read-only reconciliation
- [ ] Verify an HTTP 200 invalid JSON response remains an ambiguous PENDING
      cloud operation with a persistent dispatch barrier, across restart
- [ ] Exercise two concurrent local sync processes with identical operation
      IDs, plus genuine two-tenant RLS and exact metal-mass invariants

## P0/P1 follow-up gates after draft hardening (19 November 2026)

- [ ] Run `apps/api/test/bootstrap-lock.integration.test.mjs` against
  local disposable PostgreSQL and prove two concurrent first-admin setups
  cannot both succeed
- [ ] Execute `cloud/tests/sync_session_security.sql` in isolated SMD
  staging, then verify real Supabase Auth logout/revocation denies device
  registration and audit append with previously valid JWTs
- [ ] Seed **both** SMD staging businesses with real positive records in
  all six RLS-readable tables and known original stock operations. Run
  `npm run test:staging:guards` locally and
  `npm run verify:staging:readonly` with genuine fixture accounts;
  empty tables, missing RPC or 404 MUST fail, not count as secure
- [ ] Run `apps/api/test/shadow-stock-integrity.test.mjs` against a Node
  test runner and a disposable PostgreSQL populated with representative
  local projection/event rows, and force real transaction rollback
- [ ] Verify the development-only, admin-only cloud shadow check in
  installed Electron, including session switching, cursor advancement
  and error handling; no pilot event may affect real stock ledgers
- [ ] Implement canonical cloud commands and deterministic real local
  operational projections for **every** physical and financial domain,
  with strict offline-pending and multi-PC concurrency controls


## P1 developer cloud mirror acceptance gates (20 November 2026)

- [ ] Run `apps/desktop/test/cloud-mirror-verification.test.mjs` under the
      actual Node 22 test runner and check 7 targeted scenarios without
      skipped tests
- [ ] Run new dual-admin and disconnect regression tests in
      `apps/desktop/test/cloud-sync.test.mjs` against a real desktop
      development build; verify no login swap or stale result appears
- [ ] In a disposable Supabase staging branch, seed two ACTIVE organisations,
      exact QC pilot stock receipts, multiple relocations and immutable
      operation logs, then compare cloud/journal/projection on two Windows PCs
- [ ] Verify cloud event pagination, lost acknowledgements, local cursor lag,
      missing remote responses, revoked Supabase Auth sessions, user switches,
      and 501+ event bound report never produce a false verified result
- [ ] Tamper a disposable local shadow field, event snapshot and timestamp;
      verify each independently fails the correct integrity check without
      modifying real inventory, sales, karigar custody or general ledger
- [ ] Do not enable packaged Windows cloud stock pilot or real two-way
      financial/physical stock before canonical domain commands,
      immutable accounting postings and audited recovery are implemented


## P0 Auth session revocation acceptance (20 November 2026)

- [ ] Run `apps/desktop/test/cloud-signout.test.mjs` and
      `apps/desktop/test/cloud-revoke-coordinator.test.mjs` under actual
      Node 22 and Electron; isolated source mocks alone are insufficient
- [ ] In isolated SMD Supabase staging, prove the local-scope logout
      revokes only the intended device session and previously issued
      tokens cannot execute guarded stock/sync RPCs
- [ ] Simulate HTTPS 503, unexpected 200, network loss, token refresh,
      app shutdown and concurrent disconnect; never report unconfirmed
      server-side revocation as successful
- [ ] Verify local account logout and cloud identity switch await remote
      Auth acknowledgement and never silently orphan existing sessions
- [ ] Design and test encrypted offline pending-revocation recovery or a
      security-reviewed equivalent for customer Windows installations
- [ ] Audit revoked-session PostgREST SELECT access until JWT expiry,
      independently of protected write RPCs


## Local ledger integration acceptance (20 November 2026)

- [x] Add migration 009 with per-business accounts, exact atoms, immutable lines and a one-time balanced seal
- [x] Add an internal transaction writer with role verification, optimistic account versions, original-operation replay and rollback
- [x] Add a read-only account-balance snapshot and explicit disposable database setup guardrails
- [ ] Apply migrations 001–009 to a **fresh local smd_erp_test** and execute all integration suites without skipped tests
- [ ] Test competing operators, direct SQL bypass attempts, wrong-business accounts, crash recovery and post-commit immutability on actual PostgreSQL
- [ ] Implement source documents, period closure, approval policy, jewellery/karigar reconciliation and cloud-authoritative ledger synchronization
- [ ] Validate the real Windows installer and staged Supabase cross-business isolation before any customer financial posting

See `docs/P1_LOCAL_LEDGER_SLICE.md`. This internal slice is not a production financial feature.


## Additional local ledger integrity acceptance — source hardening

- [x] Database seal compares immutable canonical command identity and
      each original exact-atom line with the stored physical ledger lines
- [x] Read-only ledger view verifies stored journal/source identity before
      displaying apparently balanced business totals
- [x] Execute four **SELECT-only synthetic** PostgreSQL cases for the
      exact audit query: correct, quantity drift, wrong actor, missing lines
- [ ] Run direct-SQL seal-bypass attempts on disposable PostgreSQL with
      migration 009, including forged business/actor metadata and balanced
      substituted quantities; no mocks or read-only SQL can prove triggers
- [ ] Reconcile ledger receipts with original signed source documents and
      full multi-device cloud authority before customer use


## Strict PostgreSQL test execution gate

- [x] Define pinned database integration files with serial Node TAP execution
- [x] Fail the acceptance command on skipped, cancelled, todo, failed,
      incomplete or missing test summaries, even if the child exits zero
- [x] Reject remote/overridden database URLs before spawning tests
- [x] Wire strict `test:postgres:acceptance` to Windows
      `-RequireDatabase` verification, and pre-block installer work
      without that switch
- [ ] Actually run the pinned database suites against a freshly migrated
      `smd_erp_test`; no skipped result counts as acceptance
- [ ] Run the real Windows developer installer, schema preflight,
      offline/logout recovery, printer/scale and two-machine validations

The strict release-gate helper has **12/12 isolated runner tests passing**;
the PostgreSQL suites themselves remain UNEXECUTED.

## Installer entry-point guard and per-file PostgreSQL acceptance (20 November 2026)

- [x] Fix CodeRabbit finding: direct `npm run desktop:win` now invokes
      `npm run test:postgres:acceptance` **before** staging the app or running
      `electron-builder`; no separate PowerShell wrapper is required to
      enforce this normal installer path
- [x] Validate each pinned integration test file with an independent Node
      TAP subprocess; a combined TAP summary cannot reveal whether a single
      source file was silently excluded
- [x] Reject a zero-test file, skipped/cancelled/todo/failed suite,
      missing summary, nonzero process exit, or missing disposable URL
- [x] Test release-gate logic with **8/8 isolated JavaScript cases**
- [ ] Execute the eight real PostgreSQL integration suites after applying
      migrations 001–010 to an empty local `smd_erp_test`; **not done here**
- [ ] Confirm Windows installer smoke tests and actual Supabase Auth/RLS
      two-business isolation; neither has been run as a live acceptance test

The lower-level `electron-builder` executable can still be invoked by
someone outside our guarded npm script. This draft makes no claim to
cryptographically enforce packaging policy against arbitrary tooling.


## November 20 review hardening — no false green on empty Node suites

- [x] Confirm actual Node 22 TAP behavior: an empty `.test.mjs` may
      produce `tests=1/pass=1` while not registering a test
- [x] Require the **specific named, code-reviewed integration test**
      in each pinned file, not merely a positive TAP count
- [x] Probe a genuine disposable migrated `smd_erp_test` through a
      **read-only PostgreSQL connection**; assert the server and database
      are loopback and necessary ledger/sync tables exist
- [x] Reject missing/changed required cases, empty files, remote DB URLs,
      failed preflight, skipped/failing suites and incomplete TAP summaries
- [x] Validate the gate with 12/12 isolated runner cases and 4/4 isolated
      loopback-probe cases, including the real Node 22 empty-file TAP form
- [ ] Run all eight integration test files with an actual local PostgreSQL
      server and review the real queries executed; still NOT completed
- [ ] Implement persistent, encrypted recovery for unconfirmed Supabase
      logout after an offline Windows shutdown

Cloud membership/access loss now stops outgoing sync, attempts confirmed
server-side logout, and retains the issued Auth token on failure. Manual
local-only coordinator disconnect rejects an active Auth session. Ten
targeted coordinator regression cases pass in an isolated harness.
This is not evidence of safe remote logout after forced shutdown.

## Isolated Jangad custody milestone (draft; not enabled)

- [x] Add migration 010 with immutable per-business Jangad issue/return
      records, exclusive tag reservations, inventory edit interlocks,
      one-time sealing, no pre-sealed inserts and deferred must-seal checks
- [x] Add internal-only deterministic issue/return writer and read-only
      custody count; ten source-validation/transaction cases passed in an
      isolated JavaScript harness
- [x] Add eighth, named disposable PostgreSQL integration suite covering
      50 issued / 45 returned / 5 outstanding, idempotency, tenant isolation,
      direct SQL tampering, zero sale, simultaneous returns and concurrent
      same-item issue serialization
- [ ] **Execute** migrations 001–010 against a fresh disposable local
      PostgreSQL server and run all eight real integration suites without
      skipped tests; migration 010 has NOT been executed here
- [ ] Build source photos/party vouchers/QC and show Jangad custody in ALL
      stock read/relocate/void screens before enabling Jangad operations
- [ ] Integrate independent exact metal/INR source-voucher accounting,
      Supabase cross-tenant cloud sync, Windows hardware and backup/restore


### Jangad historical measurements

- [x] Add a `BEFORE INSERT` PostgreSQL stock snapshot trigger that locks
      the original inventory row and captures physical metal/purity/weight
      values into immutable Jangad issue history
- [ ] Prove historical snapshots survive returns and subsequent permitted
      stock changes in the disposable PostgreSQL integration suite
- [ ] Attach verifiable photos, gemstone composition and signed source
      acknowledgements before real business custody is enabled

## Jangad custody concurrency and immutable material release

- [x] Add a deterministic same-item issue race to the named integration suite: hold the inventory row, prove both issue transactions are blocked, then release it and assert exactly one sealed voucher/reservation and one row-version increment.
- [x] Add a negative return test: a `DAMAGED` condition is rejected and the piece remains outstanding until a QC/discrepancy workflow exists.
- [ ] Execute the new same-item issue race on actual disposable PostgreSQL 16+ and confirm the losing transaction leaves no orphan voucher or active reservation.
- [ ] With migration 010 on a fresh, disposable PostgreSQL 16+,
      prove a `REPEATABLE READ` stock edit opened before issue fails with
      SQLSTATE `40001` when it attempts to edit an issued piece.
- [ ] Prove both issue and verified return increment the real
      `inventory_items.row_version`, so no cached row may silently
      re-use its pre-custody expected version.
- [ ] Force reservation reinsertion to race an uncommitted return.
      A returned original line must never reappear as outstanding.
- [ ] Deny direct stock modifications while an active reservation exists,
      including nested trigger attempts to modify any field beyond the
      internal stock row version and timestamp.
- [ ] Verify the nine custody lifecycle functions and their enabled
      trigger type mappings in the desktop preflight.
- [ ] Run authenticated test-only Jangad party/issue/return API negative
      controls, original-UUID replay, organisation isolation and exact
      metal reconciliation on `smd_erp_test` without bypassed suites.
- [ ] Never activate customer-facing issuance or return without
      reviewed tag photographs, signatures/receipts, QC discrepancies,
      liability controls and local/Supabase authority reconciliation.


## Karigar and bullion catalogue pagination — new read-side acceptance

- [ ] On disposable PostgreSQL create 205+ distinct registered karigars,
      paginate through every matching organisation-scoped row and assign a
      real work order to a previously hidden karigar. Inactive operators
      must not appear as assignable karigars.
- [ ] Receive at least 110 newer incompatible-purity bullion lots, then
      verify the eligible older same-assay source remains selectable via
      server-side purity/availability filtering and load-more pagination.
- [ ] Verify source-lot quantities and row versions refresh after a
      successful allocation, and a stale selection cannot post twice.
- [ ] Confirm no other organisation's karigar or bullion records are
      returned through search or pagination.

## Preliminary local accounting register — new read-side acceptance

- [ ] Prove current local ADMIN access and denial after role revocation;
      no other operator may read local journals via UI or API.
- [ ] On disposable PostgreSQL prove two-business isolation, immutable
      canonical posting source, exact paise and fine metal atom amounts,
      and immediate failure on journal tampering or imbalance.
- [ ] Verify React/Vite compilation, Windows accessibility, graceful
      empty-ledger display and safe behavior on refresh, logout and role
      switches. Any unknown unit or malformed integer must fail closed.
- [ ] Do not call this accounting complete until independently authorized
      purchase/sale/jangad source documents, dual metal/INR balancing,
      GST/tax reporting, audit review, backup/restore and authoritative
      Supabase synchronization have passed actual acceptance.

## Full stock and Jangad history pagination

- [ ] On isolated local PostgreSQL, create more than 100 historical
      stock/custody events for one tag. Verify every original event is
      retrievable exactly once via consecutive pages, with no missing,
      duplicate or reordered entries when timestamps tie across sources.
- [ ] Reject malformed or cross-business history cursor requests without
      leaking event metadata. Pagination must never cross the active
      organisation, item or operator session boundary.
- [ ] Verify the Windows **Load earlier history** control and loading
      state, including navigating away and signing out during a pending
      history request. An old response must not repopulate the new session.

## Tag-level stock and Jangad history — acceptance

- [ ] Against disposable PostgreSQL with migrations 001–010, prove an
      issued tag has exactly one custody-issue history event, a verified
      returned tag has one issue and one return, and an outstanding piece
      has no return event.
- [ ] Prove Jangad return never adds a second `RECEIVED` event or a
      fabricated sale/INR posting. Preserve original recorded stock
      measurements, original voucher identity and exact source actor.
- [ ] Prove a second business cannot read either the issued piece's
      history or its party and voucher metadata through stock history.
- [ ] On Windows confirm the stock-history panel labels Jangad issue,
      return, ordinary relocation and receipt separately, and safely
      marks invalid source evidence unverified.
- [ ] Switch business and operator identities during a pending history or
      accounting request; old-tenant cached details must never appear in
      the new session.
- [ ] Benchmark item-history lookups after realistic business volumes and
      confirm the tenant-first item-history index is used.

## Organisation-aware local Windows login acceptance

- [ ] On disposable PostgreSQL, verify one active business membership
      authenticates in one step and resolves its exact organisation.
- [ ] With one operator belonging to two jewellery businesses, the
      correct password but no explicit organisation must return only
      available business choices, **never an authenticated token**.
- [ ] Explicit login to a current member business must bind the session
      to that business, show the actual organisation name in the
      Windows UI, and enforce its independent stock, accounting and
      employee-role scope.
- [ ] Wrong password, unknown email, unlinked organisation and
      membership revoked during the login transaction must never
      return a token, disclose another organisation or create a
      lasting session. Enforce rate limits on both login steps.
- [ ] Editing credentials, signing out or changing identity must clear
      the previously fetched business choices and any previous
      business ledger/custody data.
- [ ] Run the local Windows source verification from `main`, a
      reviewed feature branch and a detached CI checkout. It must
      reject a legacy/non-desktop source tree while retaining
      mandatory real-database acceptance for installer builds.
