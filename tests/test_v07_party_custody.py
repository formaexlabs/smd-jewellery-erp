"""v0.7: 50 unique pieces to X, one to Y, partial receipts and party transfers."""
import pytest
from fastapi.testclient import TestClient
import sqlite3
import db
from app import app

@pytest.fixture()
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'party.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','test-only-long-password-123')
    with TestClient(app) as c:
        login=c.post('/api/login',json={'username':'owner','password':'test-only-long-password-123'})
        assert login.status_code==200,login.text
        yield c, {'X-CSRF-Token':login.json()['csrf']}


def req(c,h,path,data):
    r=c.post(path,json=data,headers=h)
    assert r.status_code==201,(r.status_code,r.text)
    return r.json()


def rings(c,h,n):
    for idx in range(1,n+1):
        req(c,h,'/api/items',{'tag':f'RING-{idx:03}','sku':'COMMON-STYLE',
           'description':f'Unique ring #{idx}', 'kind':'JEWELLERY','metal':'GOLD',
           'purity':'91.6000','gross_g':str(5+idx/100), 'pieces':1})


def parties(c,h):
    a=req(c,h,'/api/parties',{'name':'Person X','kind':'BROKER'})['id']
    b=req(c,h,'/api/parties',{'name':'Person Y','kind':'CUSTOMER'})['id']
    return a,b


def issue(c,h,party,tags,no):
    return req(c,h,'/api/party-custody/issue',{'party_id':party,'tags':tags,'voucher_no':no,'note':'For approval'})


def active(c,party=None):
    path='/api/party-custody/outstanding'
    if party:path+='?party_id='+party
    r=c.get(path)
    assert r.status_code==200,r.text
    return r.json()


def test_50_to_x_1_to_y_partial_return_direct_reissue_and_party_transfer(setup):
    c,h=setup
    x,y=parties(c,h)
    rings(c,h,51)
    issue(c,h,x,[f'RING-{n:03}' for n in range(1,51)],'JANGAD-X-001')
    issue(c,h,y,['RING-051'],'JANGAD-Y-001')
    assert active(c,x)['total']==50
    assert active(c,y)['total']==1
    summary=c.get('/api/party-custody/summary').json()
    assert summary['outstanding_pieces']==51
    assert {p['party_name']:p['pieces'] for p in summary['parties']}=={'Person X':50,'Person Y':1}
    assert summary['untracked_jangad']==[]
    item=c.get('/api/items').json()[0]
    assert item['ownership']=='OWNED'
    position=c.get('/api/reports/stock-position').json()
    assert position['positions']['owned_jangad_out']['pieces']==51
    # Reissue and direct transfer of the same tagged ring cannot bypass custody record.
    assert c.post('/api/party-custody/issue',json={
         'party_id':y,'tags':['RING-050'],'voucher_no':'JANGAD-BAD-01'},headers=h).status_code==409
    stock=c.get('/api/items?q=RING-050').json()[0]
    assert c.post(f"/api/items/{stock['id']}/transfer",json={
         'location_id':'vault-main','custody':'OWN_STOCK','voucher_no':'RAW-BYPASS'},headers=h).status_code==409
    # Receive any subset of X's stock (seven of fifty).
    lines=active(c,x)['items']
    received=[l['id'] for l in lines[:7]]
    req(c,h,'/api/party-custody/return',{
         'line_ids':received,'destination_location_id':'vault-main','voucher_no':'RET-X-001'})
    assert active(c,x)['total']==43
    assert active(c,y)['total']==1
    assert c.get('/api/reports/stock-position').json()['positions']['owned_on_site']['pieces']==7
    # Direct reassignment from X to Y leaves a complete chain of custody.
    moving=active(c,x)['items'][:10]
    req(c,h,'/api/party-custody/transfer',{
         'line_ids':[l['id'] for l in moving],'to_party_id':y,'voucher_no':'X-TO-Y-001'})
    assert active(c,x)['total']==33
    assert active(c,y)['total']==11
    new_lines=active(c,y)['items']
    assert sum(bool(l['source_line_id']) for l in new_lines)==10
    docs=c.get('/api/party-custody/documents').json()
    transfer_doc=next(d for d in docs if d['voucher_no']=='X-TO-Y-001')
    assert sum(e['action']=='TRANSFERRED' for e in transfer_doc['events'])==10
    assert sum(e['action']=='ISSUED' for e in transfer_doc['events'])==10
    assert c.get('/api/party-custody/summary').json()['outstanding_pieces']==44
    assert c.get('/api/party-custody/outstanding?limit=10&offset=10').json()['total']==44
    assert len(c.get('/api/party-custody/outstanding?limit=10&offset=10').json()['items'])==10
    # Returned line may never be returned a second time.
    assert c.post('/api/party-custody/return',json={
        'line_ids':[received[0]],'voucher_no':'RET-DUP-001','destination_location_id':'vault-main'},headers=h).status_code==409


