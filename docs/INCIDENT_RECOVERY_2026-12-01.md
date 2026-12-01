# SMD deployment and database recovery status — 1 December 2026

## Scope

This incident note records an accidental-deletion report and a read-only inspection of the connected Vercel and Supabase accounts. No new Vercel project, Supabase project, database, migration, or deployment was created. No existing Bankverto resources were modified.

## Vercel

The SMD licence-admin website was previously known as project `jewellery-licence-admin` in the `formaexlabs-projects` team. Its last known project ID was `prj_FrNReiEEVhANPV7rkfx12LHD8F3A`; its last known deployment ID was `dpl_ApyyBQHAGzthNF6k48kUDsHL3bSF`.

On 1 December 2026:

- The project was absent from the connected team's project list.
- A project lookup returned `404 Project not found`.
- The last known deployment lookup returned `404 Deployment not found`.
- The only remaining listed Vercel project in that team was `bankverto-web`.

This indicates that the SMD licence-admin project/deployment is no longer accessible through the current Vercel connection. It is not possible to confirm from this connection whether the project was deleted by the user, removed from another team, or moved to a different Vercel account.

If only a deployment was deleted while its parent project still exists, Vercel documents a recovery path under **Project Settings → Security → Recently Deleted Deployments**, subject to its current recovery window. If the entire project was deleted, Vercel documents that its deployments, domains, environment variables and settings are removed with it. The current project 404 means the self-service deployment restore path cannot be reached from this connection.

The SMD ERP is a Windows Electron desktop application. It does not require Vercel to run. The website remains intentionally offline and must not be recreated or redeployed as part of the desktop ERP work unless separately requested.

## Supabase

The SMD cloud configuration in `cloud/smd-cloud-public.json` references project ref `uvdsppbrlizdlgsncnvi`. The 19 November 2026 read-only access review records that an SMD Supabase project with private legacy `erp` and `erp_control` schemas was accessible at that time.

On 1 December 2026:

- The connected Supabase organisation list contained only the Bankverto organisation.
- Its project list contained only the Bankverto project, with status `ACTIVE_HEALTHY`.
- The configured SMD project ref was not listed.
- A direct project lookup was denied by the current connection.

This is **not sufficient evidence to distinguish deletion from a changed account, organisation membership, or revoked access**. Do not treat the Bankverto project as an SMD replacement, and do not run SMD migrations against it.

If the entire SMD Supabase project was deleted, current Supabase documentation describes deletion as irreversible and says the database, data, backups, storage and configuration are removed. If only tables or records were removed while the project still exists, the project backup/PITR path may be relevant. First confirm the correct Supabase account and organisation.

The current SMD desktop architecture uses local PostgreSQL as the authoritative business database. Supabase is only an optional, incomplete audit-notice sync preview; the staged cloud schema has not been deployed. Losing the optional cloud project does not delete the local PostgreSQL database or the GitHub source.

## Preservation and next steps

- GitHub repository `formaexlabs/smd-jewellery-erp` and merged `main` source remain available.
- No Supabase or Vercel restoration was attempted through the connectors.
- Do not create a replacement Supabase project until the correct account, project deletion status, legacy data requirements and backup availability are confirmed.
- Do not delete, overwrite, or migrate the local PostgreSQL database while investigating the cloud incident.
- A source-level non-destructive local restore-to-staging workflow has been merged to `main` in PR #34 (`f94f1f6b5c54c864e13e1387af6433e9e49b4b0d`). It creates a new local database, checks required SMD schema/custody guards, preserves the previous connection for a preflight-checked rollback, and requires explicit administrator acknowledgement before activation. No restore was run and no local or cloud database was changed.
- Fourteen isolated Node tests of the restore/discard engine passed with mocked PostgreSQL/process boundaries (14/14). The opt-in real PostgreSQL acceptance command and Windows desktop build have not been run; full metal, stone, journal and cross-module ledger reconciliation remains a release gate.
- No Vercel action was performed. No GitHub Actions workflow was triggered; the repository tree contains no `.github/workflows` files. The restore work is source-only.

