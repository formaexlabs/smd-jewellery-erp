# Manual encrypted local backup preview

**Status:** encrypted backup creation and read-only archive verification are merged into `main`. A non-destructive restore-to-staging workflow is now implemented on the current source branch, but has not yet passed real Windows/PostgreSQL acceptance and is not a production recovery system.

## What is implemented

- The operator UI exposes **Local backups** to active organisation administrators only.
- Electron main-process IPC independently rechecks the local session and requires role `ADMIN`.
- The user selects a destination in a native save dialog and enters a recovery phrase twice.
- The local PostgreSQL `pg_dump` custom-format stream is piped directly into the encrypted container. The application does not write an intermediate plaintext dump file.
- The password is supplied to the child process through its environment, never in command-line arguments. The child receives a minimal environment rather than the application's full environment.
- The database URL is revalidated as loopback-only. Test-mode and configured disposable test databases are rejected.
- A failed dump process, empty stream, invalid phrase, existing destination, or failed authentication check cannot publish a partial-looking backup.
- The application defers exit while a backup or restore is in progress.
- Restore first verifies the encrypted archive, then creates a uniquely named `smd_restore_stage_*` database from `template0`. It never passes the existing/source database to `pg_restore`.
- A local maintenance connection is restricted to the loopback `postgres` database. A separate non-superuser LOGIN role owns the staging database and restored objects; credentials are used for the operation only and are not saved.
- Before activation, the prior database connection is retained in Windows-protected storage. An administrator can switch back only if that prior database still exists and passes schema/custody preflight; the previous database is never deleted by this workflow.
- An unused pending staging database can be explicitly discarded. The discard path accepts only the generated staging-name pattern, confirms the saved SMD app role owns it, verifies the maintenance role can drop it, refuses to drop the active database, and clears the pending activation record only after success or a confirmed-missing result.
- `pg_restore` receives the decrypted archive through stdin with `--no-owner --no-acl --exit-on-error --single-transaction`; no `--clean` or `--create` option is used.
- Required SMD schema tables and immutable/Jangad custody guards are checked before the staging database can be activated. Activation is a separate administrator action, rechecks schema preflight, changes only the encrypted local connection setting, and restarts the desktop.

## Container format: `SMDERP01`

| Offset | Length | Content |
|---|---:|---|
| 0 | 8 bytes | ASCII magic/version `SMDERP01` |
| 8 | 16 bytes | Cryptographically random salt |
| 24 | 12 bytes | Cryptographically random AES-GCM nonce |
| 36 | Variable | AES-256-GCM ciphertext |
| Final | 16 bytes | GCM authentication tag |

Key derivation uses scrypt with `N=32768`, `r=8`, `p=1`, and a 64 MiB maximum-memory setting. The resulting 32-byte key is used with AES-256-GCM. A fresh salt and nonce are generated for each backup. The authentication tag is verified during decryption; a wrong phrase or modified ciphertext fails before a destination file is published.

The recovery phrase must be 16–1024 UTF-8 bytes. It is not written to settings, logs, the backup header, or the database. SMD cannot recover a lost phrase.

The encrypted temporary file is flushed before it is atomically published without overwriting an existing destination. Filesystems that do not support the required same-directory hard-link publication fail closed rather than falling back to a partial-copy write.

## Requirements and limits

- PostgreSQL client tools must be installed and a compatible `pg_dump` executable must be available on PATH.
- The dump is a single-database archive. It does not include cluster-wide roles, external files outside PostgreSQL, Windows service configuration, or future media stored outside the database.
- A read-only archive verifier remains available from first-run setup and sign-in. It checks the encryption tag and archive table of contents before any staging database is created. The restore flow verifies the schema structure, but does **not** yet prove full business-ledger conservation, journal hashes, or all cross-module reconciliation.
- There is no scheduled backup service, retention rotation, off-device copy verification, signed manifest, backup catalogue, or automated recovery test.
- No production Windows build or real PostgreSQL backup has been run from this environment.

## Disposable PostgreSQL end-to-end acceptance test

The repository includes `apps/api/test/local-backup-restore.acceptance.test.mjs`
and the root command `npm run test:backup:postgres`. It is deliberately
skipped unless both `SMD_TEST_MODE=1` and
`SMD_BACKUP_ACCEPTANCE_ADMIN_URL` are set.

The admin URL must point to the local loopback host (`127.0.0.1` or
`localhost`) and the `postgres` maintenance database, using a disposable
local PostgreSQL role with permission to create and drop databases. The test
creates uniquely named `smd_backup_acceptance_*` source and restore databases,
dumps and encrypts synthetic numeric metal-ledger rows, verifies the archive,
restores into a separate empty database in one transaction, compares exact
per-metal totals, confirms the source database is unchanged, and drops only
the two databases it created.

**Never point this test at production or a customer database.** It is an
end-to-end generic PostgreSQL archive test, not a substitute for restoring
the actual SMD ERP schema and reconciling its Jangad, inventory, karigar and
financial ledgers.

## Real staged-restore acceptance command

The repository includes `npm run test:backup:restore:postgres`. It is skipped unless all three opt-ins are present:

- `SMD_TEST_MODE=1`
- `SMD_BACKUP_ACCEPTANCE_ADMIN_URL`: local `postgres` maintenance URL with permission to create/drop databases and assign ownership to the app role
- `SMD_BACKUP_ACCEPTANCE_APP_URL`: local URL using an existing non-superuser LOGIN role; the database path is only a valid placeholder and is replaced by a generated staging name

The test creates one synthetic source database, creates an encrypted backup, calls the actual staged-restore implementation, compares exact numeric per-metal aggregates, verifies the source is unchanged, and drops only its generated source/staging databases. It injects a synthetic schema check; it is **not** the full SMD migrations 001–010 or business-ledger acceptance test. Run only against a disposable local PostgreSQL 16+ instance. This command has not been run in the current environment.

## Mandatory next acceptance work

1. Verify the backup against an actual supported PostgreSQL 16+ database on Windows, including a compatible `pg_dump` version and non-owner application account.
2. Run the new staging restore on actual Windows + PostgreSQL 16+, including maintenance/app-role permissions, pg_restore compatibility, interrupted restore cleanup and restart behavior.
3. Add full data-integrity acceptance for migrations 001–010, immutable event/journal integrity, exact metal/carats totals, record counts and hashes.
4. Extend the administrator-reviewed activation gate so a restore cannot be accepted until the full business-ledger checks pass; keep the original database physically untouched. A protected previous-connection rollback now exists, but it only reconnects if the old database passes preflight.
5. Test wrong phrase, corrupted tag, truncated file, insufficient disk space, interrupted process, power loss, existing destination, external volume, and recovery on a different Windows computer.
6. Add scheduled backups, offline retention, external-copy verification, recovery phrase handling guidance, and a signed installer lifecycle before release.

Until those steps pass, this is a **manual encrypted backup plus source-level staged-restore preview**, not a complete disaster-recovery guarantee.
