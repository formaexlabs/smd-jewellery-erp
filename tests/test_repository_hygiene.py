"""Repository cleanup and release path invariants (no inventory data touched)."""
from pathlib import Path

from tools.check_repository_hygiene import (
    ROOT, RETIRED, audit_repository,
)


def test_repository_has_no_obsolete_launch_or_source_publication_routes():
    report = audit_repository(ROOT)
    assert report["ok"], report["errors"]
    assert set(report["retired_paths_absent"]) == set(RETIRED)
    assert report["python_sources_parsed"] >= 15
    assert "static/app.js" in report["desktop_static_references_checked"]


def test_hygiene_scan_rejects_missing_core_sources(tmp_path):
    report = audit_repository(tmp_path)
    assert not report["ok"]
    assert any("Required entrypoint/dependency missing: app.py" in e for e in report["errors"])
    assert any("Tests directory missing" in e for e in report["errors"])


def test_hygiene_scan_rejects_reintroduced_push_helper(tmp_path):
    (tmp_path / "release_smd_windows.ps1").write_text(
        "git init\ngit add -A\ngit commit -m backup\ngit push origin main\n",
        encoding="utf-8",
    )
    (tmp_path / "publish_to_github_windows.ps1").write_text("gh repo create", encoding="utf-8")
    report = audit_repository(tmp_path)
    assert any("Obsolete unsafe or competing entrypoint restored" in e for e in report["errors"])
    assert any("Unsafe publication operation in release_smd_windows.ps1" in e for e in report["errors"])


def test_hygiene_scan_rejects_broken_static_path(tmp_path):
    (tmp_path / "static").mkdir()
    (tmp_path / "static" / "index.html").write_text(
        '<script defer src="/static/missing.js?v=2"></script>', encoding="utf-8",
    )
    report = audit_repository(tmp_path)
    assert any("Broken desktop HTML asset path: static/missing.js" in e for e in report["errors"])


def test_documentation_is_not_mistaken_for_current_release_script():
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert len(readme) < 12000  # Current entrypoint stays readable; history is archived.
    assert "controlled pilot" in readme.lower()
    archive = ROOT / "docs" / "archive" / "README-development-history.md"
    assert archive.is_file()
    assert "Historical reference only" in archive.read_text(encoding="utf-8")
    release = (ROOT / "release_smd_windows.ps1").read_text(encoding="utf-8")
    assert "GitHub source is never published by this script" in release


def test_supported_operator_scripts_use_verified_python_probe():
    helper = (ROOT / "tools" / "windows_python.ps1").read_text(encoding="utf-8")
    assert "foreach ($name in @('python', 'py', 'python3'))" in helper
    assert "SMD_PYTHON_OK" in helper
    assert "sys.prefix == sys.base_prefix" in helper
    assert 'print(\'SMD_PYTHON_OK\'' in helper
    assert "($marker -contains 'SMD_PYTHON_OK')" in helper
    assert "function Test-SMDVenv" in helper
    assert "sys.prefix != sys.base_prefix" in helper
    assert "pip --version" in helper
    for script in (
        "Backup-SMD-Data.ps1", "Audit-SMD-Stock.ps1",
        "start_desktop_windows.ps1", "install_smd_brand_windows.ps1",
    ):
        source = (ROOT / script).read_text(encoding="utf-8")
        assert "tools\\windows_python.ps1" in source
        assert "Resolve-SMDPython" in source
        assert "py -3 -m venv" not in source
    assert "Backup succeeded" not in (ROOT / "Backup-SMD-Data.ps1").read_text()
    assert "if ($LASTEXITCODE -ne 0)" in (ROOT / "Backup-SMD-Data.ps1").read_text()
    assert "if ($LASTEXITCODE -ne 0)" in (ROOT / "Audit-SMD-Stock.ps1").read_text()


def test_hygiene_rejects_relative_missing_desktop_assets(tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    (static / "index.html").write_text(
        '<script src="static/missing.js?v=2"></script>'
        '<link rel="stylesheet" href="./static/missing.css">'
        '<img src="/static/missing.png">',
        encoding="utf-8",
    )
    report = audit_repository(tmp_path)
    for path in ("static/missing.js", "static/missing.css", "static/missing.png"):
        assert f"Broken desktop HTML asset path: {path}" in report["errors"]


def test_hygiene_detects_git_global_flags_and_real_commands(tmp_path):
    script = tmp_path / "release_smd_windows.ps1"
    script.write_text(
        '# Never run git push from a release\n'
        'Write-Host "Do not execute git push"\n'
        'git.exe -C . push origin main\n'
        '& gh.exe repo create accidental-repo\n',
        encoding="utf-8",
    )
    result = audit_repository(tmp_path)
    issues = [s for s in result["errors"] if s.startswith("Unsafe publication operation")]
    assert len(issues) >= 2


def test_hygiene_allows_comments_and_message_literals(tmp_path):
    script = tmp_path / "release_smd_windows.ps1"
    script.write_text(
        '# Never run git push from release scripts.\n'
        'Write-Host "Warning: do not run git -C . push"\n'
        "Write-Host 'No gh repo create allowed.'\n"
        '<# git.exe -C . commit is also unsafe #>\n',
        encoding="utf-8",
    )
    report = audit_repository(tmp_path)
    assert not any("Unsafe publication operation" in msg for msg in report["errors"])


def test_hygiene_rejects_quoted_command_and_interpolation(tmp_path):
    script = tmp_path / "release_smd_windows.ps1"
    script.write_text(
        "& 'git.exe' push origin main\n"
        'Write-Host "$(git push origin main)"\n',
        encoding="utf-8",
    )
    report = audit_repository(tmp_path)
    violations = [e for e in report["errors"] if "Unsafe publication operation" in e]
    assert violations, report["errors"]


def test_windows_probe_fixture_distinguishes_pip_from_interpreter():
    source = (ROOT / "tests" / "windows_python_probe.ps1").read_text(encoding="utf-8")
    assert "function Get-Command" in source
    assert "SMD_PYTHON_OK" in source
    assert "SMD_VENV_OK" in source
    assert "if %1==-m exit /b 2" in source
    assert "Test-SMDVenv -PythonPath $venvPython" in source
    verifier = (ROOT / "Verify-SMD-Review.ps1").read_text(encoding="utf-8")
    assert "tests\\windows_python_probe.ps1" in verifier
