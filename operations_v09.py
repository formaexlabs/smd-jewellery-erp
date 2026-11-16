"""v0.9 operational workflows mounted on the existing FastAPI API.

Do not treat stage weight observations as posted changes to inventory.
Manual discrepancy resolution likewise NEVER silently edits stock ownership or balances.
"""
from __future__ import annotations
from decimal import Decimal
import sqlite3
from fastapi import APIRouter, Depends, HTTPException, Query
from models import ProductionOpen, ProductionStageComplete, VarianceReview, PartyCashSettlement, BatchPurchase
from db import connect

router = APIRouter()

def mount(app, m):
    # Dependencies are obtained from the existing application (same session/CSRF policy).
    auth = m.require_user
    def get_work_order(db, order_id):
        record=db.execute('SELECT * FROM production_orders WHERE id=?',(order_id,)).fetchone()
        if record is None:raise HTTPException(404,'Production order not found')
        return dict(record)

    @router.post('/api/production',status_code=201)
    def production_open(body:ProductionOpen,user=Depends(auth)):
        names=[s.strip().upper() for s in body.stages]
        if any(not (2<=len(s)<=60) for s in names):
            raise HTTPException(422,'Each stage must be between 2 and 60 characters')
        if len(names)!=len(set(names)):
            raise HTTPException(422,'Stage names in one route must be unique')
        try:
            with m.transaction() as db:
                item=m.require_row(db,'items',body.item_id)
                if Decimal(item['gross_g'])<=0:
                    raise HTTPException(422,'Weight-based production requires positive booked gross grams')
                if item['ownership']!='OWNED' or item['custody']!='OWN_STOCK':
                    raise HTTPException(409,'Production requires company-owned stock inside the workshop')
                m.ensure_not_reserved(db,body.item_id)
                if db.execute("SELECT 1 FROM job_bags WHERE item_id=? AND status='ISSUED'",(body.item_id,)).fetchone():
                    raise HTTPException(409,'Item already issued to a Karigar')
                order_id=m.uid()
                db.execute('''INSERT INTO production_orders
                (id,order_no,item_id,status,planned_steps,created_by,created_at,completed_at,note)
                VALUES(?,?,?,?,?,?,?,?,?)''',
                (order_id,body.order_no.upper(),body.item_id,'OPEN',len(names),user['user_id'],m.now(),None,body.note))
                for index,name in enumerate(names):
                    db.execute('''INSERT INTO production_stages(id,production_order_id,step_number,stage_name,status)
                    VALUES(?,?,?,?,?)''',(m.uid(),order_id,index+1,name,'ACTIVE' if index==0 else 'PENDING'))
                m.append_business_audit(db,user,'PRODUCTION_OPENED',order_id,
                    {'tag':item['tag'],'stages':names,'book_gross_g':item['gross_g']})
            return {'id':order_id,'order_no':body.order_no.upper(),'status':'OPEN','stages':names}
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409,'Duplicate production number, active work order, or invalid item') from exc

    @router.get('/api/production')
    def production_list(user=Depends(auth)):
        with connect() as db:
            orders=[dict(r) for r in db.execute('''SELECT p.*,i.tag,i.gross_g,i.fine_g,i.diamond_ct
              FROM production_orders p JOIN items i ON i.id=p.item_id
              ORDER BY p.created_at DESC,p.id DESC LIMIT 400''')]
            for o in orders:
                o['stages']=[dict(s) for s in db.execute('''SELECT * FROM production_stages
                WHERE production_order_id=? ORDER BY step_number''',(o['id'],))]
            return orders

    @router.post('/api/production/{order_id}/complete-stage')
    def production_stage_complete(order_id:str,body:ProductionStageComplete,user=Depends(auth)):
        m.require_owner(user)
        output=m.decimal(body.output_g,allow_zero=True,scale=Decimal('0.0001'))
        recovered=m.decimal(body.recovered_g,allow_zero=True,scale=Decimal('0.0001'))
        loss=m.decimal(body.process_loss_g,allow_zero=True,scale=Decimal('0.0001'))
        labour=m.unit_amount(body.labour_inr,'INR',allow_zero=True)
        with m.transaction() as db:
            order=get_work_order(db,order_id)
            if order['status']!='OPEN':raise HTTPException(409,'Production order already finished')
            item=m.require_row(db,'items',order['item_id'])
            if item['custody']!='OWN_STOCK' or item['ownership']!='OWNED':
                raise HTTPException(409,'Production stock custody changed unexpectedly')
            stage=db.execute('''SELECT * FROM production_stages WHERE production_order_id=?
                      AND status='ACTIVE' ''',(order_id,)).fetchone()
            if not stage:raise HTTPException(409,'No active production stage')
            previous=db.execute('''SELECT * FROM production_stages WHERE production_order_id=?
                      AND step_number=?''',(order_id,stage['step_number']-1)).fetchone()
            input_g=Decimal(previous['output_g']) if previous else Decimal(item['gross_g'])
            if input_g != output+recovered+loss:
                raise HTTPException(422,'Mass balance failed: input must equal output + recovered + loss')
            if stage['step_number']==order['planned_steps'] and output!=Decimal(item['gross_g']):
                raise HTTPException(409,'Final physical weight differs from booked stock; hold for authorized stock reconciliation')
            db.execute('''UPDATE production_stages SET status='COMPLETED',input_g=?,output_g=?,
                      recovered_g=?,process_loss_g=?,labour_inr=?,operator_note=?,
                      completed_at=?,completed_by=? WHERE id=?''',
                     (f'{input_g:.4f}',f'{output:.4f}',f'{recovered:.4f}',f'{loss:.4f}',
                      f'{labour:.2f}',body.note,m.now(),user['user_id'],stage['id']))
            next_step=stage['step_number']+1
            if next_step>order['planned_steps']:
                db.execute("UPDATE production_orders SET status='COMPLETED',completed_at=? WHERE id=?",(m.now(),order_id))
            else:
                db.execute('''UPDATE production_stages SET status='ACTIVE' WHERE production_order_id=?
                         AND step_number=? AND status='PENDING' ''',(order_id,next_step))
            m.append_business_audit(db,user,'PRODUCTION_STAGE_COMPLETED',order_id,
              {'stage':stage['stage_name'],'step':stage['step_number'],'input_g':f'{input_g:.4f}',
               'output_g':f'{output:.4f}','recovered_g':f'{recovered:.4f}',
               'loss_g':f'{loss:.4f}','labour_inr':f'{labour:.2f}'})
        return {'status':'COMPLETED' if next_step>order['planned_steps'] else 'IN_PROGRESS',
                'completed_step':stage['step_number'],'stage':stage['stage_name']}

    @router.get('/api/reconciliation/cases')
    def reconciliation_cases(status:str=Query('',max_length=40), user=Depends(auth)):
        if status and status not in ('OPEN','INVESTIGATING','RESOLVED_NO_ADJUSTMENT','ESCALATED'):
            raise HTTPException(422,'Unknown status')
        with connect() as db:
            query='''SELECT s.*,c.location_id,l.name AS location_name
                     FROM stock_variance_cases s JOIN stock_counts c ON c.id=s.count_id
                     JOIN locations l ON l.id=c.location_id'''
            args=()
            if status:query+=' WHERE s.status=?';args=(status,)
            query+=' ORDER BY s.created_at DESC,s.tag LIMIT 500'
            return [dict(r) for r in db.execute(query,args)]

    @router.post('/api/reconciliation/cases/{case_id}/review')
    def reconciliation_review(case_id:str,body:VarianceReview,user=Depends(auth)):
        m.require_owner(user)
        with m.transaction() as db:
            case=db.execute('SELECT * FROM stock_variance_cases WHERE id=?',(case_id,)).fetchone()
            if not case:raise HTTPException(404,'Stock discrepancy not found')
            if case['status'] in ('RESOLVED_NO_ADJUSTMENT','ESCALATED'):
                raise HTTPException(409,'Case already has a final decision')
            if body.status==case['status']:raise HTTPException(409,'Case is already in that state')
            db.execute('''UPDATE stock_variance_cases SET status=?,resolution_note=?,reviewed_by=?,reviewed_at=?
                      WHERE id=?''',(body.status,body.note.strip(),user['user_id'],m.now(),case_id))
            db.execute('''INSERT INTO stock_variance_events VALUES(?,?,?,?,?,?)''',
                      (m.uid(),case_id,body.status,body.note.strip(),user['user_id'],m.now()))
            m.append_business_audit(db,user,'STOCK_VARIANCE_REVIEW',case_id,
                      {'decision':body.status,'tag':case['tag'],'kind':case['variance_kind']})
        return {'id':case_id,'status':body.status,'stock_adjusted':False}

    @router.get('/api/ledger/trial-balance')
    def trial_balance(user=Depends(auth)):
        with connect() as db:
            accounts=[dict(r) for r in db.execute('SELECT * FROM ledger_accounts ORDER BY unit,code')]
            totals={}
            for row in db.execute('SELECT account_id,side,unit,amount FROM ledger_lines'):
                sign=Decimal(1) if row['side']=='DR' else Decimal(-1)
                totals[row['account_id']]=totals.get(row['account_id'],Decimal(0)) + sign*Decimal(row['amount'])
        balances=[];sums={}
        for a in accounts:
            x=totals.get(a['id'],Decimal(0))
            sums[a['unit']]=sums.get(a['unit'],Decimal(0))+x
            fmt='.2f' if a['unit']=='INR' else '.4f'
            balances.append({'code':a['code'],'name':a['name'],'type':a['type'],'unit':a['unit'],
                             'debit':format(max(x,Decimal(0)),fmt),'credit':format(max(-x,Decimal(0)),fmt)})
        return {'accounts':balances,'balanced_by_unit':{u:v==0 for u,v in sums.items()},
                'unit_net':{u:str(v) for u,v in sums.items()}}

    @router.get('/api/ledger/party-settlements')
    def settlements(user=Depends(auth)):
        with connect() as db:
            return [dict(r) for r in db.execute('''SELECT s.*,p.name AS party_name
              FROM party_cash_settlements s JOIN parties p ON p.id=s.party_id
              ORDER BY s.entered_at DESC,s.id DESC LIMIT 300''')]

    @router.post('/api/ledger/party-settlements',status_code=201)
    def settle(body:PartyCashSettlement,user=Depends(auth)):
        m.require_owner(user)
        amount=m.unit_amount(body.amount_inr,'INR')
        try:
            with m.transaction() as db:
                party=m.require_row(db,'parties',body.party_id)
                if party['kind']=='CUSTOMER' and body.direction!='RECEIVED':
                    raise HTTPException(422,'Customer settlement must be money received')
                if party['kind']=='SUPPLIER' and body.direction!='PAID':
                    raise HTTPException(422,'Supplier settlement must be money paid')
                if party['kind'] not in ('CUSTOMER','SUPPLIER'):
                    raise HTTPException(422,'Settlement requires a customer or supplier')
                bank=m._account(db,body.bank_account_id,'ASSET')
                party_acc=m._account(db,body.party_account_id,'ASSET' if body.direction=='RECEIVED' else 'LIABILITY')
                if bank['unit']!='INR' or party_acc['unit']!='INR' or bank['id']==party_acc['id']:
                    raise HTTPException(422,'Both accounts must be distinct INR accounts')
                rows=[(bank['id'],'DR',amount),(party_acc['id'],'CR',amount)] if body.direction=='RECEIVED' else [
                    (party_acc['id'],'DR',amount),(bank['id'],'CR',amount)]
                voucher=m._integrated_voucher(db,user,'SET-'+body.reference_no.upper(),
                           'Party cash settlement '+party['name']+' '+body.direction,rows)
                ident=m.uid()
                db.execute('''INSERT INTO party_cash_settlements VALUES(?,?,?,?,?,?,?,?,?,?,?)''',
                    (ident,body.reference_no.upper(),party['id'],body.direction,f'{amount:.2f}',
                     bank['id'],party_acc['id'],voucher,body.note.strip(),user['user_id'],m.now()))
                m.append_business_audit(db,user,'PARTY_CASH_SETTLEMENT',ident,
                  {'party':party['name'],'direction':body.direction,'amount_inr':f'{amount:.2f}'})
            return {'id':ident,'status':'POSTED','voucher_id':voucher,'amount_inr':f'{amount:.2f}',
                    'allocation':'UNALLOCATED'}
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409,'Duplicate settlement reference or invalid related record') from exc




    @router.get('/api/purchases/batches')
    def purchase_batches(user=Depends(auth)):
        with connect() as db:
            return [dict(r) for r in db.execute('''SELECT h.*,p.name AS supplier_name
                FROM purchase_batch_headers h JOIN parties p ON p.id=h.supplier_id
                ORDER BY h.created_at DESC,h.id DESC LIMIT 200''')]

    @router.post('/api/purchases/batch',status_code=201)
    def batch_purchase(body:BatchPurchase,user=Depends(auth)):
        m.require_owner(user)
        normalized_tags=[l.item.tag.strip().upper() for l in body.lines]
        if len(set(normalized_tags))!=len(normalized_tags):
            raise HTTPException(422,'Every purchased piece must have its own unique tag')
        costs=[m.unit_amount(l.net_cost_inr,'INR') for l in body.lines]
        try:
            with m.transaction() as db:
                party=m.require_row(db,'parties',body.supplier_id)
                if party['kind']!='SUPPLIER':
                    raise HTTPException(422,'Bulk purchase requires a supplier')
                m._account(db,body.inventory_account_id,'ASSET')
                m._account(db,body.payable_account_id,'LIABILITY')
                ident=m.uid();stamp=m.now()
                db.execute('''INSERT INTO purchase_batch_headers VALUES(?,?,?,?,?,?,?,?)''',
                  (ident,body.batch_no.upper(),party['id'],body.supplier_invoice_no,
                   len(body.lines),f'{sum(costs,Decimal(0)):.2f}',user['user_id'],stamp))
                for index,(line,cost) in enumerate(zip(body.lines,costs),start=1):
                    # Existing single-item financial documents retain distinct voucher IDs.
                    receipt_no=f'{body.batch_no.upper()}-{index:03d}'
                    item_id=m._register_purchase_stock(db,user,line.item,receipt_no)
                    voucher=m._integrated_voucher(db,user,'PUR-'+receipt_no,
                       'Supplier batch '+body.batch_no.upper()+' / '+line.item.tag.upper(),
                       [(body.inventory_account_id,'DR',cost),(body.payable_account_id,'CR',cost)])
                    rid=m.uid()
                    db.execute('''INSERT INTO purchase_receipts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)''',
                      (rid,receipt_no,party['id'],body.supplier_invoice_no,
                       item_id,f'{cost:.2f}','0.00',body.inventory_account_id,
                       body.payable_account_id,voucher,stamp,user['user_id']))
                    db.execute('INSERT INTO purchase_batch_lines VALUES(?,?,?,?)',(ident,rid,item_id,index))
                m.append_business_audit(db,user,'BATCH_PURCHASE_RECEIVED',ident,
                 {'batch_no':body.batch_no.upper(),'items':len(body.lines),'total_inr':f'{sum(costs,Decimal(0)):.2f}'})
            return {'id':ident,'batch_no':body.batch_no.upper(),
                    'created_tags':len(body.lines),'total_cost_inr':f'{sum(costs,Decimal(0)):.2f}',
                    'posting':'ONE_ATOMIC_BATCH_WITH_PER_TAG_RECEIPTS'}
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409,'Purchase batch, receipt or physical stock tag already exists') from exc

    # Book-cost reporting is intentionally separate from inferred market prices. Opening
    # stock without an attached source purchase is explicitly marked UNVALUED.
    @router.get('/api/reports/stock-valuation')
    def stock_valuation_report(user=Depends(auth)):
        from db import connect
        with connect() as db:
            items=[dict(r) for r in db.execute('''SELECT i.id,i.tag,i.kind,i.metal,i.location_id,i.custody,i.ownership,
              i.gross_g,i.fine_g,i.diamond_ct,p.net_cost_inr,l.name AS location_name
              FROM items i LEFT JOIN purchase_receipts p ON p.item_id=i.id
              JOIN locations l ON l.id=i.location_id
              ORDER BY i.tag''')]
        out=[];valued=Decimal(0);unvalued=0
        for i in items:
            if i['ownership']!='OWNED' or i['custody']=='SOLD':continue
            if i['net_cost_inr'] is None:unvalued+=1
            else:valued+=Decimal(i['net_cost_inr'])
            out.append({'tag':i['tag'],'kind':i['kind'],'metal':i['metal'],
              'location':i['location_name'],'custody':i['custody'],
              'gross_g':i['gross_g'],'fine_g':i['fine_g'],'diamond_ct':i['diamond_ct'],
              'purchase_cost_inr':i['net_cost_inr'],'valuation_basis':'SOURCE_PURCHASE' if i['net_cost_inr'] is not None else 'UNVALUED'})
        return {'owned_tags':len(out),'valued_tags':len(out)-unvalued,
          'unvalued_tags':unvalued,'known_purchase_cost_inr':f'{valued:.2f}',
          'market_valuation_included':False,'items':out[:1000],
          'rows_capped':len(out)>1000}

    @router.get('/api/reports/trading-summary')
    def trading_summary_report(user=Depends(auth)):
        from db import connect
        with connect() as db:
            bills=[dict(r) for r in db.execute('SELECT net_cost_inr FROM purchase_receipts')]
            invoices=[dict(r) for r in db.execute('SELECT subtotal_inr,cost_inr FROM sales_invoices')]
            returns=[dict(r) for r in db.execute('SELECT subtotal_inr,cost_inr FROM sales_returns')]
        purchased=sum((Decimal(x['net_cost_inr']) for x in bills),Decimal(0))
        sales=sum((Decimal(x['subtotal_inr']) for x in invoices),Decimal(0))
        cogs=sum((Decimal(x['cost_inr']) for x in invoices),Decimal(0))
        returned_sales=sum((Decimal(x['subtotal_inr']) for x in returns),Decimal(0))
        returned_cost=sum((Decimal(x['cost_inr']) for x in returns),Decimal(0))
        return {'purchase_cost_inr':f'{purchased:.2f}','sales_subtotal_inr':f'{sales:.2f}',
                'posted_cogs_inr':f'{cogs:.2f}','gross_margin_inr':f'{sales-cogs:.2f}',
                'returns_subtotal_inr':f'{returned_sales:.2f}',
                'returns_cost_inr':f'{returned_cost:.2f}',
                'net_sales_inr':f'{sales-returned_sales:.2f}',
                'net_cogs_inr':f'{cogs-returned_cost:.2f}',
                'net_gross_margin_inr':f'{(sales-returned_sales)-(cogs-returned_cost):.2f}',
                'purchase_lines':len(bills),'sales_documents':len(invoices),'returns_documents':len(returns),
                'scope':'Recorded source amounts only; excludes overhead, unvalued inventory and adjustments'}
    app.include_router(router)
