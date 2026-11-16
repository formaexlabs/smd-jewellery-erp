"""End-to-end inventory lifecycle: no tag loses its provenance at a module boundary."""
import sqlite3
from decimal import Decimal
import pytest
from fastapi.testclient import TestClient
import db
from app import app

@pytest.fixture()
def client_owner(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'lifecycle.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','testing-lifecycle-password-4519')
    with TestClient(app) as c:
        r=c.post('/api/login',json={'username':'owner','password':'testing-lifecycle-password-4519'})
        assert r.status_code==200,r.text
        yield c,{'X-CSRF-Token':r.json()['csrf']}

def post(c,h,url,payload):
    res=c.post(url,json=payload,headers=h)
    assert res.status_code in (200,201),(url,res.status_code,res.text)
    return res.json()

def party(c,h,kind,name):
    return post(c,h,'/api/parties',{'name':name,'kind':kind})['id']

def acct(c,h,code,typ):
    return post(c,h,'/api/ledger/accounts',{'code':code,'name':code,'type':typ,'unit':'INR'})['id']

def ring(tag):
    return {'tag':tag,'sku':'SMD-CLASSIC','kind':'JEWELLERY','description':'Individual 22K ring',
            'metal':'GOLD','purity':'91.6000','gross_g':'5.2500','pieces':1}

def setup_purchase(c,h):
    supplier=party(c,h,'SUPPLIER','Test supplier')
    customer=party(c,h,'CUSTOMER','Test customer')
    karigar=party(c,h,'KARIGAR','Test artisan')
    recipient=party(c,h,'OTHER','Approval recipient X')
    inventory=acct(c,h,'STK','ASSET')
    payable=acct(c,h,'PAY','LIABILITY')
    ar=acct(c,h,'AR','ASSET')
    revenue=acct(c,h,'REV','REVENUE')
    cogs=acct(c,h,'COGS','EXPENSE')
    batch=post(c,h,'/api/purchases/batch',{'batch_no':'PURCHASE-020',
         'supplier_id':supplier,'supplier_invoice_no':'SUP-20',
         'inventory_account_id':inventory,'payable_account_id':payable,
         'lines':[{'item':ring('RING-A001'),'net_cost_inr':'3000.00'},
                  {'item':ring('RING-A002'),'net_cost_inr':'3100.00'}]})
    assert batch['created_tags']==2
    return dict(supplier=supplier,customer=customer,karigar=karigar,recipient=recipient,
                inventory=inventory,payable=payable,ar=ar,revenue=revenue,cogs=cogs)

