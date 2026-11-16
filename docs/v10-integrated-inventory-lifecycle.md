# v1.0 — Source-linked inventory lifecycle and scope freeze

**Status:** local SQLite development release, not ready for live jewellery records. Original clean-room functionality; no SJE Plus protected code or assets. Desktop-first: `start_desktop_windows.ps1`, with the Windows native build recipe provided but **not built or device-tested in this environment**.

## The cross-module stock contract

Each physical finished jewellery piece has a **single permanent stock tag** and quantity of one. A design/SKU can group many different tags, but cannot replace those identities. Shared references are linked, not collapsed:

1. **Supplier receipt:** individual purchase receipt, separate recorded cost and balanced source voucher for each tag (including receipt batches).
2. **Production route:** ordered stages with evidence of input, output, recovery and process loss; weight mismatch blocks finalizing. Neither work-in-progress notes nor labour estimates automatically revalue the inventory.
3. **Karigar issue / receipt:** a tagged item moves into and back from identified external artisan custody. Its ownership does not change.
4. **Jangad / approval:** multi-tag issue voucher, individually tracked holder and original location, direct holder-to-holder handover, and partial returns.
5. **Stock count:** snapshot of expected tags, actual scanned evidence, frozen discrepancies and owner review. Missing-stock cases in OPEN, INVESTIGATING or ESCALATED state block new commitments and dispatch.
6. **Customer order:** reserve each physical tag atomically; manufacturing or Jangad conflicts prevent reservation.
7. **Dispatched sale:** tag goes to historical sold status; immutable invoice, COGS and stock movement are linked.
8. **Customer sale return:** selected *previously sold tags* are received into an internal location, linked to the original invoice, and reversed in a new balanced INR journal. Returns do not erase original invoices, do not issue cash refunds, and do not process tax-bearing statutory credit notes. After a valid return the exact tag may be sold again; repeated sale/return cycles retain all source history.

## New desktop screens

- **Piece lifecycle trace** — lookup by exact barcode/tag (supports `/` in tag IDs); current holder/location, recorded purchase cost or explicit unvalued state, cross-module exceptions and a reverse-chronological source-document timeline.
- **Customer returns** — operator-selected original invoice, explicit tags, receiving location, inspection reason, return reference, reversing journal and historical return table. Batch is all-or-nothing.
- **Stock reports** — gross transactions and net sales/COGS after returns shown separately; no market price estimation or statutory tax calculation.

The lifecycle read endpoint is `GET /api/lifecycle/{tag}`; exceptions are `GET /api/reports/lifecycle-exceptions`. Returns use `POST /api/sales/returns` and `GET /api/sales/returns`. All are authenticated and return postings are owner-only with CSRF protection.

## Safety constraints

- No silent changes to recorded gross/fine metal weights, title or custody.
- No double use of stock that is under an outstanding party voucher, job bag, active production route, order reservation, or unresolved missing-tag case.
- Source invoices, purchase receipts, movements, return vouchers and their accounting records cannot be updated or deleted through normal application operations; appropriate database triggers enforce the critical protections.
- Duplicate or mixed-invoice returns are rejected. Returned tags must be physically identified as SOLD to the original customer before readmission.
- Credit notes for invoices containing tax are **blocked**; statutory compliance and refunds are deliberately outside this release.
- The SQLite v0.9 → v1.0 update preserves all old invoice-line rows while removing the *global* unique-item sale index, allowing another documented sale after a return.

## Representative acceptance test

Using fictional records: purchase two individually tagged rings with source costs; put one through casting/setting and QC, issue/receive it from a Karigar, issue/return it under a Jangad voucher, scan it in a physical stock count, reserve and dispatch it to a customer, receive it back, then sell and return the same tag again. Confirm immutable historical invoices, no duplicate current commitment, money vouchers balancing to 0 for each posting, and no refund created automatically. Repeat with an absent stock-count tag to verify blocked commitments until owner-reviewed.

## What is not yet safe to call 'perfect'

- Desktop Windows executable and hardware/scanner/scale/printer **on-site acceptance** are outstanding.
- PostgreSQL application runtime, account-specific permissions, backup **restore drills**, and migration from actual client data are not verified. Supabase project `uvdsppbrlizdlgsncnvi` is optional; the v0.9 and v1.0 SQL migrations are **not deployed**, and this desktop application defaults to SQLite.
- Advanced material consumption, artisan settlement valuation, formal inventory quantity adjustments, payment allocation and reconciliation need more depth. Do not represent production-stage output or a discrepancy review note as an authorized inventory correction.
- Real tax and legal invoice compliance are deliberately excluded; prototype invoices are internal commercial records, not legally certified documents.
- This is a foundation for SJE Plus-like workflows, **not documented exact parity** with its proprietary behavior.

## Recommendation: feature freeze

Do not add unrelated modules. Focus on device commissioning, real-world usability, deterministic migrations, local backup/restore, data integrity, security, large-volume verification, multi-stage manufacturing cost reconciliation, and independent review of the exact workflows SMD staff perform. This is stabilization and deepening of existing functionality, not expanding the product menu.
