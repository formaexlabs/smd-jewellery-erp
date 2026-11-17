# Desktop navigation and zero-charge custody issues

## Two operator workspaces

The Windows/local ERP now groups existing routes under two sidebar workspaces:

- **Jewellery Inventory:** stock register, item photographs/components, metals and
  diamonds, issuing tagged pieces, stock counts and reconciliation, full tag
  lifecycle and movement history, barcode/scale/label workbench, locations.
- **Accounting:** purchases, orders, invoices, returns, Jangad custody
  register (outstanding pieces, returns, transfers and vouchers), manufacturing
  job bags and production stages, accounts/settlements, imports/reports, parties.

The Home page remains a separate quick-start shortcut. Inventory still includes
its import action; Accounting > Imports & reports offers an import shortcut to
the very same stock-import form. There is **one shared underlying transaction
and item state**, not duplicated stock or Jangad databases.

## Returnable issues at ₹0

Use **Jewellery Inventory > Issue pieces to parties**. Enter a unique issue
voucher, the recipient, unique stock tags (up to 250), and a purpose:

- Returnable Jangad
- Exhibition
- Event or display
- Sample
- Customer approval
- Other returnable issue

An optional expected return date and instructions may also be recorded.

Every physical issue is deliberately **returnable and zero charge**. The
backend refuses non-zero `charge_inr`, `returnable=false`, and unrecognized
purposes; a paid sale or permanent complimentary giveaway must be handled by a
separate reviewed accounting/disposal workflow, **not** this issue endpoint.

Issuing is a custody transition, not a sale. It retains each item's
original cost and **OWNED** legal ownership, uses the unique tag (not an
anonymous batch count), leaves revenue/receivable and ledger balances alone,
and records the external holder as `JANGAD_OUT`. Returning a subset clears
only those items. A direct party-to-party transfer inherits the original
purpose and expected return date for each outstanding tag.

**₹0 charged is not ₹0 inventory value.** No automatic expense, discount,
invoice, disposal or sale is posted.

## Schema compatibility

- Local SQLite: `init_db()` adds the
  `party_custody_line_terms` table and immutable update/delete guards,
  without rewriting existing Jangad documents or stock rows.
- Private PostgreSQL (optional separate app mode): migration
  `sql/smd_erp_zero_charge_party_issues.sql` was applied and verified on
  17 November 2026 to the dedicated SMD Supabase project, creating the
  private `erp.party_custody_line_terms` table with an immutability trigger.
  On new isolated SMD projects, apply the same migration before using
  the PostgreSQL adapter. Never run it on Bankverto.
- Older issue lines without terms remain shown as
  **Legacy / unspecified**; no false purpose or due date is invented.

The Jangad outstanding list and printed custody vouchers show purpose
and return dates. Printed vouchers show ₹0 **only when every line has
recorded zero-charge terms**. Older or mixed-evidence vouchers show
"Not recorded" instead of inventing an amount. Existing item printing,
cost valuation and authorizations remain unchanged.

## Acceptance gate

Run `Verify-SMD-Review.ps1` in a disposable Windows test environment and
exercise exhibition/sample issue, partial return, transfer, voucher printing
and physical stock reconciliation. Tests are implemented in
`tests/test_v07_party_custody.py`. Verify the physical barcode/scale/printer
hardware separately before production use.

This change **does not** activate multi-jeweller cloud access, customer
email-only login, tenant RLS, offline sync or a tested Windows installer.
The owner's separate licensing website is unaffected.