def test_source_traced_through_8_workflows_and_return(client_owner):
    c,h=client_owner;s=setup_purchase(c,h)
    tag='RING-A001';item=c.get('/api/hardware/lookup?tag='+tag).json()['id']
    # Route: purchase -> production -> artisan issue/receipt -> Jangad issue/return
    prod=post(c,h,'/api/production',{'order_no':'WIP-020','item_id':item,'stages':['Setting','QC']})
    assert c.post(f'/api/party-custody/issue',headers=h,json={
        'party_id':s['recipient'],'voucher_no':'WRONG-WIP-020','tags':[tag]}).status_code==409
    assert c.post('/api/orders',headers=h,json={'order_no':'SALE-EARLY-020','customer_id':s['customer'],
        'lines':[{'item_id':item,'quoted_inr':'5000.00'}]}).status_code==201
    premature=c.get('/api/orders').json()[0]['id']
    assert c.post(f'/api/orders/{premature}/confirm',headers=h).status_code==409
    for g in ['5.2500','5.2500']:
        assert c.post(f'/api/production/{prod["id"]}/complete-stage',headers=h,
                      json={'output_g':g,'note':'Physical QC'}) .status_code==200
    job=post(c,h,'/api/job-bags',{'bag_no':'KAR-020','item_id':item,
                  'party_id':s['karigar'],'process':'Polishing'})
    post(c,h,f'/api/job-bags/{job["id"]}/receive',{'note':'Received and inspected'})
    issue=post(c,h,'/api/party-custody/issue',{'party_id':s['recipient'],
                   'voucher_no':'JANGAD-020','tags':[tag]})
    assert issue['issued']==1
    o=c.get('/api/party-custody/outstanding').json()
    line=o['items'][0]['id']
    post(c,h,'/api/party-custody/return',{'voucher_no':'JANGAD-RETURN-020',
         'line_ids':[line],'destination_location_id':'vault-main'})
    # Stock counting evidence stays immutable and is linked to this physical tag.
    cnt=post(c,h,'/api/stock-counts',{'location_id':'vault-main'})
    post(c,h,f'/api/stock-counts/{cnt["id"]}/scan',{'tag':tag})
    post(c,h,f'/api/stock-counts/{cnt["id"]}/scan',{'tag':'RING-A002'})
    post(c,h,f'/api/stock-counts/{cnt["id"]}/close',None)
    assert c.get('/api/reconciliation/cases').json()==[]
    # Order -> reservation -> dispatch -> revenue, COGS, location change.
    order=post(c,h,'/api/orders',{'order_no':'SO-020','customer_id':s['customer'],
                 'lines':[{'item_id':item,'quoted_inr':'5000.00'}]})
    post(c,h,f'/api/orders/{order["id"]}/confirm',None)
    inv=post(c,h,f'/api/orders/{order["id"]}/dispatch',{'invoice_no':'SI-020',
         'receivable_account_id':s['ar'],'sales_account_id':s['revenue'],
         'cogs_account_id':s['cogs']})
    assert c.get('/api/items/'+item).json()['custody']=='SOLD'
    trace=c.get('/api/lifecycle/'+tag).json()
    assert trace['ready_for_new_commitment'] is False
    kinds={e['kind'] for e in trace['timeline']}
    assert {'PURCHASE_RECEIPT','PRODUCTION_OPEN','PRODUCTION_STAGE','KARIGAR_ISSUE',
            'KARIGAR_RECEIVED','CUSTODY_ISSUE','CUSTODY_RETURN','STOCK_COUNT',
            'CUSTOMER_ORDER','ORDER_RESERVED','SALE_POSTED'}<=kinds
    assert trace['issues']==[]
    assert trace['purchase_cost_inr']=='3000.00'
    # Return only that ring: reverse invoice revenue, COGS and physical title.
    ret=post(c,h,'/api/sales/returns',{'return_no':'RET-020','invoice_id':inv['id'],
          'tags':[tag],'location_id':'vault-main','note':'Customer returned inspected ring'})
    assert ret['returned_tags']==1 and ret['refund_issued'] is False
    restored=c.get('/api/items/'+item).json()
    assert restored['custody']=='OWN_STOCK' and restored['ownership']=='OWNED'
    assert restored['custodian_party_id'] is None
    trace=c.get('/api/lifecycle/'+tag).json()
    assert trace['ready_for_new_commitment'] is True
    assert trace['source_counts']['sale_returns']==1
    assert trace['timeline'][-1]['kind'] in ('SALE_RETURN','SALE_RETURN_POSTED')
    assert c.post('/api/sales/returns',json={'return_no':'RET-021','invoice_id':inv['id'],
             'tags':[tag],'location_id':'vault-main','note':'Duplicate attempted return'},headers=h).status_code==409
    with db.connect() as conn:
        # All financial postings remain balanced and the original invoice unchanged.
        for row in conn.execute('SELECT id FROM ledger_vouchers'):
            ledger=conn.execute('SELECT side,amount FROM ledger_lines WHERE voucher_id=?',(row['id'],)).fetchall()
            assert sum((Decimal(x['amount'])*(1 if x['side']=='DR' else -1) for x in ledger),Decimal(0))==0
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('DELETE FROM sales_return_lines')
        assert conn.execute("SELECT count(*) AS n FROM sales_invoices WHERE invoice_no='SI-020'").fetchone()['n']==1

