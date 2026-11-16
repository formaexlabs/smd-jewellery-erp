# SMD ERP v1.4 — Data safety and reconciliation stabilization

This release **adds no business module**. It protects the existing unique-piece inventory system and makes a recoverable backup a measurable acceptance requirement. No Supabase migration, public website, or network login is needed.

## What was found and corrected

- Older `backup.py` depended on the `SMD_DB_PATH` process environment. Running it separately from the Windows desktop launcher could miss the actual stock database in `%LOCALAPPDATA%\SMD Jewellery ERP\smd.sqlite3`. It now finds the true local desktop data directory by default.
- The old script created a ZIP but did not provide a tested restore. `restore_backup.py` now verifies all recorded checksums, SQLite integrity, foreign keys, photo metadata, archive paths and duplicate entries before **restoring to a NEW folder only**. Existing data folders are never overwritten.
- Backups include only photo files referenced by the database snapshot. Missing or changed photos stop backup creation rather than silently leaving incomplete records. Cloud/PostgreSQL mode is explicitly rejected by this local-only recovery tool.
- Restore invalidates old sign-in sessions, but preserves the owner account and password hash. You must remember the original owner password.
- `inventory_audit.py` flags incompatible party custody, Karigar/job bag, reservations, production conflicts, sold/owned location conflicts, jewellery piece counts and unbalanced financial vouchers. It reads only; **it never changes inventory**.

## Easy Windows workflow

1. **Create a backup:** from the extracted project folder, right-click `Backup-SMD-Data.ps1` → **Run with PowerShell**, or run `./Backup-SMD-Data.ps1` in PowerShell. The private backup is saved in `%LOCALAPPDATA%\SMD Jewellery ERP\backups`.
2. **Check integrity:** run `./Audit-SMD-Stock.ps1` to read a plain-language exception report. An exception means investigation is required; it is not an instruction to make an automatic correction.
3. **Verify archive without restoration:** `python restore_backup.py "C:\path\to\smd-backup-...zip" --verify-only`.
4. **Restore on an isolated test PC or to a NEW folder:** `python restore_backup.py "C:\path\to\smd-backup-...zip" --destination "C:\SMD-Restore-Test"`. The destination **must not already exist**. Check the resulting `smd.sqlite3` and `photos\` folder. You can point a test instance at that folder, but do **not** overwrite the running app directory.
5. **Check the restored data:** `python inventory_audit.py --db "C:\SMD-Restore-Test\smd.sqlite3"`.

If the desktop software is running while the backup is taken, SQLite produces an internally consistent database snapshot, but photo uploads can still happen concurrently. The script verifies photo consistency and fails if mismatched. For the first real backup, close the desktop application before taking the snapshot.

## What these changes do *not* establish

- This is **local/offline SQLite recovery only**; it does not back up a Supabase cloud project.
- The backup ZIP contains confidential jewellery details, photographs, and owner password hashes. Store it on encrypted storage. There is no built-in ZIP encryption.
- Automatic scheduled backups, an in-app restore wizard, multi-computer synchronization, signed Windows installation, physical hardware acceptance, device-based permissions, and real client validation remain incomplete.
- The tests prove software-level behavior against fictional data, not day-to-day production readiness. Do not make SMD ERP the only record of high-value physical stock until an actual backup/restore drill and operator acceptance testing have passed.
