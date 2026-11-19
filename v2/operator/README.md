# SMD v2 Jewellery Catalogue Workbench — SQLite-backed read-only vertical slice

**Status: isolated prototype connected to the SQLite PILOT, NOT an installed ERP or an authenticated stock interface.** This directory is not imported by legacy `app.py`, `desktop.py`, `static/`, installer scripts or the production backend. No real customer inventory is supported.

## What is now real (in an isolated fictional pilot)

- `read_model.py`: stock query with exact tags, holder and custody filters, stable sorting, pagination, selected article and custody timeline, voucher headers/lines, and full bounded read snapshot. Every query rechecks the v2 pilot marker and seeded operator/tenant access, opens SQLite with `mode=ro` and `PRAGMA query_only`, binds values and never runs an UPDATE/INSERT/DELETE.
- `generate_demo.py`: creates a brand-new SQLite database in a disposable temporary directory, inserts 60 synthetic pieces, issues 12, records seven returned (five outstanding), creates a separate four-tag draft and runs the original audited custody engine. It then writes a **new-only** static JSON snapshot exclusively to `web/public/pilot-data.json`. No real profiles, photos, cloud APIs or invoices are read.
- `v2/catalogue/schema.py`: isolated optional `catalogue_profiles` facts per tag, with constrained metal/jewellery classes and a private primary/detail photo metadata manifest. Existing owner/custody/book-cost columns remain authoritative. There is no authenticated uploader, media-serving API or customer migration.
- `web/`: React 19 / TypeScript / Vite inventory desk. **Two primary workspaces** remain: Inventory Management and Accounting. Inventory now has a photo-before-tag thumbnail column, compact article summaries, quick views and deeper optional facets (metal, category, purity, gross/fine grams, diamond carats, origin, shape, colour, clarity, collection, lab and location), plus an inspector with Gold/Diamonds/Photos/Movements/Sources. Monetary and weight sorting uses exact scaled integer comparisons; missing facts sort last. Jangad and Accounting are unchanged read-only review screens.
- Field transparency: the fictional generator now records *explicit fictional* product classifications, design/collection IDs, metal/purity and optional diamond summary grades. It does **not** fabricate photos, gross/net weights, verified certification, hallmarks, actual storage location or timestamps. Photo previews show “No photo” when absent or “Private photo” when a manifest exists but there is no authorized thumbnail route. The private manifest storage key is **never** sent in this static JSON. Voucher `source_ref` is plain text, not signed proof. Diamond summaries are **not** per-stone certificates.
- The JSON export serializes rupee amounts as **exact paise strings**, and the UI uses `BigInt`, not floating-point math, to format book costs.
- No mutation buttons or live AI. This UI does not issue stock, receive return, upload photos, post accounts, verify subscriptions or talk to Cloudflare.

## Market-informed modern SMD shell (visual milestone only)

The isolated operator preview carries the existing feature contracts forward under a restrained **SMD midnight-ink / jade / brushed-brass** design, guided by publicly documented Mumbai jewellery trade workflows, not copied vendor UI code. It retains only two workspaces, with Stock/Jangad as real working modules.

- Navigation uses consistent SMD numbering, readable active states and a compact fixed rail. The first screen remains the stock register, not a dashboard of decorative cards.
- A small factual stock-context strip reads the same validated fictional snapshot: tagged articles, items in owner's custody, with parties, outstanding Jangad and photo gaps. It is **not** a booked financial statement or live count.
- Tag photographs precede identity in the stock register; photo+tag stay sticky when wide tables scroll. The right inspector remains contextual. There are no fabricated merchandise images.
- Three-level sorting is summarised in a one-click disclosure so the operator sees stock higher in the viewport; full options are available on demand. Advanced gold and diamond filters remain a separate clearly labelled disclosure.
- Palette is defined in `v2/DESIGN.md`: dark SMD ink `#122D3A`, interaction emerald `#16685D`, brushed brass `#AF854D`, low-glare neutral canvas `#F4F7F5`.
- **No new real modules** were created by this design pass. Manufacturing, diamond parcels, Rojmel/metal accounting, rate fixing, print hardware and secure photos still require their own validated data-and-workflow milestones.

Visual release checklist: Windows 1440px, 1280px, 900px, 390px, 200% display scaling, keyboard-only sorting/filtering, sticky identity, clear warning states, no horizontal document overflow and no misleading financial totals. Until this passes, the visual PR stays draft.

## Native Windows evaluation

Run under a normal non-administrator PowerShell, from the repository checkout:

