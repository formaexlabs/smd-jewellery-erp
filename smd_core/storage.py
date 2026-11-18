"""Pure local application-storage contract shared by desktop and recovery.

Never imports the WebView2 shell, FastAPI, database connections or ERP modules.
This is intentionally small: no schema migration, stock adjustment, network
access, or backup operations happen when importing this module.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path


def data_directory(platform=None, home=None, environ=None) -> Path:
    """Return the historical SMD data folder without creating anything."""
    platform = platform or sys.platform
    home = Path(home) if home is not None else Path.home()
    env = os.environ if environ is None else environ
    if platform == 'win32':
        base = Path(env.get('LOCALAPPDATA') or home / 'AppData' / 'Local')
        return base / 'SMD Jewellery ERP'
    if platform == 'darwin':
        return home / 'Library' / 'Application Support' / 'SMD Jewellery ERP'
    return Path(env.get('XDG_DATA_HOME') or home / '.local' / 'share') / 'smd-jewellery-erp'


def configure_local_data(base: Path | None = None) -> Path:
    """Set the exact local-only environment used by the existing desktop.

    Only creates the application's folder/photos directory. Never deletes,
    overwrites or migrates existing customer stock or photos.
    """
    base = base or data_directory()
    base.mkdir(parents=True, exist_ok=True)
    (base / 'photos').mkdir(exist_ok=True)
    # Desktop forces local storage even if its shell inherited cloud env vars.
    os.environ.pop('SMD_DATABASE_URL', None)
    os.environ['SMD_PHOTO_STORE'] = 'local'
    os.environ['SMD_DB_PATH'] = str(base / 'smd.sqlite3')
    os.environ['SMD_UPLOAD_DIR'] = str(base / 'photos')
    return base
