# SMD Jewellery ERP: governing product contract

## Product
A modern, high-density, reliable ERP for Zaveri Bazar jewellers, wholesalers, bullion and stone dealers, manufacturers and karigars. Prior iterations are obsolete; the approved transparent SMD logo alone survives as an asset.

## Modules to deliver
1. Physical inventory: serialized jewellery, bullion weight lots, diamond/gemstone packets, fully traceable physical custody and 3/4-decimal quantities with explicit rounding.
2. Jewellery BOM: metal gross/less deductions/net/pure weight; diamond carats, pcs, 4Cs, certificate links and HUID applicability.
3. Multi-faceted stock sorting: tray, category, purity, gross/fine weight, carats, certificate, karigar, age, status.
4. Operations: tag split/merge, packet split/merge, receipts/returns, weighing, melting/refining, barcodes/RFID and stock audits.
5. Karigar manufacturing: raw metal/stone issue, stages, reconciliation, ghat, scrap/dust recovery, actual costs.
6. Jangad: custody issue, extensions, partial return, full/partial invoice conversion; never treat an approval as an automatic sale.
7. Genuine accounting: rupee double-entry journal, explicit physical fine-metal ledger and metal-denominated party obligations, bhav cutting, reconciliations and audited reversals.
8. Retail/wholesale: purchases, sales, returns, taxation, old-gold exchange, print/counter flows.
9. Bulk Excel migration with column mapping, editable validation and all-or-nothing opening stock/party balances.
10. Indian statutory rules as versioned, reviewable policies; no hard-coded claims that every jewellery or metal line has identical GST/HUID rules.
11. Roles, per-operator audit, concurrency, backups, offline/reconnect recovery, secure Windows packaging, hardware compatibility.
12. AI only for assisted extraction/search/anomaly suggestions; never invent financial postings or silently change immutable quantities.

## Transactional contract
- No floating point arithmetic for persisted weight, carats or money. All quantities have explicit units and accepted precision.
- Physical fine weight is net metal weight × purity; contractual ghat is separately tracked and must not be added to physical fine weight.
- Every quantity/status mutation produces an immutable movement with actor, time, reason and transaction key.
- A single piece or packet must not be allocated twice; update under database lock and version.
- A Jangad issue changes custody, NOT title or revenue. An invoice transition must be atomic with stock and accounting.
- Every posted monetary voucher balances; physical inventory reconciles against event history.
- Missing required accounting/legal controls block posting rather than writing misleading records.

## UI character
Warm porcelain surfaces; deep midnight-navy / teal; very restrained champagne-metal accent; accessible clear typography and dense, legible tables. Advanced workflows appear contextually instead of being hidden or mixed into basic daily tasks. No fake KPIs or decorative mock stock data.

## Delivery strategy
Implement one coherent vertical slice with database invariants, access control, API, UI and tests, then expand. Current slice: jewellery receipt and internal location relocation only. This module must not pretend to sell, invoice, or perform Jangad yet.

## Operator governance (implemented foundation)
Password sign-in, admin-managed staff provisioning, role change, revocation with session invalidation, self password rotation, and append-only operator security events. Each user belongs to one organisation for now to keep login selection unambiguous. A dedicated controlled release is still required before real company use.

## Phase 2 — stones

Loose-stone records keep integer pieces and fixed-point three-decimal carats in separate conserved columns. Each packet receipt, relocation, split and same-grade merge is transactional, idempotent and backed by append-only events with a shared operation ID. Unvalued stock is not yet suitable for books of account, and jewellery BOM consumption remains unimplemented.

## Phase 3 — measured jewellery BOM

The tag's measured metal gross/deduction/net/fine values are authoritative for its *physical measurement*, but do not claim provenance of bullion source lots or any purchase cost. Stones may be allocated from an available packet to a tagged piece with exact piece count and milllicarat conservation, recorded atomically under item/packet row locks and immutable events. All allocated stone carat mass is checked against the tag's non-metal deduction (1 ct = 0.2 g). A piece with attached stones cannot be voided without a future audited reverse movement. These links establish traceability of physical stone custody, not financial accounting.

## Phase 4 — actual metal-source genealogy and raw-metal karigar custody (initial implementation)

Separate `bullion_lots` carry original and available grams with exact decimal assay. Immutable `bullion_events` record each warehouse receipt, job issue, unchanged raw-metal return and transfer into a measured jewellery item. `bullion_jewellery_allocations` are immutable source-lot links that debit available bullion and must never exceed the tag's net metal. Mixed-purity transformation is deliberately blocked; this foundation only allows same-metal, same-assay source linking.

`karigars`, `karigar_jobs`, `karigar_issues` and `karigar_returns` create an auditable raw-metal custody chain. Returns are capped by an issue's outstanding weight under transaction locks. A job can only transition to `RECONCILED` after full raw-metal return, with a recorded reason. There is *no* manufactured-item return, wastage approval, assay change, dust recovery, profit/cost allocation or INR/metal-obligation posting. A future manufacturing work-order contract must connect these without reversing or reinterpreting historical custody events.

## Phase 5 — conversion of karigar WIP into QC-held finished jewellery

`005_manufacturing.sql` introduces a separately audited measured-production voucher, quarantined recovered-scrap record and QC-release event. One voucher references exactly one original karigar metal issue and can consume part or all of the unreturned/unconverted outstanding weight. Exact numeric measurements enforce input = finished net + scrap + explicit variance; nonzero variance requires current administrator status. Output metal/purity are inherited from the issued source lot. The output is `QC_HOLD` and excluded from available stock until administrator QC release. The underlying original bullion lot was debited at issue, not at production; the jewellery's BOM metal provenance is a derived reference to that source issue rather than a second stock debit. Conversion and raw returns are counted separately in karigar job reconciliation.

Scrap is held outside available bullion until a future assay/refining workflow. The new module does not decide monetary loss, contractual wastage, jewellery valuation, or manufacture using multiple purities/stone components. A more complete manufacturing engine needs partial multi-source work orders, liability/ownership accounting, controlled compensating vouchers and verified closing reports before production deployment.
