# SMD Jewellery ERP — Windows release and acceptance gates

This is a **local-first Windows desktop ERP**, not a browser-hosted customer
product. The approved SMD logo is bundled in source. Continue using fictional
stock until the actual Windows workstation and hardware acceptance pass.

## Current verified state — 17 November 2026

- The private GitHub repository **already exists** at
  `formaexlabs/smd-jewellery-erp`; source changes are maintained on `main`.
- In an isolated **Linux** test environment using original source and branding,
  the full Python/FastAPI regression suite **passed all 121 tests** after
  refreshing navigation contracts and checking legacy Jangad vouchers.
  One third-party `httpx`/Starlette deprecation warning remains.
- Python source compilation and JavaScript syntax checks passed.
- The dedicated SMD Supabase project has the private
  `erp.party_custody_line_terms` migration applied with restrictive grants;
  that does **not** make customer cloud ERP access live.
- A Windows `.exe` is **NOT compiled in this environment**.
- Native WebView2, barcode scanner, printer, and weighing-scale behavior is
  **NOT yet tested** on the actual Windows workstation.
- Neither code signing nor multi-jeweller cloud authorization, licence-gated
  desktop access, tenant isolation, or offline sync is finished.

## Build and test without GitHub Actions or accidental pushing

On a Windows computer with Python 3.10+, pip, WebView2 Runtime, PowerShell,
and access to the private GitHub repository, check out the reviewed `main`
source. From the repository directory in PowerShell, run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\Verify-SMD-Review.ps1
.\release_smd_windows.ps1
```

`Verify-SMD-Review.ps1` creates a disposable test environment and
does not write to the real stock database. `release_smd_windows.ps1`
**runs regression tests again, builds the one-folder Windows executable,
and verifies the PE header, bundled branding, local process and
`/api/health` endpoint**. It **does not publish to GitHub by default**.
An intentional `-PublishGitHub` flag exists for legacy publication
workflows; it is not needed for this already-created repository.

Expected built program:

`dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe`

Do not move the `.exe` out of its accompanying `dist\SMD-Jewellery-ERP`
folder. The distribution still requires Windows installer packaging and code
signing for commercial customer delivery.

## If a Windows Python launcher leaves a broken virtual environment

The build now validates the generated `.venv\\Scripts\\python.exe`
**and pip** before using it. Some systems have an old `py` launcher in
`C:\\Windows\\system32` that reports success without producing the expected
virtual environment. The script first checks the working `python` command,
then other candidates; an incomplete project `.venv` is regenerated with
`python -m venv --clear .venv` as needed.

From inside the SMD repository, if the interpreter still needs repair:

```powershell
python --version
python -m venv --clear .venv
Test-Path .\\.venv\\Scripts\\python.exe
.\\release_smd_windows.ps1
```

The `Test-Path` command should report `True`. Do not run build commands
from `C:\\Windows\\system32` or attempt to modify the machine's system Python
installation as a workaround. The generated `.venv` contains only development
dependencies; the ERP's local inventory and photos are stored separately.

## Optional one-time installer for Windows

The PyInstaller `dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe`
is the **application**, not the installer. It can be run repeatedly without
reinstalling as long as its `_internal` folder stays beside it.

To provide a normal one-time installation experience on Windows, install
the Inno Setup compiler once on the packaging workstation, then run:

```powershell
.\build_windows_installer.ps1
```

Or add `-BuildInstaller` to the release command if the compiler is already
installed. The expected result is:

`dist\installer\SMD-Jewellery-ERP-Setup.exe`

A recipient runs that Setup EXE **once** and subsequently opens the program
via the Start Menu or desktop shortcut. The installer creates a per-user
uninstall entry in Windows Installed Apps, does not require administrative
rights, and preserves all local inventory and photos outside the installed
program directory when updating or uninstalling.

**The installer still needs to be compiled, installed and uninstalled on a
Windows test machine.** It is not a signed commercial distribution and does
not activate the email-whitelist customer authentication system. See
[Windows installation and local login](windows-installation-and-local-login.md).

## Physical Windows acceptance checklist

1. Open the app; confirm SMD branding, secure local owner login, and correct
   navigation into **Jewellery Inventory** and **Accounting**.
2. Import a disposable sample sheet; verify item tags, original values,
   photographs, metal and stone attributes, search and sorting.
3. Create an Exhibition/Sample `₹0` **returnable** issue to a fictional party.
   Verify the purpose and expected return date on the printed voucher.
4. Return some, but not all, tags; verify only those tags return to stock.
   Transfer an outstanding tag to another fictional party; confirm the
   purpose, due date, ownership and stock valuation are preserved.
5. Check the Jangad register, physical counts, stock-audit discrepancies,
   manufacturing, inventory valuation and ledger. A temporary free issue
   must not create a sale, receivable, or fabricated accounting posting.
6. Test real label printing and scan-back using the deployed printer/scanner.
   Test the specific scale interface only with its actual protocol and
   supervised stable-weight confirmation.
7. Back up the local SQLite database and photos; perform a **verify-only**
   and a restore into a **new** disposable profile, not the original folder.
8. Close/restart the app, confirm data survives and works offline. Test an
   interrupted backup, interrupted issue and duplicate voucher handling.

## Release boundaries

- Do not use real business data until the physical device and recovery tests
  pass. Do not claim signed distribution without a valid signature.
- The separate Vercel licensing owner dashboard is *not* the customer ERP.
- Customer email-only licensing, secure identity verification and
  multi-jeweller tenant isolation remain later release gates.
- Never apply SMD ERP migrations to Bankverto or publish local photo,
  database or credential files in GitHub.
