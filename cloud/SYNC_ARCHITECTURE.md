# SMD ERP — Cloud Synchronization Contract (Phase 6)

## Scope and ownership

This is an incremental, security-first foundation, **not yet the full automatic two-way stock sync requested for release**. The production target is a local Windows PostgreSQL cache plus Supabase as the central authoritative operation processor and persistent cross-device record. Different jewellers are strictly isolated by `organisation_id`; authorized employees of one jeweller may share the business stock intentionally, with permissions per operator.

The connected SMD Supabase project already contains legacy `erp` (private) and `erp_control` (private) tables. Those schemas are not altered by the new files. All new cloud tables are prefixed `smd_sync_` and must have explicit grants and RLS.

## Implemented files

- `apps/api/db/006_local_sync.sql`: local outbox, local cloud inbox, operator-to-cloud binding and five audit-capture triggers
- `cloud/smd_sync_foundation.sql`: Supabase orgs, memberships, devices, per-org heads, immutable events, RLS and narrowly scoped authenticated RPCs
- `cloud/smd-cloud-public.json`: SMD project's **public** URL and publishable key, safe to bundle; contains no secret key
- `apps/desktop/src/cloud-client.mjs`: Supabase Auth verification and HTTPS API calls using user JWT, no service-role
- `apps/desktop/src/sync-coordinator.mjs`: delayed retry, ordering checks, idempotent acknowledgements, transactional remote inbox and visible errors
- `apps/operator/src/CloudSync.jsx`: visibly labelled audit-only operator screen, not fake inventory sync
- `apps/desktop/test/cloud-sync.test.mjs`: pure security, transport and sequence-validation tests

## Provisioning (separate approval and validation required)

1. Create local PostgreSQL development database and apply 001–006. Do not target a production/customer database.
2. Apply the staged cloud schema to a **separate tested SMD Supabase environment** after confirming backups and passing RLS tests. No existing connected Supabase schema has been modified by this implementation.
3. An authorized backend administrator provisions the cloud organisation with the **same UUID** as `organisations.id` in local SMD, creates a `smd_sync_heads` row, and adds memberships referencing verified `auth.users.id`. This must be a trusted administrative process, not a user-callable desktop function.
4. Each operator signs in locally, then signs in separately with their verified Supabase Auth account. Local email must equal cloud email and both accounts must be members of that organisation. The app registers a random device UUID bound to the cloud operator.
5. Sync notices flow automatically while that Windows application remains open. Inbound cloud journal notices are saved separately, **not applied to physical stock**.

## Security and conflict model

RLS is enabled on every cloud table. Authenticated clients have SELECT only on explicitly scoped tables; no DML grant is made for membership, head, event, device or organisation tables. Cloud RPCs use an explicit `auth.uid()` check with active membership and device ownership, bounded inputs, immutable event IDs, and row-locked per-organisation counters to avoid sequence gaps caused by out-of-order commits. Role and business identity are never trusted from user-editable metadata. The desktop never contains `service_role`, Supabase secret keys, or direct cloud PostgreSQL credentials.

The local outbox preserves notices on network failure. A successful cloud append is confirmed with an ordered sequence; an identical retry is safe. Conflict 409 is preserved as a BLOCKED notice, not dropped. The pull cursor advances only in one local transaction after inserting a complete consecutive page. Neither real-time push notifications nor local clocks are relied on for completeness.

This pilot's records are **unverified notices about local audited movements**, not proof that central stock balances are correct. It cannot safely support two devices selling or consuming the same piece of stock.

## Full-release target (not implemented)

The cloud must validate a domain command (with `operation_id`, org, actor, device, expected aggregate version, and schema version) in one Supabase transaction before a financial or physical mutation becomes authoritative. The command verifies the operator's current role, ownership, inventory availability and exact physical/financial conservation. Supabase returns a committed sequence and immutable canonical event. Each desktop uses the ordered log to update its local cache atomically. Offline devices can read their last valid projection, but any unconfirmed financial write must remain a draft, never silently accepted. Multi-device conflict responses must show their original entry and a reconciliation resolution; no last-write-wins. Completing that transactional cloud processor and local projections is mandatory before selling the ERP as continuously synchronized.

## Pending validation

Execute Supabase RLS pgTAP tests in an isolated development project; run local PostgreSQL integration with real triggers; inspect SQL advisors, migration rollback, PowerShell Windows build, Electron credential handling and network outage/disconnection/replay tests. None are certified by preliminary JavaScript syntax checks.

