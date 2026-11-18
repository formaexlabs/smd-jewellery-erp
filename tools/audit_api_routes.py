"""Read-only SMD FastAPI route contract checker for safe domain extraction.

Parses Python AST and compares HTTP method/path/status with a versioned
source baseline. Does not import app.py, start a web server, open the stock
database or connect to cloud services.

Domain refactors must preserve literal route paths until source and runtime
route checks are expanded for router prefix composition.
"""
from __future__ import annotations

import argparse
import ast
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = Path("contracts/api_routes.json")
METHODS = {"get", "post", "put", "patch", "delete", "head", "options", "trace"}
IGNORED_DIRS = {"tests", "tools", ".venv", "dist", "build",
                "__pycache__", ".pytest_cache", "client-data"}


def source_paths(root: Path = ROOT) -> list[Path]:
    """Read application sources only, excluding fixtures and development tools."""
    return [
        p for p in sorted(Path(root).rglob("*.py"))
        if not set(p.relative_to(root).parts) & IGNORED_DIRS
    ]


def routes_from_source(root: Path = ROOT) -> list[dict]:
    """Discover literal FastAPI @app/@router HTTP decorators without import."""
    records = []
    for path in source_paths(root):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for dec in node.decorator_list:
                if not (isinstance(dec, ast.Call)
                        and isinstance(dec.func, ast.Attribute)
                        and isinstance(dec.func.value, ast.Name)
                        and dec.func.value.id in {"app", "router"}
                        and dec.func.attr in METHODS):
                    continue
                if not dec.args or not isinstance(dec.args[0], ast.Constant) or not isinstance(dec.args[0].value, str):
                    raise ValueError(f"Nonliteral API route in {path}:{node.lineno}")
                path_text = dec.args[0].value
                if not path_text.startswith("/"):
                    raise ValueError(f"API route must start with /: {path}:{node.lineno}")
                status = 200
                for kw in dec.keywords:
                    if kw.arg is None:
                        raise ValueError(f"Unresolved API route keyword unpacking in {path}:{node.lineno}")
                    if kw.arg == "status_code":
                        if not isinstance(kw.value, ast.Constant) or not isinstance(kw.value.value, int):
                            raise ValueError(f"Nonliteral API status in {path}:{node.lineno}")
                        status = kw.value.value
                records.append({"method": dec.func.attr.upper(),
                                "path": path_text, "status": status})
    return sorted(records, key=lambda x: (x["path"], x["method"]))


def load_contract(root: Path = ROOT) -> list[dict]:
    data = json.loads((Path(root) / CONTRACT).read_text(encoding="utf-8"))
    if data.get("schema_version") != 1 or not isinstance(data.get("routes"), list):
        raise ValueError("Unknown HTTP contract format")
    return data["routes"]


def inspect_contract(root: Path = ROOT) -> dict:
    current = routes_from_source(root)
    expected = load_contract(root)
    key = lambda r: (r["method"], r["path"], r["status"])
    current_keys = [key(r) for r in current]
    expected_keys = [key(r) for r in expected]
    methods = [(r["method"], r["path"]) for r in current]
    duplicates = sorted({str(k) for k in methods if methods.count(k) > 1})
    extra = sorted(set(current_keys) - set(expected_keys))
    missing = sorted(set(expected_keys) - set(current_keys))
    ok = not duplicates and not missing and not extra and len(current) == len(expected)
    return {"ok": ok, "total": len(current),
            "duplicates": duplicates, "missing": missing, "added_or_changed": extra,
            "note": "Static HTTP method/path/status contract only; not runtime auth, CSRF, route-prefix or transaction certification."}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    result = inspect_contract()
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(f"SMD API route contract: {'PASS' if result['ok'] else 'FAIL'} ({result['total']} routes)")
        for key in ("duplicates", "missing", "added_or_changed"):
            for value in result[key]:
                print(f"{key}: {value}")
        print(result["note"])
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
