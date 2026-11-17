"""Offline backup/restore and inventory consistency acceptance tests."""
from __future__ import annotations
import hashlib
import json
import os
import sqlite3
import zipfile
from io import BytesIO
from pathlib import Path

import pytest
from PIL import Image
from fastapi.testclient import TestClient
import db
from app import app
from recovery import RecoveryError, create_backup, restore_backup, verify_backup, local_source_paths
from inventory_audit import audit_database


@pytest.fixture()
def stock(tmp_path, monkeypatch):
    dbpath = tmp_path / 'smd.sqlite3'
    monkeypatch.setattr(db, 'DB_PATH', str(dbpath))
    monkeypatch.setenv('SMD_DB_PATH', str(dbpath))
    monkeypatch.setenv('SMD_UPLOAD_DIR', str(tmp_path / 'photos'))
    monkeypatch.setenv('SMD_PHOTO_STORE','local')
    monkeypatch.delenv('SMD_DATABASE_URL', raising=False)
    monkeypatch.setenv('SMD_ADMIN_PASSWORD', 'test-offline-recovery-owner-password')
    with TestClient(app) as client:
        login = client.post('/api/login',json={'username':'owner', 'password':'test-offline-recovery-owner-password'})
        assert login.status_code == 200
        headers = {'x-csrf-token':login.json()['csrf']}
        item=client.post('/api/items',headers=headers,json={
            'tag':'RING-0123','sku':'SMD-ONE-OF-ONE', 'description':'Distinct test ring',
            'kind':'JEWELLERY','metal':'GOLD','purity':'91.6000',
            'gross_g':'5.2500','pieces':1,'diamond_ct':'0'
        })
        assert item.status_code==201,item.text
        buffer=BytesIO();Image.new('RGB',(24,24),(20,50,100)).save(buffer,format='PNG')
        photo=client.post(f'/api/items/{item.json()["id"]}/images',headers=headers,
                          files={'photo':('test.png',buffer.getvalue(),'image/png')})
        assert photo.status_code==201,photo.text
        yield {'db':dbpath,'photos':tmp_path/'photos','base':tmp_path,
               'client':client,'headers':headers,'item_id':item.json()['id']}


def test_actual_stock_and_photo_restore(stock):
    info=stock
    archive=create_backup(info['db'],info['photos'])
    checked=verify_backup(archive)
    assert checked['photo_count']==1
    destination=info['base']/'fresh-restoration'
    result=restore_backup(archive,destination)
    assert result['sessions_invalidated'] and result['photo_count']==1
    assert (destination/'smd.sqlite3').exists()
    with sqlite3.connect(destination/'smd.sqlite3') as con:
        assert con.execute('select count(*) from sessions').fetchone()[0]==0
        assert con.execute('select count(*) from items').fetchone()[0]==1
        img=con.execute('select storage_key,sha256 from item_images').fetchone()
    assert hashlib.sha256((destination/'photos'/img[0]).read_bytes()).hexdigest()==img[1]
    assert audit_database(destination/'smd.sqlite3')['issues_count']==0


def test_restore_never_overwrites_existing_stock(stock):
    archive=create_backup(stock['db'],stock['photos'])
    live_db=stock['db']; before=live_db.read_bytes()
    with pytest.raises(RecoveryError,match='already exists'):
        restore_backup(archive,stock['base'])
    assert live_db.read_bytes()==before


def test_modified_photo_rejected_before_final_backup(stock):
    with sqlite3.connect(stock['db']) as con:
        key=con.execute('select storage_key from item_images').fetchone()[0]
    (stock['photos']/key).write_bytes(b'corrupted photo')
    with pytest.raises(RecoveryError,match='corrupted'):
        create_backup(stock['db'],stock['photos'])
    assert not list((stock['base']/'backups').glob('*.zip'))


def test_corrupted_archive_rejected_without_creating_restore_folder(stock):
    archive=create_backup(stock['db'],stock['photos'])
    tampered=stock['base']/'modified.zip'
    with zipfile.ZipFile(archive) as orig, zipfile.ZipFile(tampered,'w') as out:
        for name in orig.namelist():
            content=orig.read(name)
            if name.startswith('photos/'):content=b'0'*len(content)
            out.writestr(name,content)
    with pytest.raises(RecoveryError,match='checksum'):
        restore_backup(tampered,stock['base']/'should-not-appear')
    assert not (stock['base']/'should-not-appear').exists()