def test_missing_stock_exception_blocks_issuing_and_sale_but_not_history(client_owner):
    c,h=client_owner;s=setup_purchase(c,h)
    tag='RING-A001';item=c.get('/api/hardware/lookup?tag='+tag).json()['id']
    count=post(c,h,'/api/stock-counts',{'location_id':'vault-main'})['id']
    post(c,h,f'/api/stock-counts/{count}/scan',{'tag':'RING-A002'})
    post(c,h,f'/api/stock-counts/{count}/close',None)
    assert c.get('/api/lifecycle/'+tag).json()['issues'][0]['code']=='UNRESOLVED_MISSING_COUNT'
    bad=c.post('/api/party-custody/issue',headers=h,json={'party_id':s['recipient'],
                    'voucher_no':'JANGAD-BAD','tags':[tag]})
    assert bad.status_code==409
    order=post(c,h,'/api/orders',{'order_no':'SO-021','customer_id':s['customer'],
                'lines':[{'item_id':item,'quoted_inr':'5000'}]})
    assert c.post(f'/api/orders/{order["id"]}/confirm',headers=h).status_code==409
    exceptions=c.get('/api/reports/lifecycle-exceptions').json()
    assert {'tag':tag,'issue':'UNRESOLVED_MISSING_COUNT'} in exceptions['exceptions']
    cases=c.get('/api/reconciliation/cases').json()
    cid=next(r['id'] for r in cases if r['tag']==tag)
    assert c.post(f'/api/reconciliation/cases/{cid}/review',headers=h,json={
        'status':'INVESTIGATING','note':'Physical stock is still being located'}).status_code==200
    assert c.post(f'/api/orders/{order["id"]}/confirm',headers=h).status_code==409
    assert c.post(f'/api/reconciliation/cases/{cid}/review',headers=h,json={
        'status':'RESOLVED_NO_ADJUSTMENT','note':'Located ring with tag verified in SMD vault'}).status_code==200
    assert c.post(f'/api/orders/{order["id"]}/confirm',headers=h).status_code==200

def test_return_atomic_rollback_if_any_tag_not_on_invoice(client_owner):
    c,h=client_owner;s=setup_purchase(c,h)
    items=c.get('/api/items').json()
    item=next(r['id'] for r in items if r['tag']=='RING-A001')
    order=post(c,h,'/api/orders',{'order_no':'SO-022','customer_id':s['customer'],
                 'lines':[{'item_id':item,'quoted_inr':'5300'}]})
    post(c,h,f'/api/orders/{order["id"]}/confirm',None)
    invoice=post(c,h,f'/api/orders/{order["id"]}/dispatch',{'invoice_no':'SI-022',
         'receivable_account_id':s['ar'],'sales_account_id':s['revenue'],
         'cogs_account_id':s['cogs']})
    resp=c.post('/api/sales/returns',headers=h,json={'return_no':'RET-BAD','invoice_id':invoice['id'],
         'tags':['RING-A001','RING-A002'],'location_id':'vault-main',
         'note':'Invalid two-ring batch must rollback'})
    assert resp.status_code==422
    assert c.get('/api/items/'+item).json()['custody']=='SOLD'
    assert c.get('/api/sales/returns').json()==[]
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) n FROM ledger_vouchers WHERE voucher_no='RETURN-RET-BAD'").fetchone()['n']==0

def test_lifecycle_requires_authentication(client_owner):
    c,h=client_owner
    assert c.get('/api/lifecycle/MISSING').status_code==404
    with TestClient(app) as outsider:
        assert outsider.get('/api/lifecycle/ANYTHING').status_code==401
        assert outsider.get('/api/reports/lifecycle-exceptions').status_code==401
        assert outsider.get('/api/sales/returns').status_code==401

def test_second_sale_and_second_return_preserve_all_historical_invoices(client_owner):
    c,h=client_owner;s=setup_purchase(c,h)
    tag='RING-A001';item=c.get('/api/hardware/lookup?tag='+tag).json()['id']
    for index in (1,2):
        order=post(c,h,'/api/orders',{'order_no':f'RESALE-SO-{index}',
                   'customer_id':s['customer'],
                   'lines':[{'item_id':item,'quoted_inr':str(5000+index*100)}]})
        post(c,h,f'/api/orders/{order["id"]}/confirm',None)
        inv=post(c,h,f'/api/orders/{order["id"]}/dispatch',{
             'invoice_no':f'RESALE-INV-{index}',
             'receivable_account_id':s['ar'],'sales_account_id':s['revenue'],
             'cogs_account_id':s['cogs']})
        post(c,h,'/api/sales/returns',{'return_no':f'RESALE-RET-{index}',
             'invoice_id':inv['id'],'tags':[tag],'location_id':'vault-main',
             'note':'Full visual and weight inspection completed'})
    trace=c.get('/api/lifecycle/'+tag).json()
    assert trace['source_counts']['sale_invoices']==2
    assert trace['source_counts']['sale_returns']==2
    assert trace['ready_for_new_commitment'] is True
    with db.connect() as conn:
        assert conn.execute('SELECT count(*) AS n FROM sales_invoice_items WHERE item_id=?',(item,)).fetchone()['n']==2
        assert conn.execute('SELECT count(*) AS n FROM sales_return_lines WHERE item_id=?',(item,)).fetchone()['n']==2
    report=c.get('/api/reports/trading-summary').json()
    assert report['returns_documents']==2
    assert report['net_sales_inr']=='0.00'
    assert report['net_cogs_inr']=='0.00'
    assert report['net_gross_margin_inr']=='0.00'


