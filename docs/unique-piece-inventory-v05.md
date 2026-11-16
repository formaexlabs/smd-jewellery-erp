# Unique-piece inventory, photos and filtering — v0.5

## Your client's rule

> “If I have 500 rings, each and every are unique; none of them are the same.”

**Implementation:** Every finished `JEWELLERY` record has exactly `pieces=1` and a **unique physical stock tag**. A style/SKU is a grouping label, not the identity of a piece. This means 500 rings require 500 separate stock records, even if 100 are from the same design. The system rejects a duplicate tag and any jewellery creation requesting more than one piece in one record.

**Example (illustrative, not live stock):**

| Unique tag | Shared style | Exact gross | Purity | Size | Finish | Photos |
|---|---|---|---|---|---|---|
| RING-0001 | CLASSIC-22K | 5.2500 g | 91.6000% | India 12 | Polished | Individual images |
| RING-0002 | CLASSIC-22K | 5.3700 g | 91.6000% | India 14 | Matte | Individual images |
| RING-0003 | DIAMOND-HALO | 7.1250 g | Component-based | India 11 | Stone set | Individual images |

## How a staff member records stock

Open **Stock inventory → + Add unique piece** and:

1. Enter **unique stock tag**, **style/SKU** (may repeat), **description** and **item class**.
2. Enter precise gross weight, primary metal/purity or mixed-material components, diamond carats, and a location.
3. Enter the piece's **design code, size/size standard, collection, jewellery type, finish, hallmark/HUID, notes and making charge**. For bullion, enter refinery brand and serial; for loose certified stones, use the separate Diamond grading action after creation.
4. For multi-material jewellery, use **Metal component**, **Diamond component** and **Gemstone component** buttons; total carats of diamonds must reconcile with the item's diamond carat declaration.
5. Select **up to eight photos**. The server validates JPEG/PNG/WebP, max 5 MB per file, re-encodes them to sanitized JPEG, and permits retrieval only to an ERP-authenticated session. A photo can also be attached after creation by opening the stock record.
6. Review individual item details, component breakdown, photos, custody and movement history in **Open piece**.
7. Use **Edit piece details** to change descriptive attributes. Edits are recorded in audit history; core weight/ownership/ledger movements are not silently rewritten.

## Stock types covered

- **Finished jewellery:** one row per piece, with shared style grouping and per-piece gold/silver/platinum, stones, size, hallmark and photos.
- **Bullion bars:** unique bar tag, weight/purity, manufacturer and refinery serial; bar splitting creates another uniquely tagged stock unit.
- **Loose metal lots:** lots with gross/fine weight, distinct from serialized finished pieces.
- **Loose diamonds:** carats, grading/certification profile and per-tag photos. Other gems are supported as item kinds and composite components but a full gemological register remains planned.
- **Manufacturing/approval:** stock can change custody while preserving ownership; sold item history persists.

## Finding items quickly

The stock page performs paginated server-side searches by **tag, style, description, design code, HUID, or serial**. It filters by **stock type, metal, custody and location**. Sorting includes **creation date, tag, SKU, jewellery type, gross grams, fine grams, diamond carats, location and custody**. Numeric weights are sorted as numbers rather than strings. Each row includes a cover photo if available.

## What is not yet built

- Bulk Excel/CSV import for hundreds of individually tagged pieces, and bulk photo-to-tag matching.
- Barcode/QR thermal label printing, USB scanner integration and label reconciliation.
- Photo deletion/version approval workflow, face/condition grading, duplicate visual detection, and bulk price updates.
- A publicly deployed app with hardened multiuser permissions and end-to-end Supabase photo storage/backup. The **private schema migration is applied** to the SMD Supabase project, but the application is not yet connected to it; cloud photo bucket configuration and production authentication remain incomplete.

## Security and backup

Local photos are saved outside the static web directory and are not accessible without login. Local `python backup.py` produces a database-and-photos ZIP with a manifest, which still needs an encrypted offsite copy and a tested restore. Supabase photo mode is optional and should only be activated with a **private** bucket and server-only credentials; it has only been checked with mocked transport tests, not with live cloud storage.
