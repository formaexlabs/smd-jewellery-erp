"""Freeze the current 80 external routes before domain-by-domain extraction."""
import json
from pathlib import Path

from tools.audit_api_routes import ROOT, inspect_contract, routes_from_source, load_contract


def test_existing_http_contract_is_unchanged():
    result = inspect_contract(ROOT)
    assert result["ok"], result
    assert result["total"] == 80


def test_all_financial_and_custody_domains_have_locked_routes():
    current = {(r["method"], r["path"], r["status"]) for r in load_contract(ROOT)}
    mandatory = {
        ("POST", "/api/party-custody/issue", 201),
        ("POST", "/api/party-custody/return", 201),
        ("POST", "/api/party-custody/transfer", 201),
        ("POST", "/api/production", 201),
        ("POST", "/api/production/{order_id}/complete-stage", 200),
        ("POST", "/api/ledger/vouchers", 201),
        ("POST", "/api/purchases", 201),
        ("POST", "/api/sales/returns", 201),
        ("GET", "/api/reports/stock-valuation", 200),
        ("GET", "/api/health", 200),
    }
    assert mandatory <= current


def test_source_parser_ignores_tooling_and_detects_route_drift(tmp_path):
    (tmp_path / "contracts").mkdir()
    (tmp_path / "app.py").write_text(
        "@app.get('/api/items')\ndef read_items(): pass\n"
        "@app.post('/api/items', status_code=201)\ndef write_items(): pass\n",
        encoding="utf-8",
    )
    (tmp_path / "tools").mkdir()
    (tmp_path / "tools" / "dangerous_fake.py").write_text(
        "@router.delete('/api/items')\ndef fake():pass\n", encoding="utf-8",
    )
    expected = [
        {"method": "GET", "path": "/api/items", "status": 200},
        {"method": "POST", "path": "/api/items", "status": 201},
    ]
    (tmp_path / "contracts" / "api_routes.json").write_text(
        json.dumps({"schema_version": 1, "routes": expected}), encoding="utf-8",
    )
    assert routes_from_source(tmp_path) == expected
    assert inspect_contract(tmp_path)["ok"]
    # A subtle status change must require an explicitly reviewed contract update.
    (tmp_path / "app.py").write_text(
        "@app.get('/api/items')\ndef read_items(): pass\n"
        "@app.post('/api/items')\ndef write_items(): pass\n",
        encoding="utf-8",
    )
    result = inspect_contract(tmp_path)
    assert not result["ok"]
    assert result["missing"] and result["added_or_changed"]


def test_same_http_method_path_is_rejected_even_across_modules(tmp_path):
    (tmp_path / "contracts").mkdir()
    (tmp_path / "contracts" / "api_routes.json").write_text(
        json.dumps({"schema_version": 1, "routes": []}), encoding="utf-8",
    )
    (tmp_path / "app.py").write_text(
        "@app.get('/api/items')\ndef a():pass\n", encoding="utf-8",
    )
    (tmp_path / "operations.py").write_text(
        "@router.get('/api/items')\ndef b():pass\n", encoding="utf-8",
    )
    result = inspect_contract(tmp_path)
    assert not result["ok"]
    assert len(result["duplicates"]) == 1


def test_route_audit_has_no_database_or_application_import_side_effect():
    src = (ROOT / "tools" / "audit_api_routes.py").read_text(encoding="utf-8")
    assert "ast.parse" in src
    assert "from app import" not in src
    assert "from db import" not in src
    assert "from desktop import" not in src


def test_release_verifier_runs_route_contract_before_package():
    verifier = (ROOT / "Verify-SMD-Review.ps1").read_text(encoding="utf-8")
    assert "tools\\audit_api_routes.py" in verifier
    assert "HTTP method/path/status contract drift detected" in verifier
    assert verifier.index("tools\\audit_api_routes.py") < verifier.index("Running all SMD regression tests")


def test_new_http_method_decorators_are_detected(tmp_path):
    """HEAD/OPTIONS/TRACE registrations cannot escape the locked contract."""
    (tmp_path / "contracts").mkdir()
    (tmp_path / "contracts" / "api_routes.json").write_text(
        json.dumps({"schema_version": 1, "routes": [
            {"method": "GET", "path": "/api/items", "status": 200}
        ]}), encoding="utf-8",
    )
    for method in ("head", "options", "trace"):
        (tmp_path / "app.py").write_text(
            "@app.get('/api/items')\ndef existing(): pass\n"
            f"@app.{method}('/api/items')\ndef added(): pass\n",
            encoding="utf-8",
        )
        result = inspect_contract(tmp_path)
        assert not result["ok"], method
        assert result["total"] == 2, method
        assert (method.upper(), "/api/items", 200) in result["added_or_changed"], method


def test_status_keyword_unpacking_cannot_silently_change_routes(tmp_path):
    """A nonliteral **kwargs status must not default silently to HTTP 200."""
    for expression in ("**{'status_code': 201}", "**route_kwargs",
                       "status_code=201, **{}"):
        (tmp_path / "app.py").write_text(
            f"@app.post('/api/items', {expression})\ndef added(): pass\n",
            encoding="utf-8",
        )
        try:
            routes_from_source(tmp_path)
        except ValueError as exc:
            assert "Unresolved API route keyword unpacking" in str(exc)
        else:
            raise AssertionError(f"Route decorator unpacking was ignored: {expression}")
