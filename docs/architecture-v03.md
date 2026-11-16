# Architecture, invariants and acceptance gates — v0.3

## Data flow

```text
Browser (same-origin session + CSRF; no direct database access)
   ↓ HTTP (FastAPI; loopback developer mode)
Auth / order / receiving / dispatch / job work / reporting services
   ↓ atomic transaction, Decimal validation
SQLite (default) OR dedicated server-owned PostgreSQL schema `erp`
   ├── stock `items` + `components` → immutable stock movements
   ├── supplier `purchase_receipts` → cost basis → GL voucher
   ├── customer `sales_orders` → `item_reservations` → `sales_invoices`
   └── immutable audit events + balanced, unit-specific journal lines
```

## Tested sequence

1. Define a supplier and INR ledger accounts (inventory asset, supplier payable, optional input tax asset).
2. Receive one tagged stock item with a purchase receipt and explicit cost/tax. Create the item, movement, payable and balanced voucher in the same transaction.
3. Optionally issue a manufacturing job bag to an artisan and receive the same stock tag back. (No raw-material conversion or wastage yet.)
4. Define a customer; quote a tagged stock order; confirm to reserve all tags atomically. Reserved tags cannot be transferred, cut or issued to a job bag.
5. Dispatch the confirmed order: require each tagged item to be own stock and have source cost; post receivable, sales, manual output tax, COGS and inventory simultaneously; mark sold and move to the dispatched external location; release reservations. A dispatched order cannot be cancelled or double-dispatched.

## Safety invariants

- `Decimal` quantities in decimal strings; INR limited to two decimal places, other journal units to four.
- Each voucher balances independently for its unit, with no cross-metal offsetting.
- Each received purchased item has one unique source receipt; each dispatched item has a unique source invoice line.
- No item is sold if third-party owned, not in own custody, not reserved for that order or has no known purchase source cost.
- Reserved stock is exclusive across all confirmed orders; separate committed write transactions prevent partial reservation.
- Source records, movements, audit events and posted ledger vouchers are append-only by database triggers.
- Sales and purchasing have no automatic regulatory GST treatment: tax inputs must be verified externally.
- Server credentials are never distributed to the browser. PostgreSQL uses a dedicated private schema; `anon` and `authenticated` Data API roles have no access.

## Important untested assumptions

- The optional PostgreSQL path has not been exercised against an actual isolated SMD database. The PostgreSQL schema is initial compatibility DDL, **not** a full tenant/RLS production deployment.
- Current purchases do not support batch costs, manufacturing yield allocations, landed freight, serial-number authenticity or partial unit delivery.
- Gross-weight stock is physically recorded in grams; the manual INR journal does not yet include metal commodity postings automatically.
- Multi-user authorization, branch closures, external integrations, e-invoicing, material issue/return and financial year locks remain future work.

## Further build priorities

1. Multi-material BOM, manufacturing department process states, input/output fine-weight reconciliation and approved yield variance.
2. Partial and serialised purchase batches, cost layers, AP/AR party subledgers, settlements and refunds.
3. Legally reviewed statutory invoice documents, tax engine, return/credit notes, delivery challans and official integration contracts.
4. True multi-user auth, RBAC, enforced company/branch isolation, RLS verification, backup and restore drills.
5. Postgres live test and a separate private GitHub repo/deployment pipeline.