def test_tax_bearing_sale_return_is_not_misrepresented_as_statutory_credit(client_owner):
    c,h=client_owner;s=setup_purchase(c,h)
    tax_acct=acct(c,h,'TAX','LIABILITY')
    item=c.get('/api/hardware/lookup?tag=RING-A001').json()['id']
    order=post(c,h,'/api/orders',{'order_no':'TAXED-ORDER','customer_id':s['customer'],
                                 'lines':[{'item_id':item,'quoted_inr':'5000'}]})
    post(c,h,f'/api/orders/{order["id"]}/confirm',None)
    inv=post(c,h,f'/api/orders/{order["id"]}/dispatch',{'invoice_no':'TAXED-INV',
       'receivable_account_id':s['ar'],'sales_account_id':s['revenue'],
       'cogs_account_id':s['cogs'],'output_tax_account_id':tax_acct,'output_tax_inr':'250.00'})
    response=c.post('/api/sales/returns',headers=h,json={
       'return_no':'TAXED-RET','invoice_id':inv['id'],'tags':['RING-A001'],
       'location_id':'vault-main','note':'Taxed returned stock from the customer'})
    assert response.status_code==409
    assert c.get('/api/hardware/lookup?tag=RING-A001').json()['custody']=='SOLD'
    assert c.get('/api/sales/returns').json()==[]

def test_existing_v09_invoice_lines_upgrade_without_loss(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'legacy.sqlite3'))
    db._previous_init_db_v10()  # Simulates a v0.9 database before the v1.0 upgrade.
    with db.connect() as conn:
        conn.execute("INSERT INTO users VALUES(?,?,?,?,?,?)",
                     ('u','owner','salt','hash','OWNER','2026-11-16'))
        conn.execute("INSERT INTO parties VALUES(?,?,?,?,?,?)",
                     ('p','Customer','CUSTOMER','','','2026-11-16'))
        conn.execute("INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                     ('i','TAG-EXISTING','RING-STYLE','Legacy ring','JEWELLERY','GOLD',
                      '91.6000',1,'5.0000','4.5800','0.0000','dispatch-external','SOLD',
                      'THIRD_PARTY','p','2026-11-16','2026-11-16'))
        conn.execute("INSERT INTO sales_orders VALUES(?,?,?,?,?,?,?,?,?)",
                     ('o','SO-LEGACY','p','CONFIRMED','','2026-11-16','u','2026-11-16',None))
        conn.execute("INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)",
                     ('v','LV-LEGACY','Sale','2026-11-16','u'))
        conn.execute("INSERT INTO sales_invoices VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                     ('iv','SI-LEGACY','o','p','5000.00','0.00','3000.00',
                      'v','2026-11-16','u','No remarks'))
        conn.execute("INSERT INTO sales_invoice_items VALUES(?,?,?,?)",
                     ('iv','i','5000.00','3000.00'))
        before=conn.execute("SELECT count(*) AS n FROM sales_invoice_items").fetchone()['n']
        indexes=[r['name'] for r in conn.execute("PRAGMA index_list('sales_invoice_items')")]
        assert any([c['name'] for c in conn.execute('PRAGMA index_info('+repr(x)+')')]==['item_id']
                   for x in indexes)
    db.init_db()
    db.init_db()  # Migrating a second time must be harmless.
    with db.connect() as conn:
        assert conn.execute('SELECT count(*) AS n FROM sales_invoice_items').fetchone()['n']==before
        assert conn.execute('SELECT quoted_inr FROM sales_invoice_items').fetchone()['quoted_inr']=='5000.00'
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute('UPDATE sales_invoice_items SET quoted_inr=? WHERE invoice_id=?',('1','iv'))
        assert all([c['name'] for c in conn.execute('PRAGMA index_info('+repr(r['name'])+')')]!=['item_id']
                   for r in conn.execute("PRAGMA index_list('sales_invoice_items')"))

def test_trace_supports_slashes_in_valid_stock_tags(client_owner):
    c,h=client_owner
    r=post(c,h,'/api/items',ring('RING/LOT-001'))
    resp=c.get('/api/lifecycle/RING%2FLOT-001')
    assert resp.status_code==200,resp.text
    assert resp.json()['tag']=='RING/LOT-001'
    assert resp.json()['source_counts']['movements']==1
