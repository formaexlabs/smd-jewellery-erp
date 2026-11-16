"""SMD Jewellery ERP - original, local-first functional starter.

Not affiliated with or derived from proprietary GatiSoftTech source code.
This is a development prototype, not yet suitable for real financial accounts.
"""
from __future__ import annotations
import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
from contextlib import asynccontextmanager
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, Request, HTTPException, Depends, UploadFile, File, Query
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import ValidationError
from fastapi.staticfiles import StaticFiles

from db import connect, init_db
from domain import decimal, fine, validate_item, weight
from models import (Login, PartyCreate, LocationCreate, ComponentCreate, ItemCreate, ItemDetails,
                    Transfer, Split, JobIssue, JobReceive, CountCreate, CountScan,
                    PurchaseReceive, SalesDispatch)

from inventory_media import MAX_UPLOAD_BYTES, MAX_IMAGES_PER_ITEM, clean_image, store_photo, read_photo, discard_photo

HERE = Path(__file__).resolve().parent
@asynccontextmanager
async def lifespan(_app):
    bootstrap()
    yield

app = FastAPI(title="SMD Jewellery ERP - Development Prototype", docs_url=None, redoc_url=None, lifespan=lifespan)
app.mount('/static', StaticFiles(directory=HERE/'static'), name='static')

@app.middleware('http')
async def security_headers(request, call_next):
    response=await call_next(request)
    response.headers['X-Content-Type-Options']='nosniff'
    response.headers['Referrer-Policy']='no-referrer'
    response.headers['X-Frame-Options']='DENY'
    response.headers['Content-Security-Policy']=("default-src 'self'; connect-src 'self'; img-src 'self' data:; "
        "script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; "
        "base-uri 'self'; frame-ancestors 'none'")
    return response
COOKIE_NAME = 'smd_erp_session'
SESSION_HOURS = 8


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def uid():
    return str(uuid4())


def js(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'))


def as_dict(row):
    return dict(row) if row else None


def valid_origin(request: Request):
    # Additionally to SameSite, defend state changes against cross-origin POSTs.
    origin = request.headers.get('origin')
    if origin:
        base = str(request.base_url).rstrip('/')
        if origin.rstrip('/') != base:
            raise HTTPException(403, 'Cross-origin request blocked')


def password_hash(password: str, salt: bytes):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1).hex()


def bootstrap():
    init_db()
    with connect() as db:
        existing = db.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']
        if existing:
            return
        pwd = os.getenv('SMD_ADMIN_PASSWORD', '')
        if len(pwd) < 12:
            raise RuntimeError('Initial launch requires SMD_ADMIN_PASSWORD with at least 12 characters.')
        salt = secrets.token_bytes(16)
        db.execute('INSERT INTO users VALUES(?,?,?,?,?,?)',
                   (uid(), 'owner', base64.b64encode(salt).decode(), password_hash(pwd, salt), 'OWNER', now()))


@contextmanager
def transaction():
    db = connect()
    try:
        db.execute('BEGIN IMMEDIATE')
        yield db
        db.execute('COMMIT')
    except Exception as exc:
        db.execute('ROLLBACK')
        # PostgreSQL SERIALIZABLE conflicts must never result in partial writes.
        from postgres_adapter import enabled
        if enabled():
            import psycopg
            if isinstance(exc,(psycopg.errors.SerializationFailure,psycopg.errors.DeadlockDetected)):
                raise HTTPException(409,'Concurrent stock update; refresh and retry') from exc
        raise
    finally:
        db.close()


def require_row(db, table, ident):
    assert table in ('items', 'parties', 'locations', 'job_bags', 'stock_counts')
    row = db.execute(f'SELECT * FROM {table} WHERE id=?', (ident,)).fetchone()
    if not row:
        raise HTTPException(404, f'{table.rstrip("s")} not found')
    return dict(row)


def require_user(request: Request):
    token = request.cookies.get(COOKIE_NAME, '')
    if not token:
        raise HTTPException(401, 'Sign in required')
    with connect() as db:
        row = db.execute('''SELECT s.*,u.username,u.role FROM sessions s
         JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?''',
         (hashlib.sha256(token.encode()).hexdigest(), now())).fetchone()
    if not row:
        raise HTTPException(401, 'Session expired; sign in again')
    user = dict(row)
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        valid_origin(request)
        if not hmac.compare_digest(request.headers.get('x-csrf-token', ''), user['csrf']):
            raise HTTPException(403, 'Missing or invalid anti-CSRF token')
    return user


def record(db, user, item_id, action, voucher_no, before, after, note=''):
    db.execute('''INSERT INTO movements(id,item_id,action,voucher_no,before_json,after_json,actor_id,note,created_at)
    VALUES(?,?,?,?,?,?,?,?,?)''',
    (uid(), item_id, action, voucher_no, js(before) if before is not None else None,
     js(after), user['user_id'], note, now()))
    db.execute('''INSERT INTO audit_events(id,actor_id,event_type,entity_id,detail_json,created_at)
    VALUES(?,?,?,?,?,?)''', (uid(), user['user_id'], action, item_id,
                             js({'voucher_no':voucher_no, 'before':before, 'after':after, 'note':note}), now()))


def response_error(error):
    if isinstance(error, sqlite3.IntegrityError):
        raise HTTPException(409, 'Duplicate tag/code or invalid related record')
    raise error


@app.get('/')
def home():
    return FileResponse(HERE/'static'/'index.html')


@app.get('/api/health')
def health():
    return {'status': 'ok', 'mode': 'local-development', 'version': '0.5.0'}


@app.post('/api/login')
def login(body: Login, request: Request):
    valid_origin(request)
    # Constant-time hash comparison; failure messages do not reveal username existence.
    with transaction() as db:
        row = db.execute('SELECT * FROM users WHERE username=?', (body.username,)).fetchone()
        salt = base64.b64decode(row['password_salt']) if row else b'0123456789abcdef'
        hashed = password_hash(body.password, salt)
        if not row or not hmac.compare_digest(hashed, row['password_hash']):
            raise HTTPException(401, 'Incorrect credentials')
        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(32)
        expiry = (datetime.now(timezone.utc)+timedelta(hours=SESSION_HOURS)).isoformat(timespec='seconds')
        db.execute('INSERT INTO sessions VALUES(?,?,?,?)',
                   (hashlib.sha256(token.encode()).hexdigest(), row['id'], csrf, expiry))
    resp = JSONResponse({'username': row['username'], 'role': row['role'], 'csrf': csrf})
    resp.set_cookie(COOKIE_NAME, token, httponly=True, secure=os.getenv('SMD_COOKIE_SECURE') == '1',
                    samesite='lax', max_age=SESSION_HOURS*3600, path='/')
    return resp


@app.post('/api/logout')
def logout(request: Request, user=Depends(require_user)):
    token = request.cookies.get(COOKIE_NAME, '')
    with transaction() as db:
        db.execute('DELETE FROM sessions WHERE token_hash=?',
                   (hashlib.sha256(token.encode()).hexdigest(),))
    resp = JSONResponse({'ok': True})
    resp.delete_cookie(COOKIE_NAME, path='/')
    return resp


@app.get('/api/me')
def me(user=Depends(require_user)):
    return {'username':user['username'], 'role':user['role'], 'csrf':user['csrf']}


@app.get('/api/parties')
def parties(user=Depends(require_user)):
    with connect() as db:
        return [dict(x) for x in db.execute('SELECT * FROM parties ORDER BY name LIMIT 1000')]


@app.post('/api/parties', status_code=201)
def add_party(body:PartyCreate, user=Depends(require_user)):
    try:
        with transaction() as db:
            ident=uid()
            db.execute('INSERT INTO parties VALUES(?,?,?,?,?,?)',
                       (ident,body.name.strip(),body.kind,body.phone.strip(),body.gstin.strip().upper(),now()))
        return {'id':ident}
    except sqlite3.IntegrityError as e:
        response_error(e)


