# Release gates — do not call this software production-ready until passed

- [ ] Exact metal/piece/carats, valuation, BOM and cross-module event conservation proven with adversarial tests
- [ ] Atomic end-to-end workflows for purchase, sale, Jangad, returns, karigar WIP, melting and split/merge
- [ ] INR accounting and separate fine-metal obligations reconciled against physical stock
- [ ] GST/HSN, HUID, IRN, E-way and KYC logic reviewed with qualified India tax/compliance professionals
- [ ] Authorisation verified per organisation, operator role, resource and every mutation; MFA, recovery and login abuse controls reviewed
- [ ] Immutable postings, approvals, audit retention and reversal workflows verified
- [ ] Migration dry-run plus rollback and real-world Excel files tested without duplicate tags/stock
- [ ] Concurrency tests (two simultaneous operators allocate the same piece), race retry/idempotency tests
- [ ] Actual Windows installer, serial scale, barcode/RFID printer/scanner and physical print testing
- [ ] Offline operation and reconnect conflict policy verified with real power/network failures
- [ ] Backups/restores, disaster recovery, monitoring, security review and penetration testing complete
- [ ] Named production reviewer signs an end-to-end UAT run using reconciliation examples

Current status: foundation phase. A login and working internal inventory register are **not** sufficient to clear any broader release claim.

- [ ] Stones: PostgreSQL integration demonstrates atomic receipt, partial split, same-grade merge, relocation, tenant isolation, repeated-request idempotency, stale-version rejection and event conservation
- [ ] Stone cost valuation, certified stone lifecycle and jewellery BOM issuance reconciled with genuine accounting before a production release

- [ ] Jewellery BOM: prove conserved loose and attached stones in a disposable PostgreSQL environment, including conflicting allocations, whole certified stones and constrained deductions
- [ ] Implement and verify auditable material return/deallocation, replacing no postings silently
- [ ] Verify the finished jewellery's metal-source lot genealogy and multi-metal BOM, separately from measured net/fine values
- [ ] iOS-style UI: verify contrast, keyboard focus, mobile bottom navigation, dialog accessibility, pointer and touch interactions on representative phones and Windows
- [ ] Run a real frontend build; static syntax checks alone are insufficient for JSX

- [ ] Run all migrations 001-004 on a disposable PostgreSQL 16+ instance and execute materials.integration.test.mjs for conservation, issue/return concurrency, idempotency and organisation isolation
- [ ] Reconcile a fully traceable jewellery tag's source net metal and fine weight across lots and compare physical weights against independent assay evidence
- [ ] Add real karigar-produced finished stock, multi-stage WIP, partial production returns, wastage/ghat approvals, scrap/dust recoveries and enforce exact metal conservation during conversion
- [ ] Introduce controlled compensating returns for both stone and bullion BOM attachments; do not edit immutable audit history
- [ ] Validate stock ownership, double-issue prevention and customer-operation permission changes under concurrent database transactions
- [ ] User-test the iOS-inspired bullion/karigar screens on Windows and touch devices, including keyboard, reader, focus containment and responsive stock tables

- [ ] Apply 005 manufacturing migration to isolated PostgreSQL after migrations 001-004 and execute manufacturing.integration.test.mjs without skips
- [ ] Check duplicate and simultaneous production submissions under actual PostgreSQL locks, plus issue raw returns racing against production
- [ ] Verify per-issue conservation: issued = unchanged raw returns + finished net + quarantined scrap + approved variance + outstanding WIP
- [ ] Verify manufactured jewellery never incurs a second direct bullion debit; production outputs stay QC held until permitted admin release
- [ ] Define truly independent process-loss approval, maximum tolerances, maker-checker, documented scrap assaying and reconciliation ownership
- [ ] Integrate production labour, karigar rates, contractual ghat/wastage, melting, alloy mixing, stone BOM, net/fine metal obligations and INR journals
- [ ] Run real Vite/React production build plus screen-reader/keyboard/touch UAT on the latest iOS-inspired materials and manufacturing interfaces

## Windows desktop software release gates

- [ ] Run `npm run test:desktop` and actual Electron smoke tests in a clean Windows 11 user profile, not only a browser preview
- [ ] Run `npm run desktop:win` on Windows and verify signed installer install, upgrade, uninstall, rollback and branded taskbar/EXE icon
- [ ] Package a supported local PostgreSQL provisioning workflow and restricted service account without relying on separate manual SQL instructions
- [ ] Implement encrypted, integrity-verified, scheduled local backups and restore drills, with explicit customer ownership and offline retention settings
- [ ] Verify Electron isolation: no Node in renderer, safe IPC allowlist, no external URLs, no HTTP listener, permissions denied and safe encrypted configuration
- [ ] Verify offline startup and CRUD, power-loss recovery, interrupted transaction rollback, concurrent local operators and negative authentication cases
- [ ] Decide whether to support on-premise multi-terminal LAN access; current host deliberately rejects remote database connections
- [ ] Test Windows printers, thermal labels, barcode/HUID scanners, display scaling, keyboard shortcuts, touch targets and accessibility
- [ ] Never promote any hosted Vercel preview as the released SMD ERP application

- [ ] Reject any ordinary receipt void of a QC-released manufactured item with an immutable production voucher
- [ ] Reject direct SQL scrap receipts that do not match the referenced production voucher's exact scrap_id
