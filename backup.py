"""Manual snapshot backup of local SQLite plus local item photos.

This is NOT encrypted, scheduled, or tested disaster recovery. Copy the resulting
ZIP securely, and verify a restoration on an isolated machine.
"""
import hashlib
import json
import os
import re
import sqlite3
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from db import DB_PATH
from inventory_media import cloud_enabled, storage_dir

source=Path(DB_PATH)
if not source.is_file():
    raise SystemExit(f'No database found at {source}. Nothing was backed up.')
backup_dir=source.parent/'backups'
backup_dir.mkdir(mode=0o700,parents=True,exist_ok=True)
stamp=datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
dest=backup_dir/f'smd-{stamp}.sqlite3'
archive=backup_dir/f'smd-{stamp}-with-photos.zip'
with sqlite3.connect(str(source)) as original,sqlite3.connect(str(dest)) as copied:
    original.backup(copied)
try:os.chmod(dest,0o600)
except OSError:pass
manifest={'generated_utc':stamp,'files':{},'photos_local':not cloud_enabled()}
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as zipf:
    data=dest.read_bytes()
    zipf.writestr('database.sqlite3',data)
    manifest['files']['database.sqlite3']=hashlib.sha256(data).hexdigest()
    if not cloud_enabled():
        for path in sorted(storage_dir().iterdir()):
            if not path.is_file() or not re.fullmatch('[a-f0-9]{32}\\.jpg',path.name):
                continue
            content=path.read_bytes()
            name='photos/'+path.name
            zipf.writestr(name,content)
            manifest['files'][name]=hashlib.sha256(content).hexdigest()
    zipf.writestr('manifest.json',json.dumps(manifest,indent=2))
try:os.chmod(archive,0o600)
except OSError:pass
with zipfile.ZipFile(archive) as verify:
    assert verify.testzip() is None
    for name,expected in manifest['files'].items():
        assert hashlib.sha256(verify.read(name)).hexdigest()==expected
print('Database snapshot:',dest)
print('Portable photo+DB backup:',archive)
print('Files verified:',len(manifest['files']))
if cloud_enabled():
    print('WARNING: Supabase cloud photo objects are not in this ZIP; back them up separately.')
print('This is a local manual backup, NOT a verified restoration. Keep it confidential.')
