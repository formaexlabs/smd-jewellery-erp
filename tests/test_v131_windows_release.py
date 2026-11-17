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
    assert "Verify-SMD-Review.ps1') -RequireNode" in script
    assert '[switch]$PublishGitHub' in script
    assert 'if ($PublishGitHub -and -not $SkipGitHub)' in script


def test_windows_builder_detects_false_successful_python_launcher():
    # A Windows Python launcher can return exit code 0 without creating a venv.
    # The builder must verify a usable local python.exe and pip, then try the
    # next candidate (including the user-installed python command).
    script = (ROOT / 'build_windows_desktop.ps1').read_text(encoding='utf-8')
    assert "foreach ($name in @('python', 'py', 'python3'))" in script
    assert "function Test-SMDPythonVenv" in script
    assert "Test-Path -LiteralPath $Interpreter -PathType Leaf" in script
    assert "sys.prefix != sys.base_prefix" in script
    assert "return ($LASTEXITCODE -eq 0)" in script
    assert "-m venv --clear $venv" in script
    assert "$venvExit -eq 0 -and (Test-SMDPythonVenv -Interpreter $python)" in script
    assert "if (-not $created)" in script
    assert "py -3 -m venv .venv" not in script
    assert "PyInstaller returned success but the expected Windows executable was not found" in script


def test_review_prefers_installed_python_before_broken_launcher():
    verifier = (ROOT / 'Verify-SMD-Review.ps1').read_text(encoding='utf-8')
    assert "foreach ($commandName in @('python', 'py', 'python3'))" in verifier
    assert "($venvStatus -eq 0 -and (Test-Path $python -PathType Leaf))" in verifier


def test_release_requires_complete_frontend_contract_and_no_silent_skip():
    review = (ROOT / 'Verify-SMD-Review.ps1').read_text(encoding='utf-8')
    assert 'param([switch]$RequireNode)' in review
    assert "elseif ($RequireNode)" in review
    assert "static\\app.js" in review
    assert "static\\hardware.js" in review
    assert "static\\operations_v09.js" in review
    assert "static\\operations_v10.js" in review
    assert "tests\\v11_ux_contract.js" in review
    assert "if ($LASTEXITCODE -ne 0) { throw 'Generated desktop UI regression contract failed.' }" in review
