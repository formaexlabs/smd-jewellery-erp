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
