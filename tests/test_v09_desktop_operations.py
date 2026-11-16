"""Desktop-release operational acceptance: stage mass balance, stock discrepancy reviews, unit ledgers."""
import os
import sqlite3
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
import db
from app import app
from desktop import data_directory, configure_local_data


@pytest.fixture()
def ops(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'operations.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','unit-tests-only-password-4519')
    with TestClient(app) as client:
        response=client.post('/api/login',json={'username':'owner','password':'unit-tests-only-password-4519'})
        assert response.status_code==200,response.text
        yield client,{'X-CSRF-Token':response.json()['csrf']}


def post(c,h,path,body):
    response=c.post(path,headers=h,json=body)
    assert response.status_code==201,(response.status_code,response.text)
    return response.json()


def piece(c,h,tag='RING-0001'):
    return post(c,h,'/api/items',{'tag':tag,'sku':'RING-CLASSIC','description':'unique 22K ring',
      'kind':'JEWELLERY','metal':'GOLD','purity':'91.6000','gross_g':'5.2500','pieces':1})['id']


def party(c,h,kind,name):
    return post(c,h,'/api/parties',{'kind':kind,'name':name})['id']


def account(c,h,code,kind,unit='INR'):
    return post(c,h,'/api/ledger/accounts',{'code':code,'name':code+' account','type':kind,'unit':unit})['id']


def test_production_stages_in_sequence_and_no_silent_inventory_changes(ops):
    c,h=ops
    item=piece(c,h)
    order=post(c,h,'/api/production',{'order_no':'PROD-001','item_id':item,
           'stages':['Casting','Setting','QC']})
    assert order['status']=='OPEN'
    stages=c.get('/api/production').json()[0]['stages']
    assert [s['status'] for s in stages]==['ACTIVE','PENDING','PENDING']
    assert c.post('/api/production',json={'order_no':'PROD-002','item_id':item,
          'stages':['Polish','QC']},headers=h).status_code==409
    assert c.post('/api/items/'+item+'/transfer',headers=h,json={
        'location_id':'vault-main','custody':'OWN_STOCK','voucher_no':'UNSAFE'}).status_code==409
    assert c.post('/api/job-bags',headers=h,json={'bag_no':'BAG-001','item_id':item,
        'party_id':party(c,h,'KARIGAR','Ramesh'), 'process':'Polishing'}).status_code==409
    bad=c.post('/api/production/'+order['id']+'/complete-stage',headers=h,json={
        'output_g':'5.0000','recovered_g':'0.1000','process_loss_g':'0.1000'})
    assert bad.status_code==422
    ok=c.post('/api/production/'+order['id']+'/complete-stage',headers=h,json={
        'output_g':'5.2500','labour_inr':'250.00','note':'Casting checked'})
    assert ok.status_code==200,ok.text
    assert ok.json()['completed_step']==1
    assert c.post('/api/production/'+order['id']+'/complete-stage',headers=h,json={
        'output_g':'5.2000','recovered_g':'0.0500'}).status_code==200
    # Last stage refuses a final unbooked variance instead of silently changing inventory.
    assert c.post('/api/production/'+order['id']+'/complete-stage',headers=h,json={
        'output_g':'5.2000'}).status_code==409
    current=c.get('/api/production').json()[0]
    assert current['status']=='OPEN'
    assert current['stages'][2]['status']=='ACTIVE'
    assert c.get('/api/items/'+item).json()['gross_g']=='5.2500'
    assert c.post('/api/production/'+order['id']+'/complete-stage',headers=h,json={
        'output_g':'5.2500'}).status_code==422  # cannot manufacture missing 0.05g
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) AS n FROM audit_events WHERE event_type='PRODUCTION_STAGE_COMPLETED'").fetchone()['n']==2
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute("UPDATE production_stages SET output_g='50' WHERE step_number=1")


def test_production_cannot_conflict_with_sales_reservations(ops):
    c,h=ops
    item=piece(c,h)
    customer=party(c,h,'CUSTOMER','Customer for production guard')
    order=post(c,h,'/api/orders',{'order_no':'S-ORDER-001','customer_id':customer,
      'lines':[{'item_id':item,'quoted_inr':'1000'}]})
    assert c.post('/api/orders/'+order['id']+'/confirm',headers=h).status_code==200
    assert c.post('/api/production',headers=h,json={'order_no':'PROD-SALES-CONFLICT',
      'item_id':item,'stages':['Polish','QC']}).status_code==409


