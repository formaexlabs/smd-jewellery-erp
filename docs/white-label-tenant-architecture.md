# White-label jewellery ERP: one database, isolated jewellers

**Status: Phase A private control schema deployed and rollback-tested on 17 November 2026; phases B-D pending.** This document is the product and security
contract for transitioning the existing local-first SMD prototype to a
commercial, white-label, multi-jeweller system. Do not offer paid cloud access
or replace the local login until the *entire* migration gate below passes.

## Product rules agreed with the owner

- The product is not named SMD. **SMD is the first jeweller/customer.**
- One product, one all-features subscription; **no tiers** and no online billing.
- The operator collects **cash in person** and then grants or extends the
  approved email for exactly **6 months, 12 months, or Permanent**.
- The customer-facing ERP asks only for an email: **no password, typed OTP,
  or email magic link** is sent to the customer.
- A typed email is a **licence lookup key, NOT identity verification**. Access
  to a jewellery business's actual inventory requires a registered device
  approved **in person** by the software owner, with private-key proof of
  possession after enrollment. This does not require email messages or codes
  from the customer. A new or revoked device must fail closed. This device
  enrollment mechanism is NOT yet implemented in the desktop application.
- No self-service registration and no employee/staff account system for this release.
- One approved email corresponds to **one jeweller tenant** initially. A verified trusted-device credential is required before tenant data access.
- Each jeweller has their own logo, trade name, colours, invoice/receipt
  presentation and optionally their own per-client Windows installer icon.
- The customers **share one Supabase project/Postgres database**, but **cannot**
  share or access one another's stock, parties, payments, ledger, photos,
  manufacturing, custody/Jangad, backups, or offline data.

## Phase A: private licence/control tables (implemented by SQL migration)

`sql/white_label_license_foundation.sql` creates a separate private
`erp_control` schema, without modifying current `erp` inventory tables:

| Table | Function |
| --- | --- |
| `erp_control.jewellers` | Approved unique email, jeweller UUID, name, verified Auth user ID binding |
| `erp_control.licenses` | Single subscription, pending/active/suspended state and UTC expiry |
| `erp_control.cash_renewals` | Append-only cash receipt history and past/new expiry |
| `erp_control.branding` | Approved trade name, colours, logo key and receipt footer |

The original `erp_control.admin_renew_one_year` remains as a private
compatibility function; the new `erp_control.admin_apply_subscription` handles
6 months, 12 months, and Permanent. Every grant or renewal writes an immutable
`subscription_events` receipt atomically. 6- or 12-month extensions start at
the later of the existing expiry and current date, and a Permanent licence
has **no expiry date**. Duplicate receipt references are rejected.

The control schema has RLS enabled **without public/client policies** and all
permissions revoked from `anon`, `authenticated`, `service_role` and
`PUBLIC`. Only a separately authenticated and authorized operator using
trusted administrative tools may provision customers or call the renewal
function. **Never put a database password or Supabase secret key in the EXE.**

No real customer email, tenant, subscription, cash receipt, or branding has
been seeded, and no email delivery mechanism is being added for customers.

### Manual payment and renewal workflow (future operator action)

1. The operator confirms cash collection *outside* the software and records a
   genuine unique receipt reference.
2. The operator selects the approved customer's email and **6 months, 12
   months, or Permanent**.
3. The trusted admin integration verifies that the email is approved and the
   existing licence is not suspended, then invokes the private renewal.
4. A unique receipt is recorded atomically. The response returns the old and
   new expiries. Retries with the same receipt cannot extend twice.
5. Customer access checks must use licence state, current expiry or Permanent
   status, a verified **registered-device signature**, and the tenant context. Expired licences stop **new writes** and
   preserve read-only access and data export; the exact offline grace policy
   requires separate security review.

### Deployed administrator functions (verified with disposable rollback transactions)

- `erp_control.admin_approve_jeweller(email, trading_name, display_name)`
  creates the approved email, **PENDING** licence, and brand in one transaction;
  a duplicate approved email is rejected. Approval alone **does not grant login**.
- `erp_control.admin_renew_one_year(email, unique_receipt_reference,
  cash_amount_inr, note)` extends by one calendar year, activates the licence,
  and writes immutable payment history; duplicate receipt identifiers fail
  atomically. A suspended licence is not automatically reactivated.
- Both functions are `SECURITY INVOKER` in a **private admin schema**, and
  `anon`, `authenticated`, and `service_role` have no schema/table/function
  permissions. RLS is enabled on all four control tables with no public access
  policies (intentional deny-all; Supabase may show an informational "no policy"
  lint).
- A rollback-only PostgreSQL QA transaction confirmed atomic approval,
  duplicate-email rejection, anniversary extension and duplicate receipt
  rejection. Follow-up queries confirmed **0 jewellers, 0 licences, 0 brands,
  and 0 receipts** remained after testing. No real client was provisioned.

Example *trusted SQL-admin* usage after a real cash receipt (illustrative
values; do not execute with the placeholders):

```sql
-- First-time customer, once the owner provides verified details:
SELECT erp_control.admin_approve_jeweller(
  'approved@example.invalid', 'Fictional Jeweller', 'Fictional Jeweller'
);

-- AFTER payment, using a unique real cash receipt number:
SELECT * FROM erp_control.admin_renew_one_year(
  'approved@example.invalid', 'CASH-RECEIPT-EXAMPLE', NULL, 'Paid in cash'
);
```