def test_issue_all_or_nothing_and_voucher_integrity(setup):
    c,h=setup;x,y=parties(c,h);rings(c,h,3)
    bad=c.post('/api/party-custody/issue',json={'party_id':x,
      'tags':['RING-001','DOES-NOT-EXIST'],'voucher_no':'J-BAD'},headers=h)
    assert bad.status_code==404
    assert active(c)['total']==0
    assert c.get('/api/party-custody/documents').json()==[]
    assert c.post('/api/party-custody/issue',json={'party_id':x,
      'tags':['RING-001','ring-001'],'voucher_no':'J-DUP'},headers=h).status_code==422
    issue(c,h,x,['RING-001','RING-002'],'J-VALID')
    assert c.post('/api/party-custody/issue',json={'party_id':y,
      'tags':['RING-003'],'voucher_no':'J-VALID'},headers=h).status_code==409
    assert active(c,x)['total']==2
    assert c.post('/api/party-custody/return',json={
      'voucher_no':'RETURN-BAD','line_ids':[active(c,x)['items'][0]['id']]*2,
      'destination_location_id':'vault-main'},headers=h).status_code==422
    assert active(c,x)['total']==2
    assert c.post('/api/party-custody/return',json={
      'voucher_no':'RETURN-EXT','line_ids':[active(c,x)['items'][0]['id']],
      'destination_location_id':'karigar-external'},headers=h).status_code==422
    assert active(c,x)['total']==2
    assert c.post('/api/party-custody/transfer',json={
      'voucher_no':'MOVE-SAME','line_ids':[active(c,x)['items'][0]['id']],
      'to_party_id':x},headers=h).status_code==422
    assert active(c,x)['total']==2
    # An internal cancelled/confirmed sales reservation disallows issue.
    item=c.get('/api/items?q=RING-003').json()[0]
    order=req(c,h,'/api/orders',{'order_no':'SO-TEST','customer_id':y,
                                  'lines':[{'item_id':item['id'],'quoted_inr':'2000'}]})
    assert c.post('/api/orders/'+order['id']+'/confirm',headers=h).status_code==200
    assert c.post('/api/party-custody/issue',json={'voucher_no':'J-HOLD','party_id':x,
          'tags':['RING-003']},headers=h).status_code==409
    assert active(c)['total']==2


def test_atomic_mixed_party_return_and_immutable_event_history(setup):
    c,h=setup;x,y=parties(c,h);rings(c,h,2)
    issue(c,h,x,['RING-001'],'J-X');issue(c,h,y,['RING-002'],'J-Y')
    a=active(c,x)['items'][0]['id'];b=active(c,y)['items'][0]['id']
    assert c.post('/api/party-custody/return',json={'voucher_no':'RET-MIX','line_ids':[a,b],
            'destination_location_id':'vault-main'},headers=h).status_code==422
    assert active(c)['total']==2
    assert c.post('/api/party-custody/transfer',json={'voucher_no':'MOVE-MIX','line_ids':[a,b],
            'to_party_id':x},headers=h).status_code==422
    assert active(c)['total']==2
    # Raw SQL must not rewrite historical documents and events.
    with db.connect() as conn:
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("UPDATE party_custody_documents SET note='changed' WHERE voucher_no='J-X'")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("DELETE FROM party_custody_events WHERE line_id=?",(a,))
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("UPDATE party_custody_lines SET tag_snapshot='FAKE' WHERE id=?",(a,))


def test_requires_login_csrf_and_rejects_untagged_multiple_pieces(setup):
    c,h=setup;x,y=parties(c,h)
    assert c.post('/api/party-custody/issue',json={
      'voucher_no':'J-NOCSRF','party_id':x,'tags':['RING-A']}).status_code==403
    assert TestClient(app).get('/api/party-custody/summary').status_code==401
    req(c,h,'/api/items',{'tag':'BATCH-MULTI','sku':'RAW-01',
       'description':'Ten loose coins','kind':'OTHER','metal':'GOLD',
       'purity':'99.9','gross_g':'100','pieces':10})
    r=c.post('/api/party-custody/issue',json={'voucher_no':'J-MULTI','party_id':x,
                                            'tags':['BATCH-MULTI']},headers=h)
    assert r.status_code==422
    assert active(c)['total']==0


