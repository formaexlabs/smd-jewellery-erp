# SMD ERP — inventory-first SJE Plus functional parity plan

This is an original implementation of publicly documented jewellery ERP workflows, not a copy of SJE Plus's proprietary code. No unverified claim of 1:1 parity is made. The priority is traceability of stock **before** attempting a broad ERP clone.

## Stock truth model

Every item needs: its identity/tag, material and characteristics, weight (gross/fine/carats), ownership, physical location, custody, reservation/commitment, costing basis, and an immutable movement/voucher history. Ownership, physical possession and reservation are **independent axes**.

A single `inventory_units.current_status` is insufficient to represent customer-safe-keeping, incoming approval, outward Jangad, artisan job-work, and own showroom stock simultaneously.

## Functional rollout order

1. **Inventory and custody (highest priority)** — item/SKU and party masters, gross and fine metal weights, mixed-metal jewellery components, certified stones, serialized/loose lots, bar split/merge, barcode labels, purchase inward, inter-location transfer, third-party vs owned stock, Jangad in/out, safe custody, Stock Tarij by location, discrepancy investigation, reconciliation reports and immutable movements. v0.4 implements an inventory custody/ownership matrix; barcode and advanced reconciliation remain incomplete.
2. **Manufacturing and Karigar control** — production BOM, multi-stage job-bags, department/floor movements, metal and stone issues and receipts, byproducts and recoveries, weighted assayed purity, fine-loss accounting, rework and quality checks, department WIP, labor charges, original order links and progressive costing. v0.4 has a single-item one-stage job bag only.
3. **Sales and purchases integrated with stock** — orders/quotations, reservations, approvals, invoicing, partial deliveries, returns, exchanges, credits, purchases and supplier settlements, location-aware dispatch; v0.4 supports basic purchase receipts and sale dispatch only.
4. **Accounting and compliance** — balanced INR and metal journals, customer/supplier metal balances, cash/bank, tax (out of scope) rate determination and invoices, tax invoice numbering, approved returns, period close and lock. v0.4 does **not** produce certified tax (out of scope) invoices or live e-Invoices.
5. **Operations** — role-based permissions, multi-store/branch, stock counts requiring countersignature, barcode scanners/weighing scales, backups/restore drills, exports, reports and alerts, process analytics.
6. **Functional parity research** — compare each documented SJE Plus operation with an authorized reference recording/demo, write acceptance tests, and avoid assumptions about undocumented internal behavior.

## Immediate next engineering milestone

Implement a controlled **stock transfer + Jangad return + Tarij discrepancy workflow** end-to-end, including accounting for partial returns and raw material quantity preservation. Do not declare parity until the behaviors are observed and independently tested.

## Production blockers

- Privileged single-user prototype authentication; no approved multiuser authorization/RLS model.
- PostgreSQL SQL migration deployed separately from local SQLite tests; Supabase live app connection and end-to-end testing are not complete.
- Inventory weights remain text in persistence (validated by API); database-level decimal precision, foreign key policy and invariants need hardening before real business data.
- No configured scheduled backups, disaster recovery, branch closing, physical supervisor approvals, or tax rule validation.
- Cloud runtime and TLS deployment not established. The FastAPI development server must remain localhost-only.
