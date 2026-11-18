# SMD Jewellery ERP v0.9 — Desktop software and deeper operations

This is an **original independent jewellery ERP**, not vendor software or an exact copy of undocumented internals. These workflows still require acceptance testing with the client's actual operating procedures. **Use fictional stock and transactions in the current development build.**

## Requirements taken from the four user screenshots

| Named screenshot | Development decision | Status |
|---|---|---|
| Let's Also Add These | Deepen multi-stage manufacturing, advanced stock reconciliation, accounting, and purchasing/sales | New guarded workflows implemented; complete commercial parity still outstanding |
| Remove These | Remove GST/statutory compliance and employee/HR management from feature roadmap | Removed from planned UI; historical schema fields retained for compatibility; login/audit retained |
| Aboute This I Want To Build A Software Not A Website | Desktop application, not hosted website/cloud deployment | Native WebView2 shell/source launcher on Windows; **EXE build recipe, not a compiled Windows installer** |
| Let's Go Deeper Into Each And Perfect Them | Improve existing 12 inventory and financial modules rather than superficial menu entries | Regression checked; more work remains and is itemized below |

## A. Launch as desktop software

1. On a Windows computer, install Python 3.10+ and ensure Microsoft Edge WebView2 Runtime exists.
2. Unzip this source distribution to a local folder.
3. Run `start_desktop_windows.ps1` (from PowerShell). It installs local Python dependencies and opens an **SMD Jewellery ERP desktop window**. The embedded WebView2 window renders the local ERP interface; **no public website or hosted server** is involved.
4. On first launch, provide a strong owner password twice through the desktop dialog. Sign in as `owner`.
5. Local data directory is `%LOCALAPPDATA%\SMD Jewellery ERP`, containing `smd.sqlite3` and `photos/`. Subsequent launches preserve your inventory and photographs.
6. **Do not rename or delete the data directory.** Run a backup frequently using the supplied backup tool in the same environment and confirm restores to a separate test folder.

### Creating a native Windows EXE distribution

The source ZIP contains `build_windows_desktop.ps1`. Run this **on Windows**; PyInstaller creates `dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe` together with its dependencies. Keep the whole output folder when distributing. No Windows executable was compiled in the Linux development sandbox, and the installer is **not code-signed or security-audited**.

Native window limitations: the UI uses a local embedded WebView; it is a desktop program, not a rewrite with native Windows widgets. Barcode scanners configured as keyboards should work in the input field. Windows WebView2 has device API and popup variations, so serial scales, cameras and printer previews **must be tested with actual equipment**. In-app print dialogs use the Windows printer driver.

Historical note: earlier builds included `start_unix.sh` for a loopback browser UI. That competing launcher has since been retired. For development-only API tests, use the current repository README with a disposable `SMD_DB_PATH` and an explicit loopback `uvicorn` command. Windows desktop packaging remains separate.

## B. Multi-stage manufacturing

- Choose **Production stages → New route**; select a unique company-owned in-stock piece, production number and 2–12 ordered stages (e.g. Casting → Polishing → Setting → QC).
- On each stage, record a confirmed *input gross weight* (carried from the previous stage), *returned item gross*, *recovered metal*, *process loss*, *labour estimate* and remarks.
- The stage can complete only if `input = returned + recovered + loss` at four-decimal gram precision. Each stage must finish in order. The original item cannot simultaneously be reserved for sale, transferred, split or issued on a separate Karigar job while this route is open.
- All evidence and actor decisions are logged. The final stage is blocked if returned gross differs from the current booked stock gross. The existing stock item's weight, components and cost are **never silently changed** by these measurements.

**Not yet covered:** Additional issued material, mixed-metal consumption, stone lots used, design-to-bill-of-materials, yield reconciliation, departmental wages posted into inventory costs, production loss account posting, rework approvals and actual manufacturing equipment readings. This is a controlled stage-history foundation, not a finished manufacturing accounting engine.

## C. Physical stock discrepancy review

1. Open **Stock Counting**, select a vault/showroom and scan tags.
2. Close the count. The expected list from count creation and the scanned list are compared; the software creates missing and unexpected cases **atomically**.
3. Open **Discrepancy review**. A permitted owner can mark an anomaly *Investigating*, *Escalated*, or *Reviewed — no adjustment* with a reason of at least 15 characters.
4. Identity, recorded movements and reviewed decisions are protected against editing/deleting. No review action alters stock ownership, weights, valuation or physical location.

**Not yet covered:** A fully controlled two-person approval workflow, recount cycles, value-based loss authorization, inventory quantity/weight adjustment voucher and signed offline scan devices. These need separate well-audited workflows to avoid writing arbitrary jewellery discrepancies into the books.

## D. Internal accounting improvements