def test_zip_path_traversal_rejected(stock):
    bad=stock['base']/'malicious.zip'
    with zipfile.ZipFile(bad,'w') as z:
        z.writestr('manifest.json','{}')
        z.writestr('database.sqlite3',b'not a DB')
        z.writestr('../malware.txt',b'outside')
    with pytest.raises(RecoveryError,match='unsafe'):
        restore_backup(bad,stock['base']/'no-restore')
    assert not (stock['base']/'no-restore').exists()


def test_default_backup_targets_desktop_records(monkeypatch,tmp_path):
    monkeypatch.delenv('SMD_DB_PATH',raising=False)
    monkeypatch.delenv('SMD_UPLOAD_DIR',raising=False)
    import recovery
    monkeypatch.setattr(recovery,'default_data_directory',lambda:tmp_path/'SMD Jewellery ERP')
    d,p=local_source_paths()
    assert d==tmp_path/'SMD Jewellery ERP'/'smd.sqlite3'
    assert p==tmp_path/'SMD Jewellery ERP'/'photos'


def test_readonly_audit_flags_custody_mismatch_without_changing_records(stock):
    database=stock['db']
    with sqlite3.connect(database) as con:
        con.execute("UPDATE items SET custody='JANGAD_OUT' WHERE tag='RING-0123'")
    before=database.read_bytes()
    issues=audit_database(database)['issues']
    assert any(x['code']=='UNLINKED_JANGAD' for x in issues)
    assert database.read_bytes()==before


def test_readonly_audit_flags_unbalanced_journal(stock):
    from uuid import uuid4
    with sqlite3.connect(stock['db']) as con:
        user=con.execute('SELECT id FROM users LIMIT 1').fetchone()[0]
        acc=str(uuid4());vou=str(uuid4())
        con.execute('INSERT INTO ledger_accounts VALUES(?,?,?,?,?,?)',
                    (acc,'TEST-INR','Test account','ASSET','INR','2026-11-16T00:00:00'))
        con.execute('INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)',
                    (vou,'BAD-0001','Bad voucher','2026-11-16T00:00:00',user))
        con.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',
                    (str(uuid4()),vou,acc,'DR','INR','100.00'))
    issues=audit_database(stock['db'])['issues']
    assert any(x['code']=='UNBALANCED_VOUCHER' for x in issues)


def test_cloud_mode_refuses_incomplete_offline_backup(stock, monkeypatch):
    monkeypatch.setenv('SMD_PHOTO_STORE','supabase')
    with pytest.raises(RecoveryError,match='local SQLite'):
        create_backup(stock['db'],stock['photos'])


def test_audit_accepts_valid_party_and_karigar_movements(stock):
    c=stock['client'];h=stock['headers']
    party=c.post('/api/parties',headers=h,json={'name':'Recipient X','kind':'CUSTOMER'})
    artisan=c.post('/api/parties',headers=h,json={'name':'Artisan K','kind':'KARIGAR'})
    assert party.status_code==201 and artisan.status_code==201
    issue=c.post('/api/party-custody/issue',headers=h,json={
        'party_id':party.json()['id'],'voucher_no':'JG-RECOVERY-1','tags':['RING-0123']})
    assert issue.status_code==201,issue.text
    assert audit_database(stock['db'])['issues_count']==0
    outstanding=c.get('/api/party-custody/outstanding').json()['items']
    returned=c.post('/api/party-custody/return',headers=h,json={
        'voucher_no':'JG-RECOVERY-RETURN-1','line_ids':[outstanding[0]['id']],
        'destination_location_id':'vault-main'})
    assert returned.status_code==201,returned.text
    assert audit_database(stock['db'])['issues_count']==0
    job=c.post('/api/job-bags',headers=h,json={
        'bag_no':'JOB-RECOVERY-1','item_id':stock['item_id'],
        'party_id':artisan.json()['id'],'process':'Polishing'})
    assert job.status_code==201,job.text
    assert audit_database(stock['db'])['issues_count']==0
    received=c.post(f'/api/job-bags/{job.json()["id"]}/receive',headers=h,json={'note':'Verified safe return'})
    assert received.status_code==200,received.text
    assert audit_database(stock['db'])['issues_count']==0


def test_restore_rejects_database_with_missing_photo_reference(stock):
    archive=create_backup(stock['db'],stock['photos'])
    modified=stock['base']/'missing-photo.zip'
    with zipfile.ZipFile(archive) as original, zipfile.ZipFile(modified,'w') as out:
        m=json.loads(original.read('manifest.json'))
        photo_key=next(k for k in m['files'] if k.startswith('photos/'))
        del m['files'][photo_key]
        for name in original.namelist():
            if name=='manifest.json':
                out.writestr(name,json.dumps(m))
            elif name!=photo_key:
                out.writestr(name,original.read(name))
    with pytest.raises(RecoveryError, match='photographs'):
        restore_backup(modified,stock['base']/'missing-photo-restore')
    assert not (stock['base']/'missing-photo-restore').exists()


