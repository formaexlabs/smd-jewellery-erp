# Windows installation, legacy login, and the future licence experience

## Why the screen says "Incorrect credentials"

The executable in this repository is the **local-first SMD prototype**, not
the completed white-label customer application. Its local backend creates a
single account whose **username is exactly `owner`**. The password is chosen
**once when the local database is first created**; it is not the Windows
installer password and not the login to the owner's licensing website.

Typing a jewellery business name (for example, a trading name) into the
old username field does not work. The login screen now displays the account
as read-only `owner` and explicitly explains its limited scope. An existing
password is **not changed** by rebuilding or reinstalling the program.
Deleting `smd.sqlite3` to reset the password would risk losing inventory and
must **never** be suggested. Secure recovery will need a separately reviewed
workflow.

This legacy password is intentionally retained until there is a safe
replacement. Email whitelisting is currently an admin/subscription database
operation only; it is NOT a customer authentication mechanism. Entering a
whitelisted email by itself cannot prove the person owns that identity.
For commercial multi-jeweller data, use properly verified tenant access,
private storage and offline credential protection before disabling local
authentication. No customer OTP, magic link or owner portal login is added
to this local application here.

## The difference between an application and an installer

- `SMD-Jewellery-ERP.exe` is the **application**. Running it opens the
  program. Running an application is **not reinstalling** it.
- A PyInstaller `--onedir` build has an `_internal` folder of required files.
  Keep the program and its companion folder together.
- `SMD-Jewellery-ERP-Setup.exe` is the **installer** produced by Inno Setup.
  An operator runs Setup **once per Windows user profile**, and again only
  when installing an update. Afterward, they open **SMD Jewellery ERP**
  from the Start Menu or desktop shortcut.
- The installer adds a normal uninstall entry in Windows **Installed Apps**,
  without asking for an administrator password for the per-user install.
- Desktop data stays separate from the installed program:
  `%LOCALAPPDATA%\SMD Jewellery ERP\smd.sqlite3`
  and `%LOCALAPPDATA%\SMD Jewellery ERP\photos`.
  Uninstalling/updating the program does **not** delete the inventory or
  photos. Back up those data files separately before any upgrade.

## Produce the one-time installer on the builder's Windows computer

From the private repository after `git pull --ff-only`:

1. Build and verify the local app:
   ` .\release_smd_windows.ps1 `
2. Install the free Inno Setup compiler **only on the packaging workstation**,
   using the official <https://jrsoftware.org/isinfo.php> website.
   Customers never need Inno Setup, Python or source code.
3. Run ` .\build_windows_installer.ps1 `
4. The output is:
   `dist\installer\SMD-Jewellery-ERP-Setup.exe`.
5. Run Setup once to install. Then open the app normally from the Windows
   Start Menu or desktop. You no longer need to enter the GitHub folder
   or run any PowerShell script for everyday use.

Alternatively, if Inno Setup is installed before starting the build, run
` .\release_smd_windows.ps1 -BuildInstaller `.
The Windows build and installer have to be executed and checked **on Windows**;
GitHub source changes alone cannot create a validated Windows installer.

## This is not the final white-label distribution

The first SMD build still displays the SMD logo and local prototype
credentials. Customer email-based subscription grants, per-jeweller branding,
secure authorization/isolation, offline/cloud synchronization, code signing
and an actual production-ready installer all require later completion.
**Do not distribute the current local prototype to other paying jewellers.**