Do not call these functions from any customer executable. This section is
an operator procedure and **not** evidence of completed tenant data sync.

### Owner-only administration website — source implemented, hosting pending

`license-admin/` is a dedicated admin web application (separate from the
customer-facing EXE). Its owner login uses Supabase Auth **email/password only
for the owner** and requires a separately configured immutable admin user UUID
on the server. Client emails never log into the administrative website.

It supports listing approved emails, whitelisting new jewellers, selecting
**6 months, 12 months, or Permanent**, logging cash receipt references,
extending existing subscriptions, and updating per-jeweller display names and
colours. Server-side API endpoints validate an owner Supabase Auth session
before calling narrowly-granted, **service-role-only** database functions.
No privileged key is shipped in browser source or customer executables.
The site is NOT yet hosted or configured with owner credentials.

## Phase B: data isolation — NOT IMPLEMENTED

The existing `erp` schema contains ~29 business tables from the SMD-only
prototype, and each uses globally scoped IDs/tags. **They are not currently
tenant-isolated**. Existing RLS is disabled but Supabase Data API roles have
been denied direct access to the private `erp` schema. Do not grant these roles
access until tenant-specific RLS and cross-tenant tests pass.

Migration plan for ONE database with shared business tables:

1. Take a verified, restorable snapshot of the existing SMD Supabase database
   and record a migration rollback procedure.
2. Associate existing prototype records with the **approved SMD tenant** only,
   after explicit owner mapping. Never guess the SMD email or silently adopt
   another customer's data. The existing 4 location records need deliberate
   tenant assignment (or fresh tenant-scoped location bootstrap).
3. Add non-null `tenant_id UUID` to **every** business-owned record and all
   child tables: items, components, photos, parties, locations, movements,
   production/orders, reservations, costs, counts, custody/Jangad, invoices,
   sessions, users, ledger vouchers/lines/accounts and audit events.
4. Replace global business-scoped uniqueness (e.g., `items.tag`,
   `ledger_accounts.code`, invoice numbers) with `UNIQUE(tenant_id, ...)`.
   Give relational children **composite foreign keys** across
   `(tenant_id, parent_id)`, preventing cross-jeweller references.
5. Add RLS on all tenant-owned tables and separate, least-privilege policies.
   Bind tenant context only to a **server-verified Supabase Auth user ID**, not
   a typed email, editable metadata or client-supplied `tenant_id`.
   Require both `USING` and `WITH CHECK` on updates. No anonymous access.
6. Each client request must operate through an authenticated server endpoint or
   safe RLS-scoped client with publishable key. Never ship privileged Postgres
   credentials, service keys, or direct database URLs in the desktop EXE.
7. Prove that Jeweller A cannot query, modify, export, sync, reference, or
   guess any of Jeweller B's IDs, photos or receipt paths, even with malicious
   parameters, expired access or attempted cross-tenant foreign keys.
8. Enable cloud access only after regression, RLS/advisor, recovery, rollback,
   stress and CodeRabbit reviews pass.

**No customer cloud write path exists yet**, and none should be enabled by
adding an unscoped `SMD_DATABASE_URL` to the present desktop adapter.

## Phase C: local-first sync — NOT IMPLEMENTED

- A distinct, encrypted local SQLite/photo profile under a validated tenant
  UUID per Windows device. Never base the folder on an untrusted email string.
- A queued, durable offline outbox; immutable event IDs; server-side
  idempotency; conflict-safe replay and source version checks.
- The cloud is authoritative once synced. Jewellery transfers, return chains,
  metal balances and postings must not use **last-write-wins**.
- Private tenant-scoped Supabase Storage with server-verified ownership and
  signed/download-limited access; never a shared public photo bucket.
- Expired or suspended licences cannot gain new cloud write authorization;
  offline grace, device revocation and data export need defined tests.
- Backup/restore must remain transactional and never overwrite another tenant.

## Phase D: rebrand and desktop authentication — NOT IMPLEMENTED

- Separate the SMD client brand from the neutral software core.
- After a verified trusted-device session, select branding from the signed
  licence/tenant context and render the approved logo, receipt header and theme.
- Produce separate per-client branded installers (for Windows icons) from the
  same source when needed; alternatively dynamic branding can apply after login.
- Existing desktop password-based login remains **unchanged until the new
  secure authentication service and cloud tenant isolation are complete**.
  Email-only login without proof of email ownership is prohibited.

## Mandatory release gate

Do not claim this feature is live merely because the control schema exists.
Before any commercial release, require:

- Fully tenantized ERP schema, composite foreign keys and active RLS
- In-person approved, cryptographically verified trusted-device sessions;
  customers enter email only, with no password, OTP, or magic link
- Active/suspended/expired manual licences and audited cash renewals
- Full branding, receipts, and per-client asset packaging tests
- Local/cloud sync idempotency, reconciliation and offline security checks
- Two-tenant attempts to cross-access every business module and photo
- Windows EXE installation, physical printer/scanner/scale and recovery testing

## Project boundaries

Use only the dedicated **SMD Jewellery ERP** Supabase project for the
white-label launch foundation. Do not access or modify Bankverto, and do not
merge untested cloud auth/sync changes into the current working desktop release.
