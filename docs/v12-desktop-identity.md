# SMD Jewellery ERP v1.2 — Historical branding plan

> **Superseded by v1.3:** The user-approved navy/gold logo and taskbar icon are now included in the source release. You no longer need to download or install the image before building. See `docs/v13-approved-smd-logo.md` for current instructions.

## Confirmed product scope
- **Software, not a website:** the daily UI runs inside an embedded Windows WebView2 desktop window. The application uses a private local database and photos and binds its service only to 127.0.0.1 on a random port. No public hosting account or cloud connection is required.
- **Genuine corporate logo:** the app has dedicated spaces for the company's official logo on its login screen, workspace sidebar, and printable stock-custody voucher. No generic diamond icon masquerades as the company logo.
- **Actual Windows executable icon:** the original company image is incorporated into a `.ico` with its lettering untouched when the Windows distribution is packaged. `build_windows_desktop.ps1` requires official logo installation before it builds, so a distributable `.exe` cannot silently get a generic development icon.
- **Visual direction:** navy `#172735`, restrained gold `#C2A068`, warm ivory, readable typography, large tap/click targets and uncomplicated navigation.

## Install the logo — necessary before a branded desktop build
We found the asset path used for the logo on the **official SMD website**: `https://smdbullion.com/img/amsbullion2.png`. This build environment could locate the source path but could not download its binary. The official app-store identity also displays the name **SMD / S. Mahendrakumar Devichand**. Because the exact source file has not been inspected locally, a real SMD contact should confirm that the site logo is the final approved company artwork.

Option A — use the approved original file supplied by SMD (recommended):

```powershell
.\install_smd_brand_windows.ps1 -LogoFile "C:\Path\To\Approved-SMD-Logo.png"
```

Option B — download once from SMD's official site on the Windows development workstation:

```powershell
.\install_smd_brand_windows.ps1
```

The installer rejects invalid images, files over 5 MB, off-domain redirects, and unsupported image types. It preserves source lettering and generates both `static/branding/smd-logo.png` and `static/branding/smd-icon.ico`. **Inspect the resulting logo visually and obtain SMD's approval** before a production distribution. After installation use `start_desktop_windows.ps1` for a source-based desktop launch, or `build_windows_desktop.ps1` to build the branded Windows executable on Windows.

The logo is **not fetched at app startup**. A missing image leaves a simple text label "SMD", never a fake emblem. This means the daily application remains offline-first. Brand images used for testing are synthetic fixtures, not part of the released user-facing assets.

## Still to verify on a Windows workstation
- Installer and unsigned executable startup, WebView2 dependency, native taskbar branding and Windows scaling (100%,125%,150%).
- Company-approved logo artwork, its clarity in sidebar and on printed vouchers and barcode labels.
- Print preview margins, printer and thermal stock, scan-back tests, keyboard and scale compatibility.
- Usability tests with actual SMD operators using fictional inventory.

The existing stock ledger rules, purchase and sale calculations, and authentication have not been changed by this brand pass.
