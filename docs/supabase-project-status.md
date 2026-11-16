# SMD Supabase cloud database — 2026-11-16

- Project name: SMD Jewellery ERP
- Project ID / ref: `uvdsppbrlizdlgsncnvi`
- Region: `ap-south-1` (Mumbai)
- Organization: existing Bankverto Free organization, separate database project
- Supabase project status at creation: `ACTIVE_HEALTHY`
- Cost quoted by Supabase for creating the project: $0/month (free-tier limits still apply)
- Applied migration name: `smd_erp_initial_private_schema`
- Verified tables in `erp` schema: 22
- Verified default locations: 3
- Security validation: `anon`, `authenticated`, and `service_role` have no USAGE on private `erp` schema; Supabase security advisor returned no findings.
- Trigger check: audit, movement, posted journal, sales and purchase tables have UPDATE/DELETE immutability triggers.

**Not yet connected:** A dedicated least-privilege database role and secret (never to be committed), app-hosted runtime, end-to-end live PostgreSQL tests, and backup and recovery. No real business stock or customer data has been migrated. Do not run this prototype publicly.

No Bankverto database schema or data was changed.
