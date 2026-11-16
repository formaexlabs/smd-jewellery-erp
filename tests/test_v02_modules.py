"""Evidence-backed contract tests for new reservations, diamonds and accounting."""
import sqlite3
from decimal import Decimal

import pytest
import db
from test_workflows import env, item_base, post


def test_order_reservation_blocks_all_competing_inventory_mutations(env):
    client, headers=env
    customer=post(client,headers,'/api/parties',{'name':'New Customer','kind':'CUSTOMER'})['id']
    karigar=post(client,headers,'/api/parties',{'name':'Worker One','kind':'KARIGAR'})['id']
    item=post(client,headers,'/api/items',item_base())['id']
    order=post(client,headers,'/api/orders',{'order_no':'SO-0001','customer_id':customer,
          'lines':[{'item_id':item,'quoted_inr':'99999.00'}]})
    assert order['status']=='DRAFT'
    # An order draft does not lock inventory.
    assert len(client.get('/api/orders').json()[0]['lines'])==1
    assert post(client,headers,'/api/orders/'+order['id']+'/confirm',{})['reserved_tags']==1
    assert client.post('/api/orders/'+order['id']+'/confirm',headers=headers,json={}).status_code==409
    assert client.post('/api/items/'+item+'/split',headers=headers,json={
       'child_tag':'FAIL-SPLIT','child_gross_g':'20','voucher_no':'CUT-002'}).status_code==409
    assert client.post('/api/items/'+item+'/transfer',headers=headers,json={
       'location_id':'karigar-external','custody':'JANGAD_OUT','party_id':customer,
       'voucher_no':'JNG-002'}).status_code==409
    assert client.post('/api/job-bags',headers=headers,json={
       'bag_no':'JB-100','item_id':item,'party_id':karigar,'process':'Polishing'}).status_code==409
    assert post(client,headers,'/api/orders/'+order['id']+'/cancel',{})['released_tags']==1
    assert client.get('/api/items/'+item).json()['custody']=='OWN_STOCK'
    post(client,headers,'/api/items/'+item+'/split',{'child_tag':'SPLIT-OK','child_gross_g':'20','voucher_no':'CUT-OK'})


def test_reservations_atomic_for_multi_line_order(env):
    client,headers=env
    customer=post(client,headers,'/api/parties',{'name':'Client Two','kind':'CUSTOMER'})['id']
    first=post(client,headers,'/api/items',item_base(tag='TAG-A'))['id']
    second=post(client,headers,'/api/items',item_base(tag='TAG-B'))['id']
    holding=post(client,headers,'/api/orders',{'order_no':'SO-1','customer_id':customer,'lines':[{'item_id':second}]})['id']
    post(client,headers,f'/api/orders/{holding}/confirm',{})
    contested=post(client,headers,'/api/orders',{'order_no':'SO-2','customer_id':customer,
      'lines':[{'item_id':first},{'item_id':second}]})['id']
    attempt=client.post(f'/api/orders/{contested}/confirm',headers=headers,json={})
    assert attempt.status_code==409
    with db.connect() as conn:
        rows=list(conn.execute('SELECT item_id FROM item_reservations'))
    assert [r['item_id'] for r in rows]==[second]
    assert next(o for o in client.get('/api/orders').json() if o['id']==contested)['status']=='DRAFT'
    assert client.post('/api/orders',headers=headers,json={'order_no':'SO-3','customer_id':customer,
        'lines':[{'item_id':first},{'item_id':first}]}).status_code==422


