# SMD Jewellery ERP — End-to-End Jewellery Custody and Accounting Acceptance

**Acceptance contract and partial draft implementation only; not production-enabled.**
The operator now has a read-only local Jangad custody register and isolated
issue/return source code, but no complete operator-facing issue/return action,
photo-backed/signed voucher, settlement, tax posting or cloud-confirmed custody.
Accounting remains unavailable as a finished workflow. This contract prevents confusing an isolated schema/helper
with a complete usable jewellery ERP. No customer data or Supabase schema
is changed by this document.

## Golden-path scenario — Zaveri Bazar custody workflow

Business A owns 50 independently tagged jewellery pieces, each with a
photograph, source metal purity/fine mass, gemstone details where applicable,
category, recorded ownership cost, source document and operator identity.

1. **Receive** all 50 pieces: immutable original receipt, unique tag per
   organisation, per-piece source evidence, photography before issuance;
   reject duplicates or impossible purity/weight/stone conservation.
2. **Issue on Jangad**: create one numbered party-custody voucher covering
   exactly those 50 unique pieces. Record party, purpose (sample, exhibition,
   approval, sale-on-approval), expected return date, signing operator,
   outward timestamp and *optional zero-cost/no-payment issue*. Issue does
   not sell an item or erase its ownership/cost. Block issuing any already
   issued, sold, quarantined or reserved piece.
3. **Record partial returns**: receive 45 uniquely tagged pieces in any
   order with independent timestamps, verification of original tags and
   return condition; final outstanding = **5**. Do not assume the remaining
   five pieces were sold, lost or transferred. Reject returning a piece
   twice or returning a tag not in the original Jangad voucher.
4. **Reconcile custody**: the Jangad shows issued 50, returned 45 and
   outstanding 5, as both item counts and exact original unit quantities.
   Item, metal and stone balances reconcile independently. Any changed
   purity, damaged/modified items, swapped stones, loss, repair or
   unexplained weight difference must enter an auditable discrepancy/hold
   workflow, never silently change inventory.
5. **Account explicitly**: metal/fine-weight ledger and INR money ledger
   remain separately balanced. A zero-cost issue is NOT a cash sale, GST
   invoice or revenue. A later accepted sale/charge requires an explicit,
   separately authorized source document and exact financial posting.
   Reversal uses an immutable compensating event; never delete old receipts.
6. **Operator UX**: native Windows operator can search by party, tag,
   voucher, date and overdue status; scan tags, attach photographic
   evidence, print issued/returned acknowledgements, and view a custody
   vs owned-inventory reconciliation. Distinguish local pending vs cloud
   confirmed without suggesting online sync when offline.
7. **Multi-user/Sync**: simultaneous issue/return conflicts resolve by
   version-checked server commands with idempotent original operation IDs.
   A disconnected device queues its original intent without mutating
   other users' ownership. Business B must never see or alter any record
   of Business A, including report aggregates, search/autocomplete, storage,
   photographic files, audit trails or payment/ledger data.

## Atomicity and evidence rules

- Every user-facing action is one durable journal operation with
  `(organisation_id, operation_id)` idempotency and a signed/immutable
  source-document relationship. Reject a replay if the payload differs.
- Use exact integer amounts in each metal/stone and INR unit. Never let
  one unit's balance compensate for a different unit, and never round
  silently. Record original tagged piece attributes before any movement.
- Lock source pieces and issue balance in deterministic order; use
  transaction boundaries so account/stock/custody states cannot diverge.
  A conflict is actionable: show the current authoritative state.
- Custody location and physical stock statuses are separate from
  ownership title, valuation, invoicing, payments and tax treatment.
- Every financial/stock write must enforce current server-side membership,
  not just a role stored in the desktop session.
- Print/PDF acknowledgement is derived from committed journal entries;
  the UI must never claim an operation is committed on uncertain receipt.
- All photo/attachment objects use organisation-scoped storage and access
  policies. Encryption, local file permissions and retention must be
  reviewed against the actual Windows + Supabase configuration.

## Mandatory negative and recovery acceptance tests

| ID | Scenario | Required result |
| --- | --- | --- |
| J-01 | 50 issued, 45 returned | Exactly 5 outstanding; no implicit sale |
| J-02 | Issue same tagged piece twice concurrently | One commit maximum; other version conflict |
| J-03 | Replay original return after lost ACK | Same receipt, no duplicate return |
| J-04 | Reuse operation ID with altered tag/quantity | Rejected, original receipt unchanged |
| J-05 | Return nonissued or already-returned tag | Rejected, discrepancy remains visible |
| J-06 | Return 46th piece outside original 50 | Rejected; cannot go negative |
| J-07 | Modified stone/weight/purity at return | Review/hold, audit original unchanged |
| J-08 | Issue for zero charge | No revenue/GST/payment posting without explicit sale |
| J-09 | Out-of-order offline device returns | Reconcile original IDs, preserve pending/conflicts |
| J-10 | Two organisations with identical tag code | Strictly isolated inventory, custody, report and files |
| J-11 | Crash between stock mutation and accounting commit | Either whole operation commits or whole operation rolls back |
| J-12 | Print, scanner, scale and camera with real Windows hardware | Correct device states and safe error recovery |
| J-13 | Log out/remote membership revocation during issue | No further writes; remote Auth logout/recovery verified |
| J-14 | Backup restore and duplicate event import | Rebuild same balances without double-posting |

## Implementation sequence

1. Execute migrations 001–010 and verify current stock/ledger invariants on
   disposable local PostgreSQL. This is still open; the new same-item issue
   concurrency case is authored but not executed.
2. The tenant-scoped local Jangad tables, immutable issue/return records,
   active custody reservations, stock snapshots and database guards are
   implemented in migration 010. Review their behavior on real PostgreSQL
   before enabling any writer.
3. The atomic, idempotent issue/return source path and read-only custody
   reconciliation are implemented. Mutation routes remain locked to an
   explicitly opted-in disposable test database; they are not enabled in the
   packaged desktop application.
4. A read-only Jangad operator register and inventory ON_JANGAD availability
   overlay exist. Still required: operator voucher issue/partial-return
   workflows, photo evidence, party acknowledgement/signature, printable
   receipts, and QC/discrepancy handling. Do not imply these are complete.
5. Connect exact INR/metal ledger entries only when a business-authorized
   monetary event occurs; validate GST/tax logic separately with accountant
   review. No Jangad issue may create revenue or a sale.
6. Prove offline/cloud conflicts, two separate businesses, backup/restore,
   and actual Windows peripherals, then request production release review.

**Scoring rule:** the current project score stays around 25%. This document
is planning and **does not increase implemented-feature progress**. Jangad
and accounting progress increases only with working code and real passed
business acceptance tests.
