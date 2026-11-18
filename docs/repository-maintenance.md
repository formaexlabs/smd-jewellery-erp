# SMD Jewellery ERP — repository structure and cleanup evidence

**Audit date:** 17 November 2026. **Scope:** the private `formaexlabs/smd-jewellery-erp` source repository. No production database migrations, customer stock, licences or deployments were changed by this cleanup.

## Findings

The pre-cleanup `main` tree contained **122 tracked files in 11 directories** (about **1.63 MB** including the SMD-branded images). This is not excessive for an ERP. The real concerns were competing startup procedures, stale documentation, and large files that mix several responsibilities.

| Group | What is active / required | Cleanup decision |
| --- | --- | --- |
| Desktop application | `desktop.py`, `app.py`, `db.py`, `domain.py`, `models.py`, `static/` | **Keep.** Actual local-first Windows app and business rules |
| Operations | `operations_v09.py`, `operations_v10.py`, `inventory_media.py`, `bulk_inventory.py`, `catalog_taxonomy.py`, `hardware_io.py` | **Keep.** Real API routes and helpers; version suffixes are not evidence of dead code |
| Accounting/data | `postgres_adapter.py`, `sql/`, `license_contract.py` | **Keep.** Migration history and optional adapter have independent contracts; changing these needs separate DB tests |
| Security/recovery | `recovery.py`, `backup.py`, `restore_backup.py`, `inventory_audit.py` | **Keep.** Needed for non-destructive audits, SQLite snapshots and restore drills |
| Windows release | `release_smd_windows.ps1`, `Verify-SMD-Review.ps1`, `build_windows_desktop.ps1`, `build_windows_installer.ps1`, `verify_windows_desktop.ps1`, `installer/` | **Keep.** Build and acceptance path; must remain Windows-tested |
| Operator maintenance | `Backup-SMD-Data.ps1`, `Audit-SMD-Stock.ps1` | **Keep obvious root entrypoints.** Backups/audits must remain easy to find, not hidden in a package |
| Approved branding | `static/branding/`, `tools/install_smd_brand.py`, `install_smd_brand_windows.ps1` | **Keep.** Approved SMD marks and explicit future white-label replacement utility |
| Owner licensing | `license-admin/` | **Keep separate.** Vercel owner portal ≠ desktop customer authentication |
| Tests, templates | `tests/`, `templates/` | **Keep.** Regression evidence, real import templates and fixture data are not runtime clutter |
| Documentation | `docs/`, `CHANGELOG.md` | **Keep history, identify authoritative current docs.** Archived historical README is explicitly non-operational |
| Old browser launchers | `start_windows.ps1`, `start_unix.sh` | **Removed.** Two competing prototype startup paths used outdated first-run database assumptions |
| Old publishing scripts | `publish_to_github_windows.ps1`, `PUBLISH_TO_GITHUB.md` | **Removed.** The repo already exists; legacy helper could initialise, stage, commit and push while packaging a Windows build |

## Authoritative operator entrypoints

1. `start_desktop_windows.ps1` — local native Windows source launch, **development only**
2. `Verify-SMD-Review.ps1` — disposable regression suite, never production records
3. `release_smd_windows.ps1` — build and verify desktop EXE; **no GitHub writes**
4. `build_windows_installer.ps1` — optional one-time Setup EXE (requires Inno Setup on the build PC)
5. `Backup-SMD-Data.ps1` and `Audit-SMD-Stock.ps1` — explicit operator data safety tools

Do not revive a launcher merely to restore obsolete documentation. To test FastAPI manually, use an explicit temporary `SMD_DB_PATH` with a known local Python interpreter and `127.0.0.1` loopback address.

## Dependencies and irreversible boundaries

- `app.py` is still a large HTTP + business operations module (roughly 1,980 lines). `static/app.js` contains hundreds of lines of UI/workflow code. Both should be **decomposed by business capability** only after an import graph, API compatibility list and tests for each extraction exist.
- `sql/smd_erp_v*.sql` and `sql/white_label_*.sql` represent **ordered migration history** for different contexts; retaining old migrations is required to reconstruct schemas. Never clean them by deletion or apply SMD migrations to Bankverto.
- `operations_v09.py` and `operations_v10.py` are wired routers with active paths. Their old names can be normalized later, but deleting them because of a version suffix would break the ERP.
- `license-admin/` is a separate application with separate build/deploy permissions. Neither a Vercel READY status nor a whitelisted email unlocks desktop customer data.
- `Backup-SMD-Data.ps1`, `recovery.py`, `inventory_audit.py` and active tests intentionally remain accessible. A smaller file count must **never** be achieved by cutting recovery checks or audit evidence.
- The old `PUBLISH_TO_GITHUB.md` claimed a repository still needed to be created, which is false. Source publication now occurs only through the normal private PR flow.

## Actual Python import graph (source inspection)

An AST-level scan of current root Python source shows:

- `desktop.py → app.py`; the HTTP application imports `db`, `domain`,
  `models`, `operations_v09`, `operations_v10`, `bulk_inventory`,
  `catalog_taxonomy`, `inventory_media`, `hardware_io` and the optional
  `postgres_adapter`. These are **not dead modules**.
- `backup.py → recovery.py → smd_core.storage`; `restore_backup.py`
  and `inventory_audit.py` also import `recovery.py`. Desktop startup
  separately imports `smd_core.storage`. This tested pure data-location
  boundary avoids importing the desktop/WebView2 shell during offline
  backup or restore; the old paths and desktop exports remain compatible.
- `license_contract.py` currently has no inbound import from the active
  local desktop service, but its pure validation functions are exercised in
  tests and are part of the planned licence contract. Treat it as **not wired
  to customer login yet**, not automatically safe to delete.

This scan does **not** prove every function is used or unused; dynamically
registered FastAPI endpoints, browser event listeners, data migrations and
external entrypoints need explicit verification. Do not claim code is dead on
the basis of grep/AST alone.

## Follow-up decomposition — *not silently performed in this PR*

| Next phase | Contract and required tests |
| --- | --- |
| HTTP controllers | Extract `app.py` endpoints in topic slices: auth, inventory, custody, purchasing, manufacturing, reporting. Preserve URL/method, CSRF, authentication, status codes, response schemas and transaction scope |
| Ledger and stock services | Separate source-document posting from HTTP handlers; introduce exact Decimal, unit conservation, concurrency and rollback tests before any functional change |
| Desktop UI | Replace one very large `static/app.js` with clearly loaded functional modules; verify script ordering, keyboard navigation, focus and every generated view |
| Packaging | `smd_core/storage.py` now isolates shared local data paths from the GUI. If moving Windows scripts into `scripts/windows/`, preserve root entrypoints and run physical Windows build, install, upgrade and uninstall tests |
| Cloud/tenant work | Introduce separately reviewed authentication, tenant-isolation, RLS and licensing contracts. Do not use typed email as authentication |
| Docs | Mark old v0.x notes historical; maintain one current index rather than deleting migration, recovery or licensing design records |

## Review guardrail

The cleanup adds `tools/check_repository_hygiene.py`, a read-only source verifier checking canonical entrypoints, accidentally restored legacy scripts, static asset paths, and forbidden GitHub writes within release scripts. It does not prove a function is dead and never edits data. Run it locally or within disposable regression tests. For CodeRabbit, review this structural PR separately from the open desktop UX work and from future financial migrations.

**Merge requirement:** full Python regression suite, static frontend checks, CodeRabbit findings review, and Windows release-script contract validation. Physical binary certification remains a separate acceptance gate.
