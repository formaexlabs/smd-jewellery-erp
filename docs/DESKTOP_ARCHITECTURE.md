# SMD Windows Desktop Architecture — Production Contract (Release Gates Open)

## Product definition

SMD is a **Windows jewellery ERP application**, not a website. The existing React/Vite implementation is the *internal operator interface* embedded in a native application window. A development Vite server is never a deployment target. The approved original transparent SMD logo remains the only imported branding asset; its checksum and source are preserved.

## Desktop process model

- Electron native Windows host: `apps/desktop/src/main.mjs`
- Packaged renderer: `apps/operator/dist/` copied to the installer as `ui/`
- Preload trust boundary: `apps/desktop/src/preload.cjs` with `contextIsolation`, `sandbox`, and `nodeIntegration:false`
- Existing Fastify API embedded in the Electron process through `app.inject` with `SMD_EMBEDDED_MODE=1`; **no network port is opened** in installed mode
- PostgreSQL 16+ as **separately provisioned local authoritative database**; only loopback hosts are accepted, and an initialized SMD schema is required
- First-run setup saves database credentials encrypted under the active Windows account using Electron `safeStorage` / Windows DPAPI. Credentials never go into the source tree or unencrypted application settings.
- The app denies pop-up windows, navigation away from packaged UI, webviews, permission requests and arbitrary IPC paths. Only explicit SMD API requests enter the business engine.
- Login tokens remain in UI memory and the API remains responsible for authentication, operator roles, tenant isolation, immutable material records and idempotency.

## Intended lifecycle

**Launch:** read user-scoped encrypted local connection → validate PostgreSQL address and schema → start embedded API → load packaged operator screen. If prerequisites are missing, show an explicit local setup window; do not fabricate data or silently initialize a database.

**Business operation:** operator signs in → UI invokes a constrained IPC request → local API validates identity/role and performs one transactional PostgreSQL operation → UI receives structured result. No public website, internet, browser tab, or Vercel deployment is involved.

**Exit:** close API and DB pool. No background worker is promised. Manual encrypted backup creation, offline archive verification, and a source-level non-destructive restore-to-staging flow exist. The restore uses a separate local maintenance account and a non-superuser application role, creates a fresh staging database, checks the required SMD schema/custody guards, and requires an administrator activation/restart. It retains the previous connection in Windows-protected storage for schema-checked rollback, and unused staging copies can be discarded only after generated-name, app-role owner and maintenance-permission checks; the active database is refused. Real Windows/PostgreSQL restore drills, full ledger reconciliation, scheduled backup management and retention still require independent acceptance.

## Windows installer and support boundaries

The current build pipeline can stage files and declare a manual NSIS packaging command, but no signed and tested installer has been produced. Packaging needs Electron native dependency validation (including `argon2`), a correctly sized ICO derived from the approved logo, trusted signing, local PostgreSQL installation/service setup, and first-launch migration/restore safety before customer rollout. Do **not** install this preview over a previous SMD instance or use live customer records to test migrations.

The business transaction engine is currently **single-computer local**. A separate authenticated Supabase audit-notice preview is staged, but this is not yet cross-device stock or accounting replication. Multi-PC counters, CA accounts, LAN server access, mobile companion clients and conflict-free offline financial processing are separate release-gated engineering work. Never quietly open remote PostgreSQL or treat a cloud journal notification as an approved financial movement.

## Non-negotiable release criteria

1. No invoice, accounting or physical stock operation can be recorded in browser-local state alone.
2. A finished jewellery piece remains on QC hold until a verifiable release event.
3. Fine metal, gross metal, stone carats, labour and money must never be represented as interchangeable balances.
4. Recovery must have encrypted and test-restored local backups, journal integrity checks, versioned migrations, and a clear operator recovery process.
5. User accounts, local passwords, secrets, update signatures and database files need Windows security review and ordinary installer support—not instructions to bypass Windows Defender or SmartScreen.
6. Real Windows installer, offline/power-failure scenarios, multi-operator tests and printer/label workflows must pass before declaring production-ready.

The desktop foundation and organisation-aware login have been merged into `main` as source code. No signed customer installer has been released; actual Windows integration testing and all gates below remain open.

## Manual encrypted local backup preview

