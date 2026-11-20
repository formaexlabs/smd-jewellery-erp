# P1/P3 — Isolated Local Exact Ledger Vertical Slice

**Draft, not production.** This slice adds locally persistent financial
journals without changing existing jewellery stock, karigar custody, legacy
ERP objects or Supabase records. It is **not enabled by an HTTP route**.

## Actual files built

- `apps/api/db/009_local_ledger.sql` — tenant-scoped ledger accounts,
  operation receipts and exact integer posting lines.
- `apps/api/src/isolated-local-ledger.mjs` — a local transactional writer,
  using `createCanonicalPosting` from the P1 contract.
- `apps/api/src/isolated-local-ledger-read.mjs` — a tenant-scoped
  repeatable-read, read-only snapshot of exact account balances and
  recent journal receipts. It separately rejects unsealed or unbalanced
  journal history and never reports cloud confirmation.
- `apps/api/test/isolated-local-ledger.test.mjs` — mock transaction tests
  including mixed INR/fine-metal postings, stale account versions,
  idempotent original-operation replay, role gating and rollback.
- `apps/api/test/isolated-local-ledger-read.test.mjs` — read snapshot,
  role scoping, corruption detection and rollback tests.
- `apps/api/test/isolated-local-ledger.integration.test.mjs` — real
  PostgreSQL test requiring an explicitly authorized, disposable
  `smd_erp_test` database with all migrations 001–009.
- `scripts/provision-disposable-postgres.mjs` — one-time, guarded
  local database bootstrap; rejects non-loopback URLs, any nonempty
  `public` schema and nontransactional migrations.

## Business/database invariants

1. `(organisation_id,id)` is the primary ledger account identity.
   Each posting line must reference an account with the **same business
   and same unit**. An account from another jeweller cannot be posted.
2. Only a database-reverified **active local ADMIN** can invoke this
   internal writer. An actor/business mismatch is rejected before
   beginning the transaction. No user-provided role or approval field
   is accepted in the canonical posting contract.
3. An operation ID and full canonical SHA-256 fingerprint are stored
   together. Replaying an **identical** committed posting returns its
   receipt without incrementing account versions. A different posting
   reusing the operation ID is refused.
4. The ledger accounts involved are locked in stable ID order, and
   `expectedVersions` must cover them exactly. Concurrent attempts
   with an out-of-date version fail rather than double-post.
5. Every amount is an exact signed integer in its own unit. The
   PostgreSQL seal trigger checks line count and zero-sum balance
   **per unit**, independently of Node validation. Four lines
   can balance INR and fine-gold in the same operation without
   performing any currency/metal conversion.
6. A posting begins **unsealed**, is populated with complete lines,
   and transitions to `sealed=true` exactly once. An already-sealed
   INSERT is prohibited, unbalanced or missing lines cannot seal,
   and an unsealed posting cannot commit due to a deferred trigger.
   Sealed postings and lines cannot be edited or deleted; new lines
   cannot be appended after sealing.
7. Failures roll back all lines, receipts and account-version updates
   together. No stock, GST, valuation or Supabase tables participate.

The current unit set supports INR paise, GOLD/SILVER/PLATINUM fine
milligrams and stone 1/10,000-carat atoms. Metal and INR obligations
must stay on **separate units and accounts**.

## Safe, explicit PostgreSQL setup for Windows testing

Use ONLY a disposable local PostgreSQL 16+ database named
`smd_erp_test`, with an **empty** `public` schema. Create it using a
test-only PostgreSQL role; the command does not create a database or
drop any objects.

PowerShell (replace placeholders locally; do not commit credentials):

```powershell
$env:SMD_TEST_DATABASE_URL = "postgresql://TEST_USER:TEST_PASSWORD@127.0.0.1:5432/smd_erp_test"
$env:SMD_APPLY_DISPOSABLE_MIGRATIONS = "YES_APPLY_TO_EMPTY_TEST_DB"
npm run db:test:provision
npm run verify:source
npm run test:postgres:acceptance
# Or use the guarded Windows verification entry point:
# powershell -File scripts/Verify-SMD-Local.ps1 -RequireDatabase
```

The provisioner explicitly rejects the live database name, remote
host, connection-string overrides, any already populated schema,
missing opt-in, or migrations without transaction boundaries.
Do **not** run it against a jeweller's existing database.
A failed migration must be investigated on the test database; the
script deliberately does **not** reset or delete any data.

The normal `npm test` runner includes the new ledger integration
suite, but it **SKIPS when `SMD_TEST_DATABASE_URL` is absent**.
A skipped test is NOT a passed database release gate.

## Verification actually performed

- **10/10** isolated ledger writer mock tests passed, including
  independent INR/fine-gold balancing.
