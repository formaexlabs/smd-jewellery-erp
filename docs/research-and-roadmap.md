# SMD Jewellery ERP — public-source research and clean-room delivery map

Research date: 16 November 2026. **This document is a functional specification for original code, not decompilation or disassembly of SJE Plus.** GatiSoftTech's published Terms of Service state its software is licensed and that unauthorized reverse engineering is prohibited. Use only public feature descriptions and lawful, independently observed business processes. Do not copy the vendor's software files, source, UI assets, trademarks, database or proprietary documentation.

## Sources reviewed

- Official product URL: https://www.gatisofttech.com/products/sje-plus (dynamic page; limited machine-readable content)
- Official SJE Plus website: https://sjeplus.in/
- Official feature page: https://sjeplus.in/about/
- Official add-ons: https://sjeplus.in/add-ons/
- Official 2024 brochure: https://sjeplus.in/wp-content/uploads/2024/01/SJE-Plus-Broucher-2024.pdf
- Third-party feature summaries: https://www.softwaresuggest.com/smartjewelerp and https://www.saascounter.com/products/smartjewelerp
- SJE Plus terms at https://www.gatisofttech.com/terms-of-service

The earlier Gemini discussion, read from the user's connected browser, focused first on bullion metal balances, Sauda, Bhav Cut, Jangad and refinery inventory. It then clarified that the scope includes diamonds and all jewellery, and the user's present instruction makes **SJE Plus's wider business software** the functional target. Gemini's unverified claims about SJE Plus's internal tables, rate engine, implementation or limitations are **not** accepted as evidence.

## Feature coverage inventory

Legend: **Working** tested local API+UI prototype; **Foundation** schema/workflow partially built; **Planned** not implemented. “Published” means vendor documentation describes it, not that its internal workings are known.

| Capability | Evidence type | Current status | Next implementation target |
|---|---|---|---|
| Multi-category stock: gold, silver, diamond, gemstone and jewellery | Official product / about pages and third-party listings | **Working (basic)** | Rich item attributes and batch lots |
| Fine metal weight and purity | Domain requirement; earlier Gemini design | **Working** | Independent metal component ledger |
| Jewellery components (metal and diamond) | Derived from manufacturing needs | **Working (basic)** | Full BOM with colored stones, cost per component |
| Parties, stores, vaults | Official multi-location / role features | **Working (basic)** | Multi-branch tenancy / RLS |
| Jangad approvals / physical custody | Industry workflow; earlier Gemini proposal | **Working (basic)** | Partial returns, challans and approval-to-sale |
| Bar splitting / cut metal | Earlier Gemini proposal | **Working** | Loss/recovery, assay link, instrument evidence |
| Manufacturing job bags | Official bag/status and crafter features | **Working (basic)** | Departments, issue/return lines, tolerance and routing |
| Tarij / stock reconciliation | Third-party listing and domain need | **Working (basic)** | Weight discrepancies, approvals, cycle count snapshots |
| Append-only audit movement records | Official 'logs and audit' and requirement | **Working** | Dedicated event outbox and reconciliation proofs |
| Role / floor / department access | Official about page | **Foundation** (owner password only) | Roles, least privilege and row policies |
| Customer orders / quotation | Official about / brochure | Planned | Draft, version, approve, reserve stock |
| Sales / POS / tax (out of scope) invoices | Official product family | Planned | Tax tested against current tax (out of scope)/statutory invoice (out of scope) rules |
| Purchase / supplier invoice | Official product family | Planned | Goods receipt to lot costing / GL |
| Metal/cash dual accounting | Industry/Gemini idea (not validated SJE internals) | Planned | Balanced multi-currency journal |
| Diamonds grading and certificates | Official product name, product homepage | Foundation (component metadata only) | Parcel/stone ID, shape, color, clarity, lab, cert |
| Manufacturing WIP and departments | Official Premium / Superior | Planned | Ordered process steps / department balances |
| Labour and karigar settlement | Official Crafter | Foundation (custody only) | Wage calculations and material reconciliation |
| Waste/loss/recovery | Official Premium | Planned | Scrap and recoverable stock ledger |
| Barcode/RFID & tag printing | Official add-ons | Planned | Label templates, hardware adapters |
| STL viewer, image gallery, design bank | Official about page | Planned | Files, access control and revisioning |
| Full accounts, valuation & MIS | Official about page | Planned | Journals, reports, stock costing |
| IMEX multi-currency | Official Ultimate | Planned | International documentation and currency policy |
| Notifications, e-commerce and app API | Official add-ons | Planned | Permissioned adapters and webhooks |
| Multiple branches with single accounting | Official brochure | Planned | Tenant/branch/location/fiscal period isolation |
| Custom report builder, commission | Official about page | Planned | Read-only DSL and report ACL |

## Domain blueprint for production

### Ownership, custody and logistics are different concepts

- `organization` / `branch` / `location` identify legal owner and physical address.
- `party` identifies counterparty or worker.
- `stock_identity` identifies serial bars, parcels, batches and finished jewellery tags.
- `stock_ownership` identifies legal entitlement; `stock_custody` identifies present holder.
- `stock_event` is immutable movement; `stock_balance_projection` is a materialized view derived from events.
- `stock_component` records constituent metal purity and mass; diamond carats and grading; other gem type, carats and tests.
- `job_bag` has multiple material movement lines, expected vs actual recovery, and per-department routing.
- `accounting_journal` holds separate double-entry balanced financial and metal quantity postings, with immutable voucher IDs.

