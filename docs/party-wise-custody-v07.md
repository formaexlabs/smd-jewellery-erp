# SMD ERP v0.7 — Party-wise stock tracking and Jangad custody

## Client requirement

> "Like I gave 50 pieces of that to X, 1 piece to Y etc."

This is **recipient-wise physical custody** of specific tagged pieces. It is not a sale and it does not change legal ownership. Each jewellery piece must retain its own tag even when 500 pieces share a design or SKU. A recipient (party) can be a broker, customer, supplier or other trusted party; manufacturing dispatch to a **KARIGAR** remains a separate **Manufacturing Bags** workflow.

### Example using 51 individual rings

1. Bulk-import or create 51 jewellery records with unique internal tags `RING-0001` ... `RING-0051` (shared design code allowed). The file `templates/example-party-custody-51-rings.csv` contains fictional demonstration stock; it does **not** include real business transactions.
2. Add **Person X** and **Person Y** under **Parties & artisans** as suitable party types.
3. Go to **Party custody / Jangad → + Issue tagged pieces**. Enter voucher `JNG-X-001`, select X, and paste `RING-0001` through `RING-0050` (one per line). Post once. **50 uniquely identified pieces** move from internal stock to X's custody; SMD remains the owner.
4. Post voucher `JNG-Y-001` assigning `RING-0051` to Y. The party balance report now shows **50 with X, 1 with Y**.
5. If X returns 7 rings, select exactly those 7 outstanding lines, choose the receiving vault and post `JNG-RET-X-001`. Balances: **43 X / 1 Y / 7 back at SMD**.
6. If X hands 10 of its remaining pieces directly to Y, select those 10 lines and post `JNG-X-Y-001`. Balances: **33 X / 11 Y / 7 SMD**. The 10 pieces retain their tags, original issue origin location, and full before/after custody history.
7. Use the **Print** action beside each voucher for a signed handover/receipt slip listing every tag, weight, and recipient.

## Operational safeguards

- **One physical finished piece per tag:** issue works only for `pieces=1`. An aggregate lot of 50 untagged pieces is *not* silently represented as 50 unique rings. Tag/serialize those items first.
- **Atomic validation:** up to 250 tags per issue voucher. Any unknown, duplicate, non-owned, reserved, already-issued or off-site tag rejects the *entire* issue. Duplicate voucher numbers are blocked.
- **Returns are by exact outstanding line IDs**, allowing any subset to be received. No silent fractional returns of a finished jewellery piece.
- **Transfers X → Y** close X's line and create a linked outstanding line for Y. They do not return stock to SMD temporarily or erase the original issue.
- **Outstanding balance per party** is calculated from open lines, not from the total originally issued. The summary exposes custody mismatches as exceptions.
- **Metal accounting:** party summary splits gold, silver and platinum fine weight; diamond carats are separate. Weight readings are recorded figures, not physical assay verification.
- **Ledger audit:** each transfer/return adds an immutable custody event and an immutable before/after stock movement. Database controls reject edits/deletes of documents and events, and reject identity changes to custody lines. Only line status may transition from `OUTSTANDING` to `RETURNED` or `TRANSFERRED`.
- **Existing direct transfer API is blocked** for any tag with an outstanding party issue line, so it cannot bypass the new voucher workflow.
- **Older Jangad transfers:** legacy items moved outside through the old manual transfer path do not automatically have a source voucher in the new ledger. These are flagged as **untracked Jangad**, to be reconciled separately; no automatic rewriting or assumed history.
- **Physical location:** the external placeholder location `PARTY-OUT` marks stock that is outside SMD, while the actual holder is recorded by `custodian_party_id` and outstanding party line. This is not a street-address/location-tracking service.
- A Jangad voucher is **not** a GST invoice, sales order, or completed financial settlement.

## Current limitations and production blockers

- Partial *piece counts* are intentionally blocked on untagged aggregate stock. A future lot-serialization wizard should create/tag each real item before distribution; loose metals measured in grams need a separate controlled weight-split/custody flow.
- Staff users/approval rights are still prototype-level. Real business use requires granular permissions, recipient acknowledgements, signature retention, overdue reminders, barcode scan verification, double-check on returns, and reconciliation approval workflows.
- The local application is tested using SQLite. The **schema migration** `sql/smd_erp_v07_party_custody.sql` has also been installed in the dedicated SMD Supabase project, but **application-to-PostgreSQL runtime operation is not yet end-to-end verified**.
- Printable HTML slips must be printed or digitally signed externally; they are not legal e-way bills, tax invoices, or remote acceptance confirmations.
- Actual photos remain in local private storage unless separately configured with private server-mediated Supabase Storage.

## API endpoints

| Operation | Route |
| --- | --- |
| Issue up to 250 tags to X | `POST /api/party-custody/issue` |
| Receive subset to internal location | `POST /api/party-custody/return` |
| Transfer subset X to Y | `POST /api/party-custody/transfer` |
| List paginated current outstanding items | `GET /api/party-custody/outstanding` |
| Per-party outstanding and exceptions | `GET /api/party-custody/summary` |
| Immutable document/event timeline | `GET /api/party-custody/documents` |
| Authenticated printable custody slip | `GET /api/party-custody/documents/{id}/print` |

All endpoints require an authenticated session. Mutations additionally require a valid CSRF token and the `OWNER` or `MANAGER` role.
