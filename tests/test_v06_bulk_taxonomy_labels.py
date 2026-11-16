"""v0.6 bulk onboarding, detailed facets, photo matching and QR label security."""
from io import BytesIO, StringIO
import csv
import json
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image
from fastapi.testclient import TestClient
import pytest
import db
from app import app
from bulk_inventory import ALL_COLUMNS

@pytest.fixture()
def env(tmp_path,monkeypatch):
    monkeypatch.setattr(db,'DB_PATH',str(tmp_path/'items.db'))
    monkeypatch.setenv('SMD_ADMIN_PASSWORD','secure-test-password-1234')
    monkeypatch.setenv('SMD_UPLOAD_DIR',str(tmp_path/'private-pics'))
    with TestClient(app) as client:
        token=client.post('/api/login',json={'username':'owner','password':'secure-test-password-1234'}).json()['csrf']
        yield client,{'X-CSRF-Token':token},tmp_path

def file_csv(rows):
    buf=StringIO(newline='');writer=csv.DictWriter(buf,fieldnames=ALL_COLUMNS);writer.writeheader();writer.writerows(rows)
    return buf.getvalue().encode('utf-8')

def ring(tag,weight,**changes):
    row={'tag':tag,'sku':'RING-MODEL-19','description':'Unique gold ring',
         'kind':'JEWELLERY','metal':'GOLD','purity':'91.6000','gross_g':str(weight),
         'pieces':'1','detail_design_code':'MODEL-19','detail_jewellery_type':'RING',
         'class_metal_colour':'YELLOW','class_metal_form':'FINISHED_JEWELLERY',
         'class_jewellery_style':'TRADITIONAL','class_work_stage':'FINISHED'}
    row.update(changes);return row

def post_file(c,h,path,raw,name):
    return c.post(path,files={'file':(name,raw)},headers=h)


def test_bulk_500_unique_rings_preview_apply_and_rollback(env):
    c,h,_=env
    rows=[ring('RING-%04d'%n,'%.4f'%(4+n/1000)) for n in range(1,501)]
    payload=file_csv(rows)
    preview=post_file(c,h,'/api/inventory/import/preview',payload,'rings.csv')
    assert preview.status_code==200,preview.text
    assert preview.json()['accepted_rows']==500 and preview.json()['valid']
    assert c.get('/api/inventory/search?kind=JEWELLERY').json()['total']==0
    response=post_file(c,h,'/api/inventory/import/apply',payload,'rings.csv')
    assert response.status_code==201,response.text
    assert response.json()['imported']==500
    stock=c.get('/api/inventory/search?kind=JEWELLERY&sort_by=gross_weight&sort_dir=asc&limit=200').json()
    assert stock['total']==500 and len(stock['items'])==200
    assert stock['items'][0]['tag']=='RING-0001'
    assert stock['items'][0]['purity_grade']=='22K916'
    assert stock['items'][0]['metal_colour']=='YELLOW'
    assert post_file(c,h,'/api/inventory/import/apply',payload,'rings.csv').status_code==409
    assert c.get('/api/inventory/search?kind=JEWELLERY').json()['total']==500
    dup=file_csv([ring('NEW-0001','6.0'),ring('RING-0498','6.0')])
    assert post_file(c,h,'/api/inventory/import/apply',dup,'bad.csv').status_code==409
    assert c.get('/api/inventory/search?q=NEW-0001').json()['total']==0


def test_bulk_rejects_duplicate_tags_and_bad_rows_without_partial_commit(env):
    c,h,_=env
    bad=file_csv([ring('RING-A','5'),ring('ring-a','6'),ring('RING-B','7',pieces='2')])
    preview=post_file(c,h,'/api/inventory/import/preview',bad,'pieces.csv').json()
    assert not preview['valid'] and preview['errors']
    response=post_file(c,h,'/api/inventory/import/apply',bad,'pieces.csv')
    assert response.status_code==422
    assert c.get('/api/inventory/search').json()['total']==0
    assert post_file(c,h,'/api/inventory/import/preview',b'x,y\n1,2','a.csv').status_code==422


def test_xlsx_import_and_formula_rejection(env):
    from openpyxl import Workbook
    c,h,_=env
    w=Workbook();sheet=w.active
    sheet.append(['tag','sku','description','kind','metal','purity','gross_g','pieces','class_metal_colour'])
    sheet.append(['XLSX-RING','STYLE-R','One-off ring','JEWELLERY','GOLD','75','6.005',1,'ROSE'])
    data=BytesIO();w.save(data)
    response=post_file(c,h,'/api/inventory/import/apply',data.getvalue(),'one.xlsx')
    assert response.status_code==201,response.text
    result=c.get('/api/inventory/search?metal_colour=ROSE').json()
    assert result['total']==1 and result['items'][0]['purity_grade']=='18K750'
    w.active['G2']='=1+2'
    data=BytesIO();w.save(data)
    assert post_file(c,h,'/api/inventory/import/preview',data.getvalue(),'formulas.xlsx').status_code==422