### Critical invariants

1. Every journal is balanced **per commodity and unit** (gold fine grams, silver fine grams, INR, etc.) — never add grams and rupees together.
2. Ownership cannot change as a side effect of a simple physical location transfer.
3. Every movement is atomic, assigned an idempotency key, with before/after totals validated in a single database transaction.
4. Positive weight and carat movements are supported only by receiving documents, split outputs, recovery, manufacturing yield or approved adjustments.
5. Jewellery valuation requires component-level monetary cost; finished gross grams must not be multiplied by a gold purity if diamonds/stones are included.
6. Serialized diamonds/bars need unique serial or certificate constraints scoped to issuer/series; prevent double allocation.
7. Stock count expected rows must be frozen when a physical count begins; count differences create review cases, not silent stock updates.
8. Only authorized users with segregated duties may approve high-risk purchases, transfers, tax invoices or adjustments.
9. Posted transactions are immutable; use reversals and replacement vouchers for corrections.
10. Report values must reconcile to underlying immutable journals and known cut-off timestamps.

### Architecture target

- **Now:** one Python FastAPI app + SQLite (WAL eventually), local-only. Its small, inspectable codebase permits rapid feedback at no license/cloud cost.
- **Production:** PostgreSQL, tenant/branch-aware modules, ACID postings, migrations, TLS/HTTPS, server-side RBAC, audit outbox, replicated backups, structured logging and monitored background tasks.
- **UI:** keyboard-first, dense data tables, bulk entry, a visible voucher chain, accessible scanning and printable documents.
- **Integration boundary:** scales/USB, certificate providers, statutory invoice (out of scope), online marketplace, SMS and WhatsApp are separate opt-in adapters; none is silently assumed free.

## Delivery sequence and acceptance gates

### Gate 1 — Trustworthy inventory nucleus (prototype in this ZIP)

- Add parties, locations and stock, including serial and jewellery components.
- Move own and third-party items safely; issue/receive Karigar jobs; split raw bars.
- Reconcile vault tags; assert append-only audit history; validate decimal consistency.
- Tests: transfer ownership cannot be forged, weight cannot disappear on split, mixed jewellery isn't incorrectly valued, stock count is stable under later stock entry.

### Gate 2 — Production-quality inventory

- PostgreSQL migrations, dedicated company/branch roles, approval workflows, component-level transfer journal, serialized diamonds, certified scale readings, count discrepancies, backup restore drills, and role permissions.
- Test concurrency, duplicate orders, retries, account lockout, cross-tenant data isolation and backup recovery.

### Gate 3 — Manufacturing plus procurement/sales

- Production BOM, job routings, material requisition, internal/external job costing, issue/return differences, purchase receiving, serial labels, quotation, sale, return, Jangad-to-sale and invoice posting.
- Test real sample vouchers with shop stakeholders, no hard-coded tax assumptions.

### Gate 4 — Accounts and taxation

- Double-entry ledger, metal balances, integrated stock cost, banking vouchers, margin/approval, current tax (out of scope), HSN and statutory invoice (out of scope) logic, management trial balance.
- Finance / CA sign-off on compliance decisions and reconciliations.

### Gate 5 — Extended SJE-equivalent coverage

- Multi-location and offline sync, diamond parcel/cert workflows, repair/EMI, IMEX, STLs/design bank, CRM, RFID, courier, online catalogue and custom reports.
- Measure coverage using acceptance scenarios against the public feature inventory and lawful user-provided workflows.

## Definition of 'exact'

A 1:1 reproduction of undocumented proprietary internals, commercial code, or exact UX cannot be warranted from public documentation alone. The fair engineering target is **functional parity for verified business scenarios**, with a distinct original implementation and design. Achieving parity means obtaining real operational requirements and authorized sample vouchers, not copying software binaries or bypassing licensing/access protections.

## Publicly named SJE Plus configurations — acceptance scenario map

| Public configuration | Published focus | Independent functional-parity acceptance scenario |
|---|---|---|
| Mart | In-store orders, purchases, sales, stock, accounts, barcode labels, SMS | Enter a finished jewellery tag, quote it, reserve it, sell it, return it, print the voucher and reconcile physical/cash stock |
| Trade | Day-to-day article production, stock inward/outward and manufacturers | Receive a supplier lot, send on approval, receive part and book remaining quantities without lost serials |
| Crafter | Individual external craftsmen and finished/semi-finished articles | Issue specific metal and stones to artisan, receive work with wastage and labour, reconcile all components |
| Premium | Multi-department production, loss and recoveries | Route a job bag through casting, filing, setting, polishing and QC, with per-step balances and tolerance approvals |
| Superior | In-house and outsourced manufacture | Compare external and internal processes against one order and trace actual cost, pieces and materials at every step |
| Ultimate | Import/export and multiple currencies | Produce an international sales documentation chain with FX rates, branch inventory and account balancing |

The scenarios are independent engineering acceptance goals, **not assertions about private SJE Plus screen layouts or undocumented internal state machines**.
