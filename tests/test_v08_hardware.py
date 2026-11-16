"""v0.8 hardware-station API contracts, immutable weighing and print templates."""
import sqlite3
import pytest
from fastapi.testclient import TestClient
import db
from app import app
from hardware_io import normalize_tag, parse_scale_frame


@pytest.fixture()
def station(tmp_path, monkeypatch):
    monkeypatch.setattr(db, 'DB_PATH', str(tmp_path/'hardware.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD', 'temporary-development-pass-123')
    with TestClient(app) as client:
        response = client.post('/api/login', json={
            'username':'owner','password':'temporary-development-pass-123'})
        assert response.status_code == 200
        yield client, {'X-CSRF-Token':response.json()['csrf']}


def piece(client, csrf, tag='RING-001', gross='5.2500', description='Gold ring'):
    res = client.post('/api/items', headers=csrf, json={
        'tag':tag,'sku':'STYLE-001','description':description,
        'kind':'JEWELLERY','metal':'GOLD','purity':'91.6000',
        'gross_g':gross,'pieces':1,
    })
    assert res.status_code == 201, res.text
    return res.json()['id']


def test_scale_parser_is_explicit_and_refuses_ambiguous_or_unsafe_readings():
    assert parse_scale_frame('ST,GS,+0005.250 g')==('5.2500','STABLE')
    assert parse_scale_frame('US,GS,5.251g')==('5.2510','UNSTABLE')
    assert parse_scale_frame('5.250 g')==('5.2500','UNVERIFIED')
    assert parse_scale_frame('0.005 kg')==('5.0000','UNVERIFIED')
    assert parse_scale_frame('S S 5.250g')==('5.2500','STABLE')
    for unsafe in ('5.250','5.250 ct','5.2 g 8.1 g','-5.200 g','0 g',
                   '1000001 g','ST,GS,3.14566 g','ST,GS,5.250 g\x00'):
        with pytest.raises(ValueError):parse_scale_frame(unsafe)
    assert normalize_tag('SMD-STOCK:ring-001')=='RING-001'
    with pytest.raises(ValueError):normalize_tag('../../etc/passwd%')


def test_scanner_exact_tag_lookup_and_authentication(station):
    c,h=station
    ident=piece(c,h)
    assert c.get('/api/hardware/lookup?tag=RING-001').json()['id']==ident
    assert c.get('/api/hardware/lookup?tag=SMD-STOCK%3Aring-001').json()['tag']=='RING-001'
    assert c.get('/api/hardware/lookup?tag=RING').status_code==404
    assert c.get('/api/hardware/lookup?tag=RING-001%25').status_code==422
    assert c.get('/api/hardware/weighings').json()==[]
    other=TestClient(app)
    assert other.get('/api/hardware/lookup?tag=RING-001').status_code==401
    assert other.post('/api/hardware/weighings',json={
        'tag':'RING-001','raw_frame':'ST,GS,5.250g'}).status_code==401


def test_operator_confirmed_scale_evidence_is_append_only_and_does_not_mutate_stock(station):
    c,h=station
    ident=piece(c,h)
    raw={'tag':'SMD-STOCK:ring-001','raw_frame':'ST,GS,+0005.250 g',
         'device_label':'Bench balance (operator-selected)','tolerance_g':'0.0200'}
    assert c.post('/api/hardware/weighings',json=raw).status_code==403
    ok=c.post('/api/hardware/weighings',headers=h,json=raw)
    assert ok.status_code==201,ok.text
    assert ok.json()['measured_g']=='5.2500'
    assert ok.json()['assessment']=='MATCH'
    assert ok.json()['stability']=='STABLE'
    assert 'not changed' in ok.json()['note']
    bad=c.post('/api/hardware/weighings',headers=h,json={**raw,'raw_frame':'US,GS,+5.810g'})
    assert bad.status_code==201,bad.text
    assert bad.json()['assessment']=='MISMATCH'
    assert bad.json()['stability']=='UNSTABLE'
    assert c.get('/api/items/'+ident).json()['gross_g']=='5.2500'
    assert len(c.get('/api/hardware/weighings?tag=RING-001').json())==2
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) AS n FROM audit_events WHERE event_type='SCALE_READING'").fetchone()['n']==2
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('UPDATE scale_weighings SET assessment=? WHERE id=?',('MATCH',ok.json()['id']))
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('DELETE FROM scale_weighings WHERE id=?',(ok.json()['id'],))


