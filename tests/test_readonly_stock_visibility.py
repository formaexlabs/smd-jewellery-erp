"""Read-only stock endpoints must not hide an item when its location link is corrupt."""
from __future__ import annotations

import sqlite3
from decimal import Decimal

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
        initial = normal.json()['items'][0]
        recorded_gross = Decimal(initial['gross_g'])
        recorded_fine = Decimal(initial['fine_g'])
        assert recorded_gross == Decimal('5.2500')
        assert recorded_fine == Decimal('4.8090')

        original_report = client.get('/api/reports/stock')
        assert original_report.status_code == 200
        original_gold = [
            row for row in original_report.json()
            if row['kind'] == 'JEWELLERY' and row['metal'] == 'GOLD'
        ]
        assert len(original_gold) == 1
        assert original_gold[0]['pieces'] == 1
        assert Decimal(original_gold[0]['gross_g']) == recorded_gross
        assert Decimal(original_gold[0]['fine_g']) == recorded_fine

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
        assert Decimal(simple.json()[0]['gross_g']) == recorded_gross
        assert Decimal(simple.json()[0]['fine_g']) == recorded_fine

        catalog = client.get('/api/inventory/search', params={'q': 'ORPHAN-VISIBLE-01'})
        assert catalog.status_code == 200
        assert catalog.json()['total'] == 1
        assert len(catalog.json()['items']) == 1
        assert catalog.json()['items'][0]['tag'] == 'ORPHAN-VISIBLE-01'
        assert catalog.json()['items'][0]['location_code'] is None
        assert Decimal(catalog.json()['items'][0]['gross_g']) == recorded_gross
        assert Decimal(catalog.json()['items'][0]['fine_g']) == recorded_fine

        report = client.get('/api/reports/stock')
        assert report.status_code == 200
        missing = [row for row in report.json()
                   if row['location'] == '[Missing location]']
        assert len(missing) == 1
        assert missing[0]['pieces'] == original_gold[0]['pieces']
        assert Decimal(missing[0]['gross_g']) == Decimal(original_gold[0]['gross_g'])
        assert Decimal(missing[0]['fine_g']) == Decimal(original_gold[0]['fine_g'])
        assert Decimal(missing[0]['gross_g']) == recorded_gross
        assert Decimal(missing[0]['fine_g']) == recorded_fine

        # Stock-position totals must include the tag but never claim it is
        # physically on site or out on Jangad without supporting evidence.
        position = client.get('/api/reports/stock-position')
        assert position.status_code == 200
        body = position.json()
        assert body['positions']['owned_unlocated']['tags'] == 1
        assert body['positions']['owned_unlocated']['pieces'] == 1
        assert Decimal(body['positions']['owned_unlocated']['gross_g']) == recorded_gross
        assert Decimal(body['positions']['owned_unlocated']['gold_fine_g']) == recorded_fine
        assert body['positions']['owned_on_site']['tags'] == 0
        assert body['positions']['owned_jangad_out']['tags'] == 0
        assert body['physically_on_site']['tags'] == 0
        assert body['owned_total']['tags'] == 1
        assert Decimal(body['owned_total']['gross_g']) == recorded_gross
        assert Decimal(body['owned_total']['gold_fine_g']) == recorded_fine
        assert any(a['tag'] == 'ORPHAN-VISIBLE-01' and 'missing location' in a['problem']
                   for a in body['anomalies'])

        # Read-only requests never repair the broken reference behind the scenes.
        with sqlite3.connect(database) as con:
            location = con.execute(
                "SELECT location_id FROM items WHERE tag='ORPHAN-VISIBLE-01'"
            ).fetchone()[0]
        assert location == 'DELETED-LOCATION'


def test_missing_third_party_location_is_not_mislabeled_as_offsite(env):
    from test_workflows import post, item_base

    client, headers = env
    party_id = post(client, headers, '/api/parties', {
        'name': 'Fictional approval supplier', 'kind': 'SUPPLIER'
    })['id']
    post(client, headers, '/api/items', item_base(
        tag='THIRD-PARTY-UNLOCATED', ownership='THIRD_PARTY',
        custody='JANGAD_IN', custodian_party_id=party_id
    ))
    before = client.get('/api/reports/stock-position')
    assert before.status_code == 200
    assert before.json()['positions']['third_party_on_site']['tags'] == 1

    # The fixture uses a disposable SQLite file. No real inventory is touched.
    with sqlite3.connect(db.DB_PATH) as con:
        con.execute('PRAGMA foreign_keys=OFF')
        con.execute("UPDATE items SET location_id='MISSING-THIRD-PARTY-SITE' "
                    "WHERE tag='THIRD-PARTY-UNLOCATED'")

    after = client.get('/api/reports/stock-position')
    assert after.status_code == 200
    data = after.json()
    assert data['positions']['third_party_unlocated']['tags'] == 1
    assert data['positions']['third_party_on_site']['tags'] == 0
    assert data['positions']['third_party_elsewhere']['tags'] == 0
    assert data['third_party_total']['tags'] == 1
    assert data['physically_on_site']['tags'] == 0
    assert data['third_party_total']['gold_fine_g'] == before.json()['third_party_total']['gold_fine_g']
    assert any(a['tag'] == 'THIRD-PARTY-UNLOCATED' and 'missing location' in a['problem']
               for a in data['anomalies'])