@app.get('/api/locations')
def locations(user=Depends(require_user)):
    with connect() as db:
        return [dict(x) for x in db.execute('SELECT * FROM locations ORDER BY name')]


@app.post('/api/locations', status_code=201)
def add_location(body:LocationCreate, user=Depends(require_user)):
    try:
        with transaction() as db:
            ident=uid()
            db.execute('INSERT INTO locations VALUES(?,?,?,?)',
                       (ident,body.code.upper(),body.name,body.kind))
        return {'id':ident}
    except sqlite3.IntegrityError as e:
        response_error(e)


def calc_item(body:ItemCreate):
    validate_item(kind=body.kind, metal=body.metal, purity=body.purity,
                  gross_g=body.gross_g, diamond_ct=body.diamond_ct)
    if body.kind=='JEWELLERY' and body.pieces != 1:
        raise HTTPException(422,'Every finished jewellery piece must have its own unique tag; pieces must equal 1')
    if body.kind=='JEWELLERY' and decimal(body.diamond_ct)>0 and not body.components:
        raise HTTPException(422,'Diamond jewellery requires separate metal and diamond components')
    if body.kind in ('BULLION','LOOSE_METAL') and body.metal=='NONE':
        raise HTTPException(422,'Bullion and loose metal require a metal type')
    if body.components:
        # Explicit metal components control fine metal total; mixed-material gross weight is not
        # multiplied by the apparent jewellery purity (which would count stones as metal).
        total_fine=Decimal(0)
        total_diamond=Decimal(0)
        total_gemstone=Decimal(0)
        total_metal_gross=Decimal(0)
        for c in body.components:
            if c.type=='METAL':
                if c.metal=='NONE':
                    raise HTTPException(422,'Metal component requires metal type')
                f=Decimal(fine(c.gross_g,c.purity))
                total_fine+=f
                total_metal_gross+=decimal(c.gross_g)
            else:
                if c.metal!='NONE' or decimal(c.purity)!=0:
                    raise HTTPException(422,'Stone/other components cannot specify metal purity')
            if c.type=='DIAMOND':
                total_diamond+=decimal(c.carats)
            elif c.type=='GEMSTONE':
                total_gemstone+=decimal(c.carats)
            elif decimal(c.carats)!=0:
                raise HTTPException(422,'Non-stone components cannot carry carats')
        if total_metal_gross + (total_diamond+total_gemstone)/Decimal(5) > decimal(body.gross_g) + Decimal('0.0001'):
            raise HTTPException(422,'Declared metal and diamond components exceed finished gross weight')
        if decimal(body.diamond_ct)!=total_diamond:
            raise HTTPException(422,'Diamond carats must equal the sum of diamond components')
        return format(total_fine,'.4f')
    return fine(body.gross_g,body.purity) if body.metal!='NONE' else weight(0)


@app.get('/api/items')
def list_items(q:str='', user=Depends(require_user)):
    with connect() as db:
        if q:
            rows=db.execute('''SELECT i.*,l.code AS location_code,p.name AS custodian_name,r.order_id AS reserved_order_id
            FROM items i JOIN locations l ON l.id=i.location_id
            LEFT JOIN parties p ON p.id=i.custodian_party_id
            LEFT JOIN item_reservations r ON r.item_id=i.id
            WHERE i.tag LIKE ? OR i.sku LIKE ? OR i.description LIKE ?
            ORDER BY i.created_at DESC LIMIT 500''',(f'%{q}%',f'%{q}%',f'%{q}%'))
        else:
            rows=db.execute('''SELECT i.*,l.code AS location_code,p.name AS custodian_name,r.order_id AS reserved_order_id
            FROM items i JOIN locations l ON l.id=i.location_id
            LEFT JOIN parties p ON p.id=i.custodian_party_id
            LEFT JOIN item_reservations r ON r.item_id=i.id
            ORDER BY i.created_at DESC LIMIT 500''')
        return [dict(x) for x in rows]


@app.get('/api/items/{item_id}')
def get_item(item_id:str, user=Depends(require_user)):
    with connect() as db:
        item=require_row(db,'items',item_id)
        item['components']=[dict(x) for x in db.execute('SELECT * FROM components WHERE item_id=?',(item_id,))]
        details=db.execute('SELECT * FROM item_details WHERE item_id=?',(item_id,)).fetchone()
        item['details']=dict(details) if details else None
        item['images']=[{k:v for k,v in dict(x).items() if k!='storage_key'} for x in db.execute(
            'SELECT * FROM item_images WHERE item_id=? ORDER BY uploaded_at,id',(item_id,))]
        profile=db.execute('SELECT * FROM diamond_profiles WHERE item_id=?',(item_id,)).fetchone()
        item['diamond_profile']=dict(profile) if profile else None
        reservation=db.execute('SELECT order_id FROM item_reservations WHERE item_id=?',(item_id,)).fetchone()
        item['reserved_order_id']=reservation['order_id'] if reservation else None
        item['movements']=[dict(x) for x in db.execute('''SELECT action,voucher_no,note,created_at,before_json,after_json
        FROM movements WHERE item_id=? ORDER BY created_at DESC LIMIT 100''',(item_id,))]
    return item


@app.post('/api/items',status_code=201)
def add_item(body:ItemCreate,user=Depends(require_user)):
    calculated_fine=calc_item(body)
    if body.custody=='OWN_STOCK' and body.ownership!='OWNED':
        raise HTTPException(422,'Third-party goods cannot be recorded as own stock')
    if body.custody in ('JANGAD_IN','CLIENT_SAFE_CUSTODY') and body.ownership!='THIRD_PARTY':
        raise HTTPException(422,'Incoming approval or client safe custody must be third-party owned')
    if body.custody!='OWN_STOCK' and not body.custodian_party_id:
        raise HTTPException(422,'Third-party/safe-custody stock requires a party')
    try:
        with transaction() as db:
            require_row(db,'locations',body.location_id)
            if body.custodian_party_id:
                require_row(db,'parties',body.custodian_party_id)
            ident=uid(); stamp=now()
            db.execute('''INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
             (ident,body.tag.upper(),body.sku.upper(),body.description,body.kind,body.metal,
              weight(body.purity),body.pieces,weight(body.gross_g),calculated_fine,weight(body.diamond_ct),
              body.location_id,body.custody,body.ownership,body.custodian_party_id,stamp,stamp))
            for c in body.components:
                db.execute('''INSERT INTO components VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                 (uid(),ident,c.type,c.description,c.metal,weight(c.purity),weight(c.gross_g),
                  fine(c.gross_g,c.purity) if c.type=='METAL' else weight(0),
                  weight(c.carats),c.pieces,c.shape,c.color,c.clarity,c.certificate_no))
            insert_details(db,ident,body.details)
            item=require_row(db,'items',ident)
            record(db,user,ident,'STOCK_IN',f'IN-{body.tag.upper()}',None,item,'Initial stock entry')
        return {'id':ident,'tag':body.tag.upper()}
    except sqlite3.IntegrityError as e:
        response_error(e)