def test_diamond_profiles_and_unique_certificates(env):
    client,headers=env
    first=post(client,headers,'/api/items',item_base(tag='DIA-001',sku='ROUND-VS1',
        description='Loose certified diamond',kind='DIAMOND',metal='NONE',purity='0',gross_g='0',diamond_ct='1.2500'))['id']
    second=post(client,headers,'/api/items',item_base(tag='DIA-002',sku='ROUND-VS1',
        description='Second loose diamond',kind='DIAMOND',metal='NONE',purity='0',gross_g='0',diamond_ct='1.0000'))['id']
    grade={'shape':'ROUND','color':'D','clarity':'VS1','cut_grade':'EXCELLENT','lab':'GIA','certificate_no':'123456'}
    response=client.put(f'/api/items/{first}/diamond-profile',headers=headers,json=grade)
    assert response.status_code==200
    assert response.json()['certificate_verified'] is False
    detail=client.get('/api/items/'+first).json()
    assert detail['diamond_profile']['lab']=='GIA'
    assert detail['diamond_ct']=='1.2500'
    assert client.put(f'/api/items/{second}/diamond-profile',headers=headers,json=grade).status_code==409
    assert client.put(f'/api/items/{second}/diamond-profile',headers=headers,
      json={**grade,'lab':''}).status_code==422
    assert client.put(f'/api/items/{first}/diamond-profile',headers=headers,
      json={**grade,'lab':'HRD'}).status_code==200
    assert client.put(f'/api/items/{first}/diamond-profile',headers=headers,
      json={**grade,'lab':'HRD','certificate_no':'123456'}).status_code==200


def test_multi_unit_balanced_journal_and_append_only(env):
    client,headers=env
    accounts={}
    for code,unit in [('CASH','INR'),('RECEIVABLE','INR'),('METAL-VAULT','GOLD_FINE_G'),('METAL-OWED','GOLD_FINE_G')]:
        accounts[code]=post(client,headers,'/api/ledger/accounts',{'code':code,
            'name':code+' account','type':'ASSET','unit':unit})['id']
    lines=[{'account_id':accounts['CASH'],'side':'DR','amount':'1900.00'},
           {'account_id':accounts['RECEIVABLE'],'side':'CR','amount':'1900.00'},
           {'account_id':accounts['METAL-VAULT'],'side':'DR','amount':'1.0000'},
           {'account_id':accounts['METAL-OWED'],'side':'CR','amount':'1.0000'}]
    v=post(client,headers,'/api/ledger/vouchers',{'voucher_no':'JV-001','description':'Independent test balance','lines':lines})
    assert set(v['balanced_units'])=={'INR','GOLD_FINE_G'}
    accts={a['code']:a for a in client.get('/api/ledger/accounts').json()}
    assert accts['CASH']['net_debit_balance']=='1900.00'
    assert accts['RECEIVABLE']['net_debit_balance']=='-1900.00'
    assert accts['METAL-VAULT']['net_debit_balance']=='1.0000'
    with db.connect() as conn:
        with pytest.raises(sqlite3.IntegrityError,match='immutable'):
            conn.execute("UPDATE ledger_lines SET amount='1' WHERE voucher_id=?",(v['id'],))
        with pytest.raises(sqlite3.IntegrityError,match='immutable'):
            conn.execute('DELETE FROM ledger_vouchers WHERE id=?',(v['id'],))


def test_ledger_rejects_cross_unit_nets_and_invalid_precision(env):
    client,headers=env
    cash=post(client,headers,'/api/ledger/accounts',{'code':'CASH','name':'Cash','type':'ASSET','unit':'INR'})['id']
    metal=post(client,headers,'/api/ledger/accounts',{'code':'GOLD','name':'Gold','type':'ASSET','unit':'GOLD_FINE_G'})['id']
    amount={'voucher_no':'JV-UNBAL','description':'This must fail',
        'lines':[{'account_id':cash,'side':'DR','amount':'100.00'},
                 {'account_id':metal,'side':'CR','amount':'100.0000'}]}
    assert client.post('/api/ledger/vouchers',headers=headers,json=amount).status_code==422
    amount['lines'][0]['amount']='1.001'
    assert client.post('/api/ledger/vouchers',headers=headers,json=amount).status_code==422
    amount['lines'][0]['amount']='1.00'
    amount['lines'][1]['amount']='NaN'
    assert client.post('/api/ledger/vouchers',headers=headers,json=amount).status_code==422
    assert client.get('/api/ledger/vouchers').json()==[]


def test_new_state_changing_apis_require_auth_and_csrf(env):
    client,headers=env
    assert client.get('/api/orders').status_code==200
    assert client.post('/api/ledger/accounts',json={'code':'TEST','name':'Test Account','type':'ASSET','unit':'INR'}).status_code==403
    from fastapi.testclient import TestClient
    from app import app
    assert TestClient(app).get('/api/ledger/accounts').status_code==401
