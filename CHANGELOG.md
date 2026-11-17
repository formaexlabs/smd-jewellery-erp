## 2026-11-17 — Reviewed stock-integrity, Windows backup and inventory-visibility fixes

- Read-only audit reports orphaned item locations and foreign-key references rather than silently losing physical stock tags or stopping without diagnostics. Voucher totals include recorded lines even when a linked account is missing.
- Backup and restore still reject databases with broken references; SQLite connections close deterministically on Windows. No inventory or accounting mutations were introduced.
- Stock search and position reports retain unlocated jewellery and separate unknown physical whereabouts from on-site or Jangad-out counts.
- **Verified combined code revision `fa6c5dd670f4d1531485837b0a3e00b7a60a91c1`**, Windows PowerShell/Python 3.14.7, disposable SQLite test database, 17 Nov 2026: **105 tests passed, 0 failed, 1 upstream Starlette/httpx deprecation warning**; compilation and JavaScript syntax checks passed.
- The earlier development figure of 102 passing tests was historical and does not represent this revision. Windows packaged-EXE and physical hardware acceptance remain unverified.
- See `docs/review-broken-stock-links.md` and PRs #2 and #3.

# v1.5 — Material integrity audit and CodeRabbit review preparation (16 November 2026)

- Strengthened the strictly read-only item audit for invalid precious-metal weights/purity,
  stored item/component fine-weight mismatches, diamond component totals,
  and impossible aggregate gross jewellery weights.
- The audit now flags posted vouchers with missing lines, invalid DR/CR direction,
  and journal denominations different from their ledger account units even if
  the voucher coincidentally balances numerically.
- Added five regression tests for valid mixed-stone rings, deliberate component
  tampering, fine-weight drift, wrong ledger unit, and empty vouchers.
- Added repository-level `.coderabbit.yaml` path review instructions and
  `docs/coderabbit-review-plan.md` for a private, PR-based SMD CodeRabbit review.
- No stock values, business rules, database schema, online services, or brand
  artwork changed. Still requires Windows and real-hardware acceptance testing.

# v1.4 — Local recovery and read-only audit hardening

- Safe verified local desktop backup and isolated restoration without overwriting a stock folder.
- Source-photo hash integrity, ZIP path and size validation, SQLite foreign-key/integrity checks and session invalidation on restore.
- Read-only custody, manufacturing, reservation and financial journal diagnostic CLI.
- Windows one-click PowerShell maintenance helpers; no business logic mutation or schema migration.

## v1.3 — User-approved SMD logo embedded (16 November 2026)
- Bundled the approved transparent navy/gold SMD logo and Windows icon from the same artwork; the application no longer needs to download it from the official site before packaging.
- Refined desktop sidebar and login presentation for correct logo contrast, proportions and legibility, with no baked-in white bitmap background.
- Ensured the brand source is included in print vouchers and the Windows PyInstaller icon bundle.
- Preserved stock, manufacturing, Jangad, accounting, barcode, scale and transaction logic; added explicit offline branding and asset tests.
- Native Windows executable and hardware output remain to be verified on Windows.

## v1.2 — SMD genuine-brand desktop treatment (16 November 2026)
- Replaced generic diamond placeholders in login and sidebar with original-logo asset slots; designed a local-only brand loader that never contacts external sites while the app runs.
- Navy, ivory and restrained gold UI; original SMD artwork can appear on authenticated custody vouchers where appropriate.
- Added explicit SMD-logo installer using official source or an SMD-approved file; original pixels preserved, correct Windows .ico generated, and branded EXE builds require the original asset.
- Preserved all stock transactions, app security, offline SQLite defaults and module/navigation structure; added brand integration tests.
- The original company artwork is **not embedded in the archive**, because its binary could not be downloaded in this environment. Original logo verification and a Windows EXE build are still required.

# v1.1 — Operator-first usability stabilization (2026-11-16)

