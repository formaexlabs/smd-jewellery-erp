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
    assert "Source control and release safety" not in readme or "repository" in readme
    assert "controlled pilot" in readme.lower()
    archive = ROOT / "docs" / "archive" / "README-development-history.md"
    assert archive.is_file()
    assert "Historical reference only" in archive.read_text(encoding="utf-8")
    release = (ROOT / "release_smd_windows.ps1").read_text(encoding="utf-8")
    assert "GitHub source is never published by this script" in release
