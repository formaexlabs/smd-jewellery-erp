from decimal import Decimal
from test_workflows import env, post, item_base


def test_stock_position_separates_owned_and_physical(env):
    client, headers = env
    supplier = post(client, headers, '/api/parties', {'name':'Approval Supplier','kind':'SUPPLIER'})['id']
    customer = post(client, headers, '/api/parties', {'name':'Jangad Customer','kind':'CUSTOMER'})['id']
    owned = post(client, headers, '/api/items', item_base(tag='OWNED-ONE'))['id']
    post(client, headers, '/api/items', item_base(tag='THIRD-ONE', ownership='THIRD_PARTY',
         custody='JANGAD_IN', custodian_party_id=supplier, gross_g='200.0000'))
    positions = client.get('/api/reports/stock-position').json()
    assert positions['owned_total']['tags']==1
    assert positions['physically_on_site']['tags']==2
    assert positions['third_party_total']['tags']==1
    assert positions['positions']['owned_on_site']['gold_fine_g']=='99.9000'
    assert positions['positions']['third_party_on_site']['gold_fine_g']=='199.8000'
    assert not positions['anomalies']
    post(client, headers, f'/api/items/{owned}/transfer', {
      'location_id':'karigar-external','custody':'JANGAD_OUT',
      'party_id':customer,'voucher_no':'JNG-004'})
    after=client.get('/api/reports/stock-position').json()
    assert after['owned_total']['tags']==1
    assert after['owned_total']['gold_fine_g']=='99.9000'
    assert after['physically_on_site']['tags']==1
    assert after['positions']['owned_jangad_out']['tags']==1
    assert not after['anomalies']


def test_stock_position_counts_mixed_jewellery_metal_and_artisan(env):
    client,headers=env
    karigar=post(client,headers,'/api/parties',{'name':'Silver Artisan','kind':'KARIGAR'})['id']
    ring=post(client,headers,'/api/items',item_base(tag='MIX-RING-1',kind='JEWELLERY',
      metal='NONE',purity='0',description='Two metal ring',gross_g='14.1000',diamond_ct='0.5',components=[
        {'type':'METAL','description':'Gold','metal':'GOLD','purity':'75','gross_g':'10'},
        {'type':'METAL','description':'Silver','metal':'SILVER','purity':'95','gross_g':'4'},
        {'type':'DIAMOND','description':'Diamond','carats':'0.5'}
      ]))['id']
    position=client.get('/api/reports/stock-position').json()['owned_total']
    assert position['gold_fine_g']=='7.5000'
    assert position['silver_fine_g']=='3.8000'
    assert position['diamond_ct']=='0.5000'
    post(client,headers,'/api/job-bags',{'bag_no':'J-404','item_id':ring,'party_id':karigar,'process':'Polishing'})
    position=client.get('/api/reports/stock-position').json()
    assert position['positions']['owned_with_artisan']['gold_fine_g']=='7.5000'
    assert position['positions']['owned_with_artisan']['silver_fine_g']=='3.8000'
    assert position['physically_on_site']['tags']==0
