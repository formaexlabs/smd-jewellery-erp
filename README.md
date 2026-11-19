# SMD Jewellery ERP — new production foundation

This is a **clean rebuild** of SMD Jewellery ERP following the Zaveri Bazar / SJE+ functional specification. The former Flask/Python desktop experiments, fictional stock screens and prototype vouchers are not part of this tree. Their Git history is retained for recovery, but nothing here imports their implementation.

The approved transparent SMD navy-and-gold wordmark is the single reused application asset: `apps/operator/public/smd-logo.png`.

**Current deliverable:** secured organisation-scoped jewellery stock receipt, stock register, location transfer, append-only stock movement history, and a modern operator UI that displays only real database data. There is no demo data, simulated billing, imaginary metal balances, or false production-ready designation.

**Not implemented yet:** bullion lots, valued diamond/stone accounting, jewellery BOM attachment, jangad, manufacturing, monetary and fine-metal ledgers, invoice/GST, Excel migration, offline replication, RFID and installer. These will require their own transactionally complete modules before customer release.

## Prerequisites
- Node.js 22+ and npm
- PostgreSQL 16+ with a separately provisioned database and application login
- Manual SQL migration and bootstrap (never use production data for development)

## Run in a NEW, EMPTY development database
1. `npm install`
2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/db/001_foundation.sql`
3. Copy `.env.example` to `apps/api/.env` and populate `DATABASE_URL` and `SMD_ALLOWED_ORIGIN`.
4. Set `SMD_ADMIN_EMAIL`, `SMD_ADMIN_PASSWORD` (minimum 12 characters), `SMD_ORG_NAME` in your local environment; run `npm run bootstrap:admin`. Then clear the password environment variable.
5. In two terminals run `npm run dev:api` and `npm run dev:web`. Open http://localhost:5173.
6. Run `npm test` and `npm run build`. The PostgreSQL integration tests only run when explicitly configured as below.

A normal user cannot self-register, bypass login or create data without the required role. No remote services are provisioned automatically by this repository.

## Safety and release
This is **an initial production-oriented foundation, not production-ready business software**. See `docs/RELEASE_GATES.md`. It is intentionally not packaged into an EXE or deployed to customers. Do not migrate real books, open balances or inventory into this build.

## PostgreSQL integration tests (isolated database only)

Create a **separate disposable database named exactly `smd_erp_test`** and apply `apps/api/db/001_foundation.sql` and then `apps/api/db/002_stone_packets.sql` to that database. Set `SMD_TEST_DATABASE_URL` to a connection string whose database name is `smd_erp_test`, then run `npm test`. Tests deliberately retain records in that disposable database so append-only audit invariants remain intact. Destroy and recreate the entire test database between suites as desired. **Never point tests at a customer or production database.** If `SMD_TEST_DATABASE_URL` is absent the database suite reports a skip rather than implying success.

## Operator access (first release)
- The first administrator is created once through `npm run bootstrap:admin`.
- An administrator can open **Team & access** to create a password-based operator and choose `ADMIN`, `STOCK_OPERATOR` or `VIEWER`. There is no public signup or automatic email delivery.
- Each operator can use **My account** to change their own password. Other sessions are revoked when that password changes.
- Administrators can deactivate/reactivate users. Deactivation also invalidates existing sessions; the final active administrator cannot be deactivated or demoted.
- This early release allows one organisation per user email. Multi-organisation sign-in and any invitation workflow will require their own security design.

## New loose-stone packet workbench

Apply `apps/api/db/002_stone_packets.sql` after `apps/api/db/001_foundation.sql` on a **new dedicated database**. The stone packet register tracks natural or lab-grown diamonds, coloured stones, and simulants. It supports authenticated packet receipts, exact 0.001ct weight, integer pieces, audited relocation, split and merge with conservation and source retention. Certified single stones cannot be split or merged.

This module is **unvalued** and does not post purchases, invoice revenue, karigar issues or jewellery BOM allocations. It must not be used for live financial stock before the accounting and valuation stages are finished.
