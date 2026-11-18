"""Windows install-once distribution and explicit legacy local-login contract.

These checks do not claim a Windows installer was compiled or that cloud
licence whitelisting authorizes access to the desktop application.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_installer_is_per_user_and_does_not_remove_inventory():
    source = (ROOT / 'installer' / 'SMD-Jewellery-ERP.iss').read_text(encoding='utf-8')
    assert 'PrivilegesRequired=lowest' in source
    assert 'DefaultDirName={localappdata}\\Programs\\SMD Jewellery ERP' in source
    assert 'Source: "..\\dist\\SMD-Jewellery-ERP\\*"' in source
    assert 'DestDir: "{app}"' in source
    assert 'Flags: recursesubdirs createallsubdirs ignoreversion' in source
    assert 'Name: "{autoprograms}\\SMD Jewellery ERP"' in source
    assert 'Name: "{autodesktop}\\SMD Jewellery ERP"' in source
    assert 'Name: "desktopicon"' in source
    assert 'UninstallDisplayIcon={app}\\{#ExeName}' in source
    assert '{userappdata}\\SMD Jewellery ERP' not in source
    assert '[UninstallDelete]' not in source
    assert 'deleteafterinstall' not in source


def test_installer_build_is_explicit_and_validates_windows_package():
    build = (ROOT / 'build_windows_installer.ps1').read_text(encoding='utf-8')
    assert "[switch]$BuildDesktopFirst" in build
    assert "Test-Path -LiteralPath $exe -PathType Leaf" in build
    assert "Test-Path -LiteralPath $logo -PathType Leaf" in build
    assert "Get-Command ISCC.exe" in build
    assert "ISCC.exe" in build
    assert "Get-FileHash -LiteralPath $setup -Algorithm SHA256" in build
    assert 'SMD-Jewellery-ERP-Setup.exe' in build
    release = (ROOT / 'release_smd_windows.ps1').read_text(encoding='utf-8')
    assert '[switch]$BuildInstaller' in release
    assert 'if ($BuildInstaller)' in release
    assert 'build_windows_installer.ps1' in release
    assert 'git push' not in release and 'gh repo' not in release
    assert '[switch]$PublishGitHub' not in release


def test_local_login_explicitly_is_not_cloud_email_whitelisting():
    html = (ROOT / 'static' / 'index.html').read_text(encoding='utf-8')
    desktop = (ROOT / 'desktop.py').read_text(encoding='utf-8')
    assert '<input type="hidden" name="username" value="owner">' in html
    assert 'Unlock workspace' in html
    assert 'Customer subscription sign-in is not connected' in html
    assert 'Local vault password' in html
    assert 'name="password" type="password"' in html
    assert 'name="email"' not in html  # No fake whitelist login
    assert "This is NOT an installer or subscription password." in desktop
    assert "setup_initial_password(base)" in desktop
    storage = (ROOT/'smd_core/storage.py').read_text(encoding='utf-8')
    assert "os.environ.pop('SMD_DATABASE_URL', None)" in storage
    assert "from smd_core.storage import data_directory, configure_local_data" in desktop
    assert "sock.bind(('127.0.0.1',0))" in desktop