The unpackaged and packaged desktop source now includes an **administrator-only manual backup creation preview**. It rechecks the active local ADMIN session in the Electron main process and opens a native Windows save dialog. PostgreSQL `pg_dump` custom-format output is streamed directly into an authenticated encrypted `.smdbackup` container; no plaintext dump file is created on disk.

The versioned `SMDERP01` container uses AES-256-GCM, a fresh 16-byte salt and 12-byte nonce per backup, and scrypt (N=32768, r=8, p=1) to derive its 256-bit key from a user-supplied recovery phrase. The 16-byte GCM authentication tag detects corruption or wrong phrases. The phrase is never persisted by SMD. The encrypted temporary file is flushed before an atomic no-overwrite publish; a failed `pg_dump` exit cannot publish a partial backup. PostgreSQL client tools must be installed and `pg_dump` must be available on PATH.

**This is not yet full disaster recovery.** The read-only verifier checks the archive; the restore workbench can now restore into a new `smd_restore_stage_*` database and perform required schema/custody preflight before an explicit administrator activation/restart. It never targets the existing database and does not use `--clean` or `--create`. It does not yet validate all business ledger totals, record hashes or cross-module reconciliation. There is no scheduled backup, retention rotation, external-copy verification, manifest/signature, role/global-object backup, or tested Windows restore drill. The current feature must not be used as the only copy of important records.

## Supabase integration boundary (phase 6)

The desktop still never connects directly to hosted PostgreSQL. Its isolated cloud connector uses `https://<SMD_PROJECT>.supabase.co` with only a public **publishable** API key and a verified Supabase Auth access token. The local operator's email must match the cloud account, and both identities must belong to the same explicit SMD organisation UUID. Supabase exposes separate `smd_sync_*` tables in `public` with RLS enabled and table writes revoked from end users. A narrow security-definer RPC verifies `auth.uid()`, active membership and device ownership, then writes immutable audit notices with per-organisation committed sequence numbers.

The local audit outbox is written transactionally with the actual local audit event. A background loop (while the app remains open) uploads notices with retries and inserts cloud events into a separate inbox, advancing the cursor only after its local transaction commits. Supabase cannot authoritatively resolve inventory without implementing a separate, validated command processing service. **No multi-user financial/stock synchronization is claimed in this stage.**

The existing `erp` and `erp_control` private cloud schemas are preserved. Never migrate their historical financial rows into the new desktop schema without a reconciliation procedure and explicit authorization. Remote user auth revocation, tenant deletion, profile updates, device access controls and true cross-device stock reconciliation are mandatory release gates.

## Experimental cloud stock projection

The unpackaged desktop can opt into a **development-only** command pilot with
`SMD_ENABLE_CLOUD_STOCK_PILOT=1`. It uses HTTPS Supabase RPCs, not remote
PostgreSQL connections. Validated receipts/relocations return canonical
events, which are pulled into local `smd_cloud_stock_projection` and
`smd_cloud_stock_inbox` tables. No pilot record is used by active local
Inventory/Accounting operations. Cloud QC_HOLD items are informational only.

The installed EXE deliberately disables this flag. A future production
rollout must replace standalone local writes with cloud-validated domain
commands, ensure exact per-tenant operation replay and secure offline drafts,
and test database restoration and multi-device reconciliation.

## Stage 8 — Durable offline pilot requests

Local PostgreSQL persists pending cloud stock requests with an immutable
original command and an operation ID. The development-only desktop loop
retries using an authenticated Supabase user/device identity paired to the
original local user. "Queued" never implies "posted"; the cloud remains the
sole authority for pilot physical stock. If remote approval is lost, the
operator sees PENDING or BLOCKED, and no local inventory is adjusted.
This queue only exists while the `SMD_ENABLE_CLOUD_STOCK_PILOT=1`
development build is used. Packaged EXEs still do not accept pilot writes.

### Ambiguous stock-command outcomes (pilot hardening)

A disconnected or downgraded operator may have previously submitted a
cloud operation whose acknowledgement was lost. The local request MUST stay
`PENDING`, retain its operation ID and never be presented as a confirmed
cloud rejection. The desktop displays an explicit suspended/uncertain
warning. A separate development-only, read-only Supabase operation-status RPC has
now been staged. It must pass real tenant/session/RLS tests and be deployed
only to a disposable isolated project before its result is trusted. It checks
the original actor, business, device and operation ID; no cross-operator
financial records may be disclosed. A missing result is unknown, not rejection.