def test_manifest_rewrite_cannot_hide_photo_tampering(stock):
    archive=create_backup(stock['db'],stock['photos'])
    bad=stock['base']/'forged-manifest.zip'
    with zipfile.ZipFile(archive) as original, zipfile.ZipFile(bad,'w') as out:
        manifest=json.loads(original.read('manifest.json'))
        photo_key=next(k for k in manifest['files'] if k.startswith('photos/'))
        original_photo=original.read(photo_key)
        forged_photo=b'Z'*len(original_photo)
        manifest['files'][photo_key]['sha256']=hashlib.sha256(forged_photo).hexdigest()
        for name in original.namelist():
            if name==photo_key:
                out.writestr(name,forged_photo)
            elif name=='manifest.json':
                out.writestr(name,json.dumps(manifest))
            else:
                out.writestr(name,original.read(name))
    with pytest.raises(RecoveryError,match='stock record'):
        verify_backup(bad)


def test_audit_recognizes_valid_mixed_gold_diamond_and_gemstone(stock):
    c,h = stock['client'],stock['headers']
    ring = c.post('/api/items',headers=h,json={
        'tag':'MIXED-AUDIT-01','sku':'ONE-OF-ONE', 'description':'Gold diamond and ruby ring',
        'kind':'JEWELLERY','metal':'NONE','purity':'0','gross_g':'8.5000',
        'pieces':1,'diamond_ct':'0.2500', 'components':[
            {'type':'METAL','description':'18K gold body','metal':'GOLD','purity':'75','gross_g':'8.0000'},
            {'type':'DIAMOND','description':'Pave diamonds','pieces':4,'carats':'0.2500'},
            {'type':'GEMSTONE','description':'Ruby','pieces':1,'carats':'0.5000'}
        ]})
    assert ring.status_code == 201, ring.text
    assert audit_database(stock['db'])['issues_count'] == 0


def test_audit_flags_item_and_component_fine_weight_drift(stock):
    c,h = stock['client'],stock['headers']
    ring = c.post('/api/items',headers=h,json={
        'tag':'MIXED-AUDIT-02','sku':'ONE-OF-ONE','description':'18K gold diamond ring',
        'kind':'JEWELLERY','metal':'NONE','purity':'0','gross_g':'8.2000',
        'diamond_ct':'0.5000','pieces':1,'components':[
            {'type':'METAL','description':'Gold','metal':'GOLD','purity':'75','gross_g':'8.0000'},
            {'type':'DIAMOND','description':'Diamond','carats':'0.5000'}
        ]})
    assert ring.status_code == 201,ring.text
    ident=ring.json()['id']
    with sqlite3.connect(stock['db']) as con:
        con.execute("UPDATE items SET fine_g='6.1000',diamond_ct='0.4000' WHERE id=?",(ident,))
        con.execute("UPDATE components SET fine_g='6.0100' WHERE item_id=? AND type='METAL'",(ident,))
    report=audit_database(stock['db'])
    codes={p['code'] for p in report['issues'] if p['tag']=='MIXED-AUDIT-02'}
    assert {'ITEM_FINE_MISMATCH','ITEM_DIAMOND_MISMATCH','COMPONENT_FINE_MISMATCH'} <= codes


def test_audit_detects_booked_fine_exceeding_gross(stock):
    with sqlite3.connect(stock['db']) as con:
        con.execute("UPDATE items SET fine_g='9.0000' WHERE tag='RING-0123'")
    codes={p['code'] for p in audit_database(stock['db'])['issues']}
    assert 'FINE_EXCEEDS_GROSS' in codes


def test_audit_detects_balanced_voucher_with_wrong_account_unit(stock):
    from uuid import uuid4
    with sqlite3.connect(stock['db']) as con:
        user=con.execute('SELECT id FROM users LIMIT 1').fetchone()[0]
        gold=str(uuid4()); inr=str(uuid4()); vou=str(uuid4())
        con.execute('INSERT INTO ledger_accounts VALUES(?,?,?,?,?,?)',
                    (gold,'TEST-GOLD','Test gold account','ASSET','GOLD_FINE_G','2026-11-16'))
        con.execute('INSERT INTO ledger_accounts VALUES(?,?,?,?,?,?)',
                    (inr,'TEST-CASH','Test cash account','ASSET','INR','2026-11-16'))
        con.execute('INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)',
                    (vou,'BAD-UNIT-1','Wrong account unit','2026-11-16',user))
        con.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',
                    (str(uuid4()),vou,gold,'DR','INR','100.00'))
        con.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',
                    (str(uuid4()),vou,inr,'CR','INR','100.00'))
    codes={p['code'] for p in audit_database(stock['db'])['issues']}
    assert 'JOURNAL_UNIT_MISMATCH' in codes
    assert 'UNBALANCED_VOUCHER' not in codes


