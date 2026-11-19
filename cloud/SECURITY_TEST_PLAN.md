# SMD Supabase tenant / device synchronization — required test plan

**Not executed.** Only run this against a disposable, fully isolated SMD Supabase
development project with migration `cloud/smd_sync_foundation.sql` installed.
Never run fixture creation against the current connected production project.

## Controlled identities

Create two businesses with different UUIDs (A and B), two independent verified
Supabase Auth users (a@ and b@), a third viewer belonging only to A, and a
separate same-business stock operator. Provision memberships as trusted admin;
create one head for each organisation. Do not grant any client DML on the
public sync tables. Bind test local businesses with matching UUIDs only.

## Minimum isolation matrix

| Actor and operation | Expected outcome |
|---|---|
| Anonymous SELECT from any sync table | Rejected or zero rows |
| Anonymous EXECUTE register/append RPC | Permission denied |
| User A SELECT membership for B | Zero rows |
| User A SELECT business B or its journal | Zero rows |
| User A append business B event | Permission denied |
| User A register device on business B | Permission denied |
| Viewer A SELECT business A journal | Allowed |
| Viewer A append business A event | Permission denied |
| Stock operator A append business A with registered device | Allowed |
| Operator A append from unregistered device | Permission denied |
| User A reuse another user's device ID | Permission denied |
| Deactivated A member reads or appends | No data / permission denied |
| Revoked A device appends a new event | Permission denied |
| Same event ID + identical payload + same actor/device | Same sequence, replay=true |
| Same event ID + different payload or different actor | Conflict and no new event |
| Different events appended concurrently for same org | Consecutive committed sequences |
| Concurrent tenants A/B | Independent cursor sequences and no cross-visibility |
| Direct SQL client UPDATE/DELETE/INSERT on journal | Permission denied |
| Direct SQL client change to membership/heads | Permission denied |

## Local PostgreSQL tests (disposable database only)

1. Apply migrations 001–006 in order, initialize local organisation and roles.
2. Complete jewellery receipt, split/merge, bullion receipt, karigar issue,
   production and QC through real API endpoints; verify every qualifying audit
   row creates exactly one `smd_sync_outbox` row in the same SQL transaction.
3. Force a transaction rollback and confirm neither journal nor outbox commits.
4. Disconnect network for many sync cycles; ensure notices remain PENDING with
   bounded exponential retries; original stock remains unchanged by retries.
5. Retry an acknowledged cloud event ID after simulated local acknowledgement
   write failure; verify exactly one remote event and eventual local ACKED state.
6. Simulate a missing remote sequence during pull; verify local inbox transaction
   rolls back and cursor remains unchanged.
7. Simulate a duplicate sequence referencing another event ID; verify a hard
   conflict rather than a silent overwrite.
8. Start two desktop windows for different local operators. Reject use of a
   cloud token or device binding from a different local business/member.
9. Revoke cloud membership while sync is active: server must reject future
   append and RLS must stop cloud reads.
10. Confirm no Supabase service-role, DB password, refresh token, payment,
    jewelry description or business PII is embedded in public config or audit
    notice metadata.

## Hard production blockers

Even if all tests above pass, the current sync module is **not** a central ERP
ledger. It stores audit notices only. Never activate simultaneous multi-device
physical-stock or monetary writes until Supabase validates the actual domain
commands and returns immutable canonical operations, with a complete ordered
local projection. No last-write-wins or silent offline conflict resolution.

## Additional regression tests after sync hardening

- Concurrent first-run database configuration calls may not race or save the
  wrong database URL; a failed UI load can reopen the existing service only.
- Local API searches such as `star*` or `A..B` must be accepted in query
  parameters while pathname traversal and arbitrary URLs are rejected.
- A failed Supabase `/auth/v1/user` verification must leave no live token.
- Logout during an in-flight sign-in and refresh into a different cloud user
  must never revive an authenticated session.
- Local account revocation, changed local email, and cloud membership
  revocation must stop automatic uploads, not merely hide the UI button.
- Audit upload `relay_user_id` must identify the cloud uploader. A claimed
  original `local_actor_id` must never grant an approval permission.
- Check latest Supabase API exposure controls before testing REST access to
  new RLS-protected tables. Test explicit allowlisted access and deny
  unintended authenticated/anonymous table and RPC operations.