```powershell
git fetch origin
git switch feat/v2-jewellery-catalogue-workbench
git pull --ff-only origin feat/v2-jewellery-catalogue-workbench

# Tests use disposable SQLite records only; no real business data.
python -m unittest -v v2.tests.test_inventory_read_model v2.tests.test_operator_snapshot v2.tests.test_jewellery_catalogue
python -m unittest -v v2.tests.test_jangad_store

# Generate a *fictional* stock snapshot from a disposable SQLite DB.
python -m v2.operator.generate_demo

# Run exact-value and multi-level jewellery sorting regressions after npm install.
# Includes diamond clarity ordering, missing values, and Jangad priority.
# Compile and start the read-only React workbench.
Set-Location ".\v2\operator\web"
npm install
npm run test:sorting
npm run build
npm run dev
```

Open `http://127.0.0.1:4176` from the same computer; stop the dev server using Ctrl+C. **Do not forward the port, expose Vite on your LAN or import customer records.** The served static JSON has **no authentication** and is unsuitable for confidential stock.

The generated `public/pilot-data.json` is ignored by Git. The generator refuses to overwrite it. **If an older fictional snapshot is already present**, inspect that file and manually remove **only `v2/operator/web/public/pilot-data.json`**, then rerun the generator. This is required to see the new catalogue facets. Do not delete other files or anything in the installed SMD data folder.

**No unattended package installs, writes to production SQLite, Windows installer updates or deployment are performed by this PR.**

## Back-end acceptance and limits

The previous pilot's 44 Python cases and Windows frontend build belong to the earlier reviewed milestone. **This catalogue branch has not yet been independently built or visually accepted**; rerun the commands above and perform Windows keyboard and responsive evaluation before merging.

The simulated catalogue now includes explicit fictional category, metal/purity, design and basic diamond summaries alongside the original gold fine-gram field, diamond ct, legal owner, holder and recorded cost. “In own custody” is **not** proof of a physical count or exact stock location. No actual gold purity, jewellery gross mass, HUID, lab certificate, photograph or tax invoice is certified. The labelled “Demo user” is a seeded test identifier, not a secure licence or role authentication.

## Detailed sorting (current pilot scope)

- The top of the Stock Register offers **one to three priority levels**, each with its own ascending/descending direction, ordered top-to-bottom. Operators can move levels up/down, delete levels, or reset to tag order. Clicking a table heading switches to a single-field sort for that heading.
- Preset orders include metal purity and fine weight, gross/net weights, category/purity/gold, diamond carats/stone count, shape/colour/clarity, diamond origin, design code, location, outstanding Jangad, highest book cost, and missing photographs.
- Sortable recorded fields: tag, design, jewellery category/type, collection, metal, purity, fine/net/gross grams, diamond carats and stone count, natural/lab-grown, shape, colour and clarity, certificate lab/number/presence, hallmark reference, owner, holder, location, custody, Jangad presence/reference, photo status and recorded book cost.
- **Exact integer arithmetic** is used for quantities (four decimal places) and paise. Missing numbers sort last in both directions; zero remains zero. Recognized single-grade clarity labels use a declared order (FL, IF, VVS1/VVS2, VS1/VS2, SI1/SI2, I1/I2/I3). Mixed/unknown grades remain free text, are not assigned a fictitious quality grade, and sort after recognized grades.
- This sorting currently applies only to the **bounded fictional offline snapshot**. Real production-scale search, sorting and pagination must execute under tenant-scoped SQLite queries so all matching items are covered and there are no partial-view claims. No grades or certificates are independently verified by these display-only sorts.

## Next release gates

1. Independent source-document evidence with authorized physical handover and no invented dates.
2. Real secure desktop identity and tenant-scoped API server before allowing customer reads or writes; typed local command/query boundary and safe offline licence policy.
3. True versioned, per-stone identity and parcel records with component-level gemstone conservation. Authenticated multi-photo capture, MIME and binary verification, private encrypted media, preview derivation, and photo-inclusive restore testing. The current manifest is a metadata-only foundation, not a photo-storage feature.
4. Prove read-view consistency against event replay/stock journal, with real 50 issue / 45 return and concurrent failures, then wire approved Jangad mutation commands behind explicit review and role checks.
5. Gold and diamond ledger and manufacturing reconciliation, Accounting acceptance, hardware plus Windows WebView2 integration and signed customer distribution.
6. Real operator visual test at 1440/1280/900/390 and Windows 200% scaling, keyboard and assistive technology.

**Fail closed:** Never treat passing preview tests as permission to import live jewellery stock, bypass subscriptions, post financial entries or distribute an unsigned executable.
