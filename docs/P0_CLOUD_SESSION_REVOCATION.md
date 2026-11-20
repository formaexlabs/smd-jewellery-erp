# P0 cloud session revocation — draft acceptance record

**Status:** Implemented in source, mock-tested, **not** verified against live
Supabase Auth or a production Windows installer. Draft PR #29 remains unmerged.

## Problem fixed

The original `cloud.disconnect()` cleared only the desktop's in-memory
tokens. Supabase still held the authenticated session, allowing an already
issued JWT to continue using its session-scoped permissions until expiry.
New staging RPCs checking `auth.sessions` did NOT prevent that if the
session row was never removed.

## Implemented control

- `apps/desktop/src/cloud-client.mjs` now sends an authenticated
  `POST /auth/v1/logout?scope=local` using the paired user's access token
  and public Supabase API key. Only the documented **HTTP 204** confirms
  successful server revocation. The client then clears local access and
  refresh tokens. HTTP 200, 4xx, 5xx, timeout or network failure do NOT
  count as a successful server logout.
- Failed server logout leaves the **original cloud session credentials**
  available for explicit retry. A second `signIn` is not permitted while
  an existing session is active.
- `createSyncCoordinator.revokeCurrent()` is serialized and stops the
  polling timer while confirming remote revocation. A failed attempt
  retains pairing rather than claiming disconnection. New re-pairing
  refuses to abandon the existing Supabase session.
- `apps/desktop/src/main.mjs` requires confirmed cloud revocation
  during explicit Cloud Sync Disconnect and before local login/logout
  switches. A failed revocation interrupts the local authentication
  transition, leaving the user with an actionable error.
- The operator sign-out screen now awaits the protected local API
  logout and shows an error instead of silently discarding its local
  identity on a remote revocation failure.
- On app quit, Windows **attempts** remote revocation before closing
  the embedded local API. If Supabase is unreachable, credentials are
  cleared locally and the process closes. **This is not confirmed
  server revocation** and MUST NOT be advertised as one.

## Critical limitations / remaining work

1. Offline-first user logout while cloud paired is not yet fully
   supported: a genuine remote revocation cannot be confirmed offline.
   Before customer release, design a safely encrypted durable revocation
   recovery mechanism or a reviewed alternative session policy with
   short token expiry, explicit warnings and recovery testing. Do not
   silently claim logout succeeded after an offline network failure.
2. Server logout invalidates the underlying `auth.sessions` row, which
   is actively checked by the staged stock-command and private sync RPCs.
   **Stateless JWT access tokens can otherwise remain valid until their
   embedded expiry**, especially for direct PostgREST RLS SELECT reads
   that do not currently check `auth.sessions` on every request.
   Document and audit this read-access window before production.
3. App crashes, forced shutdown, failed RPC calls and sign-in cancelled
   after remote Auth accepted a login need real recovery acceptance.
4. The linked Supabase project has **not** received staged SQL from
   this PR. Test revoked-session behavior in a separate approved,
   disposable project before enabling customer transactions.
5. Manual cloud/revoke tests must include multiple independent devices
   and verify `scope=local` does not sign out unrelated sessions.

## Tested in this engineering pass

- Four client transport scenarios (HTTP 204 success, 503 then retry,
  HTTP 200 not accepted, local-only disconnect) passed isolated
  source mocks; an additional re-pairing guard passed a separate
  source simulation.
- Three coordinator cases (remote-ACK disconnect, failure-retains-
  pairing, concurrent revocation serialization) passed isolated
  source simulation; active re-pairing refusal was also verified.
- Node regression tests were added at
  `apps/desktop/test/cloud-signout.test.mjs` and
  `apps/desktop/test/cloud-revoke-coordinator.test.mjs`.
  Full application Node, Electron and Windows installation
  suites are still outstanding.

**No real Auth sessions were revoked by this pass. No production
Supabase SQL, data or RLS policies were modified.**
