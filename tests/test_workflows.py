import os
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
import db
from app import app

@pytest.fixture()
def env(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'erp.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','a-strong-private-demo-password')
    with TestClient(app) as client:
        login=client.post('/api/login',json={'username':'owner','password':'a-strong-private-demo-password'})
        assert login.status_code==200,login.text
        csrf=login.json()['csrf']
        yield client,{'X-CSRF-Token':csrf}


def post(c,h,url,data):
    r=c.post(url,json=data,headers=h)
    assert r.status_code in (200,201),f'{url}: {r.status_code} {r.text}'
    return r.json()


def item_base(**kwargs):
    data={'tag':'SMD-A001','sku':'GOLD999','description':'999.0 fine bar','kind':'BULLION',
          'metal':'GOLD','purity':'99.9000','gross_g':'100.0000','diamond_ct':'0',
          'pieces':1,'location_id':'vault-main','custody':'OWN_STOCK','ownership':'OWNED'}
    data.update(kwargs)
    return data


def test_private_auth_and_csrf(env):
    c,h=env
    unauthorized=TestClient(app)
    assert unauthorized.get('/api/items').status_code==401
    assert c.post('/api/parties',json={'name':'Example','kind':'CUSTOMER'}).status_code==403
    assert c.get('/api/health').json()['status']=='ok'
    assert c.get('/api/me').json()['role']=='OWNER'


def test_create_and_split_preserves_fine_and_gross(env):
    c,h=env
    ident=post(c,h,'/api/items',item_base())['id']
    before=c.get('/api/items/'+ident).json()
    assert before['fine_g']=='99.9000'
    outcome=post(c,h,f'/api/items/{ident}/split',{
       'child_tag':'SMD-A001-A','child_gross_g':'34.5678','voucher_no':'CUT-001'})
    parent=c.get('/api/items/'+ident).json()
    child=c.get('/api/items/'+outcome['child_id']).json()
    assert Decimal(parent['gross_g'])+Decimal(child['gross_g'])==Decimal(before['gross_g'])
    assert Decimal(parent['fine_g'])+Decimal(child['fine_g'])==Decimal(before['fine_g'])
    assert len(parent['movements'])==2
    assert len(child['movements'])==1
    assert c.post(f'/api/items/{ident}/split',json={
       'child_tag':'SMD-BAD','child_gross_g':'10000','voucher_no':'CUT-BAD'},headers=h).status_code==422


def test_custody_no_implicit_ownership_transfer(env):
    c,h=env
    p=post(c,h,'/api/parties',{'name':'Test Supplier','kind':'SUPPLIER'})['id']
    item=post(c,h,'/api/items',item_base(tag='THIRD-1',custody='JANGAD_IN',
         ownership='THIRD_PARTY',custodian_party_id=p))['id']
    result=c.post('/api/items/'+item+'/transfer',headers=h,json={
      'location_id':'vault-main','custody':'OWN_STOCK','voucher_no':'JNG-001'})
    assert result.status_code==409
    assert c.get('/api/items/'+item).json()['ownership']=='THIRD_PARTY'


def test_job_bag_issue_receive_and_conflicts(env):
    c,h=env
    item=post(c,h,'/api/items',item_base())['id']
    karigar=post(c,h,'/api/parties',{'name':'Example Artisan','kind':'KARIGAR'})['id']
    job=post(c,h,'/api/job-bags',{
       'bag_no':'JB-001','item_id':item,'party_id':karigar,'process':'Polishing'})['id']
    assert c.get('/api/items/'+item).json()['custody']=='AT_KARIGAR'
    assert c.post(f'/api/items/{item}/split',json={
        'child_tag':'BAD','child_gross_g':'2','voucher_no':'B-1'},headers=h).status_code==409
    post(c,h,f'/api/job-bags/{job}/receive',{'note':'Final material returned'})
    assert c.get('/api/items/'+item).json()['custody']=='OWN_STOCK'
    assert c.post(f'/api/job-bags/{job}/receive',json={},headers=h).status_code==409