@app.post('/api/items/{item_id}/transfer')
def transfer(item_id:str,body:Transfer,user=Depends(require_user)):
    with transaction() as db:
        item=require_row(db,'items',item_id)
        ensure_not_reserved(db,item_id)
        loc=require_row(db,'locations',body.location_id)
        if body.custody=='JANGAD_OUT' and loc['kind']!='EXTERNAL':
            raise HTTPException(422,'Outgoing Jangad must use an EXTERNAL location')
        if body.custody in ('OWN_STOCK','JANGAD_IN','CLIENT_SAFE_CUSTODY') and loc['kind']=='EXTERNAL':
            raise HTTPException(422,'In-vault custody must use a physical internal location')
        if body.party_id:
            require_row(db,'parties',body.party_id)
        if item['custody'] in ('SOLD','AT_KARIGAR'):
            raise HTTPException(409,'Sold/job-work items cannot be transferred directly')
        if item['ownership']=='OWNED' and body.custody in ('JANGAD_IN','CLIENT_SAFE_CUSTODY'):
            raise HTTPException(409,'Owned stock cannot become incoming third-party Jangad')
        if item['ownership']=='THIRD_PARTY' and body.custody in ('OWN_STOCK','JANGAD_OUT'):
            raise HTTPException(409,'Third-party stock cannot become owned or be re-issued')
        if body.custody in ('JANGAD_OUT','JANGAD_IN','CLIENT_SAFE_CUSTODY') and not body.party_id:
            raise HTTPException(422,'Custody transfer requires a party')
        if body.custody=='OWN_STOCK' and item['ownership']=='OWNED':
            holder=None
        else:
            holder=body.party_id or item['custodian_party_id']
        if (item['custody'],item['location_id'],item['custodian_party_id'])==(body.custody,body.location_id,holder):
            raise HTTPException(409,'No change to stock custody or location')
        db.execute('''UPDATE items SET custody=?,location_id=?,custodian_party_id=?,updated_at=? WHERE id=?''',
                   (body.custody,body.location_id,holder,now(),item_id))
        after=require_row(db,'items',item_id)
        record(db,user,item_id,'TRANSFER',body.voucher_no,item,after,body.note)
    return {'ok':True,'custody':body.custody}


