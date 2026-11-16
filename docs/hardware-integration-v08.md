# SMD ERP v0.8 — Barcode scanners, weighing balances, and label printers

**Status:** Working development implementation with 47+ automated backend tests; no physical scanner, weighing scale or thermal printer has been supplied for verification. Not certified for trade-metrology, compliance or high-value operational stock. Use test items until the client's equipment has been accepted on-site.

## A. Barcode and QR scanning

1. Start ERP locally (`127.0.0.1:8000`) or through a correctly secured HTTPS environment, and sign in.
2. Open **Hardware station** from the sidebar.
3. Connect a **USB HID keyboard-wedge scanner**, configure it in its vendor's utility to type decoded text followed by **Enter/CR**, focus **Barcode / QR text**, and scan an individual tagged piece.
4. The ERP looks up that **exact** tag and displays its kind, description, gross weight, location and current custody. Duplicate tags are rejected within a scan batch. Scanner input is never accepted as proof that an item is owned, available or physically present.
5. Scan more tags (up to 250 per batch). Click **Issue these pieces on Jangad** to prefill the tagged-issue voucher; the server still checks ownership, availability, reservations, party and voucher validity before changing stock.
6. Or choose an open **Stock Counting** session, then click **Record scanned tags into count**. The count API logs each tag independently and reports per-tag failures. Review the count variance: a scan is not proof of correct metal content or value.
7. Optional: **Start phone camera** scans SMD QR / Code128 labels if the browser supports the Barcode Detection API and camera access is granted. Camera images stay on the device; no video uploads are performed.

**Encoded label formats**: QR contains `SMD-STOCK:<TAG>`; linear Code128 contains `<TAG>` alone. The scanner accepts either. Tags are case-normalized and validated; each individual finished jewellery piece retains its own unique tag. Non-SMD/public barcodes are not automatically converted to inventory records.

**Browser support:** A basic USB keyboard scanner works wherever a normal keyboard works. Camera-based detection uses `BarcodeDetector`, which is not universally supported. Use a compatible browser on HTTPS or localhost; otherwise use the USB scanner input field. Camera decoding requires no third-party JavaScript or cloud image-recognition API.

## B. Digital jewellery weighing scale

1. Use a scale with a documented **ASCII serial output protocol**, exposed over RS-232/USB-serial. USB HID-only scales, proprietary Bluetooth scales and devices that require manufacturer drivers or control commands are **not** automatically supported.
2. If needed, install the manufacturer's USB serial driver. Use a browser with **Web Serial** support (typically desktop Chromium-based browsers) on a secure origin (`https://...` or `http://127.0.0.1`). Physical devices have **not** been tested here.
3. In **Hardware station**, select the baud rate specified by the scale manual (9600 default), choose **Connect scale**, and select the connected port in the browser permission dialog. Current format is 8 data bits, no parity, one stop bit and line-delimited ASCII readout; baud-rate options include 2400, 4800, 9600, 19200, 38400, and 115200.
4. Supported example readouts: `ST,GS,+0005.250 g`, `S S 5.250 g`, `5.250 g`, `0.005 kg`. All readings must have an **explicit g or kg unit** and an unambiguous decimal number. Negative, zero, multiple measurements or non-gram units are rejected. `ST` is parsed as a protocol's “stable” indicator; this is an inference for supported formats, **not independent verification** of stability or calibration.
5. To **verify an existing item**, scan its tag, choose the item from the dropdown and click **Capture & compare to inventory**. Review the confirmation showing the raw frame and booked gross weight. An authenticated, CSRF-protected request records an immutable observation including operator, tag, raw frame, measured grams, booked grams, difference, tolerance, reported stability, and time.
6. The default tolerance is **0.0200 g**, editable from 0 to 1 g. This is a **UI comparison tolerance**, not a legal or metrological standard. A mismatch raises a visible flag for review; neither a match nor a mismatch edits the booked weight or its components.
7. For **new stock**, click **Use stable reading for a new piece**. A server-validated stable frame can prefill the new item's gross grams after a separate confirmation. Check the calibration, ring identity, metal/stone components, and all other fields before saving.
8. Click **Disconnect** when done. You can paste a scale frame manually for demonstration; operator-supplied text is not instrument-authenticated. Do not use manually entered readouts as independent weighing proof.

**Important:** Only the line-oriented generic serial profiles above are implemented. Real weighing instruments may emit vendor-specific frames, require polling or a USB HID protocol, use nonstandard data framing or transmit multiple values. Their exact manufacturer/model and output samples will be needed for a tested adapter. A production deployment should maintain calibration records, operator approvals, and device trust policies.

## C. Jewellery tag / thermal printer

1. Scan the tags to print in the **Hardware station**, or use the current Stock Inventory catalogue page as the source.
2. Select a template: **A4 sheet (3 columns)**, **60 × 40 mm thermal**, or **50 × 30 mm compact thermal**. Choose 1–5 copies per tag, with a maximum of 100 distinct tags per print batch.
3. Click **Open print-ready labels**. The browser opens a new authenticated, server-generated print preview with the item tags, descriptions, gross grams, size and Code128 barcode. A4 and 60 × 40 mm also display QR; compact 50 × 30 mm prioritizes the linear barcode to fit its limited area.
4. Press **Ctrl+P**, select the client’s printer driver, choose *Actual size / 100%*, disable browser header/footer printing, and match the label-stock paper size. Print one test label first; scan it back into the ERP and verify the item tag.

The ERP **does not** push printer commands to a thermal device, bypass printer setup, or claim compatibility with a particular brand. Browser/OS print-driver support is the intended integration. Some drivers override CSS `@page` size or introduce margins, so on-site alignment/calibration is essential. SVG barcodes and QR images are locally rendered through authenticated ERP endpoints, without external label-generation services.

## D. What was automated-tested, and what is not yet proven

Verified in automated tests:

- Exact authenticated scanner lookup; SMD QR prefix normalization; unknown tag / invalid tag response.
- Scale-frame parsing, explicit units, stability indicators, invalid-unit/ambiguous/negative/zero rejection.
- Operator-confirmed compare-and-record for both matching and mismatched readings; stock gross weight preserved; append-only weighing event and audit entry.
- Authentication/CSRF enforcement and immutable backend records.
- A4, 60×40 and 50×30 print templates, copy count, tag uniqueness, and authenticated barcode/QR endpoints.
- Existing inventory, Jangad and stock-count regression suite.

Not verified without hardware or a supported browser test environment:

- Actual scanner keystroke timing or camera permission/decoding on an employee device.
- Real weighing instrument's serial framing, baud configuration, stability marker and calibration.
- Real label printer alignment, print fidelity and scannability across stock sizes.
- Fully deployed FastAPI-to-Supabase runtime, cloud backup/restore and multi-employee access control.

## E. Supabase schema

`sql/smd_erp_v08_hardware_weighings.sql` has been applied to the **dedicated SMD project** `uvdsppbrlizdlgsncnvi`; the PostgreSQL project has **29 ERP tables**. The private `erp.scale_weighings` table is append-only and has no anonymous or ordinary authenticated Data API read privilege. The production application is **not connected end to end** and should not hold real business stock until all security and operational checks pass.