def test_composite_jewellery_fine_weight_not_multiplied_by_gross(env):
    c,h=env
    data=item_base(tag='RING-001',sku='RING-18K',kind='JEWELLERY',metal='NONE',purity='0',
                   description='18K ring with diamonds',gross_g='10.1000',diamond_ct='0.5000',
                   components=[
                     {'type':'METAL','description':'18K gold body','metal':'GOLD',
                      'purity':'75','gross_g':'10.0000','pieces':1},
                     {'type':'DIAMOND','description':'10 small round diamonds','carats':'0.5000','pieces':10}])
    ident=post(c,h,'/api/items',data)['id']
    i=c.get('/api/items/'+ident).json()
    assert i['fine_g']=='7.5000'
    assert len(i['components'])==2
    assert i['diamond_ct']=='0.5000'
    data['tag']='WRONG';data['diamond_ct']='0.1000'
    assert c.post('/api/items',json=data,headers=h).status_code==422


def test_stock_counts_immutability(env):
    c,h=env
    item=post(c,h,'/api/items',item_base())['id']
    count=post(c,h,'/api/stock-counts',{'location_id':'vault-main'})['id']
    variance=c.get(f'/api/stock-counts/{count}/variance').json()
    assert variance['missing']==['SMD-A001']
    post(c,h,f'/api/stock-counts/{count}/scan',{'tag':'SMD-A001'})
    post(c,h,f'/api/stock-counts/{count}/scan',{'tag':'GHOST-001'})
    variance=c.get(f'/api/stock-counts/{count}/variance').json()
    assert variance['missing']==[]
    assert variance['unexpected']==['GHOST-001']
    with db.connect() as conn:
        with pytest.raises(Exception,match='immutable'):
            conn.execute('DELETE FROM movements WHERE item_id=?',(item,))
    post(c,h,f'/api/stock-counts/{count}/close',None)
    assert c.post(f'/api/stock-counts/{count}/scan',headers=h,json={'tag':'MORE'}).status_code==409


def test_jangad_physical_location_and_return(env):
    c,h=env
    item=post(c,h,'/api/items',item_base())['id']
    party=post(c,h,'/api/parties',{'name':'Client Jewellery House','kind':'CUSTOMER'})['id']
    invalid=c.post(f'/api/items/{item}/transfer',headers=h,json={
       'location_id':'vault-main','custody':'JANGAD_OUT','party_id':party,'voucher_no':'JNG-001'})
    assert invalid.status_code==422
    post(c,h,f'/api/items/{item}/transfer',{
       'location_id':'karigar-external','custody':'JANGAD_OUT','party_id':party,'voucher_no':'JNG-001'})
    out=c.get('/api/items/'+item).json()
    assert out['location_id']=='karigar-external'
    assert out['ownership']=='OWNED'
    post(c,h,f'/api/items/{item}/transfer',{
       'location_id':'vault-main','custody':'OWN_STOCK','voucher_no':'JNG-002'})
    inside=c.get('/api/items/'+item).json()
    assert inside['location_id']=='vault-main'
    assert inside['custodian_party_id'] is None
    assert inside['ownership']=='OWNED'


def test_count_snapshot_not_changed_by_new_entries(env):
    c,h=env
    count=post(c,h,'/api/stock-counts',{'location_id':'vault-main'})['id']
    post(c,h,'/api/items',item_base(tag='CREATED-AFTER-COUNT'))
    snap=c.get(f'/api/stock-counts/{count}/variance').json()
    assert snap['expected']==0
    assert snap['missing']==[]
    assert c.get('/api/dashboard').json()['total_items']==1


def test_mixed_item_reports_fine_gold(env):
    c,h=env
    data=item_base(tag='RING-002',kind='JEWELLERY',metal='NONE',purity='0',
                   gross_g='10.1000',diamond_ct='0.5000',components=[
                    {'type':'METAL','description':'Gold setting','metal':'GOLD','purity':'75','gross_g':'10'},
                    {'type':'DIAMOND','description':'Round stone','carats':'0.5'}])
    post(c,h,'/api/items',data)
    d=c.get('/api/dashboard').json()
    assert d['fine_metal_g']['GOLD']=='7.5000'
    assert d['diamond_ct']=='0.5000'
    rows=c.get('/api/reports/stock').json()
    assert any(r['kind']=='JEWELLERY' and r['fine_g']=='7.5000' for r in rows)
