# P0 engineering pass 1 — first-admin and stock-integrity safeguards

**Date:** 19 November 2026. **Branch:** `rebuild/smd-erp-production-foundation-2026`.
**Release status:** draft and unmerged; not cleared for production stock.

## Changes made

1. **First-administrator transaction lock:** `apps/api/src/bootstrap-lock.mjs`
   is called after `BEGIN`, before counting existing users. A PostgreSQL
   database-level transaction advisory lock serializes simultaneous bootstrap
   processes until the first transaction commits or rolls back. No public
   self-registration or extra administrative users are created by the check.
2. **Fail-closed local ERP schema preflight:** `apps/desktop/src/schema-preflight.mjs`
   validates all 22 required core tables, 12 enabled row-level BEFORE
   UPDATE/DELETE triggers bound to the expected immutability function, and
   validated post-manufacturing item/event status constraints. The desktop
   refuses to open a partial/inconsistent 001–005 schema; no migrations
   or customer stock are modified by preflight.
3. **Cloud command lost-ACK barrier:** `apps/desktop/src/cloud-stock-outbox.mjs`
   retains the existing durable `SMD_OUTCOME_UNCONFIRMED:` marker after
   post-dispatch HTTP timeout, 408/429/5xx or failed local ACK. It does not
   automatically resend these original operations. An original-operation
   read-only cloud lookup must establish the result first. Explicit server
   409 conflicts remain reviewable as BLOCKED, not silently applied.
4. **Regression tests:** New bootstrap lock unit/integration tests and schema
   preflight tests, plus updated cloud-stock-outbox tests for suspended
   uncertain operations. `verify:source` and Windows verification include
   the mock-based two-tenant staging guards.

## Verification performed

- Loaded the actual branch's bootstrap-lock and schema-preflight JavaScript
  modules into an isolated test evaluator. Six targeted pure/module checks
  passed for bootstrap ordering, refusal of existing users, complete schema
  acceptance and missing/disabled/incomplete schema rejection.
- Exercised the actual cloud-stock-outbox module with a mocked DB/cloud API:
  timeout, 429, 503, local ACK failure, 409 and successful ACK. **6/6**
  cases passed, including a second cycle verifying no automatic replay of
  uncertain dispatch.
- Verified updated preflight rejects a mutated row trigger that omits DELETE.
- Read-only inspection of the connected dedicated SMD Supabase project found
  30 legacy `erp` tables without RLS, but **no** `anon` or `authenticated`
  schema USAGE or table SELECT/INSERT grants, and five `erp_control` tables
  with RLS. The `public` schema has zero business tables. This is **not**
  blanket certification of other roles, functions, future grants, or the Data API.
- JavaScript module parse checks succeeded for the modules that can be parsed
  with an ordinary function parser; Electron imports and ESM top-level-await
  require a real Node/module build and are not claimed tested here.

## Still blocked (P0 remains incomplete)

- Run `npm run verify:source` and the PostgreSQL integration tests against
  a disposable loopback `smd_erp_test` with all local migrations 001–008.
- Provision a disposable, isolated Supabase staging project, apply only the
  staged cloud migrations, then run authenticated multi-tenant JWT/RLS/RPC
  tests. No cloud DDL was applied in this pass.
- Execute actual two-process bootstrap concurrency, real crash-after-cloud-
  commit recovery, disk-full ACK failure and genuine two-client stock conflict
  experiments.
- Finish independent authorization review, credential rotation, MFA, local
  encrypted backups and restore drills, schema-upgrade rollback, audit
  consistency verification and Windows Electron smoke tests.
- Legacy `erp` RLS posture requires a **separately reviewed, permission-
  preserving** remediation plan. Never blindly enable RLS on the 30 tables,
  which could disrupt legacy clients. Supabase leaked-password protection
  also requires a deliberate owner settings review.

## Next ordered passes

- Finish the remaining P0 integration, recovery and security release gates.
- P1: build a real canonical cloud command/projection model for physical
  domains, then financial domains, always preserving tenant isolation and
  decimal exactness.
- P2/P3/P4: inventory, accounting, Jangad and manufacturing each as complete
  transactional slices with immutable source-to-ledger posting.
- P5/P6: desktop installer, device integration, backup, accessibility and
  real production acceptance.

**Never interpret source availability or mock tests as production approval.**
