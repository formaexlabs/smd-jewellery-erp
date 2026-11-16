# SMD Supabase cloud database — 2026-11-16

- Project name: SMD Jewellery ERP
- Project ID / ref: `uvdsppbrlizdlgsncnvi`
- Region: `ap-south-1` (Mumbai)
- Organization: existing Bankverto Free organization, separate database project
- Supabase project status at creation: `ACTIVE_HEALTHY`
- Cost quoted by Supabase for creating the project: $0/month (free-tier limits still apply)
- Applied migration names: `smd_erp_initial_private_schema`, `smd_erp_unique_piece_details_and_private_image_metadata`, `smd_erp_jewellery_one_piece_per_tag_constraint`.
- Verified tables in `erp` schema: **24** after `smd_erp_unique_piece_details_and_private_image_metadata` migration (adding `item_details` and `item_images`).
- Verified default locations: 3
- Security validation: `anon`, `authenticated`, and `service_role` have no USAGE on private `erp` schema; Supabase security advisor returned no findings.
- Trigger check: audit, movement, posted journal, sales and purchase tables have UPDATE/DELETE immutability triggers.

**Not yet connected:** A dedicated least-privilege database role and secret (never to be committed), app-hosted runtime, end-to-end live PostgreSQL tests, and backup and recovery. No real business stock or customer data has been migrated. Do not run this prototype publicly.

No Bankverto database schema or data was changed.

**v0.5 note:** The cloud project now has piece-detail/photo-metadata tables, but the prototype server has not been given live database or Supabase Storage credentials. The private photo bucket has not been provisioned. The offline/local photo workflow and the mock cloud transport are tested; end-to-end live Supabase Storage access is not yet validated.

**Database safeguard:** `erp.items` now rejects `kind=JEWELLERY` with `pieces<>1`, independently of the UI. The SQLite build also includes INSERT/UPDATE triggers for the same rule.