@app.post('/api/items/{item_id}/split',status_code=201)
def split_item(item_id:str,body:Split,user=Depends(require_user)):
    try:
        with transaction() as db:
            item=require_row(db,'items',item_id)
            ensure_not_reserved(db,item_id)
            if item['kind'] not in ('BULLION','LOOSE_METAL') or item['custody']!='OWN_STOCK' or item['ownership']!='OWNED':
                raise HTTPException(409,'Only own bullion/loose metal in stock can be split')
            if db.execute('SELECT 1 FROM components WHERE item_id=?',(item_id,)).fetchone():
                raise HTTPException(409,'Component-bearing items cannot be split with this operation')
            size=decimal(body.child_gross_g,allow_zero=False)
            original=decimal(item['gross_g'])
            if size>=original:
                raise HTTPException(422,'Split amount must be less than available gross weight')
            if body.child_tag.upper()==item['tag']:
                raise HTTPException(409,'Child tag must differ from parent')
            child_fine=Decimal(fine(size,item['purity']))
            if child_fine > decimal(item['fine_g']):
                raise HTTPException(422,'Not enough fine metal')
            remaining_g=original-size
            remaining_f=decimal(item['fine_g'])-child_fine
            db.execute('''UPDATE items SET gross_g=?,fine_g=?,updated_at=? WHERE id=?''',
                       (weight(remaining_g),weight(remaining_f),now(),item_id))
            child_id=uid(); stamp=now()
            db.execute('''INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
             (child_id,body.child_tag.upper(),item['sku'],item['description']+' (split)',item['kind'],
              item['metal'],item['purity'],1,weight(size),weight(child_fine),weight(0),
              item['location_id'],item['custody'],item['ownership'],None,stamp,stamp))
            parent_after=require_row(db,'items',item_id)
            child_after=require_row(db,'items',child_id)
            record(db,user,item_id,'SPLIT_OUT',body.voucher_no,item,parent_after,body.note)
            record(db,user,child_id,'SPLIT_IN',body.voucher_no,None,child_after,f'Split from {item["tag"]}. {body.note}')
        return {'parent_id':item_id,'child_id':child_id,'remaining_g':weight(remaining_g)}
    except sqlite3.IntegrityError as e:
        response_error(e)


@app.get('/api/job-bags')
def job_bags(user=Depends(require_user)):
    with connect() as db:
        return [dict(x) for x in db.execute('''SELECT j.*, i.tag AS item_tag,p.name AS karigar
            FROM job_bags j JOIN items i ON j.item_id=i.id JOIN parties p ON j.party_id=p.id
            ORDER BY j.created_at DESC LIMIT 500''')]


@app.post('/api/job-bags',status_code=201)
def issue_job(body:JobIssue,user=Depends(require_user)):
    try:
        with transaction() as db:
            item=require_row(db,'items',body.item_id)
            ensure_not_reserved(db,body.item_id)
            party=require_row(db,'parties',body.party_id)
            if party['kind']!='KARIGAR':
                raise HTTPException(422,'Manufacturing job must be issued to a KARIGAR')
            if item['custody']!='OWN_STOCK' or item['ownership']!='OWNED':
                raise HTTPException(409,'Item must be company-owned and in own stock')
            jid=uid()
            db.execute('''INSERT INTO job_bags VALUES(?,?,?,?,?,?,?,?,?,?)''',
                       (jid,body.bag_no.upper(),item['id'],party['id'],body.process,'ISSUED',body.note,now(),None,item['location_id']))
            db.execute('''UPDATE items SET custody=?,custodian_party_id=?,location_id=?,updated_at=? WHERE id=?''',
                       ('AT_KARIGAR',body.party_id,'karigar-external',now(),item['id']))
            after=require_row(db,'items',item['id'])
            record(db,user,item['id'],'JOB_ISSUE',body.bag_no,item,after,body.process+'; '+body.note)
        return {'id':jid,'status':'ISSUED'}
    except sqlite3.IntegrityError as e:
        response_error(e)


@app.post('/api/job-bags/{job_id}/receive')
def receive_job(job_id:str,body:JobReceive,user=Depends(require_user)):
    with transaction() as db:
        job=require_row(db,'job_bags',job_id)
        if job['status']!='ISSUED':
            raise HTTPException(409,'Job bag is not issued')
        item=require_row(db,'items',job['item_id'])
        if item['custody']!='AT_KARIGAR' or item['custodian_party_id']!=job['party_id']:
            raise HTTPException(409,'Inventory/job bag custody mismatch')
        db.execute('UPDATE job_bags SET status=?,closed_at=? WHERE id=?',('RECEIVED',now(),job_id))
        db.execute('UPDATE items SET custody=?,custodian_party_id=?,location_id=?,updated_at=? WHERE id=?',
                   ('OWN_STOCK',None,job['origin_location_id'],now(),item['id']))
        after=require_row(db,'items',item['id'])
        record(db,user,item['id'],'JOB_RECEIVE',job['bag_no'],item,after,body.note)
    return {'ok':True,'status':'RECEIVED'}


@app.get('/api/movements')
def movements(user=Depends(require_user)):
    with connect() as db:
        return [dict(x) for x in db.execute('''SELECT m.id,m.action,m.voucher_no,m.note,m.created_at,i.tag,
         u.username AS actor FROM movements m JOIN items i ON i.id=m.item_id
         JOIN users u ON u.id=m.actor_id ORDER BY m.created_at DESC,m.id DESC LIMIT 250''')]


@app.get('/api/dashboard')
def dashboard(user=Depends(require_user)):
    with connect() as db:
        rows=[dict(r) for r in db.execute('SELECT * FROM items')]
        bags=db.execute("SELECT COUNT(*) AS n FROM job_bags WHERE status='ISSUED'").fetchone()['n']
        parties=db.execute('SELECT COUNT(*) AS n FROM parties').fetchone()['n']
        reserved=db.execute('SELECT COUNT(*) AS n FROM item_reservations').fetchone()['n']
        recent=[dict(r) for r in db.execute('''SELECT m.action,m.voucher_no,m.created_at,i.tag FROM movements m
        JOIN items i ON i.id=m.item_id ORDER BY m.created_at DESC,m.id DESC LIMIT 8''')]
    totals = {'GOLD':Decimal(0),'SILVER':Decimal(0),'PLATINUM':Decimal(0)}
    stock_components={}
    with connect() as db:
        for c in db.execute("SELECT c.item_id,c.metal,c.fine_g FROM components c WHERE c.type='METAL'"):
            stock_components.setdefault(c['item_id'],[]).append(dict(c))
    for i in rows:
        if i['custody']=='SOLD':
            continue
        parts=stock_components.get(i['id'])
        if parts:
            for part in parts:
                if part['metal'] in totals:
                    totals[part['metal']]+=Decimal(part['fine_g'])
        elif i['metal'] in totals:
            totals[i['metal']]+=Decimal(i['fine_g'])
    totals={metal:weight(v) for metal,v in totals.items()}
    return {'total_items':len(rows),'items_in_vault':sum(i['custody']=='OWN_STOCK' for i in rows),
            'jangad_out':sum(i['custody']=='JANGAD_OUT' for i in rows),'job_bags_open':bags,
            'parties':parties,'reserved_items':reserved,'fine_metal_g':totals,'diamond_ct':weight(sum((Decimal(i['diamond_ct']) for i in rows if i['custody']!='SOLD'),Decimal(0))),
            'recent':recent}


@app.post('/api/stock-counts',status_code=201)
def create_count(body:CountCreate,user=Depends(require_user)):
    with transaction() as db:
        require_row(db,'locations',body.location_id)
        other=db.execute('''SELECT 1 FROM stock_counts WHERE location_id=? AND status='OPEN' ''',(body.location_id,)).fetchone()
        if other:
            raise HTTPException(409,'Location already has an open stock count')
        ident=uid()
        db.execute('INSERT INTO stock_counts VALUES(?,?,?,?,?)',(ident,body.location_id,'OPEN',now(),None))
        # Freeze the book position at the opening of the count; later transfers cannot
        # rewrite what operators were supposed to see in this count.
        expected=db.execute("SELECT tag FROM items WHERE location_id=? AND custody IN ('OWN_STOCK','JANGAD_IN','CLIENT_SAFE_CUSTODY')",(body.location_id,)).fetchall()
        db.executemany('INSERT INTO stock_count_expected VALUES(?,?)',[(ident,r['tag']) for r in expected])
    return {'id':ident}


@app.post('/api/stock-counts/{count_id}/scan')
def scan_count(count_id:str,body:CountScan,user=Depends(require_user)):
    with transaction() as db:
        count=require_row(db,'stock_counts',count_id)
        if count['status']!='OPEN':
            raise HTTPException(409,'Stock count is closed')
        tag=body.tag.upper()
        db.execute('INSERT OR IGNORE INTO stock_scans VALUES(?,?,?)',(count_id,tag,now()))
    return {'ok':True,'tag':tag}


@app.get('/api/stock-counts/{count_id}/variance')
def count_variance(count_id:str,user=Depends(require_user)):
    with connect() as db:
        count=require_row(db,'stock_counts',count_id)
        expected={r['tag'] for r in db.execute('SELECT tag FROM stock_count_expected WHERE count_id=?',(count_id,))}
        scanned={r['tag'] for r in db.execute('SELECT tag FROM stock_scans WHERE count_id=?',(count_id,))}
    return {'status':count['status'], 'expected':len(expected), 'scanned':len(scanned),
            'missing':sorted(expected-scanned),'unexpected':sorted(scanned-expected)}


@app.post('/api/stock-counts/{count_id}/close')
def close_count(count_id:str,user=Depends(require_user)):
    with transaction() as db:
        count=require_row(db,'stock_counts',count_id)
        if count['status']!='OPEN':
            raise HTTPException(409,'Already closed')
        db.execute('UPDATE stock_counts SET status=?,completed_at=? WHERE id=?',('CLOSED',now(),count_id))
    return {'ok':True}


@app.get('/api/stock-counts')
def counts(user=Depends(require_user)):
    with connect() as db:
        return [dict(r) for r in db.execute('''SELECT c.*,l.name AS location_name FROM stock_counts c
        JOIN locations l ON c.location_id=l.id ORDER BY c.started_at DESC LIMIT 100''')]


@app.get('/api/reports/stock')
def stock_report(user=Depends(require_user)):
    with connect() as db:
        rows=[dict(r) for r in db.execute('''SELECT i.*,l.name AS location_name FROM items i
            JOIN locations l ON i.location_id=l.id ORDER BY l.name,i.kind,i.tag''')]
    groups={}
    for r in rows:
        k=(r['location_name'],r['kind'],r['metal'],r['custody'])
        g=groups.setdefault(k,{'location':k[0],'kind':k[1],'metal':k[2],'custody':k[3],
                              'pieces':0,'gross_g':Decimal(0),'fine_g':Decimal(0),'diamond_ct':Decimal(0)})
        g['pieces']+=r['pieces'];g['gross_g']+=Decimal(r['gross_g']);g['fine_g']+=Decimal(r['fine_g']);g['diamond_ct']+=Decimal(r['diamond_ct'])
    for g in groups.values():
        for k in ('gross_g','fine_g','diamond_ct'):
            g[k]=weight(g[k])
    return list(groups.values())


@app.get('/api/reports/stock-position')
def stock_position(user=Depends(require_user)):
    '''Separate legal ownership from physical custody, without valuing third-party goods as owned.

    The totals include SOLD only in its historical category; physical on-site
    counts are not inferred from the name of a location. No financial valuation
    is attempted: historical purchase cost and replacement value are different.
    '''
    with connect() as db:
        items=[dict(r) for r in db.execute('''SELECT i.*,l.kind AS location_kind,l.name AS location_name
            FROM items i JOIN locations l ON l.id=i.location_id''')]
        components=[dict(r) for r in db.execute(
            "SELECT item_id,metal,fine_g FROM components WHERE type='METAL'")]
        reserved={r['item_id'] for r in db.execute('SELECT item_id FROM item_reservations')}
    by_item={}
    for comp in components:
        by_item.setdefault(comp['item_id'],[]).append(comp)
    categories=('owned_on_site','owned_jangad_out','owned_with_artisan',
                'third_party_on_site','third_party_elsewhere','sold_dispatched')
    def blank():
        return {'tags':0,'pieces':0,'gross_g':Decimal(0),'diamond_ct':Decimal(0),
                'gold_fine_g':Decimal(0),'silver_fine_g':Decimal(0),
                'platinum_fine_g':Decimal(0),'reserved_tags':0}
    groups={key:blank() for key in categories}
    anomalies=[]
    onsite={'VAULT','SHOWROOM','DEPARTMENT'}
    for item in items:
        sold=item['custody']=='SOLD'
        on_site=item['location_kind'] in onsite
        own=item['ownership']=='OWNED'
        if sold:
            category='sold_dispatched'
        elif not own:
            category='third_party_on_site' if on_site else 'third_party_elsewhere'
        elif item['custody']=='AT_KARIGAR':
            category='owned_with_artisan'
        elif item['custody']=='JANGAD_OUT':
            category='owned_jangad_out'
        elif on_site:
            category='owned_on_site'
        else:
            anomalies.append({'tag':item['tag'],'problem':'Owned unsold stock recorded outside an internal location without Jangad or job bag'})
            category='owned_jangad_out'  # preserve ownership totals while flagging invalid custody
        if sold and on_site:
            anomalies.append({'tag':item['tag'],'problem':'Sold item still assigned to an internal physical location'})
        if (item['custody'] in ('JANGAD_OUT','AT_KARIGAR')) and on_site:
            anomalies.append({'tag':item['tag'],'problem':'External custody recorded at an internal location'})
        summary=groups[category]
        summary['tags']+=1
        summary['pieces']+=int(item['pieces'])
        summary['gross_g']+=Decimal(item['gross_g'])
        summary['diamond_ct']+=Decimal(item['diamond_ct'])
        if item['id'] in reserved:
            summary['reserved_tags']+=1
        parts=by_item.get(item['id'])
        if parts:
            for part in parts:
                k={'GOLD':'gold_fine_g','SILVER':'silver_fine_g',
                   'PLATINUM':'platinum_fine_g'}.get(part['metal'])
                if k:
                    summary[k]+=Decimal(part['fine_g'])
        else:
            k={'GOLD':'gold_fine_g','SILVER':'silver_fine_g',
               'PLATINUM':'platinum_fine_g'}.get(item['metal'])
            if k:
                summary[k]+=Decimal(item['fine_g'])
    def output(summary):
        return {k:(weight(v) if isinstance(v,Decimal) else v) for k,v in summary.items()}
    visible={k:output(v) for k,v in groups.items()}
    # The composite totals deliberately do not include the sold historical bucket.
    def combine(keys):
        total=blank()
        for key in keys:
            for field,value in groups[key].items():
                total[field]+=value
        return output(total)
    return {'positions':visible,
            'owned_total':combine(('owned_on_site','owned_jangad_out','owned_with_artisan')),
            'physically_on_site':combine(('owned_on_site','third_party_on_site')),
            'third_party_total':combine(('third_party_on_site','third_party_elsewhere')),
            'anomalies':anomalies}

# --- v0.2: original SJE-style functional equivalents (no vendor code) ---
from models import (DiamondProfile, OrderCreate, AccountCreate, VoucherCreate)
from decimal import ROUND_HALF_UP


def require_owner(user):
    if user['role'] != 'OWNER':
        raise HTTPException(403, 'Owner authorization is required for this operation')


def ensure_not_reserved(db, item_id):
    if db.execute('SELECT 1 FROM item_reservations WHERE item_id=?',(item_id,)).fetchone():
        raise HTTPException(409,'Item is reserved for a confirmed customer order; cancel its order first')


def unit_amount(v, unit, *, allow_zero=False):
    # INR and weights have different decimal precision contracts.
    scale = Decimal('0.01') if unit == 'INR' else Decimal('0.0001')
    return decimal(v, allow_zero=allow_zero, scale=scale)


def append_business_audit(db, user, event_type, entity_id, details):
    db.execute('INSERT INTO audit_events(id,actor_id,event_type,entity_id,detail_json,created_at) VALUES(?,?,?,?,?,?)',
               (uid(),user['user_id'],event_type,entity_id,js(details),now()))


@app.put('/api/items/{item_id}/diamond-profile')
def save_diamond_profile(item_id:str, body:DiamondProfile, user=Depends(require_user)):
    # Certificate IDs are recorded, *not* externally authenticated by this module.
    if bool(body.lab.strip()) != bool(body.certificate_no.strip()):
        raise HTTPException(422, 'Certificate lab and number must both be supplied, or both blank')
    try:
        with transaction() as db:
            item=require_row(db,'items',item_id)
            if item['kind']!='DIAMOND':
                raise HTTPException(422,'Grading profile is for loose diamond stock units only')
            before=db.execute('SELECT * FROM diamond_profiles WHERE item_id=?',(item_id,)).fetchone()
            before=dict(before) if before else None
            fields=(body.shape.strip().upper(),body.color.strip().upper(),body.clarity.strip().upper(),
                    body.cut_grade.strip().upper(),body.lab.strip().upper(),body.certificate_no.strip().upper(),
                    body.fluorescence.strip(),body.treatment.strip(),body.provenance.strip(),now())
            db.execute('''INSERT INTO diamond_profiles
              (item_id,shape,color,clarity,cut_grade,lab,certificate_no,fluorescence,treatment,provenance,recorded_at)
              VALUES(?,?,?,?,?,?,?,?,?,?,?)
              ON CONFLICT(item_id) DO UPDATE SET
              shape=excluded.shape,color=excluded.color,clarity=excluded.clarity,
              cut_grade=excluded.cut_grade,lab=excluded.lab,certificate_no=excluded.certificate_no,
              fluorescence=excluded.fluorescence,treatment=excluded.treatment,
              provenance=excluded.provenance,recorded_at=excluded.recorded_at''',(item_id,*fields))
            after=dict(db.execute('SELECT * FROM diamond_profiles WHERE item_id=?',(item_id,)).fetchone())
            append_business_audit(db,user,'DIAMOND_PROFILE_RECORDED',item_id,{'before':before,'after':after,'certificate_verified':False})
        return {'ok':True,'certificate_verified':False}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Certificate lab/number is already linked to another loose stone') from e


@app.get('/api/diamonds')
def diamond_catalog(user=Depends(require_user)):
    with connect() as db:
        return [dict(r) for r in db.execute('''SELECT i.id,i.tag,i.description,i.diamond_ct,i.custody,
        d.shape,d.color,d.clarity,d.cut_grade,d.lab,d.certificate_no,d.fluorescence,
        r.order_id AS reserved_order_id
        FROM items i LEFT JOIN diamond_profiles d ON d.item_id=i.id
        LEFT JOIN item_reservations r ON r.item_id=i.id
        WHERE i.kind='DIAMOND' ORDER BY i.created_at DESC LIMIT 500''')]


@app.get('/api/orders')
def orders(user=Depends(require_user)):
    with connect() as db:
        result=[]
        for r in db.execute('''SELECT o.*,p.name AS customer_name FROM sales_orders o
                             JOIN parties p ON p.id=o.customer_id ORDER BY o.created_at DESC LIMIT 500'''):
            order=dict(r)
            lines=[dict(l) for l in db.execute('''SELECT ol.id,ol.item_id,ol.quoted_inr,i.tag,i.description,
                       r.order_id AS active_reservation_order FROM sales_order_lines ol
                       JOIN items i ON i.id=ol.item_id
                       LEFT JOIN item_reservations r ON r.item_id=i.id
                       WHERE ol.order_id=? ORDER BY i.tag''',(order['id'],))]
            invoice=db.execute('SELECT invoice_no,id FROM sales_invoices WHERE order_id=?',(order['id'],)).fetchone()
            order['invoice_no']=invoice['invoice_no'] if invoice else None
            order['fulfillment_status']='DISPATCHED' if invoice else order['status']
            order['lines']=lines
            order['total_quoted_inr']=format(sum((Decimal(l['quoted_inr']) for l in lines),Decimal('0')),'.2f')
            result.append(order)
        return result


@app.post('/api/orders',status_code=201)
def create_order(body:OrderCreate,user=Depends(require_user)):
    ids=[l.item_id for l in body.lines]
    if len(set(ids)) != len(ids):
        raise HTTPException(422,'An item may only appear once per order')
    try:
        with transaction() as db:
            party=require_row(db,'parties',body.customer_id)
            if party['kind']!='CUSTOMER':
                raise HTTPException(422,'Customer orders require a CUSTOMER party')
            oid=uid()
            db.execute('INSERT INTO sales_orders VALUES(?,?,?,?,?,?,?,?,?)',
                       (oid,body.order_no.strip().upper(),body.customer_id,'DRAFT',body.note.strip(),now(),user['user_id'],None,None))
            for l in body.lines:
                require_row(db,'items',l.item_id)
                price=unit_amount(l.quoted_inr,'INR',allow_zero=True)
                db.execute('INSERT INTO sales_order_lines VALUES(?,?,?,?)',(uid(),oid,l.item_id,format(price,'.2f')))
            append_business_audit(db,user,'ORDER_CREATED',oid,{'order_no':body.order_no.upper(),'item_ids':ids})
        return {'id':oid,'status':'DRAFT'}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Order number already exists or invalid related record') from e


@app.post('/api/orders/{order_id}/confirm')
def confirm_order(order_id:str,user=Depends(require_user)):
    try:
        with transaction() as db:
            order=db.execute('SELECT * FROM sales_orders WHERE id=?',(order_id,)).fetchone()
            if not order:
                raise HTTPException(404,'Order not found')
            if order['status']!='DRAFT':
                raise HTTPException(409,'Only a draft order may be confirmed')
            lines=db.execute('SELECT item_id FROM sales_order_lines WHERE order_id=?',(order_id,)).fetchall()
            if not lines:
                raise HTTPException(422,'Order must contain items')
            for l in lines:
                i=require_row(db,'items',l['item_id'])
                if i['ownership']!='OWNED' or i['custody']!='OWN_STOCK':
                    raise HTTPException(409,f'Stock {i["tag"]} is not available for reservation')
                ensure_not_reserved(db,i['id'])
                db.execute('INSERT INTO item_reservations VALUES(?,?,?)',(i['id'],order_id,now()))
            db.execute("UPDATE sales_orders SET status='CONFIRMED',confirmed_at=? WHERE id=?",(now(),order_id))
            append_business_audit(db,user,'ORDER_CONFIRMED',order_id,{'reserved_item_ids':[l['item_id'] for l in lines]})
        return {'ok':True,'status':'CONFIRMED','reserved_tags':len(lines)}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Stock reservation conflict') from e


@app.post('/api/orders/{order_id}/cancel')
def cancel_order(order_id:str,user=Depends(require_user)):
    with transaction() as db:
        order=db.execute('SELECT * FROM sales_orders WHERE id=?',(order_id,)).fetchone()
        if not order:
            raise HTTPException(404,'Order not found')
        if order['status']=='CANCELLED':
            raise HTTPException(409,'Order is already cancelled')
        if db.execute('SELECT 1 FROM sales_invoices WHERE order_id=?',(order_id,)).fetchone():
            raise HTTPException(409,'Dispatched order cannot be cancelled; use a recorded return/credit note workflow')
        released=db.execute('DELETE FROM item_reservations WHERE order_id=?',(order_id,)).rowcount
        db.execute("UPDATE sales_orders SET status='CANCELLED',cancelled_at=? WHERE id=?",(now(),order_id))
        append_business_audit(db,user,'ORDER_CANCELLED',order_id,{'previous_status':order['status'],'released_tags':released})
    return {'ok':True,'released_tags':released}


@app.get('/api/ledger/accounts')
def list_accounts(user=Depends(require_user)):
    with connect() as db:
        accounts=[dict(x) for x in db.execute('SELECT * FROM ledger_accounts ORDER BY code')]
        sums={}
        for line in db.execute('SELECT account_id,side,unit,amount FROM ledger_lines'):
            sums[line['account_id']]=sums.get(line['account_id'],Decimal('0')) + (Decimal(line['amount']) if line['side']=='DR' else -Decimal(line['amount']))
        for a in accounts:
            a['net_debit_balance']=format(sums.get(a['id'],Decimal(0)),'.2f' if a['unit']=='INR' else '.4f')
        return accounts


@app.post('/api/ledger/accounts',status_code=201)
def create_account(body:AccountCreate,user=Depends(require_user)):
    require_owner(user)
    try:
        with transaction() as db:
            aid=uid()
            db.execute('INSERT INTO ledger_accounts VALUES(?,?,?,?,?,?)',(aid,body.code.upper(),body.name.strip(),body.type,body.unit,now()))
            append_business_audit(db,user,'ACCOUNT_CREATED',aid,{'code':body.code.upper(),'name':body.name,'unit':body.unit})
        return {'id':aid}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Account code already exists') from e


@app.get('/api/ledger/vouchers')
def list_vouchers(user=Depends(require_user)):
    with connect() as db:
        vouchers=[]
        for v in db.execute('SELECT * FROM ledger_vouchers ORDER BY posted_at DESC,id DESC LIMIT 300'):
            x=dict(v)
            x['lines']=[dict(l) for l in db.execute('''SELECT l.*,a.code,a.name FROM ledger_lines l
                         JOIN ledger_accounts a ON a.id=l.account_id WHERE l.voucher_id=?''',(x['id'],))]
            vouchers.append(x)
        return vouchers


@app.post('/api/ledger/vouchers',status_code=201)
def post_voucher(body:VoucherCreate,user=Depends(require_user)):
    require_owner(user)
    try:
        with transaction() as db:
            totals={}
            rows=[]
            for l in body.lines:
                account=db.execute('SELECT * FROM ledger_accounts WHERE id=?',(l.account_id,)).fetchone()
                if not account:
                    raise HTTPException(422,'Voucher refers to an unknown account')
                unit=account['unit']
                value=unit_amount(l.amount,unit)
                signed=value if l.side=='DR' else -value
                totals[unit]=totals.get(unit,Decimal('0'))+signed
                rows.append((l.account_id,l.side,unit,format(value,'.2f' if unit=='INR' else '.4f')))
            nonzero={u:str(v) for u,v in totals.items() if v!=0}
            if nonzero:
                raise HTTPException(422,f'Voucher must balance independently for each unit: {nonzero}')
            if not any(l.side=='DR' for l in body.lines) or not any(l.side=='CR' for l in body.lines):
                raise HTTPException(422,'Voucher requires debit and credit lines')
            vid=uid()
            db.execute('INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)',
                       (vid,body.voucher_no.strip().upper(),body.description.strip(),now(),user['user_id']))
            for acc,side,unit,amount in rows:
                db.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',(uid(),vid,acc,side,unit,amount))
            append_business_audit(db,user,'VOUCHER_POSTED',vid,{'voucher_no':body.voucher_no.upper(),'units':list(totals),'lines':len(rows)})
        return {'id':vid,'status':'POSTED','balanced_units':list(totals)}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Duplicate voucher number or invalid reference') from e

# --- v0.3: cross-module purchase -> stock -> orders -> dispatched sale. ---

def _account(db, ident, kind):
    row=db.execute('SELECT * FROM ledger_accounts WHERE id=?',(ident,)).fetchone()
    if not row or row['unit']!='INR' or row['type']!=kind:
        raise HTTPException(422,f'Account must be an INR {kind} account')
    return row


def _integrated_voucher(db,user,number,description,lines):
    """Post a single atomic, per-currency balanced source voucher."""
    total=Decimal('0.00')
    for account_id,side,amount in lines:
        if amount<=0:
            raise HTTPException(422,'Zero or negative ledger posting')
        total+=amount if side=='DR' else -amount
    if total:
        raise HTTPException(422,'Source document does not balance in INR')
    vid=uid()
    db.execute('INSERT INTO ledger_vouchers VALUES(?,?,?,?,?)',
               (vid,number,description,now(),user['user_id']))
    for account_id,side,amount in lines:
        db.execute('INSERT INTO ledger_lines VALUES(?,?,?,?,?,?)',
                   (uid(),vid,account_id,side,'INR',format(amount,'.2f')))
    return vid


def _register_purchase_stock(db,user,body,receipt_no):
    """New stock is created inside the same transaction as purchasing and AP posting."""
    computed_fine=calc_item(body)
    if body.custody!='OWN_STOCK' or body.ownership!='OWNED' or body.custodian_party_id:
        raise HTTPException(422,'Supplier purchases must receive new owned stock at an internal location')
    loc=require_row(db,'locations',body.location_id)
    if loc['kind']=='EXTERNAL':
        raise HTTPException(422,'Purchased stock requires a physical internal receiving location')
    ident=uid(); stamp=now()
    db.execute('''INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
             (ident,body.tag.upper(),body.sku.upper(),body.description,body.kind,body.metal,
              weight(body.purity),body.pieces,weight(body.gross_g),computed_fine,weight(body.diamond_ct),
              body.location_id,'OWN_STOCK','OWNED',None,stamp,stamp))
    for c in body.components:
        db.execute('''INSERT INTO components VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
                   (uid(),ident,c.type,c.description,c.metal,weight(c.purity),weight(c.gross_g),
                    fine(c.gross_g,c.purity) if c.type=='METAL' else weight(0),
                    weight(c.carats),c.pieces,c.shape,c.color,c.clarity,c.certificate_no))
    item=require_row(db,'items',ident)
    record(db,user,ident,'PURCHASE_IN',receipt_no,None,item,'Received from supplier with source voucher')
    return ident


@app.get('/api/purchases')
def purchases(user=Depends(require_user)):
    with connect() as db:
        return [dict(row) for row in db.execute('''SELECT p.*,s.name AS supplier_name,i.tag,i.description,i.kind
           FROM purchase_receipts p JOIN parties s ON p.supplier_id=s.id
           JOIN items i ON i.id=p.item_id ORDER BY p.received_at DESC LIMIT 300''')]


@app.post('/api/purchases',status_code=201)
def receive_purchase(body:PurchaseReceive,user=Depends(require_user)):
    require_owner(user)
    net=unit_amount(body.net_cost_inr,'INR')
    tax=unit_amount(body.input_tax_inr,'INR',allow_zero=True)
    if tax and not body.input_tax_account_id:
        raise HTTPException(422,'Input tax account required for a nonzero manually supplied tax amount')
    try:
        with transaction() as db:
            supplier=require_row(db,'parties',body.supplier_id)
            if supplier['kind']!='SUPPLIER':
                raise HTTPException(422,'Purchase receipt requires a supplier party')
            _account(db,body.inventory_account_id,'ASSET')
            _account(db,body.payable_account_id,'LIABILITY')
            if tax:
                _account(db,body.input_tax_account_id,'ASSET')
            item_id=_register_purchase_stock(db,user,body.item,body.receipt_no.upper())
            lines=[(body.inventory_account_id,'DR',net)]
            if tax:
                lines.append((body.input_tax_account_id,'DR',tax))
            lines.append((body.payable_account_id,'CR',net+tax))
            voucher=_integrated_voucher(db,user,'PUR-'+body.receipt_no.upper(),
                      'Supplier purchase '+body.receipt_no.upper(),lines)
            ident=uid()
            db.execute('''INSERT INTO purchase_receipts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)''',
               (ident,body.receipt_no.strip().upper(),body.supplier_id,body.supplier_invoice_no.strip(),
                item_id,format(net,'.2f'),format(tax,'.2f'),body.inventory_account_id,
                body.payable_account_id,voucher,now(),user['user_id']))
            append_business_audit(db,user,'PURCHASE_RECEIVED',ident,
                {'receipt_no':body.receipt_no.upper(),'item_id':item_id,'voucher_id':voucher})
        return {'id':ident,'item_id':item_id,'voucher_id':voucher,'status':'POSTED'}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Duplicate receipt, stock tag, voucher or invalid relation') from e


@app.get('/api/sales-invoices')
def sales_invoices(user=Depends(require_user)):
    with connect() as db:
        result=[]
        for r in db.execute('''SELECT inv.*,p.name AS customer_name,o.order_no
                  FROM sales_invoices inv JOIN parties p ON inv.customer_id=p.id
                  JOIN sales_orders o ON inv.order_id=o.id
                  ORDER BY inv.dispatched_at DESC LIMIT 300'''):
            invoice=dict(r)
            invoice['lines']=[dict(x) for x in db.execute('''SELECT sil.*,i.tag,i.description
                 FROM sales_invoice_items sil JOIN items i ON i.id=sil.item_id
                 WHERE sil.invoice_id=? ORDER BY i.tag''',(invoice['id'],))]
            result.append(invoice)
        return result


@app.post('/api/orders/{order_id}/dispatch',status_code=201)
def dispatch_order(order_id:str,body:SalesDispatch,user=Depends(require_user)):
    require_owner(user)
    tax=unit_amount(body.output_tax_inr,'INR',allow_zero=True)
    if tax and not body.output_tax_account_id:
        raise HTTPException(422,'Output tax account is required for a nonzero manually supplied tax amount')
    try:
        with transaction() as db:
            order=db.execute('SELECT * FROM sales_orders WHERE id=?',(order_id,)).fetchone()
            if not order:
                raise HTTPException(404,'Order not found')
            if order['status']!='CONFIRMED' or db.execute(
                  'SELECT 1 FROM sales_invoices WHERE order_id=?',(order_id,)).fetchone():
                raise HTTPException(409,'Only a confirmed, undelivered order can be dispatched')
            _account(db,body.receivable_account_id,'ASSET')
            _account(db,body.sales_account_id,'REVENUE')
            _account(db,body.cogs_account_id,'EXPENSE')
            if tax:
                _account(db,body.output_tax_account_id,'LIABILITY')
            raw=db.execute('''SELECT ol.item_id,ol.quoted_inr,i.tag,i.location_id,
                       i.custody,i.ownership,r.order_id AS reserved_order_id,
                       p.net_cost_inr,p.inventory_account_id
                       FROM sales_order_lines ol
                       JOIN items i ON ol.item_id=i.id
                       LEFT JOIN item_reservations r ON r.item_id=i.id
                       LEFT JOIN purchase_receipts p ON p.item_id=i.id
                       WHERE ol.order_id=?''',(order_id,)).fetchall()
            if not raw:
                raise HTTPException(409,'Order has no stock lines')
            subt=Decimal('0.00');cost=Decimal('0.00');cost_by_account={}
            for line in raw:
                if line['custody']!='OWN_STOCK' or line['ownership']!='OWNED' or line['reserved_order_id']!=order_id:
                    raise HTTPException(409,f'Stock tag {line["tag"]} has no valid reservation')
                if line['net_cost_inr'] is None:
                    raise HTTPException(409,f'{line["tag"]}: purchase cost not recorded; cannot post safe COGS')
                q=unit_amount(line['quoted_inr'],'INR')
                c=unit_amount(line['net_cost_inr'],'INR')
                subt+=q;cost+=c
                cost_by_account[line['inventory_account_id']]=cost_by_account.get(line['inventory_account_id'],Decimal(0))+c
            postings=[(body.receivable_account_id,'DR',subt+tax),(body.sales_account_id,'CR',subt),
                      (body.cogs_account_id,'DR',cost)]
            if tax:
                postings.append((body.output_tax_account_id,'CR',tax))
            postings.extend((a,'CR',c) for a,c in cost_by_account.items())
            voucher=_integrated_voucher(db,user,'SALE-'+body.invoice_no.strip().upper(),
                                         'Customer invoice '+body.invoice_no.strip().upper(),postings)
            invoice_id=uid()
            db.execute('''INSERT INTO sales_invoices VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
                  (invoice_id,body.invoice_no.strip().upper(),order_id,order['customer_id'],
                   format(subt,'.2f'),format(tax,'.2f'),format(cost,'.2f'),
                   voucher,now(),user['user_id'],body.note.strip()))
            for line in raw:
                item_id=line['item_id']
                old=require_row(db,'items',item_id)
                db.execute('''UPDATE items SET custody='SOLD',ownership='THIRD_PARTY',
                            location_id='dispatch-external',custodian_party_id=?,updated_at=? WHERE id=?''',
                           (order['customer_id'],now(),item_id))
                new=require_row(db,'items',item_id)
                record(db,user,item_id,'SALE_DISPATCH',body.invoice_no.strip().upper(),old,new,body.note)
                db.execute('INSERT INTO sales_invoice_items VALUES(?,?,?,?)',
                           (invoice_id,item_id,line['quoted_inr'],line['net_cost_inr']))
                db.execute('DELETE FROM item_reservations WHERE item_id=? AND order_id=?',(item_id,order_id))
            append_business_audit(db,user,'SALE_INVOICED',invoice_id,
               {'invoice_no':body.invoice_no.upper(),'order_id':order_id,'voucher_id':voucher,
                'tags':len(raw),'subtotal_inr':format(subt,'.2f'),'input_tax_source':'manual'})
        return {'id':invoice_id,'status':'DISPATCHED','voucher_id':voucher,
                'subtotal_inr':format(subt,'.2f'),'tax_inr':format(tax,'.2f'),
                'total_inr':format(subt+tax,'.2f'),'cost_inr':format(cost,'.2f')}
    except sqlite3.IntegrityError as e:
        raise HTTPException(409,'Invoice number or stock tag already dispatched') from e