- **Cash settlements**: record customer money received or supplier money paid, selecting the relevant bank/cash and receivable/payable INR accounts.
- **Trial balance**: calculate debit/credit balances from immutable voucher lines. INR, gold fine grams, silver fine grams, platinum fine grams and diamond carats are never added together.
- **Source-cost valuation**: only pieces with a posted purchase source are valued. Unvalued imported opening stock remains clearly labelled **UNVALUED**.
- **Trading summary**: shows recorded net purchase costs, sales subtotals, cost of goods sold, and gross margin **before overhead**, without claiming net profit or statutory compliance.

**Not yet covered:** Payment allocations against individual invoices, combined cash-and-metal party accounts, foreign currencies, depreciation/expenses, exchange-rate gains, period close and reversal approvals. Neither a party cash receipt nor a generic voucher is a GST-compliant invoice.

## E. Supplier batch purchasing and sales

- Existing individual supplier purchase receipts remain available with full jewellery, metal and gemstone component entry.
- New **Supplier Purchases → Receive batch of tagged pieces** accepts 1–100 individually tagged pieces with their own recorded costs, supplied in `TAG|SKU|description|kind|metal|purity%|gross_g|diamond_ct|cost INR` columns, one row per piece.
- Each new piece gets its **own source purchase receipt, stock-movement log and balanced INR journal voucher**. All writes happen in one database transaction, so a duplicate or invalid item rolls back the **entire batch**.
- Existing customer orders reserve each unique item and the existing dispatch workflow posts revenue and sourced cost of goods sold.

**Not yet covered:** Full goods returns, refund/credit notes, partial shipments, invoice allocation, tax statutory forms, metal settlement, warranties/repairs, supplier credit/debit notes and complete omnichannel POS. These are deliberately not claimed as complete.

## F. Current depth of the pre-existing features

| Business module | Depth today | Important remaining acceptance work |
|---|---|---|
| Unique-piece jewellery inventory | Separate tag for every physical jewellery piece; style code can repeat | Ownership changes, repair/rework genealogy and strict tag lifecycle |
| Private item photos | Multi-image upload and private authenticated retrieval | Verified mobile image capture, image backup/restore and permissions |
| Bulk spreadsheet import | CSV/XLSX preview, duplicate checks, atomic apply | Vendor mapping presets, large-file streaming and all row-level diagnostics |
| Detailed filtering and sorting | Gold fineness/colour, stone 4Cs, size, design, holder, custody, gross/fine weights | Saved custom filters, multi-key sorting and export access policies |
| QR & barcode labels | Individual Code128/QR and sheet/thermal templates | Printer calibration, label durability and actual scan-back tests |
| Party-wise Jangad custody | Multiple unique tags per voucher, partial returns and cross-party transfers | Overdue reminders, signed acknowledgements, evidence photos and approval gates |
| Gold and fine-metal inventory | Separate gross/fine weights, metal form and source purity | Production alloy conversions, verified assay and certified loss recovery |
| Diamonds/gemstones | Per-piece and component grading data, certificates as references | Parcel/sieve lots, trustworthy external verification and stone matching |
| Physical stock counting | Frozen expected tags, scans, variance reports + v0.9 review cases | Approved stock adjustments and multi-person verification |
| Karigar and production | Single-step external job bag and v0.9 internal stage routes | Unified material issue/consume/return ledger and job-specific costing |
| Purchases and sales | Supplier source cost, multi-tag sales reservations/dispatch, atomic purchase batches | Supplier/customer returns, partial invoicing and settlements by invoice |
| Accounting and reports | Balanced source journals, inventory positions, cash settlements, trial balance | Full monetary/metal subledger, allocations, reversals and period control |

## G. What must happen before the client stores real jewellery data

- **Backups:** Repeat actual backup AND restore, including photographs, verify checksum consistency and practise recovery on a second machine.
- **Access control:** Add secure local account lifecycle, session expiry checks, audit reviews and per-operation permissions without adding an HR/employee-management module.
- **Device acceptance:** Read real serial-scale sample frames, test scanner/QR quality, print and scan labels, weigh against calibrated references and record operator sign-offs.
- **Data quality:** Reconcile representative gold, silver, diamond, mixed jewellery, bullion and 500-ring scenarios with the client's real records.
- **Operational controls:** Fix the remaining return, correction, multi-material production and period-close workflows before production use.

## H. Supabase vs desktop

A dedicated SMD Supabase schema was created in prior releases. The **desktop does not connect to it automatically**; it always defaults to private local SQLite and photos, so the software works offline. `sql/smd_erp_v09_desktop_operations.sql` is an **optional prepared migration only, NOT applied**. Multi-computer stock sharing/remote sync is a separate engineering project and should not be simulated by pointing several desktop clients at one untested database.
