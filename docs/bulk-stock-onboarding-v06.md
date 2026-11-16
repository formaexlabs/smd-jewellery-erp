# SMD ERP v0.6 — bulk stock onboarding and sorting

## Unique stock identity
Every finished jewellery unit has a unique `tag`; design/SKU may be repeated. Importing 500 rings produces 500 inventory records, not one quantity-500 record. Every import runs a preview and a single database transaction, so a duplicate or invalid row prevents **all** records being inserted. Import data is *opening stock only* and does not create a supplier bill, GST calculation, purchase value or source of legal title.

## Spreadsheet import
1. Sign in as owner or manager. Open **Stock inventory → Bulk CSV / Excel**, then download the supplied CSV template. You may open that CSV in Excel and save as CSV or XLSX.
2. Create **one row for each unique piece**. Required: `tag`, `sku`, `description`, `kind`, `metal`, `purity`, and `gross_g`. Use uppercase vocabulary such as `JEWELLERY`/`GOLD`/`91.6000` for 22K916.
3. Add optional `detail_*` columns for design, ring size and HUID. Add `class_*` columns for metal colour, form, jewellery style and diamond sorting. For mixed jewellery use `components_json` with a JSON array of individually measured metal/diamond/gemstone components; make `diamond_ct` equal the total diamond components.
4. Preview the sheet; fix every validation error. Confirm import, then verify stock positions and photo mapping. Maximum 2,000 rows and 5 MB per import. Formulas are rejected, not evaluated.

### Example

| tag | sku | description | kind | metal | purity | gross_g | pieces | detail_design_code | detail_size_label | class_metal_colour | class_jewellery_style |
|---|---|---|---|---|---|---|---:|---|---|---|---|
| RING-0001 | BRIDAL-22K | One-of-a-kind ring | JEWELLERY | GOLD | 91.6 | 5.3500 | 1 | BRIDAL-22K | 12 | YELLOW | BRIDAL |
| RING-0002 | BRIDAL-22K | One-of-a-kind ring | JEWELLERY | GOLD | 91.6 | 5.6200 | 1 | BRIDAL-22K | 13 | YELLOW | BRIDAL |

*Illustrative test data. HUID values must never be invented or inferred.*

## Photo ZIP matching
Open **Stock inventory → Match photo ZIP**. Put photo files directly inside a ZIP, not subfolders. Use `RING-0001.jpg` for the first image, and `RING-0001__2.png` through `RING-0001__8.jpg` for additional images. The tag must match an existing stock tag. The preview shows missing tags and over-limit attachments; import applies only if every match is valid. One ZIP supports 100 image files, 32 MB compressed and 64 MB expanded; split large photo collections into multiple batches. JPEG, PNG and WebP are decoded and re-encoded privately with metadata stripped. Photo uploads should be backed up independently of the database. Supabase Storage needs a private bucket and server-side secret configuration; it is not automatically enabled by the SQL migration.

## QR labels
Filter inventory, then choose **Print page tags** or open an item and choose **Print QR label**. The resulting HTML sheet includes a scannable QR encoding `SMD-STOCK:<tag>`, item description, gross weight, purity description, size and design. Print using Ctrl+P and configure your printer's paper dimensions. No price, owner information, or sensitive database ID is embedded in the QR payload. Scanner software should resolve the tag through the authenticated ERP rather than trust the printed label as proof of ownership.

## Detailed sorting
- Gold: material form, metal colour, recorded fineness in parts per thousand, jewellery style, raw/WIP/finished state, location, weight ranges, SKU and custody.
- Diamond: recorded 4Cs (carat weight, colour, clarity, cut), shape, natural/lab-grown/unknown origin, recorded treatment and certificate details. Loose-stone certificates are **not verified** by this application.
- Finished jewellery: piece tag, shared design, product type, size, setting style, style/collection, component material breakdown, location, custody, ownership and reservation status.

Purity grade labels are *descriptive calculations from a recorded purity value*, not proof of BIS hallmarking. GIA and BIS grading terminology informed the classifier, not an automated assay or lab certification process.

## Security and current limits
- Authenticated endpoints and CSRF checks protect imports and label/photo retrieval. Owners and managers can apply bulk imports.
- A transactional import cannot be undone automatically; correct errors through audited reversals in a future release.
- Photo ZIP storage is private. An interrupted cloud upload can leave a private orphaned object; storage reconciliation and cleanup are still required before public deployment.
- Inventory source document authentication, valuation, GST-compliant invoices, barcode scanner hardware, production backup/restore and role-based review workflows remain incomplete.
- In a shared-office deployment, use HTTPS and strict server-side permissions; the current app remains a local development prototype.

## Research references
- Bureau of Indian Standards: https://www.bis.gov.in/hallmarking-overview/hallmarking-faqs/hallmarking-faq/?lang=en
- GIA 4Cs: https://www.gia.edu/FAQ/gia-faq-analysis-grading-4cs
- GIA grading report details: https://4cs.gia.edu/en-us/types-gia-reports/
