# SMD ERP documentation index

This index distinguishes **current operator/release guidance** from **historical engineering notes**. Old documents are retained for traceability, not because every early feature claim or startup script is still valid. Start with the [repository README](../README.md).

## Current reference

| Guide | What it covers |
| --- | --- |
| [Repository maintenance](repository-maintenance.md) | Active source inventory, removed obsolete files, code ownership, and safe phased refactor plan |
| [Domain ownership and module boundaries](module-boundaries.md) | Inventory, Jangad, Manufacturing, Accounting, Licensing and core storage invariants for safe extraction |
| [Windows installation and local login](windows-installation-and-local-login.md) | One-time Setup vs running the app, data location, and the separate legacy local owner password |
| [Windows release verification](v13-windows-release-gates.md) | Disposable test checks, packaging, WebView2 health, branding, and on-device acceptance |
| [Offline backup, recovery and audit](v14-stabilization-and-disaster-recovery.md) | Private SQLite/photos backup, restore-to-new-folder and stock audit rules |
| [White-label tenancy design](white-label-tenant-architecture.md) | **Architecture proposal**, NOT an implemented desktop/customer cloud identity system |
| [Stock issue and ₹0 custody semantics](two-workspaces-zero-charge-issues.md) | Inventory vs Accounting navigation and proof-based zero-charge handover data |
| [CodeRabbit review policy](coderabbit-review-plan.md) | Narrow PR review, protection of financial evidence, and regression requirements |

## Historical module guides (reference only)

These preserve earlier versions' implementation decisions and test scenarios. They are **not** independent evidence that the current Windows release has passed commercial acceptance:

- [Architecture v0.3](architecture-v03.md), [research roadmap](research-and-roadmap.md), [inventory parity scope](inventory-first-parity-plan.md), [source-evidence analysis](rea-evidence-and-parity.md)
- [Unique-piece inventory v0.5](unique-piece-inventory-v05.md), [bulk onboarding v0.6](bulk-stock-onboarding-v06.md), [party-wise Jangad v0.7](party-wise-custody-v07.md)
- [Hardware integration v0.8](hardware-integration-v08.md), [desktop operations v0.9](v09-desktop-and-operations.md), [lifecycle v1.0](v10-integrated-inventory-lifecycle.md), [operator UX v1.1](v11-operator-usability.md)
- [Desktop identity v1.2](v12-desktop-identity.md), [approved SMD branding v1.3](v13-approved-smd-logo.md), [broken-stock evidence review](review-broken-stock-links.md)
- [Supabase project notes](supabase-project-status.md) — historical project scope, not proof of desktop licence activation
- [Original development README](archive/README-development-history.md) — preserved wholesale; contains **retired** launch and publication instructions

## Source of truth

The live implementation plus verified tests take precedence over historical version notes. The owner-only website (`license-admin/`) and the local Windows ERP are separate products. SQL migrations remain versioned in `sql/`, because they are needed to reconstruct schema history.

**Never delete stock/custody records, a database migration, a recovery tool or a test to make the repository look smaller.** If a file appears redundant, determine who imports or executes it and test its removal in an isolated branch.
