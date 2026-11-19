# SMD Supabase tenant / device synchronization — required test plan

**Not executed.** Only run this against a disposable, fully isolated SMD Supabase
development project with migration `cloud/smd_sync_foundation.sql` installed.
Never run fixture creation against the current connected production project.

## Controlled identities

Create two businesses with different UUIDs (A and B), two independent verified
Supabase Auth users (a@ and b@), a third viewer belonging only to A, and a
separate same-business stock operator. Provision memberships as trusted admin;
create one head for each organisation. Do not grant any client DML on the
public sync tables. Bind test local businesses with matching UUIDs only.

## Minimum isolation matrix

| Actor and operation | Expected outcome |
|---|---|
| Anonymous SELECT from any sync table | Rejected or zero rows |
| Anonymous EXECUTE register/append RPC | Permission denied |
| User A SELECT membership for B | Zero rows |
| User A SELECT business B or its journal | Zero rows |
| User A append business B event | Permission denied |
| User A register device on business B | Permission denied |
| Viewer A SELECT business A journal | Allowed |
| Viewer A append business A event | Permission denied |
| Stock operator A append business A with registered device | Allowed |
| Operator A append from unregistered device | Permission denied |
| User A reuse another user's device ID | Permission denied |
| Deactivated A member reads or appends | No data / permission denied |
| Revoked A device appends a new event | Permission denied |
| Same event ID + identical payload + same actor/device | Same sequence, replay=true |
| Same event ID + different payload or different actor | Conflict and no new event |
| Different events appended concurrently for same org | Consecutive committed sequences |
| Concurrent tenants A/B | Independent cursor sequences and no cross-visibility |
| Direct SQL client UPDATE/DELETE/INSERT on journal | Permission denied |
| Direct SQL client change to membership/heads | Permission denied |

## Local PostgreSQL tests (disposable database only)

1. Apply migrations 001–006 in order, initialize local organisation and roles.
2. Complete jewellery receipt, split/merge, bullion receipt, karigar issue,
   production and QC through real API endpoints; verify every qualifying audit
   row creates exactly one `smd_sync_outbox` row in the same SQL transaction.
3. Force a transaction rollback and confirm neither journal nor outbox commits.
4. Disconnect network for many sync cycles; ensure notices remain PENDING with
   bounded exponential retries; original stock remains unchanged by retries.
5. Retry an acknowledged cloud event ID after simulated local acknowledgement
   write failure; verify exactly one remote event and eventual local ACKED state.
6. Simulate a missing remote sequence during pull; verify local inbox transaction
   rolls back and cursor remains unchanged.
7. Simulate a duplicate sequence referencing another event ID; verify a hard
   conflict rather than a silent overwrite.
8. Start two desktop windows for different local operators. Reject use of a
   cloud token or device binding from a different local business/member.
9. Revoke cloud membership while sync is active: server must reject future
   append and RLS must stop cloud reads.
10. Confirm no Supabase service-role, DB password, refresh token, payment,
    jewelry description or business PII is embedded in public config or audit
    notice metadata.

## Hard production blockers

Even if all tests above pass, the current sync module is **not** a central ERP
ledger. It stores audit notices only. Never activate simultaneous multi-device
physical-stock or monetary writes until Supabase validates the actual domain
commands and returns immutable canonical operations, with a complete ordered
local projection. No last-write-wins or silent offline conflict resolution.

## Additional regression tests after sync hardening

- Concurrent first-run database configuration calls may not race or save the
  wrong database URL; a failed UI load can reopen the existing service only.
- Local API searches such as `star*` or `A..B` must be accepted in query
  parameters while pathname traversal and arbitrary URLs are rejected.
- A failed Supabase `/auth/v1/user` verification must leave no live token.
- Logout during an in-flight sign-in and refresh into a different cloud user
  must never revive an authenticated session.
- Local account revocation, changed local email, and cloud membership
  revocation must stop automatic uploads, not merely hide the UI button.
- Audit upload `relay_user_id` must identify the cloud uploader. A claimed
  original `local_actor_id` must never grant an approval permission.
- Check latest Supabase API exposure controls before testing REST access to
  new RLS-protected tables. Test explicit allowlisted access and deny
  unintended authenticated/anonymous table and RPC operations.

## Cloud stock command pilot integration matrix (MUST RUN BEFORE DEPLOYMENT)