def test_scale_rejects_missing_tag_bad_units_untrusted_frame_and_tolerance(station):
    c,h=station;piece(c,h)
    examples=[({'tag':'MISSING-001','raw_frame':'5.250g'},404),
              ({'tag':'RING-001','raw_frame':'123'},422),
              ({'tag':'RING-001','raw_frame':'5.251ct'},422),
              ({'tag':'RING-001','raw_frame':'5.251g','tolerance_g':'5'},422),
              ({'tag':'RING-001','raw_frame':'5.251g','device_label':'\x00'},422)]
    for body,expected in examples:
        r=c.post('/api/hardware/weighings',headers=h,json=body)
        assert r.status_code==expected,(body,r.status_code,r.text)
    assert c.get('/api/hardware/weighings').json()==[]


def test_print_templates_are_authenticated_parametrized_and_do_not_merge_tags(station):
    c,h=station
    ids=[piece(c,h,'RING-001','5.2500','Unique ring 1'),piece(c,h,'RING-002','5.5500','Unique ring 2')]
    for layout,paper in [('a4','size:A4'),('thermal_60x40','size:60mm 40mm'),
                         ('thermal_50x30','size:50mm 30mm')]:
        r=c.get('/api/inventory/labels',params={'tags':'RING-001,RING-002','layout':layout,'copies':2})
        assert r.status_code==200,r.text
        assert paper in r.text
        assert r.text.count('<article class="label">')==4
        assert r.text.count('RING-001')==2 and r.text.count('RING-002')==2
        assert r.headers['cache-control']=='private, no-store'
    assert c.get('/api/inventory/labels',params={'tags':'RING-001','copies':'6'}).status_code==422
    assert c.get('/api/inventory/labels',params={'tags':'RING-001','layout':'random'}).status_code==422
    assert c.get('/api/inventory/labels',params={'tags':'RING-001,RING-001'}).status_code==422
    for ident in ids:
        assert c.get(f'/api/items/{ident}/label/barcode').status_code==200
        assert c.get(f'/api/items/{ident}/label/qr').status_code==200
    with TestClient(app) as outsider:
        assert outsider.get('/api/inventory/labels?tags=RING-001').status_code==401
        assert outsider.get(f'/api/items/{ids[0]}/label/barcode').status_code==401


def test_label_description_is_html_escaped(station):
    c,h=station
    piece(c,h,description='<img src=x onerror=alert(9)>')
    r=c.get('/api/inventory/labels?tags=RING-001')
    assert r.status_code==200
    assert '&lt;img' in r.text
    assert '<img src=x onerror=' not in r.text


def test_scale_preview_is_review_only_and_requires_authenticated_csrf(station):
    c,h=station;piece(c,h)
    data={'raw_frame':'ST,GS,+0005.250 g'}
    assert c.post('/api/hardware/parse',json=data).status_code==403
    r=c.post('/api/hardware/parse',headers=h,json=data)
    assert r.status_code==200,r.text
    assert r.json()['measured_g']=='5.2500'
    assert r.json()['stability']=='STABLE'
    assert c.post('/api/hardware/parse',headers=h,json={'raw_frame':'5.5ct'}).status_code==422
    assert c.get('/api/items?q=RING-001').json()[0]['gross_g']=='5.2500'
    assert c.get('/api/hardware/weighings').json()==[]
