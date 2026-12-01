# P2 — Isolated Local Jangad Custody Vertical Slice

**Status: DEVELOPMENT ONLY.** A local read-only Jangad register and custody
reconciliation are exposed through the desktop API/operator UI. The issue and
return mutation routes remain test-harness-only (explicit disposable-DB flags),
are not enabled in packaged Windows builds, and are not connected to Supabase.
This is not safe for real jeweller transactions. The entire P2 milestone
depends on execution of the disposable PostgreSQL acceptance test.

## Implemented draft components

- \`apps/api/db/010_isolated_jangad_custody.sql\`:
  local party identities, vouchers, immutable tagged issue lines and returns,
  exclusive active custody reservations and database triggers. Each voucher
  must seal transactionally, the source metadata and issued tag/version
  snapshots must match, and active reservations cannot be deleted without an
  actual return. The inventory edit trigger blocks stock relocate/void while
  a tag is out on Jangad, including from legacy routes that lack Jangad logic.
- \`apps/api/src/isolated-jangad.mjs\`:
  strict canonical issue/return commands, deterministic line order and
  fingerprints; per-transaction locked current operator membership;
  atomic voucher issues with row-version checks; one-tag immutable return;
  replay of the identical issued/returned operation ID; and a tenant-scoped
  read-only count of issued, returned, outstanding.
- \`apps/api/test/isolated-jangad.test.mjs\`:
  ten targeted **isolated** validation/transaction tests. 10/10 passed in
  an isolated JavaScript harness; these are NOT PostgreSQL trigger tests.
- \`apps/api/test/jangad.integration.test.mjs\`:
  opt-in database scenario with 50 originally issued tagged items,
  45 clean returns and five outstanding, plus original-event replay,
  duplicate custody conflicts, stored receipt immutability, tenant
  separation, concurrent return conflict, a deterministic two-transaction
  same-item issue race (both wait on the locked stock row; exactly one voucher
  and reservation may commit), non-GOOD return rejection (the item stays
  outstanding until QC exists), and checks for accidental INR journal
  creation. **The test is authored but NOT executed.**
- \`scripts/provision-disposable-postgres.mjs\` applies migrations
  001–010 to an explicitly opted-in empty, local \`smd_erp_test\`.
  \`scripts/postgres-readiness.mjs\` checks that the Jangad tables exist.
  \`test:postgres:acceptance\` now requires the eighth named integration
  suite before the supported Windows installer command can run.

## Design limitations and deliberate fail-closed behavior

- Jangad issue is **custody only**: no transfer of title, sale, GST,
  payment, valuation or accounting journal posting. Charging or later sale
  requires a different authorized, balanced source transaction.
- Only \`GOOD\` returns may be recorded through this pilot.
  Damaged/swapped/weight-changed pieces must be handled by an
  **unimplemented QC/discrepancy workflow**, never silently accepted.
- A Windows read-only Jangad register exists, but no issue/return writer
  screen, photo evidence approval, signature, printable voucher, party
  onboarding, scanner integration or invoice/accounting route is connected
  to this code.
- Existing inventory read screens still display status \`AVAILABLE\`
  for reserved pieces; the database trigger blocks a conflicting edit,
  but the operator UI would be misleading. Do **not enable this
  writer** until the inventory view and all operations show and
  respect Jangad custody explicitly.
- No real cloud stock authority, RLS-backed remote Jangad model,
  continuous cross-device sync or encrypted offline journal recovery.
  The pilot must remain local/internal and not be deployed.
- Local PostgreSQL connection roles and schema permissions need a
  least-privilege review. A database superuser can disable triggers;
  these guards are not a defense against an administrator controlling
  the underlying PostgreSQL server.
- Original item photographs, metal/stone snapshots, party signatures,
  due-date escalation, tax law, accounting, valuation, stock-to-custody
  reconciliations and backups remain required for release.

## Required next acceptance sequence

1. Provision an **empty disposable** loopback \`smd_erp_test\`
   with migrations 001–010. Run all eight named PostgreSQL integration
   suites; no skipped tests count as acceptance.
2. Test DB trigger tampering, 50/45 reconciliation, 2-business isolation,
   concurrent overlapping issues and returns, and crash rollback on
   actual PostgreSQL. Diagnose and fix any failures.
3. Implement explicit signed party/source documents, photos, metal/stone
   issue snapshots and full QC hold/partial discrepancy management.
4. Integrate operator Jangad issue, scan/partial return, outstanding
   reconciliation and print workflows while ensuring all stock read
   and edit paths reflect custody.
5. Integrate a separate exact INR/metal posting policy for authorized
   invoice/payment events and test no accidental sale on a free issue.
6. Prove two-device Supabase event isolation, offline replay, reliable
   Windows restart/backup and real device acceptance.

**Progress scoring:** the overall estimate remains ~25%. An isolated
implementation plus unexecuted real-DB tests is not an accepted completed
business workflow.

### Direct SQL bypass resistance

The new migration also rejects forged pre-sealed voucher INSERTs, refuses an
unsealed voucher at commit, checks source lines and canonical metadata on
the sole permitted sealing transition, and prevents active custody records
from being deleted without an immutable return. The disposable PostgreSQL
suite includes direct-SQL bypass attempts. These controls have **not** yet
been verified on a real PostgreSQL instance.

### Readiness timeout verification

The isolated PostgreSQL preflight now sets both a server statement timeout
and a **client-side 5-second query deadline**, preventing an unresponsive
backend from hanging the supported installer acceptance path indefinitely.
The readiness helper has **5/5 isolated regression tests passing**,
including simulated query timeout and credential-safe cleanup.


### Source metal and weight snapshots

Issue lines now store a PostgreSQL-triggered, immutable
`stock_snapshot` of the source tag, version, category, metal, purity,
gross weight, deductions, net/fine metal and location. The snapshot is
captured under a row lock directly from the local inventory record;
caller-supplied JSON is overwritten. This prevents a returned item from
losing its **historical issue-time measurements** when current stock
details later change. A disposable PostgreSQL test asserts 10.000 g
gross and 8.244 g fine for the synthetic 916-purity, 9.000 g net example,
including after return; **it is not yet executed**.

Photos, valuation, gemstone snapshot provenance, party signature and
full dual-unit reconciliation still require separate engineering and
real acceptance.
