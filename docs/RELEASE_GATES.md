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
