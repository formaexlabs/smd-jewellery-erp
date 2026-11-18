# SMD v2 — operator-product map

**Product type:** Windows-first, offline-capable jewellery wholesale/manufacturing and accounting application for real gold and diamond operators. Domain rules must be validated with actual cooperating operators before product-fit claims.

## Primary navigation

Only two primary workspaces. Do not create more top-level tabs.

**Inventory Management:** Stock register · Jangad & returns · Diamond desk · Manufacturing · Physical count & trace.

**Accounting:** Voucher register · Money and metal ledgers · Rate fixing · Settlements · Reports / period close.

Each context has a working register, focused task toolbar, filters, selected-record inspector, source timeline and explicit error/empty states. No dashboard-card landing screen. Rare tools belong in contextual actions or search.

## Domain breakdown and acceptance

| Domain | Operator action | Required invariant / acceptance |
| --- | --- | --- |
| Identity & design | Create a design and one or many physical pieces | Design/SKU reusable; physical tag immutable and unique; no fictitious stock created by design |
| Article & components | Record gold item, photograph, metal components, stones, source | Gross mass ≠ fine gold; component evidence; no arbitrary purity or cost inference |
| Pure metal & alloy | Receive, assay, split, melt, refine | Raw/assayed/fine grams distinct; input = output + accountable recovery/loss within explicitly approved policy |
| Loose diamonds & parcels | Intake, grade-as-reported, certificate, split/merge, lab transit | Unique physical allocation; preserve pieces/ct/cost; origin and report verification marked separately |
| Custody/Jangad | Issue tagged articles at ₹0 charge; record partial returns | Ownership and recorded stock value unchanged; 50 issue / 45 return → 5 outstanding; no phantom sale/receivable |
| Manufacturing/karigar | Issue material to job bag, stage receipt, scrap and labour | Source-linked measured inflows/outflows; no automatic write-off; reviewed variance required |
| Physical audit | Freeze expected tag position; scan/compare observations | Scan cannot post a stock adjustment automatically; discrepancy remains a review case |
| Purchases/sales/returns | Draft, review, post, reverse with explicit source | Idempotent stock/ledger effects and approved reversals; no unbalanced posting |
| Accounting | Maintain parties, accounts, units and settlement | INR paise, metal gram, diamond ct kept separate; source-linked double entry and audited cutoff |
| Pricing/Bhav/sauda | Record rate basis, time, unfixed/fixed state | No AI or live-price feed silently fixes a transaction; review and accountant-approved examples |
| Reports | Stock by holder, Jangad aging, bag variance, balances | Reconciles to immutable records at specified cutoff; no invented zero totals |
| Licensing/identity | Owner whitelist 6/12 months or permanent; secure desktop activation | Typed email alone never proves identity; tenant/operator authorization and expiry/revocation tested |
| Hardware/recovery | Printer, scanner, scale, photos, backup, upgrade | Real hardware drivers tested; archive verified; restore into isolated location; no destructive replacement |
| AI assistance | Extract document/photo details, answer sourced queries, triage | Draft-only, operator confirmation, read-only tool access initially; no cross-tenant leakage or autonomous writes |

## Distinct user roles

Stock/counter operator; Jangad/wholesale clerk; karigar/manufacturing supervisor; diamond trader/certification clerk; accountant; owner/admin. Permissions will eventually be action- and field-based, not merely separate menus. Do not claim role isolation until its backend contract passes tests.

## Gold / diamond type system

Do not force everything into an “item” table: article, design master, bullion or alloy lot, single diamond, melee parcel, stone component, job bag, stock custody event, purchase source document and posted voucher have separate identities and ledgers.

Every numeric field has a label with unit and scale. No unexplained negative “-7” state. Every balance has source, cutoff and owner/holder context.

## AI placement beyond chat

Contextual AI may: propose authorized invoice-photo fields; find matching tags by language; suggest record descriptions; flag duplicate photographs; summarize overdue Jangad; explain *deterministically detected* loss exceptions; produce source-linked accountant draft explanations; guide new operators. Every suggestion is editable, dismissible and explicit about what was not verified. AI is never needed for normal offline work.

## Release checkpoints

G0 immutable legacy baselines and backups; G1 complete design & navigation walkthrough with operators; G2 stock/photo and 2,000-tag test; G3 50/45 Jangad and custody proof; G4 diamond parcel/carat conservation; G5 manufacturing/material conservation; G6 money/metal posting and financial reconciliation; G7 secure licensing, device and tenant separation; G8 Windows hardware, signing, upgrades, restore and field acceptance. Failure at any gate blocks customer distribution.