def test_audit_detects_empty_posted_voucher(stock):
    from uuid import uuid4
    with sqlite3.connect(stock['db']) as con:
        user=con.execute('SELECT id FROM users LIMIT 1').fetchone()[0]
        con.execute('INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)',
                    (str(uuid4()),'EMPTY-POST','No lines','2026-11-16',user))
    codes={p['code'] for p in audit_database(stock['db'])['issues']}
    assert 'INCOMPLETE_VOUCHER' in codes


def test_audit_reports_broken_stock_location_but_backup_stays_strict(stock):
    # Simulate an unsafe spreadsheet/import utility bypassing SQLite FKs.
    database = stock['db']
    with sqlite3.connect(database) as con:
        con.execute('PRAGMA foreign_keys=OFF')
        con.execute("UPDATE items SET location_id='MISSING-LOCATION' WHERE tag='RING-0123'")
    before = database.read_bytes()
    report = audit_database(database)
    codes = {problem['code'] for problem in report['issues']}
    assert report['items_checked'] == 1  # Not hidden by an inner join.
    assert 'BROKEN_FOREIGN_KEY' in codes
    assert 'UNKNOWN_STOCK_LOCATION' in codes
    assert database.read_bytes() == before
    with pytest.raises(RecoveryError, match='foreign-key'):
        create_backup(database,stock['photos'])


def test_audit_reports_orphaned_journal_line_without_silently_ignoring_it(stock):
    # A ledger line referencing a deleted account must not disappear from audit.
    from uuid import uuid4
    database = stock['db']
    with sqlite3.connect(database) as con:
        user_id = con.execute('SELECT id FROM users LIMIT 1').fetchone()[0]
        voucher_id = str(uuid4())
        con.execute('''INSERT INTO ledger_vouchers(id,voucher_no,description,posted_at,posted_by)
                       VALUES (?,?,?,?,?)''',
                    (voucher_id,'ORPHAN-0001','Corrupted source','2026-11-16T00:00:00',user_id))
        con.execute('PRAGMA foreign_keys=OFF')
        con.execute('''INSERT INTO ledger_lines(id,voucher_id,account_id,side,unit,amount)
                       VALUES (?,?,?,?,?,?)''',
                    (str(uuid4()),voucher_id,'MISSING-ACCOUNT','DR','INR','100.00'))
    report=audit_database(database)
    assert any(p['code']=='BROKEN_FOREIGN_KEY' and 'ledger_lines' in p['tag']
               for p in report['issues'])
    assert report['read_only'] is True


def test_audit_keeps_balanced_orphaned_lines_in_voucher_totals(stock):
    # Even when an account is missing, both booked sides still count toward
    # voucher completeness and balancing. The missing account remains flagged.
    from uuid import uuid4
    database = stock['db']
    with sqlite3.connect(database) as con:
        con.execute('PRAGMA foreign_keys=OFF')
        user_id = con.execute('SELECT id FROM users LIMIT 1').fetchone()[0]
        voucher_id = str(uuid4())
        valid_account = str(uuid4())
        con.execute('INSERT INTO ledger_accounts VALUES(?,?,?,?,?,?)',
                    (valid_account, 'AUDIT-VALID-INR', 'Valid INR account',
                     'ASSET', 'INR', '2026-11-17T00:00:00'))
        con.execute('INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)',
                    (voucher_id, 'ORPHAN-BALANCED', 'Both original sides retained',
                     '2026-11-17T00:00:00', user_id))
        con.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',
                    (str(uuid4()), voucher_id, 'MISSING-ACCOUNT',
                     'DR', 'INR', '100.00'))
        con.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',
                    (str(uuid4()), voucher_id, valid_account,
                     'CR', 'INR', '100.00'))

    report = audit_database(database)
    assert any(problem['code'] == 'BROKEN_FOREIGN_KEY' and
               problem['tag'].startswith('ledger_lines:')
               for problem in report['issues'])
    false_reports = [
        problem for problem in report['issues']
        if problem['tag'] == voucher_id and
           problem['code'] in ('INCOMPLETE_VOUCHER', 'UNBALANCED_VOUCHER',
                               'JOURNAL_UNIT_MISMATCH')
    ]
    assert false_reports == []