def test_stock_variance_cases_snapshot_review_and_no_adjustment(ops):
    c,h=ops
    one=piece(c,h,'RING-0001')
    two=piece(c,h,'RING-0002')
    count=post(c,h,'/api/stock-counts',{'location_id':'vault-main'})['id']
    assert c.post('/api/stock-counts/'+count+'/scan',headers=h,json={'tag':'RING-0001'}).status_code==200
    assert c.post('/api/stock-counts/'+count+'/scan',headers=h,json={'tag':'UNKNOWN-0001'}).status_code==200
    closed=c.post('/api/stock-counts/'+count+'/close',headers=h)
    assert closed.status_code==200,closed.text
    assert closed.json()['missing_cases']==1
    assert closed.json()['unexpected_cases']==1
    cases=c.get('/api/reconciliation/cases').json()
    assert {(x['tag'],x['variance_kind']) for x in cases}=={('RING-0002','MISSING'),('UNKNOWN-0001','UNEXPECTED')}
    assert all(x['status']=='OPEN' for x in cases)
    case=next(x for x in cases if x['variance_kind']=='MISSING')
    assert c.post('/api/reconciliation/cases/'+case['id']+'/review',json={
          'status':'ESCALATED','note':'Count discrepancy investigated with the vault keeper'}).status_code==403
    assert c.post('/api/reconciliation/cases/'+case['id']+'/review',headers=h,json={
          'status':'ESCALATED','note':'Too short'}).status_code==422
    review=c.post('/api/reconciliation/cases/'+case['id']+'/review',headers=h,json={
          'status':'ESCALATED','note':'Missing piece: verify physical tray and signed stock issue first.'})
    assert review.status_code==200,review.text
    assert review.json()['stock_adjusted'] is False
    assert c.post('/api/reconciliation/cases/'+case['id']+'/review',headers=h,json={
          'status':'INVESTIGATING','note':'Attempt to rewrite a signed decision.'}).status_code==409
    assert c.get('/api/items/'+two).json()['custody']=='OWN_STOCK'
    with db.connect() as conn:
        assert conn.execute('SELECT count(*) AS n FROM stock_variance_events').fetchone()['n']==1
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('DELETE FROM stock_variance_events')
    assert c.post('/api/stock-counts/'+count+'/close',headers=h).status_code==409
    assert len(c.get('/api/reconciliation/cases').json())==2


def test_party_cash_posting_and_balanced_trial_per_currency(ops):
    c,h=ops
    buyer=party(c,h,'CUSTOMER','Customer Alice')
    vendor=party(c,h,'SUPPLIER','Supplier Meera')
    bank=account(c,h,'BANK','ASSET')
    debtor=account(c,h,'DEBTOR','ASSET')
    creditor=account(c,h,'CREDITOR','LIABILITY')
    recv={'reference_no':'CASH-001','party_id':buyer,'direction':'RECEIVED',
         'amount_inr':'1200.50','bank_account_id':bank,'party_account_id':debtor,
         'note':'Received on customer account; not invoice allocated'}
    assert c.post('/api/ledger/party-settlements',json=recv).status_code==403
    result=post(c,h,'/api/ledger/party-settlements',recv)
    assert result['allocation']=='UNALLOCATED'
    assert c.post('/api/ledger/party-settlements',headers=h,json=recv).status_code==409
    bad={**recv,'reference_no':'CASH-002','direction':'PAID'}
    assert c.post('/api/ledger/party-settlements',headers=h,json=bad).status_code==422
    paid={**recv,'reference_no':'CASH-003','party_id':vendor,'direction':'PAID',
          'amount_inr':'400.25','party_account_id':creditor}
    post(c,h,'/api/ledger/party-settlements',paid)
    assert len(c.get('/api/ledger/party-settlements').json())==2
    trial=c.get('/api/ledger/trial-balance').json()
    assert trial['balanced_by_unit']=={'INR':True}
    by_code={a['code']:a for a in trial['accounts']}
    assert by_code['BANK']['debit']=='800.25'
    assert by_code['DEBTOR']['credit']=='1200.50'
    assert by_code['CREDITOR']['debit']=='400.25'
    with db.connect() as conn:
        assert conn.execute('SELECT count(*) AS n FROM ledger_vouchers').fetchone()['n']==2
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('DELETE FROM party_cash_settlements')


