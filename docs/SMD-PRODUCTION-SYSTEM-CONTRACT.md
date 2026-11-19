# SMD Jewellery ERP — Production System Contract

**Adopted direction:** 19 November 2026  
**Source:** Owner's complete “Zaveri Bazar Jewelry ERP Guide” Gemini discussion, checked against existing repository evidence and official Indian compliance references.  
**Status:** Governing product and engineering specification; **NOT** evidence that the listed capabilities are implemented.

## Decision and precedence

Build a real, Windows-first, offline-capable jewellery ERP for the daily operations of Zaveri Bazar wholesalers, manufacturers, bullion traders, diamond merchants and retailers. Functional depth should compete with specialist jewellery ERPs (including SJE+) without copying proprietary code or interfaces. Previous assumptions prioritising prototype screens, isolated demonstrations, or UI completeness over verified operations are superseded.

**No mass deletion or untested replacement of live data, legacy functionality, customer installs, backups or financial records.** Preserve working systems until independently reconciled migration and release gates pass. Keep descriptions of current capabilities accurate.

## Product goals

1. **One authoritative inventory system** for precious metals/bullion, loose diamonds/gemstones, certified individual stones, jewellery tags and finished sets.
2. **One transactional business system** linking inventory, custody, job work, Jangad, purchases, sales, returns, tax and finance without double-counting.
3. **Complete operator workflows**, not a register full of placeholders: search, sort, import, review, post, reverse, reconcile, print and trace.
4. **Production accounting**, with independent INR and metal obligations, full chart of accounts, reversible posted journal entries, reconciliation and statutory reports.
5. **Reliable offline desktop operations** with verified backups, printer/scale/scanner workflows and secure subscription/tenant/operator access.
6. **AI only for demonstrable assistance**: OCR field drafts, normalization suggestions, visual design lookup and anomaly explanation. No AI-controlled posting or fabricated evidence.

## Domain boundaries: do not force everything into one SKU

| Domain | Minimum permanent identities, data and operations |
| --- | --- |
| Metal and bullion | Metal, alloy, fineness/purity basis, physical gross/net/fine quantity, assayed source, refinery, batch/serial, receipt, transfer, split, melt and recovery |
| Loose diamonds and gems | Packet/lot, stone type (including natural vs lab-grown), pcs, carats, shape, size/sieve, color, clarity, cut, lab-origin evidence, split/merge, grading changes with provenance |
| Individually tracked stones | Unique stone identity, optional certificate issuer/number, images, independently labelled verification status, movements and allocation |
| Serialized jewellery | Immutable unique physical tag, optional parent design/SKU, multi-part components, gross/net/stone mass, metal purity, component BOM, images, karigar, tray/location, cost, commercial pricing rules, HUID where applicable |
| Custody and location | Legal owner, physical holder, branch, tray, source document, state, reservation, issue/return history and verified cutoff |
| Manufacturing | Job bag, process stage, assigned karigar, exact issued and received metals/stones, reject/scrap/dust recovery, service charges and reviewable variance |
| Commercial | Parties, quotation/order, purchase, sale, tax invoice, credit note, advance, old-gold exchange, bhav/rate fixing, collections/payments and settlements |
| Accounting | Chart of accounts, period, INR double-entry journals, independently modelled metal receivables/payables, inventory valuation, reconciliations, financial statements, period lock and controlled reversals |

## Critical financial and physical invariants

- Use **exact decimal/integer arithmetic** for amounts, grams, purity, carats, pricing, tax and reporting. Explicit precision, source unit, conversion, allowed rounding and tolerance are part of each field's contract. JavaScript float arithmetic must not determine posted money or weights.
- Record measured gross weight and separately identified deductions to arrive at net metal weight. **Physical fine-metal content = measured net metal weight × fineness fraction.** Agreed ghat/wastage is a distinct contractual or material-variance term, *never* silently added to the physical purity calculation.
- Preserve integer pieces, weight, measured losses and separately justified recovery on parcel splits/merges, jewellery set splits and manufacturing jobs. No silent changes to total attributable carats or physical metal.
- Custody, **ownership**, reservation, inventory valuation and receivables are separate: returnable Jangad moves custody/availability but is **not** automatically a sale, tax invoice, accounts receivable, or revenue.
- Every posted INR journal must balance by accounting period, business entity and currency. Metal obligations and physical unit movements must reconcile in their own journals. Do **not** fabricate zero or balancing money entries for pure custody events.
- Transactions must commit atomically: business voucher, stock allocation, ledger movements, tax details and audit event all succeed together, or none commit. Idempotency and stale-state rejection are mandatory.
- Posted source vouchers and event history are append-only; use approved reversing/correcting entries with reason, actor, date, original voucher link and authorization. Draft editing is separate.
- HUID/certificate numbers are **recorded identifiers, not automatic proof of government or lab validation**. Preserve original source and verification status.
- No cross-tenant access, untrusted unauthenticated local API, or offline licence bypass. Email entry alone is not authentication.

