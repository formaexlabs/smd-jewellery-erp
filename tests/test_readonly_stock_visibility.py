"""Read-only stock endpoints must not hide an item when its location link is corrupt."""
from __future__ import annotations

import sqlite3

from fastapi.testclient import TestClient

import db
from app import app


def test_unlocated_tag_stays_visible_in_inventory_and_stock_reports(tmp_path, monkeypatch):
    database = tmp_path / 'isolated-smd.sqlite3'
    monkeypatch.setattr(db, 'DB_PATH', str(database))
    monkeypatch.setenv('SMD_DB_PATH', str(database))
    monkeypatch.setenv('SMD_UPLOAD_DIR', str(tmp_path / 'photos'))
    monkeypatch.setenv('SMD_PHOTO_STORE', 'local')
    monkeypatch.delenv('SMD_DATABASE_URL', raising=False)
    monkeypatch.setenv('SMD_ADMIN_PASSWORD', 'test-only-owner-password-1234')

    with TestClient(app) as client:
        login = client.post('/api/login', json={
            'username': 'owner', 'password': 'test-only-owner-password-1234'
        })
        assert login.status_code == 200, login.text
        headers = {'x-csrf-token': login.json()['csrf']}

        created = client.post('/api/items', headers=headers, json={
            'tag': 'ORPHAN-VISIBLE-01',
            'sku': 'TEST-STOCK-STYLE',
            'description': 'Test ring with a deleted location reference',
            'kind': 'JEWELLERY',
            'metal': 'GOLD',
            'purity': '91.6000',
            'gross_g': '5.2500',
            'pieces': 1,
            'diamond_ct': '0'
        })
        assert created.status_code == 201, created.text

        # Confirm the ordinary case remains intact.
        normal = client.get('/api/inventory/search', params={'q': 'ORPHAN-VISIBLE-01'})
        assert normal.status_code == 200 and normal.json()['total'] == 1
        assert normal.json()['items'][0]['location_code'] == 'MAIN'

        # Simulate a damaged foreign key from an unsafe external editor.
        with sqlite3.connect(database) as con:
            con.execute('PRAGMA foreign_keys=OFF')
            con.execute(
                "UPDATE items SET location_id='DELETED-LOCATION' WHERE tag='ORPHAN-VISIBLE-01'"
            )

        simple = client.get('/api/items', params={'q': 'ORPHAN-VISIBLE-01'})
        assert simple.status_code == 200
        assert len(simple.json()) == 1
        assert simple.json()[0]['tag'] == 'ORPHAN-VISIBLE-01'
        assert simple.json()[0]['location_code'] is None

        catalog = client.get('/api/inventory/search', params={'q': 'ORPHAN-VISIBLE-01'})
        assert catalog.status_code == 200
        assert catalog.json()['total'] == 1
        assert len(catalog.json()['items']) == 1
        assert catalog.json()['items'][0]['tag'] == 'ORPHAN-VISIBLE-01'
        assert catalog.json()['items'][0]['location_code'] is None

        report = client.get('/api/reports/stock')
        assert report.status_code == 200
        missing = [row for row in report.json()
                   if row['location'] == '[Missing location]']
        assert len(missing) == 1
        assert missing[0]['pieces'] == 1

        # Read-only requests never repair the broken reference behind the scenes.
        with sqlite3.connect(database) as con:
            location = con.execute(
                "SELECT location_id FROM items WHERE tag='ORPHAN-VISIBLE-01'"
            ).fetchone()[0]
        assert location == 'DELETED-LOCATION'
