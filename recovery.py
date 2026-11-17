"""Verified, local-only SMD ERP backup and restore.

No cloud sync, background tasks, or overwrite-in-place recovery. Restores always
create a NEW application-data folder. Existing stock records are never replaced.
"""
from __future__ import annotations

from contextlib import closing

import hashlib
import json
import os
import re
import shutil
import sqlite3
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from smd_core.storage import data_directory

PHOTO_NAME = re.compile(r"photos/[a-f0-9]{32}\.jpg\Z")
MAX_DB_BYTES = 512 * 1024 * 1024
MAX_PHOTO_BYTES = 20 * 1024 * 1024
MAX_TOTAL_BYTES = 3 * 1024 * 1024 * 1024
MAX_MEMBERS = 50000
MANIFEST_NAME = "manifest.json"
DB_NAME = "database.sqlite3"


class RecoveryError(ValueError):
    """Backup validation failed without changing live data."""


def default_data_directory() -> Path:
    # Keep the public recovery API, but never import the desktop/WebView shell
    # simply to resolve a data folder during an offline backup.
    return data_directory()


def local_source_paths(db_path: Path | None = None, photos: Path | None = None) -> tuple[Path, Path]:
    # A desktop process sets SMD_DB_PATH explicitly. A separate backup command
    # uses the desktop data directory rather than a fresh project-root database.
    database = Path(db_path or os.getenv("SMD_DB_PATH") or default_data_directory() / "smd.sqlite3")
    photo_dir = Path(photos or os.getenv("SMD_UPLOAD_DIR") or database.parent / "photos")
    return database.expanduser().resolve(), photo_dir.expanduser().resolve()


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _healthy_sqlite(db_file: Path, *, allow_broken_references: bool = False) -> list[str]:
    try:
        con = sqlite3.connect(db_file.as_uri() + "?mode=ro", uri=True)
        with con:
            integrity = con.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise RecoveryError("Database integrity check failed")
            if not allow_broken_references and con.execute("PRAGMA foreign_key_check").fetchone():
                raise RecoveryError("Database has broken foreign-key references")
            mandatory = {"items", "item_images", "users", "movements", "parties", "sessions"}
            tables = {row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not mandatory <= tables:
                raise RecoveryError("Backup does not contain the expected SMD ERP tables")
            keys = [row[0] for row in con.execute("SELECT storage_key FROM item_images")]
            if len(keys) != len(set(keys)):
                raise RecoveryError("Duplicate photo storage keys in the database")
            return keys
    except sqlite3.DatabaseError as exc:
        raise RecoveryError("Database cannot be read safely") from exc
    finally:
        if "con" in locals():
            con.close()


def create_backup(db_path: Path | None = None, photos: Path | None = None,
                  output_dir: Path | None = None) -> Path:
    if os.getenv("SMD_PHOTO_STORE", "local").lower() == "supabase" or os.getenv("SMD_DATABASE_URL"):
        raise RecoveryError("This tool backs up local SQLite and local photos only; cloud data requires a separate backup")
    database, photo_dir = local_source_paths(db_path, photos)
    if not database.is_file() or database.is_symlink():
        raise RecoveryError(f"No safe local database found at {database}")
    if not photo_dir.is_dir() or photo_dir.is_symlink():
        raise RecoveryError(f"Local photo directory is missing at {photo_dir}")
    destination_dir = Path(output_dir or database.parent / "backups").expanduser().resolve()
    destination_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    destination = destination_dir / f"smd-backup-{timestamp}.zip"
    # The temporary file is not left behind when verification fails.
    with tempfile.TemporaryDirectory(prefix="smd-backup-", dir=destination_dir) as workspace:
        workspace = Path(workspace)
        snapshot = workspace / DB_NAME
        try:
            with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as src:
                with closing(sqlite3.connect(snapshot)) as dst:
                    src.backup(dst)  # Consistent online snapshot even with WAL mode.
        except sqlite3.DatabaseError as exc:
            raise RecoveryError("Could not make a consistent SQLite snapshot") from exc
        keys = _healthy_sqlite(snapshot)
        files = {DB_NAME: {"sha256": _sha256(snapshot), "size": snapshot.stat().st_size}}
        if files[DB_NAME]["size"] > MAX_DB_BYTES:
            raise RecoveryError("Database exceeds the supported single-backup limit")
        # Only images actually referenced by the snapshot are included. If one
        # goes missing or changes while backing up, fail instead of silently losing it.
        with closing(sqlite3.connect(snapshot)) as con:
            image_rows = con.execute("SELECT storage_key,sha256 FROM item_images").fetchall()
        total = snapshot.stat().st_size
        for key, expected_hash in image_rows:
            name = f"photos/{key}"
            if not PHOTO_NAME.fullmatch(name):
                raise RecoveryError("Database contains an unsafe photo filename")
            p = photo_dir / key
            if not p.is_file() or p.is_symlink():
                raise RecoveryError(f"Photo missing for an inventoried item: {key}")
            length = p.stat().st_size
            if length <= 0 or length > MAX_PHOTO_BYTES:
                raise RecoveryError(f"Photo size is invalid for {key}")
            checksum = _sha256(p)
            if checksum != expected_hash:
                raise RecoveryError(f"Photo contents changed or are corrupted: {key}")
            total += length
            if total > MAX_TOTAL_BYTES:
                raise RecoveryError("Backup exceeds size safety limit")
            files[name] = {"sha256": checksum, "size": length}
        if len(files) + 1 > MAX_MEMBERS:
            raise RecoveryError("Too many photos for a single backup")
        manifest = {"format": "smd-jewellery-erp-offline-backup", "version": 1,
                    "created_utc": timestamp, "photos_local": True, "files": files}
        temporary_archive = workspace / "backup.zip"
        with zipfile.ZipFile(temporary_archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as out:
            out.write(snapshot, DB_NAME)
            for name in files:
                if name.startswith("photos/"):
                    out.write(photo_dir / name[7:], name)
            out.writestr(MANIFEST_NAME, json.dumps(manifest, sort_keys=True, separators=(",", ":")))
        # Validate resulting ZIP before the atomic final rename.
        verify_backup(temporary_archive)
        os.replace(temporary_archive, destination)
    try:
        os.chmod(destination, 0o600)
    except OSError:
        pass
    return destination


def verify_backup(archive: Path) -> dict:
    path = Path(archive).expanduser().resolve()
    if not path.is_file():
        raise RecoveryError("Backup file not found")
    try:
        with zipfile.ZipFile(path) as z:
            info = z.infolist()
            names = [i.filename for i in info]
            if len(names) > MAX_MEMBERS or len(names) != len(set(names)):
                raise RecoveryError("Duplicate or excessive entries in the archive")
            if DB_NAME not in names or MANIFEST_NAME not in names:
                raise RecoveryError("Required backup files missing")
            if any((i.is_dir() or i.flag_bits & 0x1 or (i.external_attr >> 16) & 0o170000 == 0o120000)
                   for i in info):
                raise RecoveryError("Encrypted entries, links, or directories are not allowed")
            if any(n not in (DB_NAME, MANIFEST_NAME) and not PHOTO_NAME.fullmatch(n) for n in names):
                raise RecoveryError("Unexpected or unsafe archive entry")
            sizes = {i.filename: i.file_size for i in info}
            if sizes[MANIFEST_NAME] > 8 * 1024 * 1024 or sizes[DB_NAME] > MAX_DB_BYTES:
                raise RecoveryError("Archive contains oversized files")
            if sum(sizes.values()) > MAX_TOTAL_BYTES:
                raise RecoveryError("Archive exceeds safety limit")
            if any(n.startswith("photos/") and (sizes[n] <= 0 or sizes[n] > MAX_PHOTO_BYTES) for n in names):
                raise RecoveryError("Archive contains oversized photos")
            manifest = json.loads(z.read(MANIFEST_NAME).decode("utf-8"))
            if (not isinstance(manifest, dict) or manifest.get("format") != "smd-jewellery-erp-offline-backup"
                    or manifest.get("version") != 1 or manifest.get("photos_local") is not True
                    or not isinstance(manifest.get("files"), dict)):
                raise RecoveryError("Unknown or incomplete backup format")
            files = manifest["files"]
            if set(files) != set(names) - {MANIFEST_NAME}:
                raise RecoveryError("Backup manifest and file list disagree")
            for name, metadata in files.items():
                if not isinstance(metadata, dict) or metadata.get("size") != sizes[name]:
                    raise RecoveryError("Backup file size does not match manifest")
                digest = hashlib.sha256()
                with z.open(name) as member:
                    for chunk in iter(lambda: member.read(1024 * 1024), b""):
                        digest.update(chunk)
                if digest.hexdigest() != metadata.get("sha256"):
                    raise RecoveryError("Backup checksum mismatch for " + name)
            # Check the actual SQLite backup, not only the manifest contents.
            with tempfile.TemporaryDirectory(prefix="smd-verify-") as folder:
                db_file = Path(folder) / DB_NAME
                with z.open(DB_NAME) as src, db_file.open("wb") as dst:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
                keys = set(_healthy_sqlite(db_file))
                with closing(sqlite3.connect(db_file)) as snapshot:
                    recorded_photos = snapshot.execute("SELECT storage_key,sha256 FROM item_images").fetchall()
                if {"photos/" + k for k in keys} != set(files) - {DB_NAME}:
                    raise RecoveryError("The archive does not contain exactly the database's referenced photographs")
                for key, source_digest in recorded_photos:
                    if files["photos/" + key]["sha256"] != source_digest:
                        raise RecoveryError("Photograph checksum disagrees with its stock record")
            return {"created_utc": manifest.get("created_utc"), "photo_count": len(keys),
                    "size_bytes": sum(sizes.values()), "format_version": 1}
    except (zipfile.BadZipFile, OSError, json.JSONDecodeError, UnicodeError, KeyError, TypeError) as exc:
        raise RecoveryError("Invalid, incomplete or unreadable SMD backup archive") from exc


def restore_backup(archive: Path, destination: Path) -> dict:
    # Recovery never replaces a live or existing inventory folder. A second
    # existing installation requires human-assisted migration, not overwrite.
    target = Path(destination).expanduser().absolute()
    if target.exists() or target.is_symlink():
        raise RecoveryError("Restore destination already exists. Choose a NEW empty folder; original stock was not changed")
    target.parent.mkdir(parents=True, exist_ok=True)
    result = verify_backup(archive)
    with tempfile.TemporaryDirectory(prefix=".smd-restore-", dir=target.parent) as temp:
        stage = Path(temp)
        with zipfile.ZipFile(archive) as z:
            with z.open(DB_NAME) as src, (stage / "smd.sqlite3").open("wb") as dest:
                shutil.copyfileobj(src, dest, 1024 * 1024)
            (stage / "photos").mkdir()
            for name in z.namelist():
                if name.startswith("photos/"):
                    with z.open(name) as src, (stage / name).open("wb") as dest:
                        shutil.copyfileobj(src, dest, 1024 * 1024)
        # Revalidate after staging, including DB/photo association. Invalidate
        # old login sessions; password hashes remain available to the owner.
        keys = _healthy_sqlite(stage / "smd.sqlite3")
        if len(keys) != result["photo_count"]:
            raise RecoveryError("Restored photo metadata is incomplete")
        with closing(sqlite3.connect(stage / "smd.sqlite3")) as con:
            rows = con.execute("SELECT storage_key,sha256 FROM item_images").fetchall()
            for key, expected in rows:
                if not PHOTO_NAME.fullmatch("photos/" + key) or _sha256(stage / "photos" / key) != expected:
                    raise RecoveryError("A restored stock photograph does not match its source record")
        with closing(sqlite3.connect(stage / "smd.sqlite3")) as con, con:
            con.execute("DELETE FROM sessions")
        _healthy_sqlite(stage / "smd.sqlite3")
        os.replace(stage, target)
    return {"destination": str(target), "photo_count": len(keys), "sessions_invalidated": True}