- **4/4** isolated ledger read-model tests passed.
- **9/9** existing migration SQL files passed read-only
  transaction-boundary inspection.
- Current canonical amount conversion remains covered by **12/12**
  genuine Node 22 tests in the earlier pass.
- New PostgreSQL test source was committed but **not executed**:
  this execution environment lacks a local PostgreSQL server and
  the required `smd_erp_test` connection.
- No real Windows installer/Node workspace build or isolated
  Supabase Auth/RLS E2E acceptance was completed.

## Not implemented or certified

- Real chart-of-accounts templates, period closure and locked
  period dates, account creation UI, source vouchers, approval
  matrix, GST/HSN and legally reviewed tax posting.
- Market-price/bhav-cut, exchange rate authorization, valuation,
  multi-metal BOM conservation, loss/gain and inventory-to-ledger
  reconciliation.
- Customer sales/purchases, cash/bank settlements, karigar payable
  balances and Jangad obligations posted against source documents.
- Cloud-authoritative operation engine, continuously synchronized
  two-machine ledger projections, offline queue compensation,
  conflict recovery and cryptographic signed receipts.
- Ledger account device registration and permission scopes more
  granular than local ADMIN. It has **no HTTP endpoint** by design.
- Real SQL integration for DB triggers, duplicate operations and
  concurrency; staging RLS; Windows installer; backup and restore.

**Next acceptance:** execute the real local database integration
suite, independently audit transactional/SQL constraints, then
build tested local-to-cloud projection through a separate sandbox
before any customer financial write is authorized.

**Release verdict: BLOCKED — keep draft PR #29 unmerged.**


## Hardening pass — canonical-source protection (20 November 2026)

The database sealing trigger now verifies that the stored canonical
business, operation, actor, device, domain and intent match the actual
posting record. It also checks every indexed immutable ledger line against
the **exact source account UUID, unit and signed atom quantity** in the
canonical JSONB command. A mathematically zero-sum journal with
substituted source amounts or accounts is therefore rejected at sealing.

The read-only local accounting register independently verifies the same
canonical/source correspondence before returning balance totals.
A broken original source, missing canonical lines or changed actor
stops the read instead of producing a misleading healthy balance.

New direct-SQL test cases cover forged metadata and zero-sum but
substituted quantities. These **require disposable PostgreSQL**
(`SMD_TEST_DATABASE_URL`) and are **not yet executed**.

Validation completed during this pass:
- 5/5 targeted ledger read-model JavaScript tests passed in an isolated
  harness, including a synthetic canonical-source mismatch.
- The exact read-only PostgreSQL audit query executed with synthetic
  CTEs against PostgreSQL: matching data produced `broken=false`;
  changed exact amount, wrong actor and missing canonical lines each
  produced `broken=true`.
- These synthetic CTEs did not read or write real business tables.
  They do **not** validate migration 009 triggers, concurrency or the
  production release configuration.

Full acceptance still requires a genuine disposable local PostgreSQL
migration run and independent installer/Electron review.


## Release gate added — no skipped database tests

`npm run test:postgres:acceptance` selects all seven current database
integration files explicitly and runs Node 22's TAP reporter with
serial test execution. It **rejects** any nonzero exit status, missing
TAP summary, incomplete test count, skipped tests, test failures, todo
tests or cancelled cases. It also validates the local disposable
`SMD_TEST_DATABASE_URL` before starting a child process. This prevents
a green `npm test` from being mistaken for a real PostgreSQL pass when
optional integration files are skipped.

`scripts/Verify-SMD-Local.ps1 -RequireDatabase` runs this strict check
after the normal test suite. The `-BuildInstaller` option **requires**
`-RequireDatabase` before npm build or installer work starts.

This gate has seven passing **isolated helper tests** validating rejection
and invocation behavior. The seven real database integration files
have **not** run in the current environment, which lacks a PostgreSQL
server and cannot reach Debian's package repositories. No database or
Windows release acceptance is claimed.


### Guard updates

`npm run desktop:win` now directly invokes the strict database acceptance
command; invoking it without a configured disposable `smd_erp_test` refuses
to build an installer. The acceptance runner now executes each pinned test
file **independently**, because Node's combined TAP stream does not always
name the source file. The runner requires a non-skipped real test from each
file and stops at the first non-passing file. Its expanded isolated helper
suite passes **8/8** cases. The genuine PostgreSQL database suites remain
unexecuted in this environment.

### Subsequent isolated module

The disposable provisioning script now applies migrations **001–010**, as
migration 010 introduces a *separate* local-only Jangad custody pilot. Ledger
migration 009 remains isolated and receives no financial postings from free
Jangad issues or returns. See `docs/P2_JANGAD_LOCAL_SLICE.md`.
