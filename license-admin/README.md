# Private Jewellery ERP Licence Manager

This is an **owner-only** web application to control the commercial white-label
Jewellery ERP licence registry. The customer desktop application is separate.

## Supported choices

Every approved email receives **full access to the same software features**:
- `6_MONTHS` — add six calendar months from the later of the current expiry or today
- `12_MONTHS` — add twelve calendar months from the later of the current expiry or today
- `PERMANENT` — active without any expiry date

There is no online checkout, payment integration, plan tier, or staff account system.
You collect cash in person and record a unique receipt reference for each grant or
renewal. Receipts are immutable; duplicate references cannot extend a licence twice.
A permanent licence cannot be silently downgraded to a short-term licence.

## Customer versus owner sign-in

**Customers:** The intended eventual desktop UX asks for their whitelisted email
only. It sends **no OTP, no password, and no magic link**. Entering an email is
not itself authentication. First use must be approved **in person** and bind a
registered cryptographic device key to that jeweller; later accesses must prove
possession of that device key. This integration is **not implemented** yet,
so the current SMD desktop password login remains unchanged. Do not issue
customer-facing multi-tenant cloud access before this is implemented and tested.

**Owner:** This administrative **website** intentionally requires a secure
Supabase Auth administrator email/password session. That is *not* a customer
login. Server environment variables `LICENSE_ADMIN_USER_ID` and `LICENSE_ADMIN_EMAIL`
must match the administrator's trusted Supabase Auth UUID **and confirmed email**.
The email is an additional restriction, never a replacement for the UUID and
valid signed-in session. All admin API calls re-validate
that session and call service-role-only Postgres RPC routines.

## Repository structure

- `src/main.js` — browser directory, approval, renewal, and branding screens
- `src/styles.css` — responsive styling
- `api/licenses.js` — protected, same-origin server-side API
- `../sql/white_label_subscription_options.sql` — 6/12/permanent rules and history
- `../sql/white_label_admin_portal_rpc.sql` — service-role-only RPC operations

The browser receives **only the Supabase URL and publishable key**. Never put
a privileged key in a `VITE_*` variable, in GitHub, or in a customer EXE.

## Configuration before hosting

1. Review and apply the four migrations below **in order** to the dedicated
   SMD Jewellery ERP Supabase project only (never the other business database):
   - `sql/white_label_license_foundation.sql`
   - `sql/white_label_admin_approve.sql`
   - `sql/white_label_subscription_options.sql`
   - `sql/white_label_admin_portal_rpc.sql`
   These four migrations have already been applied to the connected SMD
   project. On a fresh project, apply each before using the website.
2. Create/identify your **administrator account** in that project's Supabase
   Auth, with password sign-in and a confirmed email. Set its UUID as
   `LICENSE_ADMIN_USER_ID` and its confirmed email as `LICENSE_ADMIN_EMAIL`.
   The intended owner email is dakshiljain2009@gmail.com; do not assume that
   naming it creates a Supabase Auth user or proves control of the inbox.
3. Configure these values in your **private hosting environment**, never
   paste them into chat or commit them:
   - Browser/build-time: `VITE_SUPABASE_URL`,
     `VITE_SUPABASE_PUBLISHABLE_KEY` (public key only).
   - Server-only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
     `LICENSE_ADMIN_USER_ID`, `LICENSE_ADMIN_EMAIL`,
   `LICENSE_ADMIN_ORIGIN` (exact HTTPS origin).
4. Deploy this folder as an independent Vite project with its `api/` serverless
   handler (for example, a compatible paid/commercial Vercel deployment).
   **Do not deploy commercial production software to a Vercel Hobby plan.**
5. Enable hosting-side DDoS/bot protection, admin login rate limits, audit logs,
   and a private access policy for the owner account before accepting real
   money or customer data.
6. Open the URL, sign in as the administrator, register a fictional QA client,
   and run a renewal/duplicate-receipt rollback acceptance before production.

## Local development and tests

Use Node.js 22.12 or newer:

```powershell
cd license-admin
npm install
npm test
npm run build
```

The lockfile produced by `npm install` should be committed after auditing
dependencies, before deployment. For a serverless API use the hosting provider's
local dev environment instead of `vite dev` alone: Vite's dev server does not
provide the `api/licenses.js` function automatically.

The site **cannot** work without the owner Auth user and server-only
credentials. Missing configuration causes a fail-closed error, not a public
administrative portal.

## Important release boundary

The current PostgreSQL `erp.*` inventory, accounting, photos and Jangad
records are **not yet tenant-isolated**. These web controls manage only the
private commercial licence table. The full desktop cloud synchronization,
trusted-device binding, per-jeweller RLS/composite foreign keys, and branded
installer pipeline remain to be implemented before selling access.
