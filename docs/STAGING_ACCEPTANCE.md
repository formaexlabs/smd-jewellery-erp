# SMD ERP — guarded two-jeweller Supabase staging acceptance

**Status: prepared, not executed against Supabase.** This harness is part of draft PR #29.
It is not a substitute for a real PostgreSQL test run, an independent security review,
the full stock RPC write/concurrency matrix, Windows installer testing, or financial-ledger acceptance.

## Environment and isolation

Use a **new disposable Supabase project** owned by SMD for the test. The connected
existing SMD project and the Bankverto project must not be used. The test
script rejects their current known project refs, but administrators must additionally
confirm that any proposed staging ref belongs to a disposable project before proceeding.
It intentionally uses only a **publishable** key and two staging Auth test users;
never supply a service-role/secret key or production account.

Apply `cloud/smd_sync_foundation.sql`, `cloud/smd_stock_command_pilot.sql`,
and `cloud/smd_stock_operation_lookup.sql` to the **disposable** cloud project
in that order. Verify PostgREST Data API exposure for the six intended readable
tables. A trusted administrator (not a desktop client) must provision two
different business UUIDs, matching organisation heads and cloud memberships.
Assign one verified Auth user to each business. Each should be active in exactly
their own business. The pilot stock head must be provisioned through a
trusted-admin flow for any enabled test organisation.

Set these environment variables only in your local developer shell or private
CI secret store:

- `SMD_STAGING_RUN=READ_ONLY_TWO_BUSINESS_TEST`
- `SMD_STAGING_URL=https://<disposable-ref>.supabase.co`
- `SMD_STAGING_PUBLISHABLE_KEY=sb_publishable_...`
- `SMD_STAGING_ORG_A` and `SMD_STAGING_ORG_B` (different existing UUIDs)
- `SMD_STAGING_USER_A_EMAIL` and `SMD_STAGING_USER_A_PASSWORD`
- `SMD_STAGING_USER_B_EMAIL` and `SMD_STAGING_USER_B_PASSWORD`

Do not store real passwords in the repository, the installer, screenshots, shell
history, chat messages, or a checked-in environment file.

## Execution

From the repository root, with Node.js 22.12+:

```sh
npm run test:staging:guards
npm run verify:staging:readonly
```

The first command executes **mocked** guardrail and deliberate information-leak
tests; it does **not** contact Supabase. The second command signs the two
disposable users in via Supabase Auth and checks live Data API access. The
sign-ins may create Auth session records; no jewellery, inventory, membership,
device, audit event or stock-command writes are requested.

The preflight checks same-business membership visibility; rejects all six
cross-business table reads; checks anonymous reads for data leakage; checks
that internal stock-operation/head tables are not directly accessible; and
uses only the **read-only** operation-status RPC to probe cross-business receipts.
A missing migration, unexpected API shape or exposed data fails the run.

## Mandatory next acceptance after this preflight

The read-only preflight is only a first gate. Still execute the full
`cloud/SECURITY_TEST_PLAN.md` with real JWTs on a disposable staging project:
revoked/changed membership, devices, authenticated writes, immutable receipt
replay, contradictory commands, two-worker conflict handling, exact grams/carats,
dropped HTTP response, local PostgreSQL 001–008 transactional projection,
two-machine power-loss recovery, and Windows build/installer smoke tests.

**Never run the write-capable acceptance fixtures on the connected SMD Supabase
project.** No result here licenses deployment, billing, real stock valuation
or unqualified "continuous two-way sync" claims.
