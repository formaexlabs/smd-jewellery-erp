# SMD Jewellery ERP v1.5 — local-first desktop stabilization

An original, local-first ERP developed from publicly documented jewellery, diamond, wholesale, inventory, and manufacturing workflows. This **is not SJE Plus** and does not include its protected source code, assets, or internal implementation. **Prototype / test data only.**

## Production hardening and full-feature usability (in progress)

**Production readiness is an acceptance gate, not a version label.** This
source implements meaningful inventory/Jangad/manufacturing/accounting
workflows but is not yet suitable for multiple paying jewellers or real
financial books. Keep the TEST BUILD indicator until the
[production release gates](docs/production-hardening-gates.md) have been
independently verified.

The desktop keeps **both complete workspaces visible** and adds a task
directory covering the 20 specialist destinations. The jewellery entry
form displays materials, design, hallmark and grading fields in clear
sections instead of placing them behind expert-mode expanders. All
specialist stock filters are visible and grouped by subject. No advanced
feature is removed to make the UI seem simpler.

Tracked launch work:
[Financial accuracy](https://github.com/formaexlabs/smd-jewellery-erp/issues/11) ·
[Windows reliability and recovery](https://github.com/formaexlabs/smd-jewellery-erp/issues/12) ·
[Operator usability](https://github.com/formaexlabs/smd-jewellery-erp/issues/13) ·
[Secure licences and tenant isolation](https://github.com/formaexlabs/smd-jewellery-erp/issues/10).

## Windows install-once packaging and local login (development)

This repository now includes an **Inno Setup** script to create
`SMD-Jewellery-ERP-Setup.exe`, which can be installed once per Windows
user and launched later through the Start Menu or desktop shortcut. Run
`.\\build_windows_installer.ps1` on the packaging Windows machine after
building the PyInstaller one-folder app; Inno Setup is required only for the
builder, **not** for customers. The generated installer is not yet built,
code-signed or tested on Windows. The existing portable `.exe` can already
be opened repeatedly without reinstalling anything.

**The local `owner` / vault-password sign-in is not the owner subscription
website or a whitelisted customer's email login.** The desktop's secure
multi-tenant email-licence access has not yet been implemented. Do not
replace it with unverified email-only access to business records. See
[Windows installation and local login](docs/windows-installation-and-local-login.md).

## Desktop workspace reorganization and zero-charge custody issues (development)

The sidebar now groups the existing modules under **Jewellery Inventory** and
**Accounting**. Issue tagged pieces from Jewellery Inventory for returnable
exhibitions, events, samples, approvals and Jangad at **₹0 charged**, with an
optional return date. The original stock cost, ownership and ledger are not
altered by this handover. Accounting retains the Jangad outstanding/return/
transfer register, manufacturing, imports and reports. The same stock import
form is accessible from either workspace.

See [two-workspace and zero-charge-issue guide](docs/two-workspaces-zero-charge-issues.md)
for the exact contract, outstanding release checks, private Postgres migration,
and explicit exclusion of permanent gifts or paid sales from the custody issue
endpoint. **This is not yet a Windows-tested commercial desktop release.**

## v1.5 — Inventory and accounting diagnostics; CodeRabbit readiness

The read-only `inventory_audit.py` now checks component-level fine gold/silver/platinum
weights, diamond carats, gross weight consistency, and journal unit/account
mismatches. The original stock and accounting data are **never** repaired
silently. A separate CodeRabbit configuration and review instructions are
included at `.coderabbit.yaml` and `docs/coderabbit-review-plan.md`.
Run `pytest -q` before release. The desktop executable has not been
retested on Windows. **The private GitHub repository exists** at `formaexlabs/smd-jewellery-erp`.
A CodeRabbit review must be verified on each relevant pull request; a merge
or successful Vercel deployment does not prove a CodeRabbit review completed.

## v1.3.1 — Windows release verification helpers (no business logic changes)

`release_smd_windows.ps1` is a Windows-only local release helper. It runs disposable regression tests, builds the branded `SMD-Jewellery-ERP.exe`, checks the PE file and bundled logo, launches the Windows app and checks loopback health. **It no longer publishes to GitHub automatically.** Publishing requires an explicit `-PublishGitHub` flag and is unnecessary for this already-existing repository. Publication is protected against unrelated Bankverto repository changes, unsafe force pushes and accidental staging of local databases, photos, generated builds, or secrets. See [Windows release gates](docs/v13-windows-release-gates.md).

**The private GitHub repository exists, and the latest isolated Linux regression run passed 121 tests. A Windows executable has NOT yet been compiled or hardware-tested.** Linux source tests and static interface previews are not substitutes for Windows/WebView2 acceptance. The SMD desktop remains local-first and all user stock data is private to the machine by default.

## v1.4 — verified backup, safe restore and read-only stock audit

**No new business features:** This is an existing-stock reliability release. Run `Backup-SMD-Data.ps1` to create a SHA-256 verified SQLite-plus-photo backup of the **actual Windows desktop data directory**. Use `restore_backup.py --verify-only` to inspect an archive and `--destination <NEW folder>` for an offline restoration that cannot overwrite existing records. Use `Audit-SMD-Stock.ps1` for non-destructive custody/valuation inconsistency checks. **Read [v1.4 data-safety guide](docs/v14-stabilization-and-disaster-recovery.md) before restoring any data.** The ZIP is confidential and unencrypted, so keep it securely offline. Restoring clears old sessions but retains password hashes. This has no live PostgreSQL connection, Windows EXE or hardware verification claims.

## New in v1.1 — simpler desktop workflow for paper/Excel operators

The existing 20 destinations are organized into **Daily work**, collapsible **Buying & selling**, **Workshop**, and **Records & setup**. The new **Home** screen starts with four tasks: add a piece, find a piece, give stock to someone, and count stock. Use **Ctrl+K** to find any tagged piece. The inventory list now prioritizes photo, identity, gross/fine weight, holder and status; optional specialized filters are expandable. The new-piece form presents a short primary path with optional metal, stone, design and grading sections. Stock saves prevent duplicate submissions and show inline errors without losing entered data. Party issues show how many unique tags have been entered and flag repeated tags before submission. Focus visibility and narrow-screen layouts are improved. See [operator usability and acceptance guide](docs/v11-operator-usability.md).

**Scope and status:** This is a UX/validation pass, not a new business module or a public web deployment. Existing stock-book and accounting safeguards remain. Browser visual testing against the running local server was blocked by administrator policy; validation includes the Python regression tests, generated-interface contract tests and authenticated local route checks. A real Windows workstation acceptance pass remains essential.

## Integrated stock lifecycle (new in v1.0)

**The priority is now to perfect existing stock controls, not add more unrelated ERP modules.** A uniquely tagged ring now has a source-linked **Piece lifecycle trace** screen that joins purchasing, manufacturing stages, Karigar bags, party/Jangad vouchers, physical counts and discrepancies, sales order reservations, dispatched invoices, weighing evidence and documented customer returns. Unresolved missing-stock cases block new issues and sales commitments.

The new **Customer returns** screen allows selected individual sold tags to be received back into an internal location against their original untaxed internal invoice. A reversing INR voucher and stock movement are posted atomically. The original sales document stays immutable, and the item can be sold again without erasing its previous history. No cash refund or statutory tax credit note is issued automatically. Gross and net sales/book cost are reported separately. The SQLite data update is **idempotent** and preserves earlier sale-line records; take a backup before upgrading any non-demo data.

See [v1.0 lifecycle and acceptance plan](docs/v10-integrated-inventory-lifecycle.md). The optional, **not yet applied or live-tested** PostgreSQL file is `sql/smd_erp_v10_lifecycle_and_returns.sql` and depends on the v0.9 migration. The desktop application continues to use private local SQLite and does not accidentally migrate or connect to Bankverto.

**v1.0 test status:** 63 local automated tests (including end-to-end round-trip stock scenarios and a v0.9 migration fixture). **Still a development prototype**; a Windows binary has not been built or commissioned on real jewellery equipment.

## v1.3 — Approved SMD branding is bundled in the Windows desktop source

The **user-approved transparent SMD navy/gold logo** (with the full company name) is included in `static/branding/smd-logo.png`, and a custom gold-accented **S** icon is included as `static/branding/smd-icon.ico`. No download or one-time logo installation is required. The full lockup is used on login, the desktop sidebar, and printed custody slips. It has transparent pixels rather than a white screenshot backdrop; an ivory UI backing panel makes dark lettering readable against the navy sidebar.

The app stays **local-first Windows desktop software**, not a public website. Source launch: `start_desktop_windows.ps1`. Build an executable on Windows with `build_windows_desktop.ps1`. `install_smd_brand_windows.ps1` is only needed when replacing the artwork in the future. See [v1.3 brand implementation guide](docs/v13-approved-smd-logo.md).

No inventory database migrations or hosted service are required by the branding changes. Windows EXE appearance still needs on-device validation.

## Desktop application (new in v0.9)

**This is a desktop product, not a hosted website.** On Windows, extract the source ZIP and execute `start_desktop_windows.ps1`. It creates a local Python environment and installs the small native-window shell (`pywebview`) alongside the FastAPI engine. It opens SMD ERP in an embedded **Windows WebView2 desktop window**; an external browser and a public hosting URL are not required. For first run it asks you to create and confirm an owner password.

**Persistent data:** The native launcher writes the SQLite database to `%LOCALAPPDATA%\SMD Jewellery ERP\smd.sqlite3` and photographs to `%LOCALAPPDATA%\SMD Jewellery ERP\photos`. macOS/Linux have corresponding application-data locations. The launcher explicitly ignores inherited `SMD_DATABASE_URL` and forces local private photo storage; it never uses the existing Supabase project by accident. Backup the database **and** photos. The legacy `start_windows.ps1` launches the older browser-based development server and is retained for testing only.

**Windows executable:** `build_windows_desktop.ps1` provides a PyInstaller **one-folder** Windows build recipe, producing `dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe` when run on a Windows computer. **No compiled Windows executable has been built, signed or hardware-tested here** (the development environment is Linux). The Windows PC needs Microsoft WebView2 Runtime, and some digital-scale/camera Web APIs may be unavailable inside embedded WebView2; scanner-as-keyboard and driver-backed label printing are the recommended first hardware paths.

**Release scope:** GST/statutory compliance and an HR/employee-management module are explicitly removed from the planned ERP scope. The existing basic owner login and audit controls stay for inventory security. Legacy GST/tax columns remain in the database only to preserve compatibility with earlier test records; they are not tax-certified and are not displayed as a new feature.

## Deeper operations (new in v0.9)

- **Multi-stage manufacturing:** Route each uniquely tagged owned item through 2–12 ordered stages. Enter stage output, recovered metal, process loss, and labour estimate. Mass conservation is mandatory. Open routes block sales reservations, physical transfers, splits and job issues. A final weight discrepancy **blocks closure**; no stock weights or financial books are silently rewritten. This is a guarded stage-evidence workflow, *not yet* a full multi-material manufacturing cost engine.
- **Advanced physical-stock reconciliation:** Closing a tag-based count freezes missing and unexpected cases. Owner-reviewed dispositions are audited and cannot overwrite or delete original count evidence. Reviews **never automatically post stock adjustments**.
- **Accounting:** Post customer receipts and supplier payments through balanced INR vouchers; see an INR/fine-metal trial balance. Settlements are **unallocated** (not yet matched to invoices), and the app does not generate statutory financial statements.
- **Purchased stock batches:** Receive up to 100 distinct stock tags in one atomic supplier receipt, each with its own INR source cost and immutable voucher. A single duplicate fails and rolls back the full batch. Main purchase form still handles detailed components and photographs; the quick batch form uses one piece per line.
- **Book-cost valuation and trading summary:** Company-owned tagged stock is valued **only** when a source purchase cost exists. Unvalued opening stock is shown separately. Reported gross trading margin excludes overhead and should not be mistaken for net profit.

See [desktop and operational acceptance guide](docs/v09-desktop-and-operations.md) and optional (NOT APPLIED) PostgreSQL schema `sql/smd_erp_v09_desktop_operations.sql`.

## Quick start (local SQLite; no subscriptions)

Requires Python 3.10+.

- **Windows desktop:** extract the ZIP and run `start_desktop_windows.ps1` from the project directory (requires Python, pywebview, WebView2). The browser-based `start_windows.ps1` remains available for development and local diagnostic use.
- **Linux/macOS:** run `./start_unix.sh`.
- Or manually: `pip install -r requirements.txt` then set `SMD_ADMIN_PASSWORD` (a new unique password of at least 12 characters), and run `python -m uvicorn app:app --host 127.0.0.1 --port 8000`.

Open <http://127.0.0.1:8000> and log in as `owner` with your initial password. The password is hashed using scrypt and the stored password is not reset by subsequent env changes. The web server should remain on loopback in this development build.

## Hardware station — scanner, weighing scale and printer (new in v0.8)

**Open Hardware station from the sidebar.** This adds an authenticated hardware workbench without paid services or external JavaScript. For USB barcode scanners configured as keyboards, focus the scan input and scan a unique stock label; the trailing Enter submits the exact tag. Optional camera scanning works only where `BarcodeDetector` and permissioned video capture are available. The scan batch supports a party-wise Jangad voucher or recorded physical stock-count scans.

**Serial scales:** Compatible USB-serial/RS-232 ASCII scales can send gram readings to a supported Web Serial browser. You must select the serial port yourself, check the raw frame and explicitly confirm the comparison. Booked item weights are **never automatically altered**; approved stable readings may prefill **new** item entry. All existing-item observations are recorded in an append-only audit table. USB-HID-only and proprietary devices require another adapter. Manual fallback frames are not independently verified measurements.

**Label printing:** Driver-based label templates now support an A4 3-column sheet, 60×40 mm and 50×30 mm thermal stock with 1–5 copies per tag. The print preview uses the browser's Print dialog and OS printer driver; printer calibration and scan-back verification are required on-site. The app does not directly program a printer.

See [hardware integration, operating guide and limits](docs/hardware-integration-v08.md). The additional PostgreSQL migration `sql/smd_erp_v08_hardware_weighings.sql` is deployed to the dedicated SMD project (now **29 private ERP tables**). **Hardware devices and live application-to-Supabase connectivity are not yet verified.** This remains a local/test-data development build.

## Party-wise stock custody / Jangad (new in v0.7)

Your client's requirement **"50 unique jewellery pieces with X, 1 piece with Y"** is implemented as a single voucher with many **distinct tagged items**, not a generic quantity adjustment. Use the **Party custody / Jangad** sidebar screen to issue up to 250 tags per voucher, review a party-by-party outstanding balance, receive selected pieces, or transfer selected outstanding pieces directly from X to Y. Each movement preserves SMD ownership, a separate history for each tag, and a link to the original receipt and recipient. Printable issue/return/handover vouchers contain one row for each affected tag and signature spaces.

For a fictional example import `templates/example-party-custody-51-rings.csv` (51 independent rings of the same design), add X and Y as parties, issue the first 50 tags to X and the remaining one to Y. If X returns 7, outstanding is 43 with X and 1 with Y. If X then hands 10 of its outstanding tags to Y, outstanding becomes 33 with X and 11 with Y. Any untagged multi-piece lot is blocked rather than pretending that 50 pieces are traceable by a single tag. The Stock Inventory catalogue can now filter/sort by current holder.

**Preserved rules:** issue/return/reassignment occurs atomically and is recorded in immutable source documents, custody events and stock movements. Returns require a physical internal location. Legacy Jangad records without a custody voucher are reported as exceptions rather than silently rewritten. Artisan manufacturing moves remain job bags, not approvals. Gold/silver/platinum fine weight is reported separately; diamonds remain in carats. See [party custody user guide](docs/party-wise-custody-v07.md).

The private PostgreSQL migration `sql/smd_erp_v07_party_custody.sql` has been applied to project `uvdsppbrlizdlgsncnvi` (3 tables installed in v0.7; the project has **29 private ERP tables** after v0.8). The live app-to-Supabase runtime has **not yet been end-to-end tested**. Continue using fictional stock data until auth roles, backups, audit approvals, photo storage and on-premise/cloud access controls are production hardened.

## Bulk importing and detailed sorting (new in v0.6)

The inventory catalogue now supports **up to 2,000 individual stock rows per batch** from UTF-8 CSV or XLSX, using a two-step preview/commit flow that validates *all* records first and commits atomically. Download the template in **Stock Inventory → Bulk CSV / Excel**, or use `templates/smd-inventory-template.csv`. A populated illustrative three-ring sample is at `templates/example-unique-rings.csv`. Each ring remains independently tagged and photographed even if the SKU/design repeats. These imports record **unvalued opening stock**, not purchase vouchers or tax invoices.

**Photos:** Open **Stock Inventory → Match photo ZIP**. Place images such as `RING-0001.jpg` and `RING-0001__2.png` inside a flat ZIP. The preview matches filenames to existing tags before writing. At most 100 pictures per ZIP, 8 per item, with private authenticated retrieval and metadata stripping.

**Detailed sorting:** Filter by gold/metal form, recorded fineness, metal colour, jewellery type, style, work stage, diamond shape/colour/clarity/cut/origin, custody/location, gross-weight and diamond-carat ranges. These are recorded descriptions, **not independently verified BIS/GIA certifications**. Printable labels include an authenticated QR code and linear Code128 barcode. Search results and labels are paginated/printable by individual tag. See [v0.6 inventory guide](docs/bulk-stock-onboarding-v06.md).

The v0.6 private `erp.item_classifications` table has been deployed to the dedicated SMD Supabase project. **25 ERP tables verified** with no anonymous/API-role access to the new table. The application has not yet been authenticated or connected end-to-end to the live PostgreSQL project, and storage still requires private bucket setup if cloud hosting is chosen.

## Unique rings, photos and individual item details (v0.5)


See [piece-inventory user guide](docs/unique-piece-inventory-v05.md) for step-by-step instructions and a 500-ring example.

**Example: 500 rings = 500 separate entries.** Each receives a **different stock tag** (`RING-0001` through `RING-0500`, etc.), even if all share a style/SKU (`SMD-CLASSIC-RING`). Finished `JEWELLERY` requires `pieces=1`. Loose gold, bullion and generic raw materials can still be tracked in weight lots; their movements are separate from finished piece records.

1. Open **Stock inventory → + Add unique piece**.
2. Choose **JEWELLERY**, **DIAMOND**, **GEMSTONE**, **BULLION**, or **LOOSE_METAL** and fill in the core tag, shared style/SKU, description, exact gross weight, metal and purity (or zero purity with `NONE` metal for mixed/stone-led items), diamond carats, physical location and ownership.
3. For jewellery, record individual **jewellery type (Ring, Bangle, Earrings, etc.)**, design code, size, hallmark/HUID, finish, and notes. For bullion include manufacturer/refinery and bar serial. These attributes belong to the individual tag, not the shared style.
4. Use **+ Metal component**, **+ Diamond component**, or **+ Gemstone component** to enter a mixed item. For example, 8g of 18K gold + 0.25ct diamond + 0.5ct ruby in one ring. Fine gold is calculated from metal components, not the full gross jewellery weight.
5. Choose up to eight optional **JPEG, PNG or WebP** photos (max 5 MB *per image*) while creating the item. Alternatively, open an existing tag and use **Upload photos**. Uploaded files are decoded and converted to metadata-free JPEG; image download requires an authenticated ERP session.
6. Search by tag, description, shared style, design, HUID, or refinery serial. Filter by metal, item type, custody and location; sort by weight, carats, date, tag, style, etc. Lists are **paginated**, so 500+ different rings can be explored without the old 500-row cap.
7. Open any item to see its pictures, stone/metal components, descriptive details, custody and latest movement vouchers. **Edit piece details** is audited; it does not silently alter quantities or ledger postings.

Images in local mode live in the `uploads/` directory (gitignored). **Back up this directory as well as the SQLite database.** Do not expose the prototype on the public internet.

### Optional private Supabase photo storage

The PostgreSQL schema for item details and photo metadata has been installed in SMD Supabase project `uvdsppbrlizdlgsncnvi`; see `sql/smd_erp_v05_item_details_images.sql`. The upload **objects themselves are NOT yet stored in Supabase**. Local mode works immediately.

For cloud deployment, create a private (not public) Supabase Storage bucket named `smd-item-photos` with `image/jpeg` content allowed and a suitable size limit, then configure the **server-only** variables shown in `.env.photos.example`: `SMD_PHOTO_STORE=supabase`, `SMD_SUPABASE_URL`, `SMD_SUPABASE_SECRET_KEY`, and `SMD_SUPABASE_PHOTO_BUCKET`. The backend will proxy reads through its authenticated route and will never put the secret in the browser. The separate SMD project and the application still need a tested database connection, persistent cloud storage, backup/restore policy, multiple-user permissions, and production hardening; do not add real sensitive inventory data yet.

## Functional modules

- Stock inward, bullion and loose metal splitting, mixed jewellery components, fine metal and diamond weights, physical stock counts, Jangad custody, stock reports and append-only movements.
- Party, location, loose diamond grading/certificate-reference register.
- Manufacturing job bags (one item, artisan issue → receipt; no multi-stage wastage/metal yield yet).
- Customer order drafts, multi-tag atomic reservations, cancellation before dispatch.
- INR/metal/diamond-unit double-entry journal, posting immutability.
- **v0.3:** supplier purchase receipt of a newly tagged stock item, automatically posting Inventory + (optional manually verified input tax) versus Supplier Payable.
- **v0.3:** dispatch a confirmed customer order, permanently recording the sale, moving tags to third-party ownership, removing reservations, and automatically posting Receivable, Sales, manual output tax, Cost of Goods Sold and the corresponding Inventory credit.
- **v0.3:** purchase and sales source-document registers; fixed the order, diamond-grading and manual journal form submission handlers.

**NEW v0.4:** Inventory-position matrix separates owned on-site, owned Jangad out, owned with Karigar, third-party on-site, third-party elsewhere and sold/historical stock. It computes metal-specific fine weight for mixed jewellery (without double counting component weight), distinguishes custody from ownership, reports reserved tags, and flags inconsistent location/custody assignments.

All monetary amounts and metal weights are calculated with Python `Decimal`, not floating point. The posted voucher must balance per unit. The existing records are immutable at the movement/audit, purchase receipt, invoice and journal level. Transaction-level posting rolls back all state changes on validation failure.

### Current constraints

This is **not ready for production finance or public internet access**. Tax amounts are **manually entered**, not based on certified live GST rules. Invoice records are accounting/prototype documents and are **not** legal e-invoices/IRNs. Individual purchases receive one new stock tag per receipt, while v0.9 also supports atomic supplier batches of up to 100 distinct tags; sales dispatch only supports tags with tracked source purchase costs. Sales returns/credit notes, multi-stage manufacturing costing, stone splits, hardware model-specific adapters, multiuser RBAC, certified statutory formats and fiscal lock/closing are still needed. Never upload sensitive real client or business data for this prototype.

## Optional Supabase PostgreSQL database

A **new separate SMD project** has been created, with the private schema installed. **Do not run the migration on the existing Bankverto database.**

1. Existing dedicated SMD project: `uvdsppbrlizdlgsncnvi` in Mumbai, created at $0/month. It is separate from Bankverto’s database. Free tiers can pause and do not include scheduled database backups.
2. The initial private `erp` migration is already installed in the SMD project. The repository retains [`sql/smd_erp_postgres.sql`](sql/smd_erp_postgres.sql) for local reproducibility. Do not reapply it without reviewing drift and migration history. This creates a private `erp` schema, server-only tables, source-record immutability triggers, and predefined locations. No `public` tables are created and the Data API roles get no access.
3. Create a dedicated PostgreSQL login with a strong password and **only** permissions on the `erp` schema. Do this in the new project's SQL Editor. For example, using a *secret password you generate and never commit*:

   ```sql
   create role smd_erp_app login password 'REPLACE_WITH_A_NEW_STRONG_SECRET';
   grant usage on schema erp to smd_erp_app;
   grant select,insert,update,delete on all tables in schema erp to smd_erp_app;
   -- Never grant create, truncate, owner or security definer privileges to the app.
   ```

   Configure the DB login via the project's **Connect** panel. Ensure TLS (`sslmode=require`), do not expose credentials in JavaScript, and prefer the session pooler for IPv4-only local hosts. The DB role is still a prototype-level service account; production authorization requires tenant isolation, real RBAC and RLS/approved access controls.
4. Install the optional PostgreSQL dependencies: `pip install -r requirements-postgres.txt`.
5. Set `SMD_DATABASE_URL` in the **server environment only** (see `.env.postgres.example`), then start the same FastAPI application. It uses PostgreSQL `SERIALIZABLE` transactions for business writes.
6. To migrate an existing local SQLite prototype database, take a copy, then run the **dry-run** script `python tools/import_sqlite_to_supabase.py path/to/smd_data.sqlite3`. Review counts, then run with `--apply` **only if the new SMD destination is empty**, with the server DB URL set. The script refuses a destination containing existing business records and uses a single atomic transaction.

**Status:** The new SMD cloud project has been created, the schema migration installed, and 25 tables verified with private schema permissions. The PostgreSQL application driver still has **not** been live-database verified. Existing Bankverto data and services have not been modified.

## GitHub: existing private repository

Source control is already established at
[formaexlabs/smd-jewellery-erp](https://github.com/formaexlabs/smd-jewellery-erp).
Clone or update this private repository for Windows builds. Do **not** create
another repository or run `git init` over the existing project.

```powershell
git clone https://github.com/formaexlabs/smd-jewellery-erp.git
cd smd-jewellery-erp
git switch main
git pull --ff-only
```

Never commit `.env`, `.sqlite3` data, `.pem` credentials, exports, customer data, or private Supabase DB URLs. The ZIP intentionally excludes these files and temporary caches. A full Git bundle accompanies this release if you prefer importing the prepared history.

## Testing, audit, backup

```bash
pytest -q
node --check static/app.js     # optional if Node.js is installed
python backup.py             # SQLite only, local copies; restore must be validated
```

See `docs/inventory-first-parity-plan.md`, `docs/supabase-project-status.md`, `docs/rea-evidence-and-parity.md`, `docs/research-and-roadmap.md`, and `docs/architecture-v03.md` for scope and limitations. This is an original software project with no paid runtime APIs.

### Manual backup containing local photos

Run `python backup.py` while using local SQLite mode. The script creates both a SQLite snapshot and a **ZIP containing the database and locally stored item photos**, with a SHA-256 manifest. The files remain unencrypted; store them privately and verify a restoration before relying on them. If using Supabase Storage for photos, cloud object backups must be arranged separately.


## GitHub publication v0.6

The connected GitHub integration cannot create a repository in this chat. The v0.6 archive includes **`publish_to_github_windows.ps1`**, which creates and pushes a private `formaexlabs/smd-jewellery-erp` repository using the official GitHub CLI (`gh`) after you sign in on your own PC. Run it from the extracted ZIP folder, or manually create an empty **private** repository on GitHub and then push with Git. The two existing Bankverto repositories must not be used. GitHub CLI authentication uses GitHub's own secure sign-in process; never paste tokens into the ERP or this chat.
