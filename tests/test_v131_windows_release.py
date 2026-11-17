"""Release checks runnable without Windows or GitHub credentials.

These never claim native Windows execution; they validate the scripts and source contract.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_windows_release_scripts_are_bundled():
    for name in (
        'build_windows_desktop.ps1', 'release_smd_windows.ps1',
        'verify_windows_desktop.ps1', 'publish_to_github_windows.ps1',
    ):
        assert (ROOT / name).is_file(), name


def test_release_only_targets_smd_private_github_repo():
    script = (ROOT / 'publish_to_github_windows.ps1').read_text()
    assert 'smd-jewellery-erp' in script
    assert 'gh repo create $repo --private' in script
    assert "PRIVATE'" in script
    assert 'git push -u origin main' in script
    assert '--force' not in script
    assert 'bankverto-web' not in script.lower()
    assert 'bankverto-ocr-standalone' not in script.lower()


def test_builds_guard_logo_and_bundled_resources():
    script = (ROOT / 'build_windows_desktop.ps1').read_text()
    assert 'static\\branding\\smd-logo.png' in script
    assert 'static\\branding\\smd-icon.ico' in script
    assert "--add-data 'static:static'" in script
    assert '--onedir' in script
    assert '--windowed' in script


def test_windows_binary_verification_checks_pe_brand_process_health():
    script = (ROOT / 'verify_windows_desktop.ps1').read_text()
    assert 'ReadByte() -ne 77' in script
    assert 'ReadByte() -ne 90' in script
    assert 'static\\branding\\smd-logo.png' in script
    assert 'Get-AuthenticodeSignature' in script
    assert '/api/health' in script
    assert '127.0.0.1' in script


def test_gitignore_excludes_private_data_and_binary_outputs():
    # This check must also work when the source is extracted from ZIP (no .git).
    ignored = (ROOT / '.gitignore').read_text().splitlines()
    for pattern in ('dist/', 'build/', '*.exe', '*.sqlite3', '*.db',
                    'uploads/', 'photos/', 'backups/', 'client-data/', '.env'):
        assert pattern in ignored, pattern


def test_release_is_not_misrepresented_as_windows_tested():
    doc = (ROOT / 'docs' / 'v13-windows-release-gates.md').read_text()
    assert 'NOT compiled' in doc
    assert 'NOT yet tested' in doc
    assert 'already exists' in doc
    assert 'does not publish to GitHub by default' in doc
    script=(ROOT / 'release_smd_windows.ps1').read_text()
    assert 'Verify-SMD-Review.ps1' in script
    assert '[switch]$PublishGitHub' in script
    assert 'if ($PublishGitHub -and -not $SkipGitHub)' in script