def test_faceted_gold_diamond_sort_and_class_update(env):
    c,h,_=env
    rows=[ring('GOLD-916','5.5',class_stone_origin='NATURAL',class_stone_shape='ROUND',
               class_stone_colour='G',class_stone_clarity='VS1',class_stone_cut='EXCELLENT'),
          ring('GOLD-750','8.2',purity='75',class_metal_colour='ROSE',class_stone_origin='LAB_GROWN',
               class_stone_shape='OVAL',class_stone_colour='D',class_stone_clarity='VVS1'),
          ring('GOLD-585','4',purity='58.5',class_metal_colour='WHITE')]
    r=post_file(c,h,'/api/inventory/import/apply',file_csv(rows),'facet.csv')
    assert r.status_code==201,r.text
    for query,expected in [('purity_grade_filter=22K916','GOLD-916'),('metal_colour=ROSE','GOLD-750'),
                           ('stone_origin=LAB_GROWN','GOLD-750'),('stone_clarity=VS1','GOLD-916'),
                           ('min_gross_g=6&max_gross_g=9','GOLD-750')]:
        items=c.get('/api/inventory/search?'+query).json()['items']
        assert [x['tag'] for x in items]==[expected]
    sorted_items=c.get('/api/inventory/search?sort_by=fineness&sort_dir=asc').json()['items']
    assert [x['tag'] for x in sorted_items]==['GOLD-585','GOLD-750','GOLD-916']
    assert c.get('/api/inventory/search?stone_shape=THIS_IS_NOT_VALID').status_code==422
    assert c.get('/api/inventory/search?sort_by=i.tag;drop').status_code==422
    rec=sorted_items[-1]
    result=c.put('/api/items/'+rec['id']+'/classification',headers=h,
             json={'metal_colour':'WHITE','stone_origin':'NATURAL','stone_shape':'ROUND'})
    assert result.status_code==200,result.text
    assert c.get('/api/inventory/search?metal_colour=WHITE').json()['total']==2


def small_photo():
    pic=Image.new('RGB',(50,35),(150,40,70));out=BytesIO();pic.save(out,format='PNG');return out.getvalue()

def photozip(files):
    b=BytesIO()
    with zipfile.ZipFile(b,'w',compression=zipfile.ZIP_DEFLATED) as zipped:
        for filename,data in files:zipped.writestr(filename,data)
    return b.getvalue()


def test_photo_zip_match_and_qr_labels(env):
    c,h,tmp=env
    assert post_file(c,h,'/api/inventory/import/apply',file_csv([ring('QR-RING-1','5.0')]),'ring.csv').status_code==201
    photo=photozip([('QR-RING-1.png',small_photo())])
    pv=post_file(c,h,'/api/inventory/photos/preview',photo,'photos.zip')
    assert pv.status_code==200 and pv.json()['valid'] and pv.json()['matched_files']==1
    assert not list((tmp/'private-pics').glob('*.jpg')) if (tmp/'private-pics').exists() else True
    ap=post_file(c,h,'/api/inventory/photos/apply',photo,'photos.zip')
    assert ap.status_code==201,ap.text
    item=c.get('/api/inventory/search?q=QR-RING-1').json()['items'][0]
    assert item['cover_image_id']
    assert c.get(f'/api/items/{item["id"]}/label/qr').status_code==200
    xml=c.get(f'/api/items/{item["id"]}/label/qr')
    assert 'image/svg+xml' in xml.headers['content-type']
    ET.fromstring(xml.text)
    barcode=c.get(f'/api/items/{item["id"]}/label/barcode')
    assert barcode.status_code==200 and 'image/svg+xml' in barcode.headers['content-type']
    ET.fromstring(barcode.text)
    printable=c.get('/api/inventory/labels?tags=QR-RING-1')
    assert printable.status_code==200 and '<strong>QR-RING-1</strong>' in printable.text
    other=TestClient(app)
    assert other.get(f'/api/items/{item["id"]}/label/qr').status_code==401
    assert other.get('/api/inventory/labels?tags=QR-RING-1').status_code==401
    assert post_file(c,h,'/api/inventory/photos/preview',photozip([('../escape.png',small_photo())]),'bad.zip').status_code==422
    assert post_file(c,h,'/api/inventory/photos/preview',photozip([('UNKNOWN.png',small_photo())]),'bad.zip').json()['valid'] is False


def test_photo_multiple_slots_and_no_false_tag_match(env):
    c,h,_=env
    assert post_file(c,h,'/api/inventory/import/apply',file_csv([ring('RING-PHOTO','5.0')]),'ring.csv').status_code==201
    archive=photozip([('RING-PHOTO.jpg',small_photo()),('RING-PHOTO__2.png',small_photo())])
    preview=post_file(c,h,'/api/inventory/photos/preview',archive,'photos.zip')
    assert preview.status_code==200 and preview.json()['valid'] and preview.json()['matched_files']==2
    added=post_file(c,h,'/api/inventory/photos/apply',archive,'photos.zip')
    assert added.status_code==201,added.text
    item=c.get('/api/inventory/search?q=RING-PHOTO').json()['items'][0]
    assert len(c.get('/api/items/'+item['id']).json()['images'])==2
