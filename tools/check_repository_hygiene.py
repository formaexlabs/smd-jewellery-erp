"""Read-only repository layout and dependency-surface audit.

Purpose: prevent broken entrypoints, webview static asset references, and
unsafe source-publication helpers from reappearing. It is NOT a dead-code
detector, and intentionally makes no changes to files or business data.
"""
from __future__ import annotations

import argparse
import ast
import json
import re
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit, urljoin

ROOT = Path(__file__).resolve().parents[1]

REQUIRED = (
    "README.md", ".coderabbit.yaml",
    "app.py", "db.py", "domain.py", "models.py", "desktop.py",
    "smd_core/__init__.py", "smd_core/storage.py",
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
        if not url:
            return
        parsed = urlsplit(url)
        if parsed.scheme or parsed.netloc or not parsed.path:
            return  # Ignore external/CDN assets and fragment links.
        # Browser serves index.html at /, not /static/index.html; resolve
        # src="static/app.js" and src="/static/app.js" identically.
        local_path = urljoin("/", parsed.path)
        if local_path.startswith("/static/"):
            self.assets.append(local_path.lstrip("/"))


def _subexpressions(text: str) -> list[str]:
    """Extract PowerShell $() expressions embedded in interpolated strings."""
    result = []
    pos = 0
    while True:
        start = text.find("$(", pos)
        if start < 0:
            break
        depth = 1
        end = start + 2
        while end < len(text) and depth:
            if text[end] == "(":
                depth += 1
            elif text[end] == ")":
                depth -= 1
            end += 1
        if depth == 0:
            result.append(text[start + 2:end - 1])
        pos = end
    return result


def _powershell_commands(source: str) -> str:
    """Heuristically retain executable tokens, ignoring comments and prose.

    Unlike a full PS AST parser, this intentionally covers the known Windows
    release-script forms: direct/flagged Git calls, call-operator quoted
    executables and executable $() interpolation. The native Windows release
    verifier remains authoritative; this offline check is supplementary.
    """
    commands = []
    in_block_comment = False
    for line in source.splitlines():
        output = []
        i = 0
        while i < len(line):
            if in_block_comment:
                end = line.find("#>", i)
                if end < 0:
                    break
                in_block_comment = False
                i = end + 2
                continue
            if line.startswith("<#", i):
                in_block_comment = True
                i += 2
                continue
            char = line[i]
            if char == "#":
                break
            if char in ("'", '"'):
                quote = char
                start = i + 1
                i += 1
                while i < len(line):
                    if line[i] == chr(96):
                        i += 2
                        continue
                    if line[i] == quote:
                        if quote == "'" and i + 1 < len(line) and line[i + 1] == "'":
                            i += 2
                            continue
                        break
                    i += 1
                content = line[start:i]
                if i < len(line):
                    i += 1
                prefix = "".join(output).rstrip()
                # Calling & 'git.exe' is different from quoting it as prose.
                if prefix.endswith("&") and re.fullmatch(
                    r"(?:git|gh)(?:\.exe)?", content, re.I
                ):
                    output.append(" " + content + " ")
                else:
                    output.append(" ARG ")
                # Double-quoted interpolation executes subcommands.
                if quote == '"':
                    for command in _subexpressions(content):
                        output.append(" ; " + command + " ")
                continue
            output.append(char)
            i += 1
        commands.append("".join(output))
    return "\n".join(commands)


def audit_repository(root: Path = ROOT) -> dict:
    """Return a stable read-only report; no customer data or private URLs read."""
    root = Path(root)
    errors: list[str] = []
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
            # Look for executed commands, not prose, quoted examples or comments.
            commands = _powershell_commands(source)
            for expression in (
                r"\b(?:git(?:\.exe)?)\s+(?:(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+|--[\w-]+)\s+)*(?:init|add|commit|push)\b",
                r"\b(?:gh(?:\.exe)?)\s+repo\s+create\b",
                r"\-PublishGitHub\b",
                r"\-SkipGitHub\b",
            ):
                if re.search(expression, commands, re.I):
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
    for path in sorted((root / "smd_core").rglob("*.py")):
        try:
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
            parsed += 1
        except SyntaxError as exc:
            errors.append(f"Core syntax error {path.name}:{exc.lineno}: {exc.msg}")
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
        "source_files_excluding_generated": total_files,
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
        print(report["note"])
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