# ---------------- Individual pieces, private photos & searchable catalogue (v0.5) ----------------
DETAIL_FIELDS = ('jewellery_type','design_code','collection_name','size_label','size_system',
                 'hallmark_huid','finish','refinery_brand','refinery_serial','making_charge_inr','remarks')

def normalized_details(body: ItemDetails):
    values=body.model_dump()
    amount=decimal(values['making_charge_inr'])
    if amount != amount.quantize(Decimal('0.01')):
        raise HTTPException(422,'Making charge must have at most two decimal places')
    values['making_charge_inr']=format(amount,'.2f')
    return {k:(v.strip() if isinstance(v,str) else v) for k,v in values.items()}

def insert_details(db,item_id,body:ItemDetails):
    values=normalized_details(body)
    cols=('item_id',)+DETAIL_FIELDS+('updated_at',)
    params=(item_id,)+tuple(values[k] for k in DETAIL_FIELDS)+(now(),)
    db.execute('INSERT INTO item_details('+','.join(cols)+') VALUES('+','.join('?' for _ in cols)+')',params)

@app.put('/api/items/{item_id}/details')
def update_item_details(item_id:str, body:ItemDetails, user=Depends(require_user)):
    new=normalized_details(body)
    with transaction() as db:
        require_row(db,'items',item_id)
        previous=db.execute('SELECT * FROM item_details WHERE item_id=?',(item_id,)).fetchone()
        if previous:
            old={k:previous[k] for k in DETAIL_FIELDS}
            if new==old:
                return {'ok':True, 'unchanged':True}
            db.execute('UPDATE item_details SET '+','.join(k+'=?' for k in DETAIL_FIELDS)+',updated_at=? WHERE item_id=?',
                       tuple(new[k] for k in DETAIL_FIELDS)+(now(),item_id))
        else:
            old=None
            insert_details(db,item_id,body)
        db.execute('INSERT INTO audit_events VALUES(?,?,?,?,?,?)',
                   (uid(),user['user_id'],'ITEM_DETAILS_CHANGED',item_id,
                    js({'before':old,'after':new}),now()))
    return {'ok':True}

