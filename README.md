# SMD Jewellery ERP

**A local-first Windows jewellery inventory, Jangad/custody, manufacturing and internal accounting application.** Source: the existing **private** `formaexlabs/smd-jewellery-erp` repository. It is original software, not SJE Plus and not a copy of any proprietary vendor source code.

> **Release status: controlled pilot, NOT a production-grade customer release.** The Windows executable has opened on an operator's computer, but secure multi-jeweller desktop access, end-to-end reconciliation, real hardware acceptance, software signing and installer/update testing remain release blockers. Keep fictional data in pilot runs. Passing source tests and a successful deployment of the *separate* Vercel licence-admin website do not certify the desktop ERP.

## Production hardening and full-feature usability (in progress)

**Production readiness is an acceptance gate, not a version label.** This
source implements meaningful inventory/Jangad/manufacturing/accounting
workflows but is not yet suitable for multiple paying jewellers or real
financial books. Keep the TEST BUILD indicator until the
[production release gates](docs/production-hardening-gates.md) have been
independently verified.

The desktop keeps **both complete workspaces visible** and adds a task
directory covering the 20 specialist destinations. The jewellery entry
form displays materials, design, hallmark and grading fields in clear
sections instead of placing them behind expert-mode expanders. All
specialist stock filters are visible and grouped by subject. No advanced
feature is removed to make the UI seem simpler.

Tracked launch work:
[Financial accuracy](https://github.com/formaexlabs/smd-jewellery-erp/issues/11) ·
[Windows reliability and recovery](https://github.com/formaexlabs/smd-jewellery-erp/issues/12) ·
[Operator usability](https://github.com/formaexlabs/smd-jewellery-erp/issues/13) ·
[Secure licences and tenant isolation](https://github.com/formaexlabs/smd-jewellery-erp/issues/10).

## Start here

| Purpose | Entry point |
| --- | --- |
| Windows desktop (source mode) | `start_desktop_windows.ps1` |
| Run disposable Python/JavaScript regression tests | `Verify-SMD-Review.ps1` |
| Build and verify the Windows desktop EXE | `release_smd_windows.ps1` |
| Optional one-time Windows installer | `build_windows_installer.ps1` (Inno Setup required on build PC) |
| Back up the local database **and photos** | `Backup-SMD-Data.ps1` |
| Read-only stock, custody and valuation audit | `Audit-SMD-Stock.ps1` |
| Verify or restore a backup to a **new** folder | `restore_backup.py` (read [recovery guide](docs/v14-stabilization-and-disaster-recovery.md)) |
| Owner-only licence subscription site | `license-admin/` ([setup and scope](license-admin/README.md)) |

For a checked-out repository on a Windows **development** computer:

```powershell
git pull --ff-only
Set-ExecutionPolicy -Scope Process Bypass
.\Verify-SMD-Review.ps1
.\release_smd_windows.ps1
```

This performs tests, builds the PyInstaller **one-folder** EXE and checks its local Windows health. It does **not** upload, publish, stage or push source code. For the optional install-once Setup.exe, build the desktop first, install Inno Setup on the developer computer and run `build_windows_installer.ps1`; physical Windows installer acceptance remains mandatory. Customers should eventually start the signed installed application from Windows Start, without PowerShell or Python.

## Implemented application areas

- **Jewellery Inventory:** unique tags, jewellery details, metal and gemstone components, photos, stock locations, stock counts, discrepancy review, source-linked item movement and history, barcode/label and scale workflows
- **Temporary issues / Jangad:** issue individual tagged pieces to a party, exhibition, event or sample with **₹0 charge** while preserving jewellery ownership, original stock value, photos and audit history; document partial returns and party transfers
- **Manufacturing:** karigar job bags, custody and staged production evidence, weight reconciliation and recorded costs with conservation checks
- **Accounting:** internal purchase receipts, customer orders, dispatched sales, returns, ledger accounts and balanced vouchers, payments/receipts, stock valuation and reports

These areas exist in code but **have not all passed real operator and hardware acceptance**. The accounting system is **not** a certified GST/statutory accounting solution. Unvalued opening stock is reported separately; a zero-charge temporary issue is not a sale.

## Architecture and folders

| Path | Responsibility |
| --- | --- |
| `app.py` | FastAPI HTTP surface and current authenticated ERP workflows (large module; incremental decomposition planned) |
| `db.py`, `domain.py`, `models.py` | Local SQLite schema, measured precision/validation and request models |
| `operations_v09.py`, `operations_v10.py` | **Active** manufacturing, ledger, stock recovery and lifecycle API routers; version suffixes are historical, not dead code |
| `bulk_inventory.py`, `inventory_media.py`, `catalog_taxonomy.py`, `hardware_io.py` | Specialist import, photo, classification and hardware helpers |
| `desktop.py`, `static/`, `installer/` | Native WebView2 shell, desktop UI and optional Windows setup assets |
| `smd_core/storage.py` | Shared GUI-free application-data path/configuration contract used by desktop and offline recovery |
| `recovery.py`, `inventory_audit.py`, `backup.py`, `restore_backup.py` | Offline safety: backup, verified restore, read-only audits |
| `postgres_adapter.py`, `sql/` | Optional separate SMD database support and **ordered historical migrations**; do not delete or apply unrelated migrations |
| `license-admin/`, `license_contract.py` | Owner-only whitelist/subscription portal and contract helpers. **Desktop licensing is not connected yet.** |
| `templates/` | Spreadsheet templates and example stock/Jangad input (not customer records) |
| `tests/` | Regression and integrity checks; retain for release hardening |
| `tools/` | Explicit development/brand and migration utilities |
| `docs/` | Current guides, release/tenant design and preserved historical development notes |

Browse the [module ownership contract](docs/module-boundaries.md), [documentation index](docs/README.md), or [repository maintenance and audit](docs/repository-maintenance.md) for current responsibilities, immutable financial rules and the next safe refactors. Historical design decisions and the old long README are preserved in [the documentation archive](docs/archive/README-development-history.md), not treated as current operating instructions.

## Critical data and security rules

- Windows desktop data is saved separately from program binaries at `%LOCALAPPDATA%\SMD Jewellery ERP\smd.sqlite3` and `%LOCALAPPDATA%\SMD Jewellery ERP\photos`. Never remove these files to fix a login or build problem.
- The current local prototype account name is exactly `owner`; its first-run **local vault password** is **not** the installer password or a licence-admin login. The owner's whitelist does **not** securely authenticate desktop customers yet.
- Customer subscription grants (6 months, 12 months or Permanent) are administered in the separate website. **Typing a whitelisted email alone cannot protect another jeweller's records.** Tenant isolation, non-OTP identity assurance and licence enforcement are release blockers.
- Do not distribute the current test build to paying customers. Never ship service-role keys, private DB URLs, backups, real customer photographs or ledger records in source or installer.
- The private GitHub repository **already exists**. Obsolete repository-creation/publishing scripts and competing browser launchers have been removed. Use reviewed PRs; GitHub publishing is never part of Windows packaging.

## Production and review plan

Use small topic-specific pull requests and run full regression checks before merging. **Never delete a file based only on its name, age or placement.** API routers, historical DB migrations, source documents and recovery tools require dependency and real-data-safety checks before relocation or removal.

Read [CodeRabbit review policy](docs/coderabbit-review-plan.md), [Windows release acceptance](docs/v13-windows-release-gates.md), [owner/tenant architecture](docs/white-label-tenant-architecture.md), and [installation/login limitations](docs/windows-installation-and-local-login.md). The owner licence portal and Windows ERP are **two distinct applications**; a deployment of one does not certify the other.
