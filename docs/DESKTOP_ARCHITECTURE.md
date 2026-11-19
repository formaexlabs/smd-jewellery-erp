# SMD Windows Desktop Architecture — Draft Production Contract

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

**Exit:** close API and DB pool. No background worker is promised. A future production-grade local database service and scheduled backup manager require their own independently verified lifecycle and restart strategy.

## Windows installer and support boundaries

The current build pipeline can stage files and declare a manual NSIS packaging command, but no signed and tested installer has been produced. Packaging needs Electron native dependency validation (including `argon2`), a correctly sized ICO derived from the approved logo, trusted signing, local PostgreSQL installation/service setup, and first-launch migration/restore safety before customer rollout. Do **not** install this preview over a previous SMD instance or use live customer records to test migrations.

The application is currently **single-computer local**. Multi-PC counters, CA accounts, LAN server access, mobile companion clients, and conflict-free offline replication are separate engineering projects. Never quietly open a remote database or cloud fallback to approximate those features.

## Non-negotiable release criteria

1. No invoice, accounting or physical stock operation can be recorded in browser-local state alone.
2. A finished jewellery piece remains on QC hold until a verifiable release event.
3. Fine metal, gross metal, stone carats, labour and money must never be represented as interchangeable balances.
4. Recovery must have encrypted and test-restored local backups, journal integrity checks, versioned migrations, and a clear operator recovery process.
5. User accounts, local passwords, secrets, update signatures and database files need Windows security review and ordinary installer support—not instructions to bypass Windows Defender or SmartScreen.
6. Real Windows installer, offline/power-failure scenarios, multi-operator tests and printer/label workflows must pass before declaring production-ready.

All desktop code here remains on draft PR #29, pending actual Windows integration testing.