## End-to-end workflow acceptance contracts

### Stock intake, catalogue, photos and multi-dimensional retrieval
Create designs independently of physical stock; intake real articles, bullion or packets from evidence-based sources; tag and print labels. Search by tag, image, purity, category, carat, 4Cs, net/gross/fine grams, HUID status, holder, tray, supplier, karigar and stock age. Sorting must work independently and in combinations. Make thousands of records usable without hiding rows or silently truncating data. Photos and identifiers must be recoverable after Windows upgrades.

### Jangad and wholesale
Create reviewable returnable vouchers by serialized tag and, where appropriate, packet/lot allocations. Block over-issue and simultaneous allocation. Support partial receipts, age outstanding items, party statements and conversion of selected items to correctly posted commercial sale documents. Golden example: issue **50**, return **45**, leave **5** outstanding; no phantom sales, ownership changes or value changes. Trace each piece throughout.

### Karigar and manufacturing
Issue metal and allocated stones against a source-linked job bag; move through casting/filing/setting/polish/hallmarking as relevant. Reconcile finished goods, metal returned, scrap/dust and wastage separately. Reject unexplained variance or require explicit review and approved adjustment. Finished tag BOM must consume or transfer the exact material allocation once; services/payables post only with authorized voucher.

### Bullion, assay, melting and rate fixing
Track physical and fine quantities independently, assay results and batch identity. Support rate-cut against **unfixed** obligations with partial fixings, source rate, time, parties and contract basis. Rate feed values are proposals; a human-controlled posted fixation must be deterministic. Melting/refining converts traceable inputs into traceable outputs with loss/recovery accounting and old tags retired.

### Diamond/gemstone parcels
Support packet split, merge, regrade/reassortment, lab custody, partial karigar issue and return, certified stone identity and component BOM consumption. Preserve carat/piece measures and cost allocation under a documented valuation method; never treat a photo or manually supplied certificate number as authoritative gem grading.

### Sales, purchase, POS and accounting
Support barcode/scale-assisted checkout, returns, old-gold exchange, receipt/payment, tax invoice, controlled discount, multi-branch location and day-close. Every approved sale must connect source tag/lot, price basis, tax classification, inventory valuation and balanced INR posting. Build trial balance, cash/bank books, P&L, balance sheet, outstanding debtors/creditors, metal balances, stock valuation, aging and auditable period close.

### Excel and legacy migration
Provide source-file fingerprint, preview, reusable column mapping, mandatory/optional field analysis, row-level error report with editable correction, safe dry-run and explicit commit. Parse decimals/units precisely; detect duplicate tags and inconsistent material arithmetic; distinguish unknown data from incorrect data. Import stock, stones, party INR/metal opening balances and outstanding karigar/Jangad balances as a **reconcilable, rollback-safe opening batch**. Failed imports must not partially post.

### Physical count and hardware
Support barcode/RFID reconciliation as a *proposed difference* to expected stock, never an automatic silent write-off. Weighing scales need device-specific integration and capture provenance. Validate actual printers, serial/USB/scanner devices and realistic offline power/network interruptions on Windows equipment.

## Compliance is a versioned product capability, not hard-coded guesses

- Maintain effective-date, HSN/SAC, transaction-class, place-of-supply and registration-based rules reviewed by qualified Indian GST/accounting practitioners. Corrected example: CBIC's gems-and-jewellery FAQ says a **sale of jewellery** generally attracts GST on the **total transaction value, whether making charges are separately shown or not**; a separately supplied job-work service is a different case. Do not implement the Gemini conversation's universal “gold 3%, making 5%” split as a rule.
- E-invoice applicability, tax reporting, HSN digits, PAN/KYC and cash receipt restrictions require dated, context-sensitive logic. Section 269ST cannot be implemented solely as a per-invoice ₹2 lakh check: it also addresses receipt aggregates and single-event/occasion cases and contains exceptions.
- Follow current BIS hallmarking obligations, applicable HUID exemptions, first-point-of-sale obligations, transfer/status requirements, invoice information and government changes. Incomplete jewellery/WIP and bullion must not be wrongly blocked by a universal HUID-required flag.
- Release legislation-dependent features only after reviewed legal test matrices and current primary-source verification. Accounting and tax professionals sign off on fixtures.
- Primary references: https://cbic-gst.gov.in/hindi/sectoral-faq.html , https://www.bis.gov.in/hallmarking-jewellers/?lang=en , https://www.bis.gov.in/wp-content/uploads/2026/07/Guidelines-for-Jewellers.pdf , https://einvoice6.gst.gov.in/content/einvoice-mandate/ , https://www.incometaxindia.gov.in/w/what-is-the-provision-of-section-269st-

## Security, identity, offline and recovery