- Reorganized 20 ERP screens into five everyday entries and three collapsible secondary navigation groups, retaining full module access.
- Added four task-based Home actions: add, find, give/receive, physical count; simple help for paper/Excel operators.
- Added global Ctrl+K stock search and a compact photo-first inventory table with advanced filters hidden until requested.
- Simplified one-piece entry to a guided identity/weight + photo flow, with optional stone/design/classification details in expandable sections.
- Protected search focus and request ordering; stock submission now guards double sends and shows inline errors without clearing the form; closing a modified form asks before discarding data.
- Added recipient issue tag-count/duplicate hints, accessible navigation and focus styles, reduced motion, and responsive layout refinements.
- No database migrations, no new public dependencies and no changes to immutable inventory ledger rules. Local-first desktop model preserved.
- Added operator acceptance guide and generated-UI contract tests. Actual Windows desktop visual/hardware acceptance still pending.

---

# v1.0 — single-tag source traceability and controlled customer returns

- Added read-only **Piece lifecycle trace** with linked purchase costs, manufacturing stages, Karigar transfers, party/Jangad issues and returns, physical count snapshots/discrepancies, source sale invoices, scale observations and later customer returns. Added exception overview for inconsistent stock state.
- Unresolved MISSING stock-count discrepancies now block new reservations, production starts, party issues, job issues and sales dispatch; recorded source evidence remains unchanged.
- Added atomic customer-return operations for individually tagged physical pieces against original *untaxed* source invoices, with immutable return header/lines, reversing INR sales/COGS journal, audited physical restocking and explicit no-refund status.
- Removed the old global once-ever-sold uniqueness on tagged sale lines through an additive-preserving, idempotent SQLite migration; repeated sales after proper returns keep all historical source records. PostgreSQL migration included but not deployed.
- Added net-of-returns source-cost trading report, a desktop Return screen, the per-tag Trace screen and links from the stock detail view.
- Added integrated acceptance tests for purchase → production → Karigar → Jangad → Tarij count → sale → return, re-sale/re-return, missing-stock blocks, atomic rollback, no-tax-credit boundaries and upgrade preservation.
- **Not production ready:** no native Windows EXE or real hardware/device testing, no live Supabase runtime validation, no automatic cash refunds, no statutory credit-note engine, incomplete multi-material manufacturing costing and controlled corrections.

# v0.9 — Windows desktop shell and verified operational depth

- Added `desktop.py`: local-first WebView2 desktop window, owner-password first-run dialog, local writable application-data paths and random loopback-only port. Added `start_desktop_windows.ps1`, `requirements-desktop.txt`, and `build_windows_desktop.ps1` for future Windows EXE builds. **No Windows EXE compiled or hardware-tested here.**
- Added ordered `production_orders` and `production_stages`; prevents concurrent reservations/stock transfers, validates each stage's mass conservation and holds the final stage on unbooked weight differences.
- Closing a stock count now freezes missing/unexpected tag evidence in `stock_variance_cases`; owner disposition and audit logs cannot silently rewrite inventory.
- Added trial-balance API for INR and fine-material denominations and linked customer/supplier cash settlements with immutable balanced journal entries. Settlements are not invoice-allocated.
- Added up to 100-piece atomic supplier batch receipts with per-tag cost, purchase source, and accounting voucher. A single bad tag rolls the entire batch back.
- Added source-cost stock valuation and trading summary, explicitly separating unvalued stock and excluding fabricated market valuation.
- Added desktop module menus and forms; removed GST/statutory invoice and HR/employee management from the *planned product feature scope*. Historical schema/fields remain for backwards compatibility, with no legal-compliance claims.
- New automated acceptance coverage for production conflicts/mass conservation, frozen discrepancy review, balanced party settlements, batch purchasing, source cost and desktop app storage paths.
- Not a completed SJE Plus replacement. Sales/purchase returns, actual multi-material manufacturing, adjustment authorization, production costing, cloud synchronization, hardware acceptance and a tested Windows release still need work.

