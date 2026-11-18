# SMD ERP — locked HTTP route compatibility contract

**Purpose:** Permit incremental code decomposition without accidentally
breaking the existing Windows desktop. The baseline is versioned in
[`contracts/api_routes.json`](../contracts/api_routes.json).

## Current baseline

The source contains **80 HTTP endpoints** before splitting the monolithic
application: 64 in `app.py`, 12 in `operations_v09.py`, and 4 in
`operations_v10.py`. The frozen external method totals are:

| Method | Count |
| --- | ---: |
| GET | 42 |
| POST | 35 |
| PUT | 3 |
| **Total** | **80** |

A route record includes **HTTP method, literal URL path and default HTTP
status code**. Code can move from `app.py` to named Inventory, Custody,
Manufacturing or Accounting routers without editing this baseline, provided
the external API remains unchanged.

## How to verify

```powershell
python tools\audit_api_routes.py
```

`Verify-SMD-Review.ps1` runs the same read-only route check before its
disposable regression suite and Windows packaging. Independent Python tests
validate all 80 paths, core high-risk routes, duplicate method/path detection,
unexpected removals, changed HTTP statuses, and accidental addition of new
routes. API changes require deliberate approval and a reviewed update to the
versioned contract, not an automated blanket rebaseline.

## Current coverage limitations

- The checker parses Python AST; **it never imports `app.py`, opens the
  inventory database or touches customer stock**.
- This version scans literal `@app` and `@router` HTTP decorators,
  including `HEAD`, `OPTIONS`, and `TRACE`, with full paths. It refuses
  keyword-unpacked route options because an uninspectable `**kwargs` may
  override the declared HTTP status. Route splitting must keep literal paths
  until future checks explicitly support prefix composition and runtime route enumeration.
- It does **not** prove unchanged request/response bodies, Pydantic
  validations, error responses, session authentication, CSRF enforcement,
  tenant access, idempotency, persistence or financial posting.
- A whole-service request test suite must independently assert security,
  invariants and real-world effects before any domain handler is moved.

The audit makes hidden API drift harder; **it is not a customer release
certificate** and is not a substitute for a real Windows operator test.
