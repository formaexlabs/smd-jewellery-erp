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
  and public Supabase API key. A documented **HTTP 204** confirms
  server revocation. If that response is lost, the client can instead
  call the staged read-only `smd_sync_current_session_active()` RPC with
  the ORIGINAL still-valid JWT; only an explicit boolean `false` proves
  that session is absent. HTTP 401, HTTP 200, timeouts and network errors
  are **not proof by themselves**. Once either independent proof succeeds,
  the client clears local access and refresh tokens.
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

## Additional P0 hardening and staged recovery

The session-status lookup is defined in
`cloud/smd_sync_session_status.sql` and must be applied ONLY in an
approved disposable Supabase staging environment after
`cloud/smd_sync_foundation.sql`. The catalog preflight
`cloud/tests/sync_session_security.sql` checks its restricted grants
and empty search path. It does not provide an offline proof: expired
access tokens or missing RPCs **must not** be treated as success.

Cloud login during an in-flight local logout is blocked until pairing
finishes. A failed pairing that issued a Supabase session attempts
server revocation and, on failure, retains its credential and original
local owner for an explicit **Retry secure Supabase sign-out** action.
The original local operator can also retry logout from the desktop.
A new cloud login cannot replace that in-memory pending session.

Local session expiry (HTTP 401 from the embedded local API after the
desktop has passed cloud revocation) now clears the unusable local
operator identity rather than locking the sign-in screen.

A forced offline Windows shutdown or crash still cannot guarantee
remote revocation. No refresh token is persisted across restarts,
so completing a lost-ACK recovery after an application restart remains
a mandatory architecture/release gate. Unexpired direct PostgREST
read tokens also need separate review even after `auth.sessions`
has been removed.

Client and coordinator logic was exercised with eight and six targeted
isolated JavaScript cases respectively, including a simulated lost
Auth acknowledgement, active-session denial, membership failure and
pairing/logout race. **Real Supabase staging tests are still pending.**


## Post-login verification failure hardening

A subsequent CodeRabbit review identified a narrower race: Supabase
could issue an Auth session during password grant, but the following
`/auth/v1/user` identity check could fail before the paired business
was activated. Clearing `session` in the cloud client at that point
would abandon a still-live remote Auth session.

The cloud transport now **retains issued tokens** on post-grant
verification failure. The coordinator can revoke the session with a
confirmed server response or preserve the original credentials and
operator pairing for a secure retry. A failure before password grant
does not invent a session.

The expanded cloud-client mock suite passed **10/10 isolated cases**,
including failing `/user` (HTTP 503 or different user), successful
server revocation, and failed password grant. This is not proof of
live Supabase Auth behavior or forced offline-shutdown recovery.


A further integration-style regression now uses the actual client and
coordinator source together: a successful mocked password grant followed
by a 503 from `/auth/v1/user` causes a scoped Auth revocation rather
than silently abandoning the token. The coordinator suite now has
**7/7 isolated tests** passing. This is still not a live Supabase
session test.

## Concurrent login and anomalous-refresh protection

A later source review found two additional Auth risks. Overlapping
password grants could mint multiple remote sessions before the first
login completed, and an anomalous refresh response for a different
identity could discard the original revocable tokens.

The cloud client now reserves a `signingIn` slot **before** its first
network await. A second login rejects until the first grant resolves.
If a refresh unexpectedly reports another user, the client retains
the **original** token, sets an Auth safety lock and denies all
subsequent cloud operations until a server-confirmed local-scope
revocation completes. This prevents retry from silently resuming
writes with an untrusted identity.

The Electron bridge's post-pairing local-account epoch check now
requires remote revocation instead of calling local-only disconnect.
If revocation cannot be confirmed, it refuses to report success.

The enlarged Auth transport suite passes **12/12 isolated regression
tests**, including two overlapping grants and a mismatched refresh
followed by blocked subsequent operations and original-token logout.
Real Supabase Auth, Windows process shutdown and two-device verification
remain release blockers.


## Membership/access revocation during an active sync

An additional code audit found that local operator deactivation or cloud
membership revocation called the coordinator's generic stop helper, which
previously discarded the issued Supabase access and refresh credentials
without confirming an Auth logout. This could leave a remote session
active after the desktop disconnected.

The coordinator now **suspends all sync activity immediately**, keeps
the original operator/session ownership, and attempts authoritative
local-scope Supabase Auth revocation. Confirmed remote logout clears the
stored token. A failed remote logout preserves the token and marks the
original operator's pairing pending secure sign-out; direct local-only
disconnect is refused while the issued session still exists.

New tests cover local-access revocation while logout is offline, cloud
membership revocation, direct-disconnect refusal and explicit retry.
**10/10 targeted coordinator cases pass in an isolated harness.**

Remaining critical acceptance: revoked local accounts may not be able to
access the normal operator recovery UI, and OS shutdown while offline
still discards in-memory state. Encrypted, durable pending-revocation
recovery and actual Supabase Auth/RLS verification are required before
production. No customer data was touched.