- Versioned typed API and domain commands; authorization at the service boundary, not menu visibility. Tenant, operator, branch, action and field authorization tested, including local desktop API and backups.
- Signed licence/entitlement and explicit operator authentication; revocation and expiry policy for offline use; no magic trust from typing a whitelisted email. Customer secrets and database administrator credentials must not ship in EXE files.
- Encrypt sensitive saved customer information, bound media and transport as appropriate; protect stored keys; audit privileged actions, overrides and export operations.
- Device queues must have deterministic request IDs, conflict handling and understandable failed-sync recovery, not naive last-write-wins synchronization.
- Atomic schema migrations, verified encrypted backups, restore-on-a-different-device exercises, interrupted-upgrade recovery, signed installers, rollback and reproducible release provenance.

## Operator interface — modern SMD, not a copied competitor screen

Prioritize search, stock grid, source-linked inspector, purposeful action bar, keyboard workflow, readable weight units, visible sorting and reliable printing. Keep frequent tasks shallow and advanced tasks reachable. Present meaningful groupings (Inventory, Trade/Jangad, Manufacturing, Accounts, Reports, Administration) with contextual actions; do not preserve old navigation constraints if operators prove them confusing. Design for dense desktop tables at practical Windows zoom and smaller screens.

Visual direction: restrained midnight ink / deep emerald / warm neutral surfaces / brushed-brass accents consistent with SMD. Favor high contrast, accessibility, speed and trust over ornamental dashboards. Never display fictional sales figures as real metrics, and distinguish unverified, unposted, draft and finalized states.

## AI boundary

Supplier invoice / karigar slip OCR, spreadsheet mapping, visual find-similar and anomaly explanations may produce **source-linked reviewable drafts**, with confidence/unknown values. Each requires explicit operator review, tenant isolation, PII minimization and latency/cost constraints. AI never independently changes pure weight, price, HUID status, stock ownership or posts the general ledger. Core workflows function with AI unavailable.

## Current verified starting position (19 Nov 2026)

- Main branch inspected at `f259c151c7cd17b8a5619b3a8ab2f8306f4d07af`.
- Current isolated V2 UI branch `feat/v2-smd-market-ux-refresh` (draft PR #27, stacked on #26) is explicitly labelled **fictional pilot, read-only, no secure operator access and no connected general ledger**.
- V2 pure domain models and Jangad SQLite experiment exist. They are *not* proof of integrated multi-user auth, production APIs, diamond manufacturing, GST, live accounting, physical hardware readiness or release-quality backup.
- Legacy app is present and must be audited and preserved until safe cutover. Do not promote visual PRs as customer releases or prematurely remove tests, backup tools or migrations.

## Delivery order (vertical workflows, no throwaway prototypes)

1. **Baseline + reference evidence:** inventory old code/data boundaries, immutable backups, financial golden examples, clear security threat model and performance test fixtures. Record a feature gap matrix: required, implemented, independently verified, blocked.
2. **Production stock foundation:** canonical inventory identities, exact measurement, tag/packet allocation, photographs and custody events, with real authorized persistence and full audit.
3. **Trade/Jangad slice:** complete issue → partial return → sale conversion → journal effects and reversals, including concurrent operators and interrupted requests.
4. **Diamond and karigar:** real split/merge and manufacturing stage tracking with mass/carat reconciliation.
5. **Full accounting and commercial:** chart of accounts, purchasing/sales/return, metal payable/receivable, bhav, valuations and reports; statutory logic verified by expert.
6. **Migration + desktop integration:** Excel/opening balances, peripheral drivers, offline sync and installer/restore, end-user acceptance.
7. **Practical AI augmentation:** only after deterministic workflows meet accuracy and security gates.

No phase is called shipped based only on a prototype or database schema.

## Production release gates (all mandatory for any claim of readiness)

- [ ] Reproducible tests pass for precise weight/carat conservation, INR journal balance, no duplicate allocation, source-linked reversal and cutoff reporting.
- [ ] Real transactional Jangad 50/45/5 example and conflict/partial-failure/retry examples pass in the integrated application.
- [ ] Measured stock register performance on at least 2,000 tags and realistic multi-dimensional filtering; no fabricated inventory.
- [ ] Documented GST/BIS/cash/KYC fixture matrix approved by qualified experts; correct dated rules in invoice/report outputs.
- [ ] Strict end-to-end tenant isolation, operator authorization, licence expiry/revocation and offline behavior tested.
- [ ] Actual Windows scale/printer/scanner paths verified on supported hardware; no promises of universal plug-and-play.
- [ ] Legacy-to-new migration rehearsal produces reconciled tag, grams, carat, party, money, metal and custody totals, with original preserved.
- [ ] Backup and isolated restore succeed with verified file/photo hashes; upgrade/rollback and sudden power interruption recovery tested.
- [ ] Installer signed and independently evaluated on clean Windows systems; accounting/operator acceptance signed off.
- [ ] No dummy workflows, unmarked synthetic data, invented figures or unimplemented UI controls in customer release.

**Change-control rule:** Specs and prototypes can inform work, but only verified integrated behavior advances the production release status.
