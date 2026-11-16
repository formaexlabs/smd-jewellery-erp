# SMD Jewellery ERP — Windows and GitHub release gates

This is a **Windows desktop app** with a local SQLite store and approved SMD branding. Do not use actual customer jewellery records until the device-side acceptance tests and recovery tests pass.

## Current verified state (Linux development environment)

- Full SMD v1.3 Python regression suite: 77 passed.
- Python source compilation and all bundled JavaScript syntax checks: passed.
- FastAPI local health endpoint: passed (`version=1.3.0`).
- The approved transparent SMD logo and Windows ICO are present in the source ZIP.
- **Windows .exe is NOT compiled here**. PyInstaller builds for Windows on Windows; the available environment is Linux, without a Windows runtime or download access to PyInstaller.
- **Native Windows UI is NOT yet tested**. Linux Chromium automation is prevented from opening localhost by administrator policy.
- **No GitHub repository has been created**. The connected GitHub integration has no repository-creation action; the accessible repositories are the unrelated Bankverto repos, which remain untouched.

## How the Windows release is completed by an authorized Windows workstation

Extract the current source ZIP on Windows. Open PowerShell from its project directory. Install Python 3.10+, Git for Windows, GitHub CLI, and ensure WebView2 Runtime is present. Then run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\release_smd_windows.ps1
```

The script builds `dist\SMD-Jewellery-ERP\SMD-Jewellery-ERP.exe`, confirms the branded Windows binary and launches it, then creates **private** `formaexlabs/smd-jewellery-erp` and pushes to its `main` branch through `gh`. GitHub sign-in must be completed through GitHub's official OAuth browser flow. The script never touches Bankverto repositories, never force-pushes, and blocks committing local databases, photographs, backups, keys, or generated executables.

This work **cannot be represented as completed** until the executable runs on Windows and the private repository and commit can be read back on GitHub.

## Manual acceptance, after the program starts

1. Confirm the SMD logo and a branded taskbar icon are visible, and that the sign-in works.
2. Import fictional sample pieces. Check item pictures, search by tag, weight, and category.
3. Issue tagged rings to X, receive partial returns, and verify X's outstanding count is correct.
4. Print a tag sheet, scan the printed labels, and verify tag lookup results against the stock records.
5. Connect the actual scale using its documented protocol, record stable readings, verify discrepancies are not silently changed.
6. Back up the local SQLite database **and** photos. Restore to a separate test user profile and verify records and photographs match.
7. Close and reopen the desktop app; verify data persists. Confirm it works offline without cloud services.

Do not distribute as signed software until code signing and Windows security review are completed. Do not claim device support before actual printer and scale testing.
