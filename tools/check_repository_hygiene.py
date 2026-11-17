"""Read-only repository layout and dependency-surface audit.

Purpose: prevent broken entrypoints, webview static asset references, and
unsafe source-publication helpers from reappearing. It is NOT a dead-code
detector, and intentionally makes no changes to files or business data.
"""
from __future__ import annotations

import argparse
import ast
import json
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]

REQUIRED = (
    "README.md", ".coderabbit.yaml",
    "app.py", "db.py", "domain.py", "models.py", "desktop.py",
    "operations_v09.py", "operations_v10.py",
    "inventory_audit.py", "inventory_media.py", "recovery.py",
    "backup.py", "restore_backup.py",
    "static/index.html", "static/app.js", "static/style.css",
    "static/ux.css", "static/branding/smd-logo.png",
    "static/branding/smd-icon.ico",
    "release_smd_windows.ps1", "Verify-SMD-Review.ps1",
    "build_windows_desktop.ps1", "build_windows_installer.ps1",
    "verify_windows_desktop.ps1", "Backup-SMD-Data.ps1",
    "Audit-SMD-Stock.ps1", "start_desktop_windows.ps1",
    "tests/test_v131_windows_release.py",
    "license-admin/index.html", "license-admin/api/licenses.js",
    "sql/smd_erp_postgres.sql", "sql/white_label_license_foundation.sql",
)
RETIRED = (
    "publish_to_github_windows.ps1", "PUBLISH_TO_GITHUB.md",
    "start_windows.ps1", "start_unix.sh",
)
RELEASE_SCRIPTS = (
    "release_smd_windows.ps1",
    "build_windows_desktop.ps1",
    "build_windows_installer.ps1",
    "verify_windows_desktop.ps1",
)


class StaticReferences(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.assets: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        data = dict(attrs)
        url = data.get("src") if tag in {"script", "img"} else (
            data.get("href") if tag == "link" else None
        )
        if url and url.startswith("/static/"):
            self.assets.append(urlsplit(url).path.lstrip("/"))


def audit_repository(root: Path = ROOT) -> dict:
    """Return a stable read-only report; no customer data or private URLs read."""
    root = Path(root)
    errors: list[str] = []
    warnings: list[str] = []
    for name in REQUIRED:
        if not (root / name).is_file():
            errors.append(f"Required entrypoint/dependency missing: {name}")
    for name in RETIRED:
        if (root / name).exists():
            errors.append(f"Obsolete unsafe or competing entrypoint restored: {name}")
    for name in RELEASE_SCRIPTS:
        path = root / name
        if path.is_file():
            source = path.read_text(encoding="utf-8")
            # No release script should initialise, commit, stage, push or
            # create the GitHub repository. Keep these actions in reviewed PRs.
            for expression in (
                r"\bgit\s+(?:init|add|commit|push)\b",
                r"\bgh\s+repo\s+create\b",
                r"\-PublishGitHub\b",
                r"\-SkipGitHub\b",
            ):
                if __import__("re").search(expression, source, __import__("re").I):
                    errors.append(f"Unsafe publication operation in {name}: {expression}")
    html = root / "static" / "index.html"
    assets: list[str] = []
    if html.is_file():
        parser = StaticReferences()
        parser.feed(html.read_text(encoding="utf-8"))
        assets = sorted(set(parser.assets))
        for asset in assets:
            if not (root / asset).is_file():
                errors.append(f"Broken desktop HTML asset path: {asset}")
    # Python parse checks only available source; an unused import or vXX name
    # is not proof of dead code. Never automatically remove such modules.
    parsed = 0
    for path in sorted(root.glob("*.py")):
        try:
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            parsed += 1
        except SyntaxError as exc:
            errors.append(f"Python syntax error {path.name}:{exc.lineno}: {exc.msg}")
    for path in sorted((root / "tools").glob("*.py")):
        try:
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            parsed += 1
        except SyntaxError as exc:
            errors.append(f"Tool syntax error {path.name}:{exc.lineno}: {exc.msg}")
    if not (root / "tests").is_dir():
        errors.append("Tests directory missing; release assurance is mandatory")
    if not (root / "sql").is_dir():
        errors.append("SQL migration history missing; never clean it by deletion")
    root_files = sum(1 for path in root.iterdir() if path.is_file())
    total_files = sum(1 for path in root.rglob("*") if path.is_file() and not any(
        part in {".git", ".venv", "__pycache__", "dist", "build", ".pytest_cache"}
        for part in path.relative_to(root).parts
    ))
    return {
        "ok": not errors,
        "errors": errors,
        "warnings": warnings,
        "tracked_like_files": total_files,
        "root_file_count": root_files,
        "python_sources_parsed": parsed,
        "desktop_static_references_checked": assets,
        "retired_paths_absent": [name for name in RETIRED if not (root / name).exists()],
        "note": "Read-only structural checks only; no dead-code, security or Windows runtime certification.",
    }


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--json", action="store_true", help="Machine-readable read-only report")
    args = p.parse_args()
    report = audit_repository()
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("SMD repository audit:", "PASS" if report["ok"] else "FAIL")
        print("Root files:", report["root_file_count"])
        print("Python source modules parsed:", report["python_sources_parsed"])
        print("Local webview asset paths checked:", len(report["desktop_static_references_checked"]))
        for e in report["errors"]:
            print("ERROR:", e)
        for w in report["warnings"]:
            print("WARN:", w)
        print(report["note"])
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
