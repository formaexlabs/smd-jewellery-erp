# SMD Jewellery ERP — production-hardening programme

**Status:** controlled local pilot. The team must not market or operate the
current desktop as a production-grade, multi-jeweller ERP until all release
gates below pass on actual Windows workstations and with independent operator
verification. Existing automated tests are necessary but not sufficient.

## Product experience principles

1. **No hidden professional features.** Every module remains discoverable in
   Jewellery Inventory or Accounting. Detailed stock fields, material/stone
   composition, hallmark, grading and audit controls are always reachable,
   with meaningful headings and descriptions.
2. **Task-first, not feature-lite.** Home shows the four most common actions
   and a complete guided directory to every specialist tool. All controls
   remain in their correct module; expert functionality is neither disabled
   nor moved to an obscure settings page.
3. **Never blur ownership, custody, stock value and charge.** ₹0 charged to an
   exhibition is not ₹0 jewellery value. Distinguish purchases, sales,
   Jangad, samples, temporary loans, customer returns and permanent disposals.
4. **No silent money or metal corrections.** Every change in physical location,
   legal ownership, cost, financial unit, precious-metal weight or holder must
   have a validated source, auditable voucher and safe correction path.
5. **Visible limitations.** UI and documentation must distinguish internally
   recorded bills from statutory tax invoices and locally tested features
   from real hardware-verified features. Retain the TEST BUILD label until
   release criteria are met.
6. **Safe offline-first operation.** Inventory and photos remain privately
   stored in the local user profile. Backup, recovery and eventual cloud sync
   cannot overwrite or silently merge conflicting jewellery movements.

## Gate 1 — Business-record correctness (highest priority)

- **Inventory:** test 2,000 different tags across jewellery, diamond, bullion,
  mixed-metal, gem and third-party ownership types; verify 100% of imported
  tags and row-level weights and costs against source sheets.
- **Custody:** multi-party Jangad issues, samples, exhibitions and returns,
  including partial, cross-party and overdue transfers. No sale is created
  for a temporary free issue; no missing tags can be silently settled.
- **Manufacturing:** karigar issue/receipt, metal reconciliation, stages,
  labour costs, losses and recoveries; reject unbalanced states and concurrent
  conflicting reservations.
- **Accounting:** trace internal purchases/sales/returns/settlements back to
  immutable source entries. Verify all journal units independently; reconcile
  figures to signed sample reference accounts. Keep statutory/GST scope
  explicitly excluded until separately implemented and validated.
- **Failure injection:** network/clock disruption, crash between stages,
  duplicate voucher, unexpected scan, database busy/write contention,
  partially imported file, long description and adversarial input.
- Exit criterion: **zero unexplained money, metal-weight, ownership, custody
  or stock-tag discrepancies** across the signed acceptance set, including
  crash and recovery tests.

## Gate 2 — Security and subscriptions (mandatory before any other jeweller)

- Finish the server-authorized link between the separate owner Licence
  Manager and the customer desktop. Support 6 months, 12 months and
  Permanent; refuse revoked, suspended or expired write entitlements.
- Keep the requested customer experience free of email OTP and magic links,
  while also ensuring that **typing an email does not grant database access**.
  Investigate a trusted, one-time customer-specific installation/entitlement
  and device-bound key with short-lived online activation, server verification
  and revocation. This is a design candidate, not an implemented guarantee;
  review installer sharing and first-activation theft threats.
- Give every tenant/business record, source attachment, photo and audit row
  a verified tenant identity, including composite foreign keys, unique
  constraints and least-privilege RLS. Never ship the service-role key or
  Postgres password inside the Windows EXE.
- Exercise two distinct fictional jewellers against every endpoint and
  download, including forged IDs, path traversal, expiry, transfer races,
  leaked installer and unauthorized cross-tenant references.
- Exit criterion: **no known cross-tenant reads/writes, auth/paywall bypasses,
  key exposure or unsafely replayable activation**.

## Gate 3 — Windows usability, installation and recovery

- The Windows release script must fail if Python regression tests, JavaScript syntax, or the generated desktop UI contract fails or cannot run. Node.js is needed only on the build workstation, not on customer computers.
- Validate the exact packaged binary (not only the local dev server) on
  supported Windows versions with WebView2.
- Install once, open from Start Menu and desktop, upgrade and uninstall
  without losing the local SQLite database or photos. Sign the final
  distribution and document update/rollback procedures.
- On real supported hardware: verify QR/barcode input, labels and printer
  templates, stable weighing-scale readings, failed connections, duplicates,
  and the difference between scanned vs physically verified weights.
- Conduct live task sessions with at least **three** jewellery operators
  using distinct experience levels, without developer intervention:
  receive stock, locate a piece, issue Jangad, record return, physical count,
  production, trial balance and backup/restore. Log confusion and failures.
- Keyboard-only navigation, focus visibility, meaningful errors and
  labels, responsive text scaling and reduced-motion checks.
- Exit criterion: core workflows completed independently, no data-loss
  defects, verified restore and consistent results on physical equipment.

## Gate 4 — Operational release

- Set a reproducible build/version/release checklist and lock the approved
  sample dataset. All critical and high-severity defects must be resolved
  and retested before release.
- Add signed backups, restore evidence, diagnostic logs without jewellery
  PII or secrets, database compatibility checks, schema migration rollback,
  application crash recovery and support instructions.
- Distinguish **internal bookkeeping only** from GST/statutory/tax reporting.
  Do not claim a complete accounting-system replacement when these workflows
  have not been certified.
- Run an extended SMD-only pilot, obtain written acceptance of reconciliation
  and recovery results, then review the full security report.
- Only after all gates pass: replace TEST BUILD branding, sign and distribute
  customer installers, and activate subscription-based access.

## Current verified evidence (not a release certificate)

- The repository cleanup baseline recorded 137 passing Python regression
  tests in an isolated environment. A fresh merged-branch Windows run remains required. These tests do
  not prove hardware or cloud tenancy.
- The local desktop opened successfully on the owner's Windows computer.
- Dedicated Supabase licence tables and an owner-only dashboard exist, but
  the desktop is **not integrated** with the licence system.
- This UX pass improves navigation and visible controls only; it does not
  change stock calculations, authorization or ledger posting rules.

**Rule:** When testing exposes a financial or custody inconsistency, stop
deployment, preserve the source records and create an explicit corrective
work item. Do not make the test pass by silently weakening invariants.
