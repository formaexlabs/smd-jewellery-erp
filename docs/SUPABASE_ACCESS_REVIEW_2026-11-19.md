# Supabase Legacy-ERP Access Review — 19 November 2026

**READ-ONLY INSPECTION. No production data, DDL, grants, policies, or authentication settings were modified.**

## Observed facts

The connected SMD Jewellery ERP Supabase project has an empty application public schema and separate legacy private schemas:

| Schema | Tables | RLS disabled | anon USAGE | authenticated USAGE | anon SELECT / INSERT grants | authenticated SELECT grants |
|---|---:|---:|---|---|---|---|
| erp | 30 | 30 | No | No | 0 / 0 | 0 |
| erp_control | 5 | 0 | No | No | 0 / 0 | 0 |

An automated schema check warned about 30 RLS-disabled legacy tables. Direct PostgreSQL checks of schema USAGE and table privileges confirm that the ordinary anon and authenticated roles cannot currently access them directly. This does not certify every admin, backend, service-role, future grant, or external API path.

The official Supabase security advisor reported five erp_control tables with RLS but no policies (currently private under observed grants) and leaked-password protection disabled.

Official guidance: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy
https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## Hard release requirements

1. Create a disposable staging Supabase project distinct from the existing SMD project and Bankverto. Run NO pilot write tests on the current SMD project.
2. Preserve the legacy schema's restrictive grants. Do not add anonymous/authenticated access merely to make an API test pass.
3. Inspect each real ownership column, role, function, and foreign key before designing RLS. Every policy needs tenant-specific USING and WITH CHECK guards.
4. Example proposed DDL for a future, separately reviewed migration (NOT TO RUN YET): ALTER TABLE erp.items ENABLE ROW LEVEL SECURITY;
5. Activating RLS without matching policies can block the old ERP. Never apply it indiscriminately to all thirty tables.
6. Test two business identities, revoked membership, unknown devices, cross-tenant reads/writes, and actual Data API accessibility in staging.
7. Enable or formally review leaked-password protection and owner MFA before wider release, after deliberate authorization.
8. Keep the developer stock synchronization pilot off in installed Windows builds until real PostgreSQL, Supabase RLS and two-device tests pass.

## Remaining verification gaps

The actual Windows installer, local PostgreSQL migrations 001–008, cloud pilot SQL deployment, full synchronization and end-to-end financial/material conservation have not passed live integration tests.
