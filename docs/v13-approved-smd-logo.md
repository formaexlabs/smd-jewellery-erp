# SMD Jewellery ERP v1.3 — Approved company logo embedded

## What is now present
The user explicitly approved the generated navy and metallic-gold SMD logo with the words **S. Mahendrakumar Devichand**. The full logo is now bundled as `static/branding/smd-logo.png` with a transparent alpha channel (no baked white rectangle), and used by the login view, left navigation, and custody voucher print view.

A compact Windows icon uses only the **S** lettering and gold centre from that approved artwork—not a different font or a new glyph—on a restrained ivory tile. The PNG preview is `static/branding/smd-app-icon.png`, and the multi-size icon for the packaged Windows executable is `static/branding/smd-icon.ico`.

The app remains local-first: `desktop.py` creates a private native desktop window using WebView2 with SQLite and photo files in the user's application-data folder. The packaged app ships its own brand files. **No logo downloads or external web requests occur at startup**. Supabase is still optional/not part of the daily desktop boot.

## To run or build
- `start_desktop_windows.ps1` opens the source version inside its desktop shell on Windows (requires Python and WebView2).
- `build_windows_desktop.ps1` builds the branded Windows executable from source using PyInstaller. The icon and static images are included automatically. Run the build on Windows.
- `install_smd_brand_windows.ps1` is optional; without `-LogoFile` it confirms the included mark. With `-LogoFile` it replaces it with an approved replacement and regenerates the icon.

## Visual rules
- Keep the original transparent navy-and-gold lettering. Because dark navy on dark sidebar loses contrast, the sidebar uses a warm ivory **UI panel** behind the transparent logo; the image itself has no background.
- Login uses the full wordmark, not a generic jewellery gem icon.
- Keep stock tables, scanning screens and numeric values free of decorative marks. Brand only at the application shell, entry/sign-in, and print documents.

## Verification and limitations
- Automated tests verify the bundled transparent logo, Windows icon sizes, HTML asset paths, voucher reference, and offline boot configuration.
- The native Windows EXE and printer output are still pending actual Windows hardware testing. The logo is a user-approved generated clean rendition based on the supplied screenshot, **not independently verified as an exact official vector asset**.
- This change is presentation-only: no inventory schema, transactions or accounting values are modified.
