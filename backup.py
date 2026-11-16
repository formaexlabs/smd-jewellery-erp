"""Manual, consistent, local SQLite backup with checksum.

Not a substitute for encrypted, verified off-site production backups.
"""
import hashlib
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from db import DB_PATH

source=Path(DB_PATH)
if not source.is_file():
    raise SystemExit(f'No database found at {source}. Nothing was backed up.')
backup_dir=source.parent/'backups'
backup_dir.mkdir(mode=0o700,parents=True,exist_ok=True)
dest=backup_dir/f'smd-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}.sqlite3'
with sqlite3.connect(str(source)) as original,sqlite3.connect(str(dest)) as copied:
    original.backup(copied)
try:os.chmod(dest,0o600)
except OSError:pass
checksum=hashlib.sha256(dest.read_bytes()).hexdigest()
print('Backup:',dest)
print('SHA256:',checksum)
print('Verify restoration separately before trusting the backup for recovery.')