@app.post('/api/items/{item_id}/images',status_code=201)
async def upload_item_image(item_id:str, photo:UploadFile=File(...), user=Depends(require_user)):
    """Private authenticated photo upload, limited to 5 MB; server strips metadata."""
    import re
    # Do not trust browser-supplied MIME or file extension; the decoder checks bytes.
    raw=await photo.read(MAX_UPLOAD_BYTES+1)
    data=clean_image(raw)
    photo_id=uid()
    key=photo_id.replace('-','')+'.jpg'
    safe_name=(photo.filename or 'photo')[-150:]
    digest=hashlib.sha256(data).hexdigest()
    stored=False
    try:
        with transaction() as db:
            require_row(db,'items',item_id)
            count=db.execute('SELECT count(*) as n FROM item_images WHERE item_id=?',(item_id,)).fetchone()['n']
            if count>=MAX_IMAGES_PER_ITEM:
                raise HTTPException(409,'Maximum 8 photos per stock tag')
            store_photo(key,data)
            stored=True
            db.execute('''INSERT INTO item_images(id,item_id,storage_key,filename,mime,size_bytes,
                sha256,uploaded_by,uploaded_at) VALUES(?,?,?,?,?,?,?,?,?)''',
                (photo_id,item_id,key,safe_name,'image/jpeg',len(data),digest,user['user_id'],now()))
            db.execute('INSERT INTO audit_events VALUES(?,?,?,?,?,?)',
                (uid(),user['user_id'],'ITEM_PHOTO_ADDED',item_id,
                 js({'image_id':photo_id,'sha256':digest}),now()))
    except Exception:
        if stored:
            discard_photo(key)
        raise
    finally:
        await photo.close()
    return {'id':photo_id, 'item_id':item_id, 'mime':'image/jpeg'}

