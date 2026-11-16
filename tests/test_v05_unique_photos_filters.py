"""Exact-piece inventory, metadata changes, private image storage, pagination and sorting."""
from io import BytesIO
from PIL import Image
import pytest
from fastapi.testclient import TestClient
import db
from app import app

@pytest.fixture()
def env(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'test.sqlite3'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','test-an-unpredictable-password')
    monkeypatch.setenv('SMD_UPLOAD_DIR',str(tmp_path/'photos'))
    with TestClient(app) as c:
        r=c.post('/api/login',json={'username':'owner','password':'test-an-unpredictable-password'})
        assert r.status_code==200
        yield c,{'X-CSRF-Token':r.json()['csrf']},tmp_path

def jewellery(tag='RING-0001',sku='RING-22K',gross='6.2500',size='14'):
    return dict(tag=tag,sku=sku,description='Unique 22K gold ring',kind='JEWELLERY',metal='GOLD',
                purity='91.6000',pieces=1,gross_g=gross,diamond_ct='0',
                details={'jewellery_type':'RING','design_code':'MODEL-ALPHA','size_label':size,
                         'hallmark_huid':'HUID-'+tag,'making_charge_inr':'250.00'})

def create(c,h,data):
    r=c.post('/api/items',json=data,headers=h)
    assert r.status_code==201,r.text
    return r.json()['id']

def photo_bytes():
    picture=Image.new('RGB',(64,64),(180,100,90))
    buf=BytesIO();picture.save(buf,'PNG');return buf.getvalue()

def test_unique_jewellery_piece_and_shared_style(env):
    c,h,_=env
    a=create(c,h,jewellery())
    b=create(c,h,jewellery('RING-0002',size='16'))
    assert a!=b
    with db.connect() as direct:
        with pytest.raises(Exception,match='exactly one piece'):
            direct.execute('UPDATE items SET pieces=2 WHERE id=?',(a,))
    ar=c.get('/api/items/'+a).json()
    br=c.get('/api/items/'+b).json()
    assert ar['details']['design_code']==br['details']['design_code']=='MODEL-ALPHA'
    assert ar['details']['size_label']=='14'
    assert br['details']['size_label']=='16'
    assert c.post('/api/items',json=jewellery(),headers=h).status_code==409
    two=jewellery('RING-0003');two['pieces']=2
    assert c.post('/api/items',json=two,headers=h).status_code==422
    # Bulk materials still support lots: rule applies only to finished jewellery.
    bar=jewellery('BAR-01');bar.update(kind='BULLION',sku='GOLD-995',pieces=10)
    create(c,h,bar)

def test_filter_sort_and_pagination(env):
    c,h,_=env
    ids=[create(c,h,jewellery('RING-%04d'%i,gross=g,size=str(i))) for i,g in enumerate(['2','10','1','7'],1)]
    resp=c.get('/api/inventory/search?kind=JEWELLERY&sort_by=gross_weight&sort_dir=desc&limit=2&offset=0')
    assert resp.status_code==200
    one=resp.json();assert one['total']==4 and [x['gross_g'] for x in one['items']]==['10.0000','7.0000']
    two=c.get('/api/inventory/search?kind=JEWELLERY&sort_by=gross_weight&sort_dir=desc&limit=2&offset=2').json()
    assert [x['gross_g'] for x in two['items']]==['2.0000','1.0000']
    search=c.get('/api/inventory/search?q=MODEL-ALPHA&sort_by=tag').json()
    assert search['total']==4
    uidsearch=c.get('/api/inventory/search?q=HUID-RING-0003').json()
    assert uidsearch['total']==1
    assert c.get('/api/inventory/search?sort_by=foo%20drop%20table').status_code==422
    assert c.get('/api/inventory/search?limit=10000').status_code==422

def test_photo_authentication_and_validation(env):
    c,h,tmp=env
    ident=create(c,h,jewellery())
    photo=photo_bytes()
    assert c.post(f'/api/items/{ident}/images',files={'photo':('ring.png',photo,'image/png')}).status_code==403
    upload=c.post(f'/api/items/{ident}/images',headers=h,files={'photo':('ring.png',photo,'image/png')})
    assert upload.status_code==201,upload.text
    image_id=upload.json()['id']
    assert c.get(f'/api/items/{ident}').json()['images'][0]['id']==image_id
    assert 'storage_key' not in c.get('/api/items/'+ident).json()['images'][0]
    secured=c.get(f'/api/items/{ident}/images/{image_id}')
    assert secured.status_code==200
    assert secured.headers['cache-control']=='private, no-store'
    assert secured.headers['content-type'].startswith('image/jpeg')
    with Image.open(BytesIO(secured.content)) as im:
        assert im.format=='JPEG'
        assert not im.getexif()
    outsider=TestClient(app)
    assert outsider.get(f'/api/items/{ident}/images/{image_id}').status_code==401
    assert c.get(f'/api/items/{ident}/images/../../oops').status_code in (404,405)
    invalid=c.post(f'/api/items/{ident}/images',headers=h,files={'photo':('evil.svg',b'<svg/>','image/svg+xml')})
    assert invalid.status_code==415
    assert c.post(f'/api/items/{ident}/images',headers=h,files={'photo':('huge.png',b'a'*(5*1024*1024+1),'image/png')}).status_code==413
    assert len(list((tmp/'photos').glob('*.jpg')))==1

def test_details_change_audit_and_photo_limit(env):
    c,h,_=env
    ident=create(c,h,jewellery())
    payload={'jewellery_type':'RING','design_code':'MODEL-ALPHA','size_label':'20',
             'hallmark_huid':'HUID-RING-0001','making_charge_inr':'300.00'}
    r=c.put(f'/api/items/{ident}/details',json=payload,headers=h)
    assert r.status_code==200,r.text
    assert c.get(f'/api/items/{ident}').json()['details']['size_label']=='20'
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) as n FROM audit_events WHERE event_type='ITEM_DETAILS_CHANGED'").fetchone()['n']==1
    assert c.put(f'/api/items/{ident}/details',json={**payload,'making_charge_inr':'12.123'},headers=h).status_code==422
    assert c.put(f'/api/items/{ident}/details',json=payload).status_code==403
    for i in range(8):
        r=c.post(f'/api/items/{ident}/images',headers=h,files={'photo':(f'{i}.png',photo_bytes(),'image/png')})
        assert r.status_code==201,r.text
    assert c.post(f'/api/items/{ident}/images',headers=h,files={'photo':('nine.png',photo_bytes(),'image/png')}).status_code==409


def test_mixed_gold_diamond_gemstone_ring_has_individual_identity(env):
    c,h,_=env
    ring=jewellery(tag='MIXED-001',gross='8.5000')
    ring['metal']='NONE';ring['purity']='0';ring['diamond_ct']='0.2500'
    ring['components']=[
      {'type':'METAL','description':'Gold body','metal':'GOLD','purity':'75.0000','gross_g':'8.0000'},
      {'type':'DIAMOND','description':'Pave diamonds','pieces':4,'carats':'0.2500'},
      {'type':'GEMSTONE','description':'Ruby','pieces':1,'carats':'0.5000'}]
    ident=create(c,h,ring)
    item=c.get('/api/items/'+ident).json()
    assert item['fine_g']=='6.0000'
    assert item['diamond_ct']=='0.2500'
    assert len(item['components'])==3
    assert sum(1 for comp in item['components'] if comp['type']=='GEMSTONE')==1
