# SMD ERP v0.2 — REA evidence discipline and SJE Plus functional parity map

Research compiled 16 November 2026. This is an original functional specification. The user-supplied `rea-main (1).zip` contains the **reverse-engineer-anything** skill (revision 62) and supporting analysis methodology, not a copy of SJE Plus or its executable. The skill was inspected directly, including `SKILL.md`, `evidence-workflows.md`, and `runtime-observation.md`. The REA runtime/MCP analysis engine is not registered in this session, and no SJE Plus executable, licensed demo session, API capture or package was supplied; therefore **there are no REA binary-disassembly, API, network or behavior captures to cite**. We do not infer undisclosed internals from a marketing page.

## Evidence classes

- **PUBLISHED**: function is explicitly described on an official SJE Plus page. It proves a claimed feature, not how that feature works.
- **DESIGNED**: SMD ERP implementation details inferred from jewellery industry workflow and independently designed for correctness. It does not assert SJE algorithmic equivalence.
- **TESTED**: a deterministic SMD ERP acceptance test executed locally against the application; it does not prove parity with an unobserved SJE instance.
- **UNKNOWN**: the exact SJE workflow, validation rules, or screenshots are not supplied. Needs authorized first-party demo observation and, where permitted, owner-provided samples.

## Primary public sources

1. [Official SJE Plus About](https://sjeplus.in/about/) — order tracking, multi-currency/client-wise rates, audit logs, bags/departments, stock valuation, custom packing and tags, rates, reports, CAD/STL, imports.
2. [Official SJE Plus Home](https://sjeplus.in/) — production, orders, sales, stock, accounting; Mart, Trade, Crafter, Premium, Superior, Ultimate editions.
3. [Official SJE Plus Add-ons](https://sjeplus.in/add-ons/) — CRM, logistics, RFID/barcodes, production design, stores/tool stock, API, online catalogue and multi-branch single accounting.
4. [GatiSoftTech SJE Plus product](https://www.gatisofttech.com/products/sje-plus) — vendor product URL. Dynamic content may not be fully crawled.

## Feature parity status, bounded by evidence

| SJE Plus public feature | Evidence | SMD v0.2 status | Parity proof required |
|---|---|---|---|
| Jewellery, metal, diamond & gemstone inventory | PUBLISHED | TESTED initial stock + components | Samples covering tags, parcels and special categories |
| Stock movement trace and audit | PUBLISHED | TESTED append-only movement + audit | Stock audit exports and corrections |
| Physical stock counts | DESIGNED | TESTED frozen expected tags and differences | Expected actual count workflow |
| Multi-floor and department handling | PUBLISHED | PARTIAL locations only | Department inventory example |
| Manufacturing job bags | PUBLISHED | TESTED issue/receive custody only | Multi-step routing, material recovery, wastage |
| Karigar settlement & loss tolerance | PUBLISHED | NOT BUILT | Payroll/labour basis and loss formula |
| Order creation and tracking | PUBLISHED | TESTED draft, confirm, cancel | Stage transitions, customer deposits, partial deliveries |
| Stock allocations | DESIGNED | TESTED all-or-nothing atomic reserved tags | Split/partial allocation specification |
| POS / sales billing / GST returns | PUBLISHED | NOT BUILT | Current GST rules, E-Invoice threshold, legal review |
| Purchase inward vouchers and supplier credit | PUBLISHED | NOT BUILT | Inward and settlement vouchers |
| Multi-currency client-specific pricing | PUBLISHED | PARTIAL multi-unit ledger only | Currency conversion/rate-setting source policies |
| Double-entry accounting | PUBLISHED (accounts), DESIGNED (implementation) | TESTED immutable balanced journal | Chart of accounts, voucher formats, opening balances |
| Gold / silver fine metal accounting | DESIGNED from domain | TESTED separate unit-balanced manual vouchers | Cash↔metal settlement, unpriced positions |
| Diamonds and certificates | PUBLISHED | TESTED stored loose-stone grades and certificate refs | Certificate verification API, packet split/merge, Rapaport |
| Diamond grading verification | UNKNOWN | NOT BUILT | Authorized certificate provider API and access |
| STL/design bank, CAD/CAM revisions | PUBLISHED | NOT BUILT | File types, metadata/revision workflow |
| Client-specific reports & stock valuation | PUBLISHED | PARTIAL stock reports, no valuation | Costing basis, price source and report samples |
| Barcode thermal labels and RFID | PUBLISHED | NOT BUILT | Hardware models, label dimensions and drivers |
| Multi-branch single accounting | PUBLISHED | NOT BUILT | Branch close and transfers with accounting treatment |
| User roles/approval policies | PUBLISHED | PARTIAL single-owner, roles in database only | Permission matrix and segregation rules |
| Logistics, IMEX, CRM, e-commerce | PUBLISHED | NOT BUILT | Individual operational scenarios and integration contracts |

## What the REA method changes

1. Keep evidence source, time, exact observation, limitations and unknowns for every parity claim.
2. Begin from live observed workflow or an authorized build; do not claim decompiled equivalence without a package.
3. For each workflow, write a finite acceptance contract: inputs, validation errors, state transitions, reports, and cancellation behavior.
4. Compare target behavior only where original observations exist. Otherwise label all implementation rules independently DESIGNED.
5. Explicitly test concurrency, partial failure, identity uniqueness, weight conservation, and no double-booking.
6. Preserve the observable state before/after each transaction and require reversible business corrections via compensating journal entries, not record deletion.

## Next parity work packages

1. Purchase order → goods receipt → validated stock lot → purchase return → supplier liability and tax documentation.
2. Client quotation → order → reservation → dispatch → approval memo vs sale invoice → return/credit note; tested valuation and tax policy.
3. Jewellery BOM → bag creation → multi-floor routing → raw materials and diamonds issues → expected/actual fine metal → Ghat/labour settlement → finished goods receipt; immutable yield accounting.
4. Diamond parcel intake → sorting/split/merge → certificate linkage and issuer identity → stone setting → stone removal and repair.
5. Financial periods and general ledger: fiscal years, chart of accounts, customer/supplier subledgers, journals, reversals, bank and commodity reconciliations, stock valuation cost layers.
6. Governance: multi-user roles, segregation-of-duties approvals, immutable financial corrections, backups and restore drills, offline conflict resolution, audit report export.

**Safety gate:** this code must remain on loopback and contain test data. No public deployment, real GST invoices, regulated valuation, commercial inventory or payment operations until a domain expert approves workflow and data migration results.

## v0.3 progress addendum (16 November 2026)

The v0.2 feature rows above are historical, not current implementation status. The independently DESIGNED supplier purchase receipt and purchase/AP entry are now TESTED for a **single new stock tag per receipt**. Customer order → dispatch and automatically balanced INR sales + COGS entries are TESTED (with manually entered tax). Stock is reserved, sold, and handed to customer custody atomically. The same business test includes issuing/receiving a single-item Karigar job bag between receipt and sale. These are not assertions of undocumented SJE Plus functional equivalence, legal GST validation or production-readiness.

The PostgreSQL driver, private schema SQL, and importer are implemented but remain UNVERIFIED against a real dedicated Supabase project; the operational default continues to be local SQLite. No GitHub repository has been created or remote code pushed at this point.
