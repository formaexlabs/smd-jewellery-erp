# SMD v2 — serious jewellery ERP feature parity and differentiation

**Updated:** 18 November 2026. **Current status:** specification and pure-domain test experiments; **NOT a customer-ready ERP**.

## Evidence-based competitive positioning

We will not promise to be “better than every ERP” without side-by-side operator acceptance. The product can aim to become a credible alternative for **gold, diamond and jewellery wholesalers/manufacturers** by being more usable, more traceable and more accurate in its chosen segment.

Comparative public feature descriptions:
- [GatiSofttech SJE Plus](https://sjeplus.in/) — manufacture, orders, sales, stock and accounts for diamond jewellery.
- [Kreon Jewellery ERP](https://kreonsolutions.com/products/kreon-jewellery-erp/) — memo/Jangad, karigar issues, refining, gold accounts, unfixed rate, HUID, stone/certificate records.
- [Karigar ERP](https://karigarerp.in/) — factory loss/recovery, production lots, worker/quality accountability, dual money/metal accounts.
- [Kentech Jewellery ERP](https://www.kentech.co.in/jewellery-erp.php) — gold unfixed purchases, karigar job work, daily rates and diamond/stone inventory.
- [AVDIAM](https://avdiam.in/diamond-erp/) — single diamonds, parcels, sieve/4Cs/certificates, memo and split/merge.
- [eheera](https://eheera.in/) — diamond trading/manufacturing; advertises licensed market/lab connectors, rough yields and global trading tools.

These are **vendor claims** not independently tested completeness, software design or user satisfaction. Do not copy proprietary interfaces, purchase data or trademark elements.

## Zaveri Bazaar / Mumbai trade-desk benchmark — 19 November 2026

**Research confidence:** these are publicly documented product capabilities, primarily on vendors' own sites; **not** independently tested deployments. No reliable market-share dataset was found establishing that any one ERP holds a monopoly in Zaveri Bazaar. The comparison must not be advertised as independently validated adoption or superiority.

| Relevant vendor/product | Publicly documented capabilities | What SMD should learn (not copy) | Current SMD v2 readiness |
| --- | --- | --- | --- |
| [Prime Software Solution / PBS](https://live.prime.co.in/products/jewellery-accounting) | Rojmel day book, metal account/PBS, bhav-cut, karigar pending, Nangmel tagged stock, valuation and trade prints | Treat the **money ledger**, **metal ledger** and physical tagged stock as distinct auditable views. Preserve fast voucher keyboard flow | Ledger read models and accounting preview are **not integrated** |
| [DataCare Next](https://www.datacaresoftech.com/) | Image-linked tags, barcode/RFID, gold/silver/cash records, karigar tracking, orders and stock reports | Photograph before tag, quick in/out tag searches, trade reports with explicit dates and gram ranges | Photo-first UI implemented in **fictional pilot**; actual safe media and hardware pending |
| [Jwelly (MMI)](https://jwelly.com/features) | Tag and stock records, manufacturing/karigar issue and return, multi-location, reporting | Structured item-entry forms and focused operation steps instead of one giant all-purpose form | Individual tag and optional catalogue schema pilot; no secure user entry |
| [SJE Plus](https://sjeplus.in/about/) | Order-to-production bag status, role controls, audit logs, multi-image entry, client rates, custom reports, valuation, STL viewer | Bag-level status and source-trace must be explainable in the main workbench; multi-image provenance | Bag/material domain contracts are experimental; no live manufacturing UI |
| [Synergics Jewellery ERP](https://www.synergicssolutions.com/jewellery-erp-features) | Product master, order, procurement, BOM, manufacturing, karigar, multi-location inventory, retail/wholesale, accounting and MIS | Shared identity and source links across independent modules; neither single-purpose billing nor a massive integrated monolith | Isolated inventory/Jangad pilot, independent accounting read-only consequences |

**Product design decision:** retain only **Inventory Management** and **Accounting** as primary workspaces. Surface Jangad, Diamond, Manufacturing, Count, Vouchers, Metal/Money Ledgers, Rate Fixing, Settlements and Reports as contextual operations **only when their actual module is implemented**. A preview must explicitly label unimplemented operations instead of inventing actions.

### Delivery order for actual Zaveri Bazaar operator fit

1. **P0 Stock + evidence:** durable article/design identities, per-tag photographs and capture safety, gross/net/fine gram and carat fields, HUID/certificate **reference (not verified status)**, operator-style quick filters and 2,000-tag browse/scan/physical count.
2. **P0 Jangad & party custody:** draft → review → issue/partial receive, no phantom sale, printable memo, source and due-date evidence, party balance and aging from actual recorded dates. Recover from power interruption without duplicate transactions.
3. **P0 gold/diamond manufacturing:** separate material/stone component conservation, karigar issue/receipt, bag status, job stages, recovery and cost exceptions with approvals. Never force mixed gold and diamond into one average-rate calculation.
4. **P0 accounting:** Rojmel-like voucher speed, but with independent INR/metal/stone ledgers, unfixed/fixed rate sources, source-to-ledger audit, approvals, reversal, daily cutoff and independent reconciliation.
5. **P1 trade convenience:** barcode/tag printing, operator keyboard shortcuts, specific reports, controlled catalog/quotation/dispatch with evidence. Hardware and invoice scope require independent field testing.
6. **Conditional segment features:** POS/old gold, branches, exports, e-commerce, schemes or statutory integrations only if the particular SMD operating model calls for them, never as nonfunctional tabs.

### UI decisions from benchmark

- Keep the **stock register and photo inspector** visible; offer a compact summary strip with only values actually in the fictional snapshot, not fabricated revenue charts.
- Use a modern SMD identity: deep navy `#122D3A`, emerald `#16685D` for interaction, muted brass `#AF854D` for restrained highlights, porcelain `#F4F7F5` canvas and white working sheets.
- Surface precision, source links and consequences. Provide sorting in depth without showing a 300px sort editor ahead of every working row: compact summary + one-click open.
- Reuse productive patterns (tabular stock, vouchers, photos, narrow forms) but **do not reproduce another vendor's layout pixel-for-pixel**, graphic assets or source code.

## Competitive capability gates

A feature is counted as complete ONLY when there is a database/API implementation, source-linked domain evidence, deterministic tests, negative/rollback tests and real Windows operator acceptance. A screen alone is 0% feature delivery.

| Domain | Minimum credible wholesale/manufacturing capabilities | Deep-differentiator | Release evidence |
| --- | --- | --- | --- |
| Identity and inventory | Immutable unique tag, reusable design SKU, image/photos, metal purity, actual gold component/fine weight, diamond weight, HUID, owner, physical holder, location, source cost and movement history | Single record from material intake to finished tagged piece; role-adapted search with source inspector | 2,000+ synthetic tagged pieces, duplicate/import/recovery checks, calibrated physical count validation |
| Diamond trade | Single stones and parcels, natural/LGD/unknown, 4Cs, labs/certs, lots, memo, lab-out/in, sieve, grade mix, multi-currency source cost | Piece/carat/cost-conserving split/merge and allocation into finished article; certificate status stays unverified until issuer check | Independent transformation golden fixtures, no double allocation, no unlicensed data ingestion |
| Jangad/approvals | Returnable voucher, party, holder, purpose, due date, basket issue and partial return, overdue and printed memo | One-click exact 50/45/5 tracking with automatic **review cases**, no unauthorized sale or value change | 50 issue /45 return/5 out, reissue blocked, cost/owner unchanged, repeat request idempotent |
| Manufacturing | Job bag, karigar/department, BOМ, customizable stage sequence, gold/stone issue/receive, scrap/dust/recovery, rework, labour | Exact gram and carat stage conservation, material variances tied to evidence and approvals | Multi-stage input=output+recovery+approved loss, interruption and concurrent issue tests |
| Gold trade/rate fixing | Purchase touch, daily rate master, unfixed/fixed purchase, original rate source/time, sauda, settlement, refinery, old-gold exchanges as segment demands | Separate money and metal effect previews and reversible source-linked fixation | Accountant-approved historical calculations, rate-change and reversal examples |
| Sales/procurement | Draft, order, reserve, dispatch, invoice, return, making/stone pricing, party outstanding | Authorize effect-before-post; order/memo status can never silently become sale | Golden vouchers; exact stock + posting changes; no partial sale/return dupes |
| Accounting | Double-entry INR, fine metal grams and diamond ct by independent units; party ledgers, bank/cash, receivables, payable, fiscal periods, source trace | Every ledger figure clickable back to physical source voucher and operator approval | Separate debit/credit by unit, period lock, trial balance/reverse ledger reconciled |
| Compliance and reports | HUID/assay records, supplier certificate data, internal invoices, alerts, stock valuation, cash/metal aging, period snapshots | Explicit **unverified** label until BIS/lab validation; reports show cutoff and source population | CA/legal review for any GST statutory scope; no false certification |
| Hardware/offline | Barcode/QR, scale protocols, tag printers, camera, import/export, authenticated local storage, backup & restore | Works predictably offline and survives interrupted power or installer upgrade | Actual devices plus isolated profile migration/recovery checksum acceptance |
| Licensing & permissions | Owner 6/12 month/permanent grants, secure customer activation, operator roles, tenant separation, revocation and offline grace | Useful simple onboarding **without unsafe email-only impersonation** | Cross-tenant adversarial tests, revocation clock checks, device handling, no secrets in EXE |
| Contextual AI | Typed natural-language stock search, authorized source explanations, image/certificate extraction **drafts**, manufacturing discrepancy explanations | AI explains deterministic evidence while app works completely without AI | Explicit permission, consent, rate limits, model abstention, no AI-triggered writes or hallucinated lab grades |
| Deployment/support | Signed Windows Setup, versioned schema, safe rollback, log capture, traceable issues, update and crash recovery | Reproducible verified installer lifecycle with support-grade diagnostics | 900px/200%/keyboard, physical user trials, backups and signed distribution |

## UX specification — modern but operational

**Two left workspaces only:** Inventory Management, Accounting. Context-specific task tabs within each. First screen of Inventory contains the REAL STOCK TABLE, not KPI cards, quote-of-the-day or sales marketing. The record inspector shows tag, actual photo/empty state, gross/metal/fine/stone weight separately, legal owner versus holder, source cost and audit trail. Accounting starts with a REAL VOUCHER REGISTER and source/effect inspector.

Top command interface: operator can search a tag, party, certificate or action; shortcuts do not make accidental postings. Selected rows support explicit batch operations with review summaries. Forms adapt by type (finished gold jewellery vs diamond stone vs melee parcel vs metal lot vs WIP bag) rather than 60 indistinct fields.

At 900px use horizontal table scrolling **inside** register, with sticky identity and no global page overflow. Support 200% Windows scaling and mouse/keyboard. Visually: approved restrained navy/brass SMD identity, white/ivory surfaces, visible edge hierarchy, numeric tabular alignment and configurable Compact/Comfortable row density. Never hide posted/stock-affecting effects as an advanced developer setting.

AI is embedded into recognized tasks: photo/certificate draft, duplicate design suggestion, contextual search, Jangad reminder draft, variance explanation, accountant source inspection and troubleshooting; **no chatbot as the third main workspace**.

## Additional market segments, without confusing the wholesale desk

A competitive jewellery ERP may eventually need **retail POS**, old-gold exchange, repairs, made-to-order retail, customer bookings, B2B wholesale distribution, branch/warehouse transfers, consignment, supplier CRM, multi-currency international trading, employee authorization, tax integrations and e-commerce/channel stock synchronization. These are **conditional segment capabilities**, not permission to crowd the initial wholesale interface or advertise them as working.

| Segment profile | Contextual functionality within the SAME two workspaces | Specific gate |
| --- | --- | --- |
| Wholesale / Zaveri Bazaar | Jobbed/tagged stock, B2B quotes, returnable Jangad, angadiya/dispatch evidence, party metal+INR balance, unfixed trade and invoicing | Multi-party, multi-tag partial returns; custody cost conservation; real source-linked debt |
| Diamond trader | Single stones, mêlée/parcel sieve, purchase memo, lab-out/in, split/merge, worldwide currency and permitted market list updates | Carat/pcs/cost conservation, certified source evidence, currency locked at posting |
| Jewellery manufacturer | Design/BOM, karigar issue/receipt, job stage, subcontracting, dust/recovery, rework, QC, hallmarking | Metal/stone stage reconciliation, approval for losses, karigar liability |
| Retail counter | Barcode checkout, gold-rate pricing/making charges, HUID, quotes/orders, advance, sales return, old-gold exchange, repair slip and GST invoice scope | Double-entry sale/return, tax counsel acceptance, rate source/date, unit and provenance controls |
| Multi-branch chain | Branch custody/ownership transfer, physical count, role permissions, synchronized stock and centralized accounts | Offline conflict policy, no double allocation, verified tenant isolation |
| Omnichannel/export | Real stock catalog, inventory reservation, source-controlled merchant feeds, shipping, B2B reorder and FX pricing | Idempotent allocation, customer/party consent, secure integration and no oversell |

**Interaction principle:** show the actual business capabilities for the selected company/role clearly in their respective workspace, with meaningful section headings and search. Do not show all segments as equal-priority empty tabs. Do not hide available advanced functionality behind a misleading "expert" setting either.

## Ordered engineering slices: no feature accumulation on disorganized code

**A. Data trust / source contract first:** deterministic types and event references, typed API, local encrypted persistence design, snapshot/copy migration and hashes. Preserve old backend source behavior until signed off.

**B. Real inventory UI:** move interactive v3 design study into isolated React + TypeScript components, attach read-only current API adapter and implement file/photo/import/sticky selection. Do not copy the standalone HTML's 50 KB monolithic JS into production.

**C. Live Jangad:** implement validated idempotent draft → review → authorized issue → partial receipt → immutable movement, with 50/45 acceptance and audit.

**D. Diamond stock:** certificates with issuer status, parcel split/merge, ownership/cost conservation, memo and lab transit. Pure \`trade_contracts.py\` experiment exists; **database retirement and atomicity are still unimplemented**.

**E. Manufacturing:** stage issue/receipt/stone recoveries, BOM, loss policy and workflow approval; no unapproved variance adjustment.

**F. Accounting and commercial:** source-linked internal purchase/sales documents, exact multiunit posting, unfixed rate/sauda logic reviewed by practising jewellery accountant, cutoff reports, reversals and permission control.

**G. Identity/hardware/field:** website owner whitelist with secure desktop proof, signed Windows install, physical printers/scales/scanners, verified backup and restore, tenant attack testing and real operator trials.

## Demonstration vs production truth

The independently tested downloadable **SMD v3 Workbench** is a browser-only visual/interaction study with fictional local state and no real backend or AI. Do not use for stock, billing or accounting, and do not distribute as the installed SMD application. The design pack may be used for component specifications, but no screenshot establishes production readiness.

The pure \`v2/core/trade_contracts.py\` currently tests parcel transformation, unit and stage conservation. It is a **library experiment**, not a database operation, a ledger posting API, a licence service or a complete trade module. Human sign-off and transactional persistence remain necessary.

## Product-fit acceptance

Observe at least a wholesale stock operator, a manufacturing/karigar clerk, a diamond trader and a practising jewellery accountant with consent and synthetic or licensed example records. Tasks: find tag/photo in seconds; inspect gross/fine/ct; issue 50/receive 45; settle outstanding without sale; split a diamond parcel without duplication; reconcile material and cost; inspect voucher effect and reverse as approved; use actual barcode/printer/scale; restore on new machine. Record completion, errors, confusion, incorrect quantities and evidence links. Require **zero unexplained financial or ownership differences** before release. A better-looking interface is not proof of competitor-level reliability.