def test_desktop_paths_are_local_and_separate_by_os(tmp_path,monkeypatch):
    p=tmp_path/'home'
    assert data_directory(platform='win32',home=p,environ={'LOCALAPPDATA':str(tmp_path/'local')})==tmp_path/'local'/'SMD Jewellery ERP'
    assert data_directory(platform='darwin',home=p,environ={})==p/'Library'/'Application Support'/'SMD Jewellery ERP'
    assert data_directory(platform='linux',home=p,environ={})==p/'.local'/'share'/'smd-jewellery-erp'
    monkeypatch.setenv('SMD_DATABASE_URL','postgres://production-should-never-be-used')
    monkeypatch.setenv('SMD_PHOTO_STORE','supabase')
    base=configure_local_data(tmp_path/'desktop-app')
    assert os.getenv('SMD_DATABASE_URL') is None
    assert os.getenv('SMD_PHOTO_STORE')=='local'
    assert os.getenv('SMD_DB_PATH')==str(base/'smd.sqlite3')
    assert (base/'photos').is_dir()


def test_atomic_valenced_multiple_tagged_supplier_receipts_and_stock_cost_reporting(ops):
    c,h=ops
    supplier=party(c,h,'SUPPLIER','Supplier with fifty unique rings')
    inventory_account=account(c,h,'INVENTORY','ASSET')
    payable=account(c,h,'SUPPLIER-PAYABLE','LIABILITY')
    def line(tag,weight,cost):
        return {'item':{'tag':tag,'sku':'SHARED-RING-DESIGN','description':'Different ring: '+tag,
              'kind':'JEWELLERY','metal':'GOLD','purity':'91.6000',
              'gross_g':weight,'pieces':1},'net_cost_inr':cost}
    batch={'batch_no':'GRN-MANY-001','supplier_id':supplier,'supplier_invoice_no':'BILL-001',
           'inventory_account_id':inventory_account,'payable_account_id':payable,
           'lines':[line('RING-X001','5.2500','10000.00'),line('RING-X002','5.2750','12000.00')]}
    bad={**batch,'batch_no':'GRN-BAD-001','lines':[batch['lines'][0],batch['lines'][0]]}
    assert c.post('/api/purchases/batch',json=bad,headers=h).status_code==422
    assert c.get('/api/items').json()==[]
    result=post(c,h,'/api/purchases/batch',batch)
    assert result['created_tags']==2
    assert result['total_cost_inr']=='22000.00'
    assert len(c.get('/api/purchases/batches').json())==1
    assert len(c.get('/api/purchases').json())==2
    assert len(c.get('/api/ledger/vouchers').json())==2
    valuation=c.get('/api/reports/stock-valuation').json()
    assert valuation['owned_tags']==2
    assert valuation['known_purchase_cost_inr']=='22000.00'
    assert valuation['unvalued_tags']==0
    assert set(x['purchase_cost_inr'] for x in valuation['items'])=={'10000.00','12000.00'}
    trade=c.get('/api/reports/trading-summary').json()
    assert trade['purchase_cost_inr']=='22000.00'
    assert trade['sales_subtotal_inr']=='0.00'
    assert c.get('/api/ledger/trial-balance').json()['balanced_by_unit']=={'INR':True}
    duplicate={**batch,'batch_no':'GRN-MANY-002','lines':[line('RING-X003','6','3000'),batch['lines'][0]]}
    assert c.post('/api/purchases/batch',headers=h,json=duplicate).status_code==409
    assert c.get('/api/items?q=RING-X003').json()==[]  # atomic rollback
    assert len(c.get('/api/purchases/batches').json())==1
    assert c.post('/api/purchases/batch',headers=h,json=batch).status_code==409
    with db.connect() as conn:
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('UPDATE purchase_batch_headers SET total_cost_inr=?',('0.00',))


def test_book_cost_report_never_invents_cost_of_opening_stock(ops):
    c,h=ops
    piece(c,h)
    row=c.get('/api/reports/stock-valuation').json()
    assert row['unvalued_tags']==1
    assert row['known_purchase_cost_inr']=='0.00'
    assert row['items'][0]['purchase_cost_inr'] is None
    assert row['market_valuation_included'] is False
    assert c.get('/api/reports/trading-summary').json()['gross_margin_inr']=='0.00'
