# SMD Jewellery ERP — Gold, Diamond and Manufacturing Product Research

**Research date:** 18 November 2026  
**Scope:** Independent gold and diamond jewellery ERP research for Mumbai/Zaveri Bazaar-oriented wholesale, jewellery manufacturing and account operations.  
**Evidence status:** Public vendor feature research + authoritative BIS/GIA/CBIC material + inspection of SMD repository contracts and active PR #21. **No actual interviews, permitted login to SJE Plus, competitive product source, or physical peripheral trials have been performed.**  
**Decision:** SMD will have TWO primary workspaces—**Inventory Management** and **Accounting**—with business workflows visible inside each, not 20 primary tabs and not another oversized dashboard.  
**This document supersedes this file's earlier lightweight UX notes and should be the single operator-experience research source, not another parallel roadmap.** Keep legacy engineering history in existing docs/research-and-roadmap.md and production gates in docs/production-hardening-gates.md.

## 1. What the comparative research actually establishes

Only vendor-published features can be established without using the software. Competitor marketing is not evidence of adoption, exact UI mechanics, performance, correctness or regulatory compliance. Interpret as benchmark requirements to verify with operators, not as proprietary software to copy.

| Compared product / source | Publicly described focus | SMD original implementation requirement |
| --- | --- | --- |
| GatiSofttech SJE Plus official [about](https://sjeplus.in/about/) and [add-ons](https://sjeplus.in/add-ons/) | Order, manufacturing, sales, stock and accounts; mobile photo capture, branches with central accounts, CAD/CAM, barcode/RFID, courier, integrations | Source-linked stock lifecycle, mobile-assisted photography as an optional later adapter, chain from design/order to manufacturing to sale and financial posting |
| [Kreon Jewellery ERP](https://kreonsolutions.com/products/kreon-jewellery-erp/) | Karigar metal/stone issue and receipt, refinery, HUID, old-gold exchange, memo/Jangad, metal accounts, rate fixing, stone certificates and design catalogue | Separate legal ownership from holder; metal plus money accounts; immutable vouchers for approvals, rates, materials and returns |
| [Karigar ERP](https://karigarerp.in/faq) and [SHYLO](https://shylotech.com/industries/gold-jewellery/) | QR lot trace, stage-wise input/output weights, loss tolerances, casting/setting/polishing/QC and responsible artisan | Bag/lot workflow with accountable stage signoff and measured material conservation |
| [E-Ratna](https://eratna.com/platform/stock/), [DiaTrac](https://www.diatrac.in/) and [DiamTrade](https://www.diamtrade.com/diamtrade/diamtrade-desktop) | Diamond parcels and single stones, lab certificates, memo, search by 4Cs, parcels split/merge, licensed marketplaces and multi-currency | Dedicated diamond desk and parcel ledgers; don't treat a stone as merely a jewellery subtype |
| [JewelACC](https://jewelacc.com/products/) and [WinGold historical brochure](https://3.imimg.com/data3/IO/EC/MY-8212762/jewelry-software-for-retail.pdf) | Wholesale purchase/sales, consignment, unfixed purchases, production and accounts | Fast wholesale vouchers and client/supplier balances are as important as photographs |
| [GIA diamond grading](https://4cs.gia.edu/en-us/how-gia-grades-diamonds/) and [Report Check](https://www.gia.edu/gia-website/report-check-landing) | Natural diamond 4Cs, clarity/proportions, grading reports, treatment and independent certification evidence | Record *reported* attributes, report issuer/number, treatments and verification status, without falsely declaring a stone GIA-verified |
| [BIS hallmark FAQ](https://www.bis.gov.in/hallmarking-overview/hallmarking-faqs/hallmarking-faq/?lang=en) and [BIS jewellers guidance](https://www.bis.gov.in/hallmarking-jewellers/?lang=en) | Per-article HUID, hallmark/purity data and consumer HUID verification | HUID field, source and verified/unverified indicator; no artificial certification from purity text |
| [CBIC GST sector FAQs](https://cbic-gst.gov.in/hindi/sectoral-faq.html) and [tax invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html) | Tax treatment and prescribed invoice contents are context-specific legal requirements | Statutory invoice engine must be a separately reviewed project, never a hardcoded tax toggle marketed as compliant |
| [Carbon data tables](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines), [Windows UI guidance](https://learn.microsoft.com/en-us/windows/apps/design/guidelines-overview), [NN/g complex apps](https://www.nngroup.com/articles/complex-application-design/) | Dense operable tables, keyboard navigation, batch actions, predictable information architecture and minimizing interruption | Use register/table as the desk home; global search, contextual toolbar, persistent focus, compact/comfortable density and inline feedback |

For Zaveri Bazaar specifically, public sources like [Sitio Labs](https://sitiolabs.in/blog/why-zaveri-bazaar-needs-software-built-for-zaveri-bazaar) and a [wholesale jewellery accountant job description](https://in.indeed.com/m/viewjob?jk=846e9cfe74467455) discuss trade-specific metal balances, artisan issues and record keeping. These are **indirect signals** rather than observations of individual bazaar operators. Test hypotheses locally before making product-fit claims.

## 2. Users, jobs and the product's identity

- **Stock operator / counter:** immediately find a tagged article; compare its image and measured weights; print a tag; record actual location, current holder and physical count.
- **Wholesale Jangad operator:** scan 1–250 individual tags, select business party and returnable purpose, issue at ₹0 charge without modifying owned stock value, receive partial returns, and see overdue balances.
- **Diamond trader / sorter:** identify single stones and parcels by 4Cs, carat, measurements, treatment and grading laboratory; follow memo, lab and setting movement; split/merge lots without duplication.
- **Manufacturing supervisor / karigar:** assign material and stage; weigh metal and stones on issue/receipt; capture recovery, scrap, loss, work acceptance and source-linked labour.
- **Accounts operator / owner:** trace every payable/receivable, INR/metal ledger and original voucher; avoid duplicate postings and show pending settlements, rate-fixing decisions and reconciled reports.

**Highest-frequency question:** “Where is this piece now, who owns it, what exactly weighs how much, what has happened to it, and what does the party owe?” Design all workflows around answering that question with evidence, not approximate summary KPIs.

## 3. One inventory system, distinct object types

Do not force bullion, loose stones, parcels, designs and individually tagged finished ornaments into one inaccurate schema.

| Record type | Identity | Essential fields | Stock invariant |
| --- | --- | --- | --- |
| Finished gold or diamond jewellery piece | Immutable unique tag; optional shared design/SKU | Photos, item type, metal alloys, actual metal weight, gross weight, stones and findings, size, HUID, responsible owner/holder, location, cost layers | One uniquely tagged physical article, composition and valuation separated |
| Unfinished/WIP jewellery article | Tag + job bag / lot / batch | Parent order, routing, input/output metal and stone components, current department and karigar, due date, recovery and tolerance | Every stage debits issue and acknowledges receipt with a material balance |
| Gold/silver/platinum bar or metal parcel | Serial/lot plus material basis | Source, purity/tunch/fineness, received metal weight, assay, fine-weight equivalents, price/rate status | Split, merge and refining require traceable balancing outputs and loss/recovery |
| Loose certified diamond | Stone ID plus optional issuer-scoped report identity | Natural/lab-grown/unknown, cut, color, clarity, carat, shape, measurements, fluorescence, treatment, certificate issuer/number/status, actual cost | Only one live physical allocation; setting into jewellery removes it from available loose stock |
| Melee / diamond parcel | Parcel ID, sieve/size range and grade mix | Pieces, total carats, grading mix and source lot, location and ownership | Splits/merges conserve pieces/carats and cost within reviewed tolerances |
| Gemstone / polki / colored stone | Stone or lot ID | Species, natural/treatment disclosure, size, carat/pcs, certificate and provenance where available | Actual observed/recorded status must not imply lab verification |
| Design master | SKU/design identifier; may recur across pieces | Photos, CAD file, mould, target weights/BOM, dimensions, version, notes | Design is not stock: creating a design cannot invent physical pieces or values |
| Custody or financial voucher | Immutable numbered source document | Counterparty, dated lines, rates/units where relevant, authorized operator, attachments, reversals | State changes and journal entries are auditable and idempotent |

Financial and physical values must never be confused: gross article weight can include non-gold stones; fine gold is based on actual gold component mass and purity, not indiscriminately multiplied from mixed jewellery gross weight. Carats and grams must not be added in the same ledger. Costs in INR must not be treated as rates in grams. Preserve at least the repository's existing 4-decimal stored mass precision unless a validated specialist workflow requires more, and never silently round away discrepancies.

The diamond grading data model must distinguish **natural, laboratory-grown and unknown** origins, treatment and unverified reports. GIA describes independent grading and growth identification; ordinary application metadata is not a certification service. Rapaport prices, GIA report data, marketplace feeds or lab APIs must only be integrated under appropriate permission/licensing and verified availability—never scrape paid/private datasets or invent live quotes.

## 4. UX architecture: only two primary workspaces

### Navigation rule
The left navigation stays **Inventory Management | Accounting**. It must not expand back into 21 equal-priority destinations. Within each workspace, use a clearly labeled short horizontal task selector or contextual action menu, no deep tab chains. Each job maintains a visible return path and keyboard focus. The home **is a working register**, not a landing page of promotional cards or decorative empties.

### Inventory Management
Inside the workspace expose **Stock desk, Jangad & Returns, Manufacturing, Diamond desk, Count & Trace** as **five meaningful task contexts**, not dozens of tiny primary tabs. A searchable “All tools” index can house rare activities, but professional controls must never be hidden as an expert-only mode.

**Stock desk, initial 900–1600px view:** top row contains the page title, global tag/party search, new tag, Jangad issue, stock count and scan actions. Show compact recorded-position indicators only when available; do not infer physical stock from account balance. The main region must display a **real stock table** (or optional image gallery toggle), with a one-click side detail inspector; no giant promotional hero cards. Column order: selection/photo → unique tag/design → kind/metal/purity → gross/metal/fine grams and diamond ct → location/holder → custody/availability → actions. Make columns resizable, presets by role, sortable with consistent units, sticky headers and honest row counts. Search must include tags, design codes, HUID, certificate and party references as supported by validated endpoints.

**Stock details:** side inspector shows one large image, thumbnail strip, exact weights, status, ownership vs holder, current location, outstanding voucher, source cost, timeline, missing evidence and attachments. “Photo not yet attached” is a visible action, not a dead thumbnail. Full audit remains openable without exposing a confusing matrix to a beginner.

**Create new article:** (1) identity + photo upload/preview; (2) material/diamond composition with relevant fields conditionally shown; (3) physical location/custody and recorded source cost; (4) review/commit with duplicate tag and invalid mass prevention. Use a single page with clear section headings and a sticky save/review region; do not force a dozen modal steps. Unsaved drafts should be recoverable without duplicating tags. Different record types deserve tailored forms.

**Jangad / return:** tagged issue basket, party, purpose, due date, original location and a separate **₹0 charge** field. Before “Issue”, display all tags, gross/fine/carat totals, due date, person taking custody and explicit **owned value unchanged** note. Return 45 of 50: remaining 5 persist individually against the original voucher, without a fabricated sale or receivable. Conversion to sale, if implemented, is a separate authorized explicit transaction.

**Manufacturing:** a vertically ordered bag timeline with input/output weight, material issued, recovery, loss, karigar/department, QA state and due date. Show unresolved variance in the context where it happened; don't silently finalize an unbalanced job. Supports CAD→wax→casting→filing→setting→polishing→QC→hallmarking→tagging→dispatch as **configurable** stages, not a fixed sequence presumed universal.

**Diamond desk:** use a sortable single-stone table for graded stones; parcel stock uses a different grouped view with piece/carats and sieve/grade ranges. Filters: source, natural/LGD, shape, carat, color, clarity, cut, polish, symmetry, fluorescence, lab, certificate, memo holder and location. Show certification provenance and verification status distinctly. Include split, merge, memo and lab-out workflow only after associated accounting and physical controls are implemented. A gallery is optional; never hide 4Cs or cost in an image card.

**Stock count:** scan or select tray/location, freeze the expected book position and time, record actual observations and review unmatched/missing/extra statuses. Variances become review cases; reconciliation must never directly write off valuable stock on scanning alone.

### Accounting
Inside Accounting expose **Documents, Ledger & Metal Accounts, Settlement, Period Close & Reports** as four task contexts. The first view is a **real register** of purchase/sales/return/settlement/journal vouchers with status and affected party; do not show generic zero-stat cards that mask missing integration.

**Voucher workflow:** explicit draft → review → authorized post → immutable journal / stock movement → print/export. A posting must show money and metal consequences before commitment and retain source references on every line. Source documents can be reversed through a new audited voucher, not deleted. Distinguish an internal document from a legally compliant GST invoice.

**Gold trade accounts:** maintain INR and commodity-specific metal units independently; source prices/rates, tunch, payable gold and cash adjustments, and a “fixed vs unfixed” pricing state. Sauda, Bhav Cut, rate locking, old-gold exchange and refinery accounts deserve dedicated operator sessions and accountant-approved examples before any implementation. Do not invent local dealing conventions or silently compute final liabilities from a rate feed.

**Reports must answer decisions:** current stock by party/location/purity, aging Jangad, overdue karigar bags, metal loss/recovery by route, certificate/quality exceptions, trial balance by unit, payable/receivable aging, costed sales and reversal audit. Reports must reconcile to the ledger with a known cut-off time and basis, not just visually convincing chart totals.

## 5. Comparison with the SMD source code on 18 November 2026

Evidence: source routes in contracts/api_routes.json, existing models.py and catalog_taxonomy.py, current docs and regression tests; active, **unmerged** PR #21 implements a more task-first UI but does not certify operator acceptance. Terms: **Existing code/test** means there is a handler and/or existing tests, not that it has passed live-business acceptance. **Partial/foundation** means essential transaction semantics are missing. **Not evidenced** means no code-level complete contract was established.

| Feature | Current evidence / status | Next acceptance or missing depth |
| --- | --- | --- |
| Unique piece tagging, detailed metal/purity fields and stock search | Existing handler & tests | Scale 2,000+ tags, photo-backed counts and user-friendly editing without changing original identities |
| Photos, bulk TAG.jpg match and item photo download | Existing handler & tests | Robust upload previews and individual photo gallery; real Windows tests, backup/restore completeness |
| Jangad issues, partial returns, holder transfers and ₹0 charge | Existing handler & tests | 50-issue/45-return and multi-party voucher handoff, printable documents, overdue and original value checks |
| Stock counts, reconciliation cases, barcode/QR labels | Existing handler & tests | Real scanner/thermal printer/scale; frozen snapshot semantics and case approval |
| Karigar bags / manufacturing stage snapshots | Existing handler & tests | Full material/BOM ledger, independent recovery, approved loss thresholds, stage-worker routing, rework |
| Purchases, batches, orders/dispatch, internal returns | Existing handler & tests | Genuine operator workflows, cost/metal reconciliation, draft/approval/reversal/report depth |
| INR + gold/silver/platinum/diamond-unit ledger accounts | Existing handler & tests | Party-wise fine-metal settlement policies, unfixed rates/Bhav Cut, period closing and accountant proof |
| Jewellery category/purity taxonomy, loose diamond classification/profile | Existing fields / foundation | Per-stone/parcel identity, certificate verification, lab transit, carat conservation, true memo parcel balance |
| Recorded stock valuation/reporting | Existing read handlers; not independently certified | Cost basis and transaction-to-report reconciliation, no automatic market price claims |
| Rich design bank, CAD/CAM, multi-part BOM and revisions | Not evidenced as complete | Design lifecycle and assembly issue/return state machine |
| Multi-company / branch / people permission | Local single-owner credential, licence-admin website separate | Verified tenant/role boundaries, API access control, offline entitlement revocation |
| Customer 6/12/permanent whitelist login | Licence manager and entitlement contract exist **without desktop connection** | Real secure authorization, no email-only impersonation, installation/renewal/revocation/offline tests |
| GST e-invoicing, filings, full statutory compliance | Deliberately out of scope | Only design and add after CA/legal review and end-to-end statutory acceptance |
| GIA/IGI live checks, Rapaport, online stock feed | Not evidenced | Optional licenced third-party integrations with explicit source, data-use controls and graceful offline state |
| Multi-device offline sync and verified physical hardware | Local SQLite plus adapters, unverified peripherals | Conflict-safe sync policy, test devices, certified backup/restore and signed installer |

**Specific current UX defect evidence:** screenshots of the installed pre-PR #21 build showed oversized branded cards, an empty-stat-first screen, compact confusing data entry, difficult-to-find photos and an unchanged local password screen. PR #21 replaces many of those screen components, but still needs actual Windows 900px/200%-zoom screenshots and operator task acceptance before merge. The reported “-7” sort/diamond value is unverified because its exact source field/value was not captured; do **not** change financial or grading logic based on a cropped screenshot.

## 6. Detailed operator acceptance scenarios

| Scenario | Evidence to enter / test | What must be proven |
| --- | --- | --- |
| Find a tagged ring | Fictional tag, one high-quality photo, 22K purity, recorded metal and stone components | Tag search shows photo, identity, exact metal vs gross, location, owner, holder, and source evidence without changing records |
| Bulk stock onboarding | 2,000 unique tags with duplicate SKU, negative/invalid/unreadable rows and variable photo sets | Row validation, idempotent imports, matching photos and no duplicate or orphaned tag records |
| Returnable exhibition | 50 owned pieces, ₹0 charge, party and expected return date | 50 outstanding initially, 45 returned, 5 outstanding; no sale, cost loss or phantom receivable |
| Karigar bag | Metal/stone issue, route stages, returned item, dust/scrap, labour, allowed losses | Exact material conservation, documented variances and no hidden cost change |
| Diamond parcel | Mixed parcel of synthetic stones, split to stones, one memo, one set into a fictional ring | Piece/carat conservation, retained unique origin and cost; no double-counted loose stones |
| Gold rate fixing | Recorded purchase/sauda with owner-supplied approved rate conventions and two different fixation dates | Rate source/time lock, explicit approved money/metal posting, no stale or silently refixed liability |
| Sale / return | Tagged purchase cost, reservation, authorized sale, partial return and re-sale | Original source preserved, balanced journal reversals and no phantom stock |
| Physical stock count | Frozen expected tray/room tags and scanner input with duplicate/missing/extras | Review-only variance, no silent write-off; scan is evidence, not calibrated metal certification |
| Device loss / restore | Disposable full profile incl. SQLite and photos, power failure interruption, new install | Verified archive checksum and restore **into new isolated profile**, readable audit trail, no destructive overwrite |
| Two different jewellers | Separate fictional identities, same shared backend API attack test | No cross-tenant reads/writes/photos; licence expiration and revocation enforced outside local UI |

Use independent golden-reference vouchers from cooperating jewellers; test all computations before authorizing real stock. A graphically attractive card showing “0” is not a substitute for reconciled balances.

## 7. Visual system — original SMD identity, less visual noise

- Retain the licensed SMD navy/gold identity but use navy for structure and gold only for intentional actions or key separators; avoid large cream-gold highlights on every navigation item.
- Make numeric values tabular, consistently aligned, and always label **g, ct, pcs, INR, fine/metal vs gross**. Never use an unexplained negative badge (for example “-7”) without field, unit and context.
- Desktop stock table at 900px needs a controlled horizontal-scroll boundary or a dedicated responsive column preset. Nothing must clip essential stock, navigation or save actions at 200% Windows scaling.
- Use a consistent form grid: 2 columns when comfortable, 1 column in narrow views. Only relevant metadata appears for the selected stock type; all entered details remain reviewable.
- Provide a user-selectable **Comfortable / Compact** stock-table density; do not make every form tiny merely to maximize rows.
- Field state is not communicated only through color. Show readable statuses such as Own stock, With party, Reserved, Sold, Under count, Certificate unverified.
- Search/filters must preserve focus and typed input when network queries finish; stale requests cannot replace the displayed row set or label-printing selection. All pagination controls must keep keyboard focus in a predictable way.
- Empty states describe the business situation and offer one relevant first action. Pending, conflict, unavailable and offline states must be distinct.
- Preserve keyboard scan input, Enter-to-submit where safe, Esc/Back handling and a visible focus ring. Avoid modal traps or browser-native dialogs that obscure weight/value decisions.
- Unify the existing style.css/brand.css/ux.css precedence and remove overlapping selectors through isolated CSS refactoring, not broad unreviewed rewrites. Don't change business semantics in a styling PR.

## 8. Prioritization: production capability, not superficial feature count

| Phase | Primary outcome | Domain and UX tasks | Exit gate |
| --- | --- | --- | --- |
| P0: Stabilize current UX PR | Safe operator-first view on a working desktop | Complete PR #21 regression, CodeRabbit and 900px/200% visual testing; verify stock register, photos, Jangad, view transitions and printable page consistency | No source regressions or unaddressed high-severity stock/keyboard defects; no customer release claim |
| P1: Stock desk and trustworthy tagging | Fast, correct inventory intake and lookup | Typed stock forms per material; photos/bulk matching, size/HUID labels, column presets, measurement validation, tag tools, photo storage recovery | 2,000-reference-tag dataset reconciles with independent source sheets, no lost image/tag |
| P2: Jangad and physical movements | Exact owner/holder tracking | Party basket, multi-tag issue, partial return, overdue, reassign, vouchers, scan, frozen counts, review cases | 50 issue/45 return and exception suite have zero unexplained ownership/value differences |
| P3: Diamond trade | First-class parcel/stone lifecycle | Melee parcels, split/merge, certificate status, lab/memo transit, natural vs LGD, carat cost layers and optional permitted data sync | No double allocated carats/stones; every parcel transformation reconciled |
| P4: Manufacturing plus gold trade | Verifiable bag/metal/account operations | Multi-stage jobs, BOM material issues, recovery/loss controls, karigar settlement, unfixed/fixed rates and accountant-approved Sauda/Bhav Cut examples | Independent gram/carat/cash balance per voucher and reconciled labour/material history |
| P5: Finance and access | Reliable whole-business accounting with safe operator permissions | Role approvals, periods, party balances, costing and explicit review; secure customer licence binding and tenant isolation | Financial reviewer signs off golden sample set; no known cross-tenant/auth/paywall bypass |
| P6: Controlled field release | Actual Windows operating fitness | Signed installer, hardware protocol tests, camera/labels, backup & disaster recovery, support processes and operator observation | All critical issues closed, live physical hardware accepted, signed operator acceptance |

Do NOT add gold schemes, girvi, loans, employee HR, consumer CRM, international tax, e-commerce, mobile apps or AI valuation merely because a competitor markets them. Consider modules only after real wholesale/manufacturing operators need them and their financial safety can be tested.

## 9. Non-negotiable engineering boundaries

1. Business domains Inventory, Jangad, Manufacturing, Accounting and Licensing must remain understandable and regression-verifiable independently. Extract one at a time, preserving all existing route methods/statuses and posting semantics.
2. Never modify recorded metal, diamond or rupee values as incidental UI cleanup; use explicit ledger-backed corrections, not hidden direct updates.
3. Do not turn returnable ₹0 Jangad into ₹0-valued merchandise, a sale, or a cash entry.
4. Never count physical stock from a scanner/label event without explicit reconciliation evidence and operator review.
5. Label invoices as internal unless statutory GST scope has been separately implemented, reviewed and accepted; current software is **not** certified to file tax returns.
6. Customer subscription admin website may register **6 months, 12 months or Permanent**, manually extended after offline payment. Desktop integration and identity proof remain unfinished. Typed email alone must not expose stock or authorize access; no magic link/OTP demand does not remove the need for secure activation.
7. The unsigned Windows EXE/installer is a controlled pilot artifact until signing, installation lifecycle, device and restore gates pass.
8. Avoid another documentation sprawl: this file is the **single gold/diamond operator experience blueprint**. Existing engineering files own detailed schemas, API route contracts and operational release checks.

## 10. First-hand validation plan (still required)

Recruit consenting operators for a short structured test with **fictional data**: counter/stock, diamond trader, Jangad clerk, karigar supervisor and owner/accounts (at least three distinct participants; ideally five roles). Observe without guiding them through the tasks. Record completion and accuracy of tag lookup, photo attachment, 50-tag Jangad/45-return, diamond memo, manufacturing stage return, cash + metal posting, physical count, and restore. Capture keystrokes/navigation steps rather than collecting personal stock or sensitive customer information.

Proposed usability acceptance targets (not measured claims):
- No unexplained money, metal, carat, ownership or tag discrepancies in reference data.
- All core operations findable from the selected primary workspace with no nested maze.
- Test participants can complete critical ordinary tasks without developer intervention; any serious confusion becomes a design defect.
- Tested at native 900px work area, typical 1080p windows and Windows 200% scaling, with keyboard-only operation, printer/scanner/scale hardware and degraded/offline situations.

**What cannot yet be claimed:** that SMD replicates private SJE Plus software, that every bazaar jeweller prefers this exact workflow, that visual redesign is production-grade, or that hosted subscription management authenticates the desktop. These require verified operator evidence, original engineering and independent acceptance.

## 11. Proposed Cloudflare Workers AI assistant (not implemented)

**Product decision:** AI in SMD is an *opt-in co-pilot*, not the database authority, the license server, a grading laboratory, a calibrated scale or an autonomous accountant. Every financial/metal operation remains executable and independently verifiable with AI completely disabled. AI suggestions are drafts with source references and human confirmations. This is a proposed architecture, not an existing Cloudflare deployment.

### Current model research as of 18 November 2026

Cloudflare model availability, paid access, input schema and pricing must be checked during implementation and rechecked before each release. Cloudflare's 5 November 2026 announcement schedules several older model deprecations for **20 November 2026**, so pin *current supported identifiers* and maintain safe version migration.

| Workload | Pilot candidate on Workers AI | Evidence and evaluation requirement |
| --- | --- | --- |
| Photo or scanned certificate field proposals, multilingual text / OCR comparison | \`@cf/google/gemma-4-26b-a4b-it\` | Cloudflare lists vision, reasoning and function calling. Candidate pricing is $0.10/M input and $0.30/M output tokens. Benchmark on legitimate user-authorized scans, natural/LGD and certificate cases; **never claim photo-based gold purity, carat mass or authenticity** |
| Quick help, operator education, natural-language search intents | \`@cf/zai-org/glm-4.7-flash\` | Cloudflare lists multilingual function calling, $0.06/M input and $0.40/M output; evaluate Hindi/Gujarati/Marathi/English jargon and false-positive stock assumptions |
| Complex multi-document discrepancy summaries and linked source explanations | \`@cf/moonshotai/kimi-k2.6\` | Multimodal, tool calling, 262,144-token context; $0.95/M input and $4/M output, **paid access required**. More powerful does not mean accurate for specialized jewellery trades |
| Future semantic search over *approved* sanitized guides and templates only | \`@cf/qwen/qwen3-embedding-0.6b\` with Vectorize or AI Search | Retrieval must never let a customer query another jeweller's data; ordinary exact tag search stays deterministic |

Official docs: [model catalog](https://developers.cloudflare.com/workers-ai/models/), [Gemma](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/), [GLM](https://developers.cloudflare.com/workers-ai/models/glm-4.7-flash/), [Kimi](https://developers.cloudflare.com/workers-ai/models/kimi-k2.6/), [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [scheduled deprecations](https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/) and [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/).

Cloudflare currently describes **10,000 free neurons/day**, usage above it billed according to model/plan, and some advanced models requiring Workers Paid or prepaid AI Gateway credits. Confirm actual account eligibility, requests-per-minute, vision image charge and measured token/neuron usage before setting a budget. **No perfect model exists.** Select final models only after comparative task-specific evaluation; do not permanently hardcode Kimi as a universal choice.

### SMD-specific AI capabilities and hard limits

1. **Ask SMD (read-only):** Explain recorded stock status, ownership vs custody, ledger transaction chains, draft instructions and workflow screens. Answers require exact references, permission checks and one-click navigation to evidence. A request like “Which tags are with Rajesh?” becomes a validated, bounded search, never arbitrary SQL generated by the LLM.
2. **Smart piece and document entry (draft only):** From authorized photos/certificates or purchase memo snippets, propose jewellery type, shape, origin *as reported*, certificate text and description; mark confidence/uncertainty. Users confirm each field. Never infer physical mass, assay, price, HUID authenticity, diamond authenticity or lab verdict from image appearance.
3. **Jangad assistant:** Summarize documented overdue returns, 50-issued/45-returned outstanding tags and party aging; draft a reminder, never create a sale or mark goods returned automatically.
4. **Production review:** Highlight unmatched stage inputs, gross/fine mass mismatches, recoveries, loss anomalies and missing worker evidence **using deterministic domain calculations first**. AI explains the exception, not the numerical decision.
5. **Accounting assistant:** Answer permitted read-only questions about journal sources, outstanding money/metal balances and candidate mismatches. No AI-generated posting executes without human review, server-side business validation, authorization and immutable audited voucher.
6. **Optional natural-language UI:** Find a screen, set safe search filters and offer workflow help. This should improve keyboard usability, not be mandatory to use the software.

### Proposed security and integration boundary

\`\`\`text
Windows SMD desktop (SQLite/photos, always works without AI)
   │ explicit opt-in user action; review data disclosure notice
   ↓
Local FastAPI: authenticate, authorize operator + tenant, redact sensitive
identifiers, bound payload, assign source references and request id
   │ authenticated server-side request; no Cloudflare API secret inside EXE
   ↓
Cloudflare Worker (rate limit, tenant-scoped access, AI Gateway controls)
   ├── Workers AI appropriate model for selected task
   ├── AI Gateway metadata-only observability, request-spend limits
   └── optional approved documentation retrieval, scoped to tenant
   ↓
Validated structured draft (Pydantic/allowlist; no arbitrary tool execution)
   ↓
Windows review: show AI suggestion + original evidence → user confirms or rejects
   ↓
Existing deterministic SMD endpoint (unchanged financial/custody rules)
\`\`\`

**Essential threat controls:** Do not trust client-supplied tenant IDs or prompts to grant database access; enforce operator/tenant authorization **before** retrieval. Current desktop whitelist and tenant isolation are **not implemented**, so live customer-record AI should not be activated until the security gate passes. Use bounded, read-only tool allowlists for the first release; add mutating tools only with explicit review. Sandbox document text as untrusted input, reject prompt-injection attempts to bypass business rules, validate all JSON at the server, and log decision metadata rather than confidential prompts. Cloudflare supports metadata-only logging with \`cf-aig-collect-log-payload: false\`, but confirm Gateway/Logpush/other observability retention and Workers AI provider data handling independently; **not storing an AI Gateway payload does not make the entire processing path local or guarantee zero retention**. Only send customer data with appropriate permission, declared processing terms and minimization; local-first offline functionality must degrade gracefully when there is no network.

**Economic controls:** measure neurons, inference latency, image payload, tokens and acceptance error rates per case; allow the owner to turn AI off globally or per function, enforce budget/rate limits and short timeouts, prevent duplicate retries, and default to the simple model unless quality requires escalation.

### Acceptance before enabling AI

- 200 anonymized or synthetic item/classification cases including Hindi/Gujarati and mixed stone/gold, 100 Jangad examples, 100 manufacturing discrepancies, and 100 read-only voucher interpretations.
- Field-wise precision/recall, abstention accuracy, confidence calibration, median/95th percentile latency, cost per successful *accepted* assistance and false finance-affecting suggestions.
- Required business result: **zero AI-triggered unauthorized writes**, zero cross-tenant data access, no AI dependence in offline inventory or billing, and every answer either source-cited or explicitly marked “not verified”.
- Disallow a deployment if the model misstates mass/purity/price/certificate authentication as fact; prefer “cannot determine—review document/physical measurement.”

## 12. Design directions for SMD (original concepts, no implemented screens)

Three compatible directions for one design system, with user-selected density, Windows keyboard UX, and no competitive asset copying:

| Concept | Main task experience | Best next prototype |
| --- | --- | --- |
| **Stock Desk Pro** | Desktop-first table on the first fold, selected article inspector with photo + metal/stone components, tag scanner/label controls, live contextual Jangad basket | Implement source-linked selection, compact table presets, accessible photo inspector and print-safe pagination |
| **Diamond & Manufacturing Studio** | Stone vs parcel list switch, certificate status and origin filters, side-by-side bag stage timeline / material difference card, optional *draft* AI stone metadata | Build tested parcel ledger and stage accounting first, then bind the design to real records |
| **Accounting Desk + AI Copilot** | One financial voucher register, money/metal units visible, sources/reversals, payment/party actions and dismissible read-only side assistant with “view evidence” | Complete voucher status and source references, reconcile base reports; only then enable AI read-only analysis |

### Design tokens and interaction contract

- Navy sidebar / gold emphasis / light neutral content as original SMD identity; no giant dashboard hero blocks and no four card panels pushing tables out of view.
- Two primary workspaces; in-workspace short task strip, explicit feature labels and no second oversized nested menu.
- At 900px, collapse secondary inspector; let the main stock table use sensible horizontal scrolling with sticky identity. At 200% scaling, menus, buttons and dialogs remain reachable with full keyboard.
- Real stock and ledger data must be shown with their actual source totals, not plausible fabricated sample figures. Any concept/test fixture screenshot must be labelled **fictional demo records**.
- Dismissible AI assistant (not open by default) and no permanent occupancy of the stock table; show “Draft / human review required” on suggestions.
- Support design-system density switch **Comfortable | Compact**, tabular numerals, labelled grams/carats/rupees and colour-independent states.
- Integrate with PR #21 only after a native Windows visual trial and source-contract review; don't merge prototype artwork into real financial logic.

**Implementation release order:** finish and verify current PR #21 → approve one design direction with real operator tasks → build one module at a time behind tests (stock/photos, Jangad, diamond parcel, manufacturing, accounting) → add read-only AI pilot after licence/tenant security → validate on Windows with real devices and reference vouchers. 