Run only on an isolated staging Supabase project with the sync foundation and
the pilot stock SQL applied, using separate anonymous, viewer, stock operator,
admin and other-business authenticated accounts.

- Anonymous cannot read any stock data, invoke the RPC or mutate any table.
- Business A cannot read business B items/journal or call a command for B.
- A viewer cannot invoke receive or relocation even if their device is active.
- A registered stock operator can receive into QC_HOLD but cannot create
  sellable inventory, invoices or financial movements.
- Unregistered, revoked and reassigned devices cannot perform commands.
- Deactivating cloud membership immediately blocks new command submissions.
- Two concurrent receipts with the same tag cannot both commit.
- Retrying the exact `operation_id` and payload returns the same item and
  committed sequence; reusing it with changed payload/actor/device fails.
- Two simultaneous moves of the same item with one expected `row_version`
  result in one commit and one conflict. Unrelated businesses have independent
  committed cursors.
- Reject invalid metal, assay, gross/deduction, extra JSON keys, invalid UUIDs,
  non-string precise decimals and item versions not matching cloud state.
- Verify `numeric(18,3)` measurements and fine metal rounding are identical
  across server, RPC JSON string snapshots and local BigInt projector.
- A dropped response, offline retry, malformed cloud event, duplicate event,
  missing sequence, cursor race, changed tag/metal or stale local projection
  cannot lead to silent stock overlap or advancement.
- The projected pilot stock is never included in local `inventory_items`
  stock totals, billing, Jangad, karigar custody or manufacturing.
- Validate security-definer execution permissions, RPC access control,
  latest Supabase Data API exposure settings and RLS with real role JWTs.
- Confirm separate migrations do not change any existing private `erp`
  or `erp_control` data.

- Reuse an unexpired JWT after Supabase sign-out; stock command RPC must reject it because the signed `session_id` no longer appears in `auth.sessions`.
- Reject malformed or missing JWT session identifiers without a UUID cast exception.

- Ensure a trusted administrator provisions `smd_pilot_stock_heads` for each explicitly enabled organisation, separately from `smd_sync_heads`; missing heads must fail closed.
- Verify that POST /v1/auth/logout?source=desktop and /v1/auth/login?source=desktop invalidate any cloud pairing before local authentication changes.
- Disconnect cloud pairing while async status polling reads the pilot cursor; it should return a consistent disconnected snapshot and never dereference a cleared active session.

## Offline queue and identity-binding regression matrix (migration 008)

- Persist a PENDING command while disconnected, restart Windows and reconnect as
  the original local+cloud operator; submit the same operation ID exactly once.
- Lose the cloud HTTP response after remote COMMIT, then retry locally: original
  cloud event/sequence must be returned, with one accepted request.
- After an operator switches account, a queued request must not be relayed by a
  different cloud account or device. Wrong/changed local binding must reject.
- Remove local stock permissions or deactivate cloud membership: requests stay
  pending or blocked, with **no** newly committed cloud movement.
- Concurrent cloud relocation from two desks using the same expected version
  must commit one request, explicitly BLOCK the other, and never overwrite stock.
- Verify PostgreSQL immutability trigger blocks changing the original command,
  local operator, cloud operator, device ID, operation ID, and delete.
- Verify ACKED records cannot be rewritten, and BLOCKED cannot be made PENDING
  without a separately audited resolution workflow.
- Confirm all cloud receipt weights are exact strings, and no pending/blocked
  record changes local `inventory_items`, `inventory_events`, gold accounting
  or invoices.
- Verify the dev-only API for pending command status filters on both tenant and
  current local user ID, exposing nothing from another jeweller.
- Verify the desktop login/logout query-string transition interrupts pairing;
  a disconnected status poll never dereferences the old active session.

## Older blocked stock-command retrieval and role revocation

- Generate at least 60 newer successful commands after an older rejected
  `BLOCKED` command; fetch `/v1/sync/pilot-requests?state=BLOCKED` with
  `limit=25&offset=0` and succeeding offsets to prove that old rejections
  remain accessible independently of newest activity.
- Verify state-filtered pages contain only the authenticated operator and
  organisation's rows; untrusted `state`, negative `offset`, oversized
  `limit` and unknown query parameters must be rejected.
- Fail the cloud audit inbox while the local PostgreSQL queue is reachable;
  the desktop must still show pending commands and rejected conflicts.
- Downgrade a local operator from STOCK_OPERATOR to VIEWER after the cycle
  begins but before the first/second pilot command; neither pending command
  may be uploaded after a failed per-command local permission recheck.