def test_printable_transfer_document_once_per_tag_and_authenticated(setup):
    c,h=setup;x,y=parties(c,h);rings(c,h,1)
    issue(c,h,x,['RING-001'],'J-X-001')
    line=active(c,x)['items'][0]
    transfer=req(c,h,'/api/party-custody/transfer',{
       'voucher_no':'J-X-Y-001','line_ids':[line['id']],'to_party_id':y})
    path='/api/party-custody/documents/'+transfer['document_id']+'/print'
    result=c.get(path)
    assert result.status_code==200 and 'text/html' in result.headers['content-type']
    assert result.text.count('<td>RING-001</td>')==1
    assert 'Person X' in result.text and 'Person Y' in result.text
    assert 'not an invoice' in result.text
    assert TestClient(app).get(path).status_code==401


def test_party_summary_keeps_gold_and_silver_separate(setup):
    c,h=setup;x,y=parties(c,h)
    req(c,h,'/api/items',{'tag':'MIXED-RING','sku':'COMPOSITE',
       'description':'Mixed gold and silver ring','kind':'JEWELLERY',
       'metal':'NONE','purity':'0','gross_g':'10','pieces':1,
       'components':[{'type':'METAL','description':'Gold body','metal':'GOLD','purity':'75',
                      'gross_g':'8','pieces':1},
                     {'type':'METAL','description':'Silver accent','metal':'SILVER','purity':'92.5',
                      'gross_g':'2','pieces':1}]})
    issue(c,h,x,['MIXED-RING'],'MIX-001')
    got=c.get('/api/party-custody/summary').json()['parties'][0]
    assert got['gold_fine_g']=='6.0000'
    assert got['silver_fine_g']=='1.8500'
    assert got['platinum_fine_g']=='0.0000'


def test_stock_inventory_holder_filter_and_sort(setup):
    c,h=setup;x,y=parties(c,h);rings(c,h,3)
    issue(c,h,x,['RING-001','RING-002'],'H-X')
    issue(c,h,y,['RING-003'],'H-Y')
    ids=c.get('/api/inventory/search?party_id='+x+'&sort_by=holder').json()
    assert ids['total']==2
    assert {i['tag'] for i in ids['items']}=={'RING-001','RING-002'}
    assert all(i['custodian_name']=='Person X' for i in ids['items'])
    assert c.get('/api/inventory/search?sort_by=inject').status_code==422


def test_51_ring_demo_sheet_passes_bulk_preview(setup):
    c,h=setup
    from pathlib import Path
    sample=Path(__file__).resolve().parents[1]/'templates/example-party-custody-51-rings.csv'
    r=c.post('/api/inventory/import/preview',headers=h,
        files={'file':('demo.csv',sample.read_bytes(),'text/csv')})
    assert r.status_code==200,r.text
    assert r.json()['valid'] and r.json()['accepted_rows']==51


def test_zero_charge_exhibition_terms_survive_handover_without_sale(setup):
    c,h=setup
    x,y=parties(c,h)
    rings(c,h,2)
    ledger_before=c.get('/api/ledger/vouchers').json()
    cost_before=c.get('/api/reports/stock-valuation').json()['known_purchase_cost_inr']
    issued=req(c,h,'/api/party-custody/issue',{
        'voucher_no':'EXPO-001','party_id':x,'tags':['RING-001','RING-002'],
        'purpose':'EXHIBITION','expected_return_date':'2026-12-12',
        'charge_inr':'0','returnable':True,'note':'Display only; not for sale'
    })
    assert issued['issued']==2
    assert issued['charge_inr']=='0'
    assert issued['purpose']=='EXHIBITION'
    outstanding=active(c,x)['items']
    assert {i['purpose'] for i in outstanding}=={'EXHIBITION'}
    assert {i['expected_return_date'] for i in outstanding}=={'2026-12-12'}
    assert all(i['charge_inr']=='0' and i['returnable'] for i in outstanding)
    assert {i['ownership'] for i in c.get('/api/items').json()}=={'OWNED'}
    assert c.get('/api/ledger/vouchers').json()==ledger_before
    assert c.get('/api/reports/stock-valuation').json()['known_purchase_cost_inr']==cost_before

    docs=c.get('/api/party-custody/documents').json()
    doc=next(d for d in docs if d['voucher_no']=='EXPO-001')
    assert all(e['purpose']=='EXHIBITION' for e in doc['events'])
    slip=c.get('/api/party-custody/documents/'+issued['document_id']+'/print')
    assert slip.status_code==200
    assert 'EXHIBITION' in slip.text and '₹0' in slip.text

    returning=outstanding[0]
    moving=outstanding[1]
    req(c,h,'/api/party-custody/return',{
        'voucher_no':'EXPO-RET-001',
        'line_ids':[returning['id']],
        'destination_location_id':'vault-main'})
    req(c,h,'/api/party-custody/transfer',{
        'voucher_no':'EXPO-MOVE-001',
        'line_ids':[moving['id']],
        'to_party_id':y})
    assert active(c,x)['total']==0
    transferred=active(c,y)['items']
    assert len(transferred)==1
    assert transferred[0]['purpose']=='EXHIBITION'
    assert transferred[0]['expected_return_date']=='2026-12-12'
    assert transferred[0]['charge_inr']=='0'
    assert c.get('/api/ledger/vouchers').json()==ledger_before
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM party_custody_line_terms").fetchone()[0]==3
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("UPDATE party_custody_line_terms SET purpose='SAMPLE' WHERE line_id=?",
                         (moving['id'],))


