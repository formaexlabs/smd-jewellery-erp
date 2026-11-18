# SMD v2 — architecture and boundaries

This is an initial engineering decision, not permission to replace the live installer.

## Recommendation

Create a clean v2 desktop UI in **React + TypeScript** with typed API contracts, isolated from legacy `static/app.js`, `operations_v09.js` and the cascade of `style.css`, `brand.css`, `ux.css`. Keep Windows WebView2 as the target. Initially connect through an adapter to the current local FastAPI backend, **read-only first**, while capturing reproducible behaviour and source documents. Reimplement backend modules behind typed domain ports only after their old-vs-new business fixtures reconcile. Reevaluate Tauri v2 later; adopting Rust and rewriting ledger semantics at the same time would create avoidable migration risks.

Prefer modules with explicit owners:
- `identity/`: licence, operator, branch and tenant authorization
- `catalogue/`: design, tag, photos, HUID, materials
- `stones/`: diamonds, parcels, certs, lab memo and allocation
- `custody/`: holders, Jangad, partial return and transfer
- `manufacturing/`: jobs, stages, BOM, recovery and loss
- `commercial/`: purchase, order, sale, return and pricing
- `accounting/`: money/metal ledger, voucher review/posting, reversal and close
- `devices/`: scanner, scale, label printer and import/export
- `ai/`: scoped assistant only, never authoritative
- `recovery/`: schema migration, verified offline backup and restore

## Source-of-truth events

Ledger and stock movement events need immutable unique IDs, source voucher, date, actor, tenant, quantity+unit, previous state, idempotency key and approval status. Maintain separate ownership, custody, possession and financial pricing. Use explicit decimal arithmetic (no JavaScript floating-point for posting). A view model may denormalize for speed, but it must be reproducible from approved records. No direct mutation of money or stock from UI buttons or AI output.

A business action is: draft → validate → preview exact effect → authorized commit → audit event and verified state update. Conflicts or missing evidence fail closed; no silent partial adjustments.

## Integration architecture

```text
React/TypeScript Windows WebView2 UI
   → versioned typed local command/API boundary
   → deterministic modules with separate command/query handlers
   → SQLite (single local source of truth) and private photo folder
   → verified backups, append-only audit, controlled export
   ↘ optional, authenticated, metered Cloudflare AI Worker
```

The cloud licence administration site is NOT the desktop identity engine. Signed machine/session claims need explicit enrollment and revocation, tenant boundaries and offline expiry policy; an email alone is not identity proof. No subscription, Cloudflare secret, or database admin credential is embedded in a distributable EXE.

AI requests require user consent, tenant checks, scoped source evidence, PII minimization, rate/budget limits, structured output validation, source citations and a human confirmation screen. An AI tool should not accept SQL or invoke posting, rate fixing, price changing, stock write-off or Jangad return directly. If the connection fails, the main ERP keeps working offline.

## Test strategy

1. Run baseline 153+ legacy tests, 80-route contract and source audits without disabling existing tests.
2. Define new `v2` pure domain tests using source-independent golden fixtures: 2,000 tags, 50 issue/45 return, alloy/fine grams, diamond parcel split/merge, 4-decimal precision, partial returns, duplicate request, cross-tenant access and full recoverability.
3. Run migration dry-run on a COPY of fictional/consented datasets. Compare item IDs, ownership, holder, every event, INR/metal/ct posting and photo checksum.
4. Windows actual UX tests, 900px and zoom, assistive technology, printer/scanner/scale, no unsigned customer release.
5. Version all financial schemas; keep rollback capability, verified archive hashes, and no destructive upgrade of live profiles.

## Cutover criteria

No replacement of production until every business example matches its independently verified reference. Do not market “perfect AI”, “GIA verified”, “GST compliant”, “100% precision” or “live rate” without independent evidence.