@app.get('/api/items/{item_id}/images/{image_id}')
def get_private_image(item_id:str,image_id:str,user=Depends(require_user)):
    import re
    with connect() as db:
        row=db.execute('SELECT storage_key FROM item_images WHERE id=? AND item_id=?',
                       (image_id,item_id)).fetchone()
    if not row or not re.fullmatch(r'[0-9a-f]{32}\.jpg',row['storage_key']):
        raise HTTPException(404,'Photo not found')
    data=read_photo(row['storage_key'])
    return Response(content=data,media_type='image/jpeg',headers={'Cache-Control':'private, no-store'})

INVENTORY_SORTS = {
    'tag':'i.tag','newest':'i.created_at','style':'i.sku',
    'type':'i.kind','jewellery_type':'d.jewellery_type',
    'gross_weight':'CAST(i.gross_g AS NUMERIC)',
    'fine_weight':'CAST(i.fine_g AS NUMERIC)',
    'diamond_carats':'CAST(i.diamond_ct AS NUMERIC)',
    'location':'l.code','custody':'i.custody'
}

@app.get('/api/inventory/search')
def search_inventory(
    q:str=Query('',max_length=120),kind:str='',metal:str='',custody:str='',
    location_id:str='',sort_by:str='newest',sort_dir:str='desc',
    limit:int=Query(50,ge=1,le=200),offset:int=Query(0,ge=0),
    user=Depends(require_user)):
    if sort_by not in INVENTORY_SORTS or sort_dir not in ('asc','desc'):
        raise HTTPException(422,'Invalid stock sort setting')
    for name,value,permitted in (
        ('kind',kind,{'','BULLION','LOOSE_METAL','JEWELLERY','DIAMOND','GEMSTONE','OTHER'}),
        ('metal',metal,{'','GOLD','SILVER','PLATINUM','NONE'}),
        ('custody',custody,{'','OWN_STOCK','JANGAD_OUT','JANGAD_IN','AT_KARIGAR','CLIENT_SAFE_CUSTODY','SOLD'})):
        if value not in permitted:
            raise HTTPException(422,f'Invalid {name} filter')
    where=[];params=[]
    if q.strip():
        where.append('''(LOWER(i.tag) LIKE LOWER(?) OR LOWER(i.sku) LIKE LOWER(?)
         OR LOWER(i.description) LIKE LOWER(?) OR LOWER(d.design_code) LIKE LOWER(?)
         OR LOWER(d.hallmark_huid) LIKE LOWER(?) OR LOWER(d.refinery_serial) LIKE LOWER(?))''')
        params += ['%'+q.strip()+'%']*6
    for col,val in [('i.kind',kind),('i.metal',metal),('i.custody',custody),('i.location_id',location_id)]:
        if val:
            where.append(col+'=?');params.append(val)
    joins='''FROM items i JOIN locations l ON l.id=i.location_id
    LEFT JOIN parties p ON p.id=i.custodian_party_id
    LEFT JOIN item_details d ON d.item_id=i.id
    LEFT JOIN item_reservations r ON r.item_id=i.id'''
    clause=' WHERE '+' AND '.join(where) if where else ''
    with connect() as db:
        total=db.execute('SELECT COUNT(*) AS n '+joins+clause,params).fetchone()['n']
        rows=db.execute('''SELECT i.*,l.code AS location_code,p.name AS custodian_name,
        d.jewellery_type,d.design_code,d.size_label,d.hallmark_huid,
        r.order_id AS reserved_order_id,
        (SELECT im.id FROM item_images im WHERE im.item_id=i.id
         ORDER BY im.uploaded_at,im.id LIMIT 1) AS cover_image_id '''+joins+clause+
        ' ORDER BY '+INVENTORY_SORTS[sort_by]+' '+sort_dir.upper()+',i.id ASC LIMIT ? OFFSET ?',
        params+[limit,offset])
        return {'total':total,'limit':limit,'offset':offset,'items':[dict(r) for r in rows]}
