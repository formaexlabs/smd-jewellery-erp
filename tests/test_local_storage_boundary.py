"""Verify extraction of shared storage paths without changing business records.

No test opens the actual Windows inventory folder or writes a real database.
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import desktop
from smd_core import storage as local_storage
import recovery


ROOT = Path(__file__).resolve().parents[1]


def test_storage_paths_match_existing_desktop_public_contract(tmp_path):
    home = tmp_path / "home"
    win_local = tmp_path / "appdata"
    linux_data = tmp_path / "xdg"

    assert desktop.data_directory is local_storage.data_directory
    assert desktop.configure_local_data is local_storage.configure_local_data
    assert local_storage.data_directory("win32", home, {"LOCALAPPDATA": str(win_local)}) == (
        win_local / "SMD Jewellery ERP"
    )
    assert local_storage.data_directory("win32", home, {}) == (
        home / "AppData" / "Local" / "SMD Jewellery ERP"
    )
    assert local_storage.data_directory("darwin", home, {}) == (
        home / "Library" / "Application Support" / "SMD Jewellery ERP"
    )
    assert local_storage.data_directory("linux", home, {}) == (
        home / ".local" / "share" / "smd-jewellery-erp"
    )
    assert local_storage.data_directory("linux", home, {"XDG_DATA_HOME": str(linux_data)}) == (
        linux_data / "smd-jewellery-erp"
    )


def test_local_configuration_preserves_existing_db_and_photos(monkeypatch, tmp_path):
    base = tmp_path / "existing SMD Jewellery ERP"
    photos = base / "photos"
    photos.mkdir(parents=True)
    db = base / "smd.sqlite3"
    image = photos / "existing-jewellery.jpg"
    db.write_bytes(b"untouched database placeholder")
    image.write_bytes(b"untouched image placeholder")
    monkeypatch.setenv("SMD_DATABASE_URL", "postgres://do-not-connect")
    monkeypatch.setenv("SMD_PHOTO_STORE", "supabase")
    monkeypatch.setenv("SMD_DB_PATH", "unrelated-old-value")
    monkeypatch.setenv("SMD_UPLOAD_DIR", "unrelated-photo-path")

    assert desktop.configure_local_data(base) == base
    assert os.getenv("SMD_DATABASE_URL") is None
    assert os.getenv("SMD_PHOTO_STORE") == "local"
    assert os.getenv("SMD_DB_PATH") == str(db)
    assert os.getenv("SMD_UPLOAD_DIR") == str(photos)
    assert db.read_bytes() == b"untouched database placeholder"
    assert image.read_bytes() == b"untouched image placeholder"


def test_recovery_defaults_remain_compatible(monkeypatch, tmp_path):
    target = tmp_path / "storage"
    monkeypatch.delenv("SMD_DB_PATH", raising=False)
    monkeypatch.delenv("SMD_UPLOAD_DIR", raising=False)
    monkeypatch.setattr(recovery, "default_data_directory", lambda: target)
    db, photos = recovery.local_source_paths()
    assert db == target / "smd.sqlite3"
    assert photos == target / "photos"


def test_importing_offline_recovery_does_not_import_desktop_gui():
    # The old dependency pulled desktop into the backup CLI; the new boundary
    # must stay import-only, without tkinter/WebView2 or app.py side effects.
    check = (
        "import sys; import recovery;"
        "assert 'desktop' not in sys.modules;"
        "assert 'app' not in sys.modules;"
        "assert 'webview' not in sys.modules;"
        "from smd_core.storage import data_directory;"
        "assert recovery.default_data_directory() == data_directory()"
    )
    result = subprocess.run(
        [sys.executable, "-c", check], cwd=ROOT,
        capture_output=True, text=True, timeout=20, check=False,
    )
    assert result.returncode == 0, result.stderr


def test_storage_extraction_does_not_change_inventory_api_implementations():
    desktop_source = (ROOT / "desktop.py").read_text(encoding="utf-8")
    recovery_source = (ROOT / "recovery.py").read_text(encoding="utf-8")
    storage_source = (ROOT / "smd_core/storage.py").read_text(encoding="utf-8")
    assert "from smd_core.storage import data_directory, configure_local_data" in desktop_source
    assert "from smd_core.storage import data_directory" in recovery_source
    assert "from desktop import" not in recovery_source
    assert "os.environ.pop('SMD_DATABASE_URL', None)" in storage_source
    assert "def create_backup" in recovery_source
    assert "def restore_backup" in recovery_source