# v0.8 — barcode scanner, digital scale and label-printer workbench

- Added Hardware station navigation with keyboard-wedge barcode scanning, exact authenticated stock lookup, duplicate prevention, and up-to-250 scanned tags used to prefill Jangad issues or populate open stock counts.
- Added optional camera-based QR/Code128 scanner using `BarcodeDetector` and local camera access; a keyboard scanner always remains a fallback.
- Added user-permissioned Web Serial for line-based ASCII scales, selectable baud rate, raw-frame previews and connect/disconnect controls. Supports an explicit verified-stability frame to prefill new item gross grams after operator confirmation.
- Added server-side gram parser with strict unit/range/ambiguity checks, operator-confirmed immutable weight observations and explicit mismatch alerts; **never** silently updates stock weights.
- Added A4, thermal 60×40 mm and compact thermal 50×30 mm driver-based barcode-print layouts with controlled copy counts; QR and Code128 endpoints remain authenticated.
- Deployed private `erp.scale_weighings` in SMD Supabase (29 tables), checked no Data API role access and no advisor findings. Runtime cloud connection and physical hardware remain unverified.
- 47 automated tests pass. Added device-specific commissioning and limits documentation.

---

# v0.7 — Party-wise tagged custody and Jangad vouchers

- Implemented recipient-wise, immutable source vouchers for issuing up to 250 **individually tagged** pieces to a customer/broker/party; ownership remains with SMD.
- Added atomic partial returns of selected tags and direct X → Y handover, linked to each original issue line and preserving the complete movement/audit chain.
- Added a current-holder balance and outstanding-detail screen with paged results and holder search/sorting in the main inventory catalogue.
- Gold, silver and platinum fine weights appear as separate recipient totals; mixed-metal items are classified through their components.
- Printable authenticated issue, return and handover slips show unique tags and signature lines; these are **not tax invoices**.
- Conflict protection: duplicate vouchers/tags, already-outstanding items, reserved items, raw direct-transfer bypass, cross-holder returns, untagged multi-piece lots and external-location receipts are blocked.
- Deployed the private Supabase custody schema and separate external Jangad placeholder; now **28 ERP tables** in the SMD project with no direct public API access; live FastAPI database connection remains unverified.
- 41 automated tests pass locally, including the exact 50-to-X, 1-to-Y, partial returns, transfers, rollback, immutability and sample-sheet import scenarios.

---

# v0.6 — Bulk onboarding, gold/diamond taxonomy and stock labels

- CSV/XLSX imports with exact-piece records, validation preview, duplicate checks, atomic application and source audit events; max 2,000 rows per batch.
- ZIP photo mapping by tag (`TAG.jpg`, `TAG__2.png`), authenticated previews and private storage; max 100 images per upload.
- Item classification by metal form, gold colour/fineness, jewellery style, setting, work stage, and diamond origin/shape/colour/clarity/cut/certificate metadata.
- Advanced catalogue faceted search, weight/carat range filters and numerical sorting.
- Printable per-piece QR and Code128 barcode labels, no external barcode service.
- Cloud private classification schema added in dedicated SMD Supabase project.
- Automated test coverage for 500 unique rings, all-or-nothing imports, Excel formulas, photo mapping, facets, and label authorization.
- Remaining work: tested live Postgres backend connection, photo bucket/backup, production access controls, real Excel batches from SMD, manufacturing and accounting parity.

---

## v0.4 — inventory-first reporting / separate Supabase project

- Added `/api/reports/stock-position` with disjoint company-owned/third-party/custody/sold buckets, per-metal fine quantities and stock anomalies.
- Updated the stock reports interface to show the ownership and physical-possession matrix.
- Added two test cases for third-party approval, outward Jangad and mixed-metal artisan-held jewellery; baseline suite now at 21 tests.
- Created dedicated SMD Supabase project in Mumbai; deployed initial private schema, checked 22 tables and no Data API role schema access. The live PostgreSQL app connection is not yet tested.
- Wrote an inventory-first acceptance/parity plan. This is not yet production-ready.

