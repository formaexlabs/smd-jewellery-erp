# Manual encrypted local backup preview

**Status:** backup creation and read-only archive verification are merged into `main`; neither is yet accepted as a production recovery system.

## What is implemented

- The operator UI exposes **Local backups** to active organisation administrators only.
- Electron main-process IPC independently rechecks the local session and requires role `ADMIN`.
- The user selects a destination in a native save dialog and enters a recovery phrase twice.
- The local PostgreSQL `pg_dump` custom-format stream is piped directly into the encrypted container. The application does not write an intermediate plaintext dump file.
- The password is supplied to the child process through its environment, never in command-line arguments. The child receives a minimal environment rather than the application's full environment.
- The database URL is revalidated as loopback-only. Test-mode and configured disposable test databases are rejected.
- A failed dump process, empty stream, invalid phrase, existing destination, or failed authentication check cannot publish a partial-looking backup.
- The application defers exit while a backup is in progress.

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
- A read-only archive verifier is available from both the first-run setup screen and the sign-in screen, even when no local database is connected. It streams authenticated decryption into `pg_restore --list` through stdin, checks the PostgreSQL archive table of contents, and never connects to or modifies a database. This verifies the file and archive structure only; it does **not** restore a database or prove that all business records can be reconciled after restore.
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

## Mandatory next acceptance work

1. Verify the backup against an actual supported PostgreSQL 16+ database on Windows, including a compatible `pg_dump` version and non-owner application account.
2. Add a safe restore path that first restores into a newly provisioned isolated database, never overwriting the current live database.
3. Run schema preflight for migrations 001–010, verify immutable event/journal integrity and exact metal/carats totals, and compare record counts and hashes.
4. Require an explicit administrator-reviewed switch to a successfully validated restore; retain the original database unchanged until the restore is accepted.
5. Test wrong phrase, corrupted tag, truncated file, insufficient disk space, interrupted process, power loss, existing destination, external volume, and recovery on a different Windows computer.
6. Add scheduled backups, offline retention, external-copy verification, recovery phrase handling guidance, and a signed installer lifecycle before release.

Until those steps pass, this is a **manual encrypted backup creation preview**, not a complete disaster-recovery guarantee.