## Attribution of uploaded notices

The cloud `smd_sync_events.relay_user_id` identifies the Supabase Auth
account that uploaded the notice. It does **not** attest to the original
operator who performed the stock transaction. `payload.local_actor_id` is
untrusted source metadata from a desktop installation and MUST NOT be
displayed as a cloud-verified signature or used for financial approval.
Future canonical operations must bind the actual actor identity at the
cloud command processor, with separate device and delegation evidence.

## API exposure and authentication hardening (November 2026)

Supabase's newer Data API defaults can require explicit opt-in for newly created
tables. Before enabling the pilot, test the exact REST routes under the
configured API exposure settings, **with RLS enabled**. Do not expose a
synchronization table without explicit SELECT-only grants where intended,
and never enable client DML simply to make REST work. The append and
device-registration RPCs alone perform narrow authenticated writes.

The Windows sync loop checks current local operator membership, account status
and email and current Supabase membership on every cycle; previously captured
roles do not grant permanent access. Cancelled logins and session refresh must
not resurrect or swap cloud identities. A local account switch disconnects
the cloud pairing only after a server-acknowledged local-scope Auth logout. Forced offline shutdown is best-effort and cannot guarantee remote revocation. The historical event uploader is identified as a
`relay_user_id`, not the original stock actor.

The connected SMD project's existing Supabase Auth security advisor flagged
leaked-password protection as disabled during the read-only review; enable and
verify it before inviting real operators. Existing private legacy ERP data
remains separate and has not been migrated or synchronized.

## Phase 7 — Canonical stock command pilot

The previous `smd_sync_events` table contains **unverified audit notices**. New `smd_pilot_stock_*` objects in `cloud/smd_stock_command_pilot.sql` are separate, cloud-authoritative **test** records for a narrow stock workflow: receipt and relocation. The private `smd_internal.apply_stock` security-definer function validates the **current** `auth.uid()`, active tenant membership, active device ownership, exact gram/assay strings, optimistic stock row version, unique tag and idempotency key. The public callable wrapper is **SECURITY INVOKER**. No client table write grants are made; per-jeweller stock and event reads require active membership under RLS.

The cloud transaction locks the organisation's command head, applies one operation, commits an immutable event with a complete item snapshot and preserves the original result in an operation receipt. A replay of the same `operation_id` and exact payload returns the original result; different payload/actor/device is rejected. Snapshot masses and purities are JSON **strings**, verified in JavaScript using `BigInt`, so no floating-point conversion can silently alter jewellery weights.

The Windows client imports the confirmed, strictly consecutive journal into tables created by `apps/api/db/007_cloud_stock_projection.sql`. The import fetches the HTTPS page *before* starting a local transaction, then verifies the current cursor under row lock, reconstructs the projection and records the immutable event inbox before advancing the cursor. An unexpected gap, changed item material properties, invalid mass, stale version or duplicate event rolls back the entire import. No code path merges this cache into `inventory_items`.

**Current deployment behavior:** `enablePilotStock` defaults off and is enabled only in unpackaged desktop development with `SMD_ENABLE_CLOUD_STOCK_PILOT=1`. No production cloud SQL was applied. This is not general two-way synchronized ERP stock: no production approval, transactions with actual business inventory, manufacturing, karigar, Jangad, bullion or accounting are supported. The fully synchronized application requires canonical cloud handlers and audited local projections for each business domain, reconciliation and explicit offline pending/conflict flows before release.

### Pilot head provisioning (trusted administrator only)

After creating the exact-UUID organisation, membership and `smd_sync_heads` record in the **isolated Supabase test project**, a trusted server administrator must also provision the **separate** `smd_pilot_stock_heads` row for every enabled pilot business. This is not a desktop/user-callable operation:

```sql
INSERT INTO public.smd_pilot_stock_heads(organisation_id)
SELECT id FROM public.smd_sync_organisations WHERE id = '<verified-organisation-uuid>'::uuid
ON CONFLICT(organisation_id) DO NOTHING;
```

Do not provision stock-pilot heads for other businesses or run this against the connected production Supabase project. The pilot head is independent of the audit-journal `smd_sync_heads` sequence.

## Phase 8 — Offline command outbox (development-only, no physical local posting)