# Changelog

## v0.2.0 — 2026-11-16

- Expanded functional parity research using official SJE Plus About, Home and Add-ons pages and the uploaded REA analysis methodology.
- Added a loose diamond grading/certificate register, with uniqueness validation and explicit unverified state.
- Added multi-item customer order drafts, confirmation-based reservation and cancellation release.
- Protected transfer, Jangad issue, metal splitting, and job-bag issue against reserved tags.
- Added a manually posted immutable ledger with balanced debit and credit entries per currency/metal unit.
- Added UI screens for orders, diamonds and the voucher ledger.
- Added six additional contract/integrity tests. Fifteen tests total passing at preparation time.

## v0.1.0 — 2026-11-16

- Original offline-capable, local-first jewellery stock and manufacturing custody nucleus.

## v0.3.0 — 2026-11-16

- Implemented atomic one-item supplier purchase receipt: stock issue, cost record, GL journal, and audit.
- Implemented confirmed order dispatch: reserved tags move to SOLD, COGS and sales/tax journals post in the same transaction.
- Supplier purchases and sales invoices have new UI views; repaired broken v0.2 order, journal, account and diamond forms.
- Added PostgreSQL/Supabase optional server-side adapter, dedicated private-schema bootstrap SQL, and dry-run/explicit-apply SQLite importer.
- Added 4 new integration tests for purchase, manufacturing-to-sale, rollback, duplicate stock, cost and journal correctness. 19 tests pass locally.
- Kept all existing Bankverto projects untouched. PostgreSQL is not connected or end-to-end tested yet.

## v0.5 — individual jewellery identity, images, searching and filters

- **Every finished jewellery piece has a separate stock tag** and may never be entered with `pieces > 1`; two pieces may share the same SKU/style but have different ring sizes, metal weights, materials, gemstones, descriptions, and history.
- Added `item_details` (jewellery class, design/collection, size, hallmark/HUID, finish, refinery serial, making charge, notes). Changes are audited; weight changes still use inventory workflows.
- Added private authenticated, sanitized photo upload/retrieval (`item_images`), with JPEG/PNG/WebP decoding, metadata stripping, 5 MB upload limit and eight images per tag. Photos are never served by the public static directory. A configurable Supabase Storage transport can be enabled on the server when the private bucket and credentials have been configured.
- Added paged server-side inventory search, kind/metal/custody/location filters, sorting by tag, SKU, jewellery type, gross/fine weight, diamond carats, or recency, and photo thumbnails.
- Added gemstone component entry alongside metal and diamond components.
- New PostgreSQL migration `sql/smd_erp_v05_item_details_images.sql` applied to the **separate SMD Supabase project**, bringing it to 24 tables. No changes to Bankverto.
- 27 automated backend tests pass, including cloud-transport mocks. Manual local backup now includes a photo archive and checksum manifest. Chromium UI smoke testing could not access localhost due to an administrator restriction in this environment; user-interface behavior should be verified on a local workstation before real use.

- Applied independent PostgreSQL CHECK constraint and local SQLite triggers to enforce one finished jewellery piece per record even outside the API.

## v1.3.1 — Windows release verification and private GitHub publication tooling
- Added `release_smd_windows.ps1` one-command build, binary check, launch and private GitHub publish orchestration (runs on Windows only).
- Added `verify_windows_desktop.ps1` that checks the PE header, packaged approved SMD logo, signature status, native process and localhost application health.
- Repaired GitHub publishing for repositories whose `origin` points to an older local bundle; verifies private visibility and never force-pushes.
- Extended `.gitignore` and pre-push inspection to prevent accidental publication of generated EXEs, local SQLite data, client photos or secrets.
- These scripts were validated statically in Linux; actual Windows compilation, UI/device testing and GitHub repository creation remain pending authorized Windows access and OAuth.
