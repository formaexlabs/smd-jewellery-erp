# SMD v2 — isolated rebuilding workspace

**Status:** design and domain-contract foundation only. This is NOT an installable replacement, licence server, or production system.

V2 is deliberately isolated from the original ERP. No current SQLite records, API endpoints, installation paths, accounting data, or PR #21 files are modified by this directory.

## Principles

1. Two main workspaces: **Inventory Management** and **Accounting**, with short in-workspace operation selectors.
2. The working register is the first screen. Photograph, tag, holder, location, weight, source, and status are available without navigating a dashboard of cards.
3. Physical ownership, custody, commercial charge, recorded cost, rupee amount, gross/fine metal grams, and diamond carats are different concepts with different invariants.
4. All actual postings are deterministic and audited. AI is optional, proposes drafts/explanations, and never posts stock or money independently.
5. New data formats must be reconciled to the current ERP. Migrate one domain only after reference datasets and rollback tests pass.
6. No customer release until secure entitlements, installer/recovery, hardware, accounting correctness, and operator acceptance are independently verified.

## Folder guide

- [PRODUCT.md](PRODUCT.md): operator roles, domain map, workflows, requirements, release gates
- [COMPETITIVE_PARITY.md](COMPETITIVE_PARITY.md): comparison of market segments and independently verifiable capabilities
- [DESIGN.md](DESIGN.md): design tokens, layout, density, motion, interaction and plain-language copy
- [ARCHITECTURE.md](ARCHITECTURE.md): modular architecture, data ownership, AI, security and tests
- [MIGRATION.md](MIGRATION.md): staged replacement and no-loss migration strategy
- [operator/README.md](operator/README.md): first SQLite-backed read-only stock/Jangad React workbench and safe Windows evaluation
- `core/`: pure deterministic domain contract experiments (do not use in live processing)
- `tests/`: isolated contract tests, including nineteen parcel/accounting/material cases
- `core/trade_contracts.py`: **pure experiments** for diamond parcel splits/merges, independent-unit journal drafts and accountable material stages. No database integration or posting.
- `core/custody_events.py`: **pure evidence-linked Jangad event replay**, idempotency, outstanding voucher projection, original owner/recorded cost preservation. It is NOT yet an atomic database implementation.
- `tests/test_custody_events.py`: 15 isolated issue/return/duplicate/source-error/tag-alias test cases; 50 issued / 45 received / 5 outstanding.

## Existing source of truth

Current repository `main` (at foundation start: `f259c151c7cd17b8a5619b3a8ab2f8306f4d07af`), with existing 80-route contract and Python regression suite. Open UX PR #21 is **not merged** and must not be mistaken for the final v2 interface. Draft research PR #22 documents gold/diamond benchmark features; neither PR is a release certificate.

No uploads from third-party design-skill archives are redistributed in this branch. Only general design principles were applied.

## Locally verify experiments

```powershell
python -m unittest -v v2.tests.test_domain v2.tests.test_trade_contracts v2.tests.test_custody_events
```

The 19 new trade-contract tests passed in an isolated local Python evaluation; the complete v2 suite must also pass on Windows and in PR review before any integration. The current application is not replaced by this source tree.

## New reference-driven design and AI selection

`DESIGN.md` includes the SMD v4 stock-grid/right-inspector interaction contract adapted from the user-supplied reference (not third-party UI code). `AI.md` ranks task-specific AI pilots, explicit non-AI business rules, Cloudflare vendor evaluation and hard security gates. The **standalone v4 HTML prototype** and screenshots were independently browser-tested at 1440, 1280, 900 and 390px, but are not included as production source or connected to customer data. All current customer inventory, ERP installation and licences remain untouched by this draft.