def test_free_issue_does_not_allow_paid_or_permanent_giveaway(setup):
    c,h=setup
    x,_=parties(c,h)
    rings(c,h,1)
    base={'voucher_no':'J-INVALID-01','party_id':x,'tags':['RING-001']}
    for extra in ({'charge_inr':'1'},{'charge_inr':'-1'},
                  {'returnable':False},{'purpose':'GIFT'},
                  {'purpose':'SALE'},{'expected_return_date':'invalid'}):
        result=c.post('/api/party-custody/issue',headers=h,json={**base,**extra})
        assert result.status_code==422, (extra,result.text)
    assert active(c)['total']==0
    assert c.get('/api/party-custody/documents').json()==[]


def test_two_workspace_sidebar_and_inventory_issue_entry_point():
    from pathlib import Path
    root=Path(__file__).resolve().parents[1]
    html=(root/'static'/'index.html').read_text(encoding='utf-8')
    js=(root/'static'/'app.js').read_text(encoding='utf-8')
    # Workspace destinations stay visible without collapsed navigation groups.
    assert 'id="nav-inventory-heading">Inventory Management' in html
    assert 'id="nav-accounting-heading">Accounting' in html
    assert '<summary>Jewellery Inventory' not in html
    assert '<summary>Accounting' not in html
    assert html.count('data-view="inventory-home"')==1
    assert html.count('data-view="accounting-home"')==1
    assert 'issue:issueWorkspace' in js
    assert "button('Import stock Excel / CSV','bulk'" in js
    assert "['EXHIBITION','Exhibition']" in js
    assert "expected_return_date:data.expected_return_date||null" in js


def test_legacy_custody_document_does_not_fabricate_zero_charge(setup):
    # Pre-migration vouchers have no recorded charge. A zero must not be invented.
    from uuid import uuid4
    c,h=setup
    x,_=parties(c,h)
    rings(c,h,1)
    doc_id=str(uuid4())
    line_id=str(uuid4())
    with db.connect() as conn:
        user=conn.execute("SELECT id FROM users LIMIT 1").fetchone()[0]
        item=conn.execute("SELECT * FROM items WHERE tag='RING-001'").fetchone()
        conn.execute('''INSERT INTO party_custody_documents
             (id,voucher_no,action,to_party_id,created_by,created_at,note)
             VALUES (?,?,?,?,?,?,?)''',
             (doc_id,'HISTORIC-JANGAD-01','ISSUE',x,user,'2025-01-01T00:00:00Z','Old voucher'))
        conn.execute('''INSERT INTO party_custody_lines
             (id,document_id,item_id,origin_location_id,tag_snapshot,
              gross_g_snapshot,fine_g_snapshot,diamond_ct_snapshot,
              pieces_snapshot,status,changed_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)''',
             (line_id,doc_id,item['id'],item['location_id'],item['tag'],
              item['gross_g'],item['fine_g'],item['diamond_ct'],1,
              'OUTSTANDING','2025-01-01T00:00:00Z'))
        conn.execute('''INSERT INTO party_custody_events
             (id,document_id,line_id,action,actor_id,created_at)
             VALUES (?,?,?,?,?,?)''',
             (str(uuid4()),doc_id,line_id,'ISSUED',user,'2025-01-01T00:00:00Z'))
    slip=c.get('/api/party-custody/documents/'+doc_id+'/print')
    assert slip.status_code==200
    assert 'Amount charged:</b> Not recorded' in slip.text
    assert 'Legacy / unspecified' in slip.text
    assert 'Amount charged for this custody voucher: ₹0' not in slip.text