`smd_cloud_stock_command_outbox` is an independent per-organisation and
per-operator local table. It requires a binding matching the original
cloud-user-and-device identity, preserves immutable command contents,
and holds one stable `operation_id` through connectivity interruptions.
Accepted commands are marked `ACKED` only with a canonical cloud sequence
and response. `BLOCKED` means an unambiguous Supabase command rejection;
it is never automatically rewritten or overwritten. A local role downgrade,
disconnected session, invalid local command or ambiguous cloud receipt is not
proof of cloud rejection. Preserve the original `PENDING` record and
`operation_id` for authoritative reconciliation. Pending commands are not physical
jewellery, bullion, stones, custody, sales or general ledger entries.

The worker reloads the outbox from local PostgreSQL after a restart and
submits only the currently signed-in operator's requests for the matching
organisation, cloud user and device. Current local and Supabase membership
must still authorize writes, and cloud SQL checks again inside the operation.
If remote commit succeeds but local acknowledgement fails, retrying the same
operation ID returns the already committed cloud event; it cannot double
issue stock. After confirmation, the separate pilot local projection pulls
the canonical ordered cloud event.

This remains **not full offline-first transactional stock**: offline pending
requests do not have a canonical availability/version guarantee. Their
acceptance may be rejected after another device changes inventory. Such
conflicts remain visible until an authorized operator reconciles them.
No unsanctioned local stock mutation is performed during offline queuing.

## Phase 9 — Original cloud-operation reconciliation (development-only)

Apply `cloud/smd_stock_operation_lookup.sql` after the pilot stock cloud
schema in a disposable project. The public RPC is `SECURITY DEFINER` with
`search_path=''`; it checks `auth.uid()`, a live signed session, active
membership, exact organisation UUID, original `actor_user_id` and original
`device_id` before returning the original stored canonical result.
Authenticated clients receive RPC EXECUTE only; no table SELECT grant for
`smd_pilot_stock_operations` is added.

`reconcilePilotStock` runs before any cloud command submission. It reads
the user's pending original operation IDs and checks their cloud receipts
without writing stock to the cloud. A confirmed canonical result
transitions that exact local operation to `ACKED` and records its cloud
sequence/response. A NULL cloud lookup is **not** evidence of rejection;
the same immutable ID remains pending. Only a currently authorized writer
may later submit the unchanged operation. A downgraded but still active
viewer may reconcile their own committed operation read-only.

The pilot is disabled in installed EXEs. A real Supabase test project,
RLS verification, local PostgreSQL integration and multi-device crash
testing are mandatory before activating these recovery semantics in a
customer installation.

## Stage 10 — Do not overtake unresolved stock commands

The local pilot sends pending commands in durable creation order. It must
inspect the oldest PENDING request **even when its backoff time has not
arrived**. A delayed earlier request blocks all later submissions until the
original unchanged operation ID is eligible and handled. A malformed cloud
ACK is an ambiguous result, not a transient error: do not retry or mark it
BLOCKED until an authorized read-only lookup establishes what committed.

Read-only reconciliation uses bounded keyset pages ordered by
`(created_at,operation_id)` and preserves the current page cursor for the
original connected operator across polling cycles. Reconciliation may ACK
a later already-confirmed operation without creating new stock, even while
earlier records are unresolved. The cursor resets on disconnect and wraps to
the beginning after the last page. No global ordering or accounting
correctness may be inferred from this development pilot.

The Windows cloud audit inbox has a session-owned single-flight fetch
independent of the latest ten-second status poll and blocked-request page
offset. Only sign-out/pairing changes or component unmount invalidate the
audit ownership. Pending local stock views remain available during a
stalled cloud audit request.

## Phase 12 — Durable uncertainty marker before each cloud write

The pilot's `smd_cloud_stock_command_outbox.last_error` field stores
`SMD_OUTCOME_UNCONFIRMED:` before any command HTTP dispatch, while the
operation remains PENDING. This conservative write-ahead marker survives a
Windows crash, a malformed HTTP 200 body, a revoked cloud session and a lost
acknowledgement. On subsequent cycles it is a **dispatch barrier**, not a
confirmed cloud rejection. Only the original operation ID's read-only
authoritative cloud receipt may change it to ACKED. A NULL lookup leaves the
barrier intact and does not authorize another write. A network timeout or HTTP
5xx after attempted dispatch has an unknown outcome, not a safe retry signal.
Never create
a replacement operation ID to resolve uncertainty.

The marker uses the existing local migration 008 schema; no additional
production/cloud table was created. Tests verify this under simulated crashes
and malformed responses. Real multi-process, database durability and
concurrent cloud transaction tests remain mandatory.