## Lost acknowledgement followed by permission change — mandatory reconciliation gate

- Cloud accepted operation A but local ACK update failed. Demote the local
  operator while the record remains PENDING and has attempts>0. No pilot
  command may be transmitted and the original row must NOT become BLOCKED.
- Repeat with cloud membership revoked (401/403 response) or the pilot RPC
  temporarily missing (404). These conditions do not prove A failed; leave
  the original operation unresolved and stop the send batch.
- Corrupt a local queued payload and return a malformed cloud receipt.
  Neither is a definitive cloud rejection: preserve the operation and
  surface a clear reconciliation warning without creating a new command ID.
- Verify the Windows audit inbox can hang without postponing the local
  pending/rejected command panel. Never start unbounded overlapping audit
  reads while a prior read remains unresolved.
- Before enabling production stock, implement read-only cloud operation ID
  lookup with identity checking, then reconcile each possibly committed
  PENDING command without resubmitting a different operation.

## Read-only operation lookup: separate RLS and recovery regression tests

- Invoke `smd_pilot_stock_operation_status` using a signed-in writer and
  the original business/device/operation ID. Confirm the committed receipt
  matches the canonical event and retains exact string weights.
- Downgrade the same operator to VIEWER while retaining active membership.
  Confirm they can read their own earlier commit, but cannot issue a new
  RECEIVE/RELOCATE command.
- Confirm a different operator of the same business, and any user of
  another business, cannot retrieve that stored operation receipt even if
  they know the exact UUID and original device ID.
- Confirm matching operator with a different device ID receives NULL, not
  an unrelated business operation. NULL is never reported as REJECTED.
- After sign-out/revoked `auth.sessions` session or removed business
  membership, operation status must deny access even with an unexpired JWT.
- Simulate lost cloud acknowledgement and local user downgrade. A valid
  read-only lookup must mark the original PENDING operation ACKED without
  calling the stock command RPC; no new command ID or duplicate receipt.
- Simulate lookup timeout, a missing RPC, malformed or cross-business
  response and a locally deactivated member: preserve original PENDING
  operation and surface a reconciliation warning. Never overwrite it.
- Simulate a concurrent idempotent ACK from another local sync cycle;
  matching cloud sequence is accepted, a different one must fail closed.
- Confirm no local real `inventory_items`, financial balances or bullion
  movements are changed by recovery.

### Privileged read-only recovery function boundary

Run `cloud/tests/stock_operation_lookup_security.sql` against the isolated staging project after both pilot migrations. It checks that the public recovery RPC is SECURITY INVOKER and the SECURITY DEFINER implementation remains private, that anon lacks execution, authenticated has the narrow function grants, the raw operation table has no client SELECT, and pilot stock tables have RLS. Then complete the live user/device/tenant/session tests separately; catalog tests alone cannot prove row isolation.

## Durable uncertainty after remote HTTP execution

- Verify the original local operation has a committed
  `SMD_OUTCOME_UNCONFIRMED:` marker **before** the cloud RPC is invoked.
- Force a process crash after the cloud commits but before the local ACK;
  restart the Windows desktop and confirm the original PENDING operation is
  not dispatched again without read-only authoritative reconciliation.
- Return a network timeout, HTTP 408/429/503, or a lost local ACK after cloud
  execution. Preserve the written uncertainty marker and perform no retry or
  BLOCKED update until authoritative read-only reconciliation confirms a result.
- Return HTTP 200 with invalid JSON from the cloud command endpoint.
  Classify it as `AMBIGUOUS_CLOUD_RECEIPT`, keep the operation PENDING
  with its persisted uncertainty marker, and do not mark it BLOCKED.
- A read-only lookup returning NULL must **not** remove the durable marker.
  A subsequent polling cycle must still block dispatch of that operation.
- A verified existing cloud receipt must ACK precisely the original operation
  and clear its uncertainty marker. A confirmed 409 command rejection
  remains BLOCKED and cannot be overwritten automatically.
- Run the disposable-database URL guard on every API integration test, both
  through the Windows runner and direct `node --test` invocation.
  Reject `?host=`, `?database=`, percent-encoded query keys, wrong database
  names, non-loopback hosts and fragments before any test data is written.
- Re-run the cloud function catalog test using PostgreSQL's quoted empty
  search-path setting, `search_path=""`, and reject any nonempty schema path.
