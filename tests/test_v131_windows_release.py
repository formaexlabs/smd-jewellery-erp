"""Release checks runnable without Windows or GitHub credentials.

These never claim native Windows execution; they validate the scripts and source contract.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_windows_release_scripts_are_bundled():
    for name in (
        'build_windows_desktop.ps1', 'release_smd_windows.ps1',
        'verify_windows_desktop.ps1', 'build_windows_installer.ps1',
    ):
        assert (ROOT / name).is_file(), name


def test_release_never_publishes_source_or_creates_repositories():
    script = (ROOT / 'release_smd_windows.ps1').read_text(encoding='utf-8')
    assert 'Verify-SMD-Review.ps1' in script
    assert 'build_windows_desktop.ps1' in script
    assert 'verify_windows_desktop.ps1' in script
    for forbidden in ('git push', 'git init', 'git add', 'gh repo', '-PublishGitHub', '-SkipGitHub'):
        assert forbidden not in script
    assert not (ROOT / 'publish_to_github_windows.ps1').exists()
    assert not (ROOT / 'PUBLISH_TO_GITHUB.md').exists()
    assert not (ROOT / 'start_windows.ps1').exists()
    assert not (ROOT / 'start_unix.sh').exists()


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
    assert 'does **not** stage, commit, push or create GitHub repositories' in doc
    script=(ROOT / 'release_smd_windows.ps1').read_text()
    assert 'Verify-SMD-Review.ps1' in script
    assert "Verify-SMD-Review.ps1') -RequireNode" in script
    assert 'NEVER creates GitHub repositories' in script
    assert '[switch]$BuildInstaller' in script


def test_windows_builder_detects_false_successful_python_launcher():
    # A Windows Python launcher can return exit code 0 without creating a venv.
    # The builder must verify a usable local python.exe and pip, then try the
    # next candidate (including the user-installed python command).
    script = (ROOT / 'build_windows_desktop.ps1').read_text(encoding='utf-8')
    assert "foreach ($name in @('python', 'py', 'python3'))" in script
    assert "function Test-SMDPythonVenv" in script
    assert "Test-Path -LiteralPath $Interpreter -PathType Leaf" in script
    assert "sys.prefix != sys.base_prefix" in script
    assert "SMD_VENV_OK" in script
    assert "SMD_BASE_PYTHON_OK" in script
    assert "sys.prefix == sys.base_prefix" in script
    assert "($probe -contains 'SMD_VENV_OK')" in script
    assert "($baseProbe -contains 'SMD_BASE_PYTHON_OK')" in script
    assert "return ($LASTEXITCODE -eq 0 -and $pip.Count -gt 0)" in script
    assert "-m venv --clear $venv" in script
    assert "$venvExit -eq 0 -and (Test-SMDPythonVenv -Interpreter $python)" in script
    assert "if (-not $created)" in script
    assert "py -3 -m venv .venv" not in script
    assert "PyInstaller returned success but the expected Windows executable was not found" in script


def test_review_prefers_installed_python_before_broken_launcher():
    verifier = (ROOT / 'Verify-SMD-Review.ps1').read_text(encoding='utf-8')
    assert "foreach ($commandName in @('python', 'py', 'python3'))" in verifier
    assert "($venvStatus -eq 0 -and (Test-Path $python -PathType Leaf))" in verifier
    assert "tests\\windows_python_probe.ps1" in verifier


def test_release_requires_complete_frontend_contract_and_no_silent_skip():
    review = (ROOT / 'Verify-SMD-Review.ps1').read_text(encoding='utf-8')
    assert 'param([switch]$RequireNode)' in review
    assert "elseif ($RequireNode)" in review
    assert "Required JavaScript source is missing:" in review
    assert "static\\app.js" in review
    assert "static\\hardware.js" in review
    assert "static\\operations_v09.js" in review
    assert "static\\operations_v10.js" in review
    assert "tests\\v11_ux_contract.js" in review
    assert "if ($LASTEXITCODE -ne 0) { throw 'Generated desktop UI regression contract failed.' }" in review


def test_native_smoke_launch_uses_isolated_storage_and_no_real_owner_profile():
    """Source contract only: the actual Windows child process must still be tested."""
    script = (ROOT / 'verify_windows_desktop.ps1').read_text(encoding='utf-8')
    storage = (ROOT / 'smd_core' / 'storage.py').read_text(encoding='utf-8')
    assert "smd-release-smoke-" in script
    assert "SetEnvironmentVariable('LOCALAPPDATA', $smokeRoot, 'Process')" in script
    assert "SetEnvironmentVariable('SMD_DB_PATH', $expectedDb, 'Process')" in script
    assert "SetEnvironmentVariable('SMD_UPLOAD_DIR', $expectedPhotos, 'Process')" in script
    assert "SetEnvironmentVariable('SMD_DATABASE_URL', $null, 'Process')" in script
    assert "SetEnvironmentVariable('SMD_ADMIN_PASSWORD'," in script
    assert "SetEnvironmentVariable($key, $previousEnv[$key], 'Process')" in script
    assert "Test-Path -LiteralPath $expectedDb -PathType Leaf" in script
    assert "Remove-Item -LiteralPath $smokeRoot -Recurse -Force" in script
    assert "Stop-Process -Id $process.Id -Force" in script
    assert r"Join-Path $originalLocalAppData 'SMD Jewellery ERP\smd.sqlite3'" in script
    assert "env.get('LOCALAPPDATA')" in storage
    assert "os.environ['SMD_DB_PATH']" in storage


def test_native_health_check_fails_closed_and_skip_cannot_build_installer():
    verifier = (ROOT / 'verify_windows_desktop.ps1').read_text(encoding='utf-8')
    release = (ROOT / 'release_smd_windows.ps1').read_text(encoding='utf-8')
    assert "Get-Command Get-NetTCPConnection" in verifier
    assert "throw 'Get-NetTCPConnection is required" in verifier
    assert "if (-not $healthy)" in verifier
    assert "throw 'Isolated packaged desktop did not answer /api/health" in verifier
    assert "Smoke-test data path collides with the real inventory directory" in verifier
    assert "This is not a release acceptance pass" in verifier
    assert "if ($BuildInstaller -and $SkipInteractiveTest)" in release
    assert "if ($SkipInteractiveTest)" in release
