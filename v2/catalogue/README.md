# v2 catalogue module — isolated facts, not posted stock

The catalogue is **optional, per-tag descriptive data** in the disposable v2 SQLite pilot. It does not replace the transactional `v2/persistence/jangad_store.py` custody ledger. The ledger remains authoritative for legal owner, current holder, fine gold grams, total diamond carats, recorded cost and Jangad states.

## Current tables

- `catalogue_profiles`: one optional profile per `(tenant_id, tag)`. Stores declared jewellery classification, category, metal, purity, design, collection, optional gross/net grams, location, hallmark reference and a *summary* of recorded diamonds. Absence is NULL and is never treated as an inferred 22K/0 ct/value.
- `catalogue_photo_manifest`: private media **metadata only**, including source digest, media type, size and internal private storage key. A unique partial index permits one primary photo per piece, with zero or more detail photos. The unauthenticated snapshot exports **only** `RECORDED_PRIVATE` presence or `NOT_RECORDED`—never the key, private bytes or an unverified URL.

The sample generator explicitly adds **fictional, labelled** categories and sample grades only to its brand-new disposable SQLite database. It does not import the actual SMD database, customer photos, hallmarks, certificates, weights or locations.

## Domain boundaries to preserve

- Per-article catalogue edits must never change legal ownership, Jangad custody, material account balances, book costs or an accounting journal merely by editing a product description.
- Gold material movements, mixed-stone BOMs and karigar accountability require independently reconciled quantity evidence. Gross weight, fine gold, net weight and stone components cannot be inferred from one another in the UI.
- Diamond summaries are *not per-stone identities*. Production work requires `stone_components` and parcel-level source relationships, individual carats, shape, cut, colour, clarity, origin, certification evidence and split/merge audit.
- Stock location is separately recorded; holder/custody does not prove the physical tray, counter or safe.
- A certificate number or HUID is **unverified text** until evidence has been independently checked; never label it a verified report from this field alone.
- Secure local photo capture needs owner/operator authorization, validated actual image bytes, content hashes, private encrypted storage, authenticated short-lived thumbnails, a source photo and full backup/restore verification. The current pilot **does not implement** those operations.
- When data scales beyond the bounded offline snapshot, filters and sort keys must move into tenant-scoped, parameterized SQLite queries with suitable indexes and stable pagination before customer use.

## Integration constraints

Keep the catalogue inside `v2/` until the authenticated Windows process/query boundary, tenant isolation, safe local migration and verified backup chain are complete. Never expose the static fictional Vite preview or any customer dataset on the network. `main` and the legacy Windows installer remain untouched by this module.
