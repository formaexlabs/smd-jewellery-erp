"""v1.0: evidence-linked stock lifecycle, controlled returns and exception checks.

A unique tag is the identity key across purchasing, manufacturing, physical counts,
Jangad custody, reservations, sales and returns. This code does not infer a stock
adjustment or rewrite any historical financial document.
"""
from __future__ import annotations
from decimal import Decimal
from collections import defaultdict
import sqlite3
from fastapi import APIRouter, Depends, HTTPException, Query
from db import connect
from models import SalesReturnCreate

router = APIRouter()


def unresolved_missing(db, item_id):
    """A reviewed but still outstanding physical absence cannot be silently shipped."""
    return db.execute('''SELECT v.id,v.tag,v.count_id,v.status FROM stock_variance_cases v
        JOIN items i ON i.tag=v.tag
        WHERE i.id=? AND v.variance_kind='MISSING'
        AND v.status IN ('OPEN','INVESTIGATING','ESCALATED')
        ORDER BY v.created_at DESC LIMIT 1''',(item_id,)).fetchone()


def check_dispatchable(db, item_id):
    row=unresolved_missing(db,item_id)
    if row:
        raise HTTPException(409,'The tag has an unresolved missing-stock discrepancy; reconcile it before moving or selling')


def mount(app, m):
    auth=m.require_user

    @router.get('/api/lifecycle/{tag:path}')
    def lifecycle(tag:str,user=Depends(auth)):
        if len(tag)>80:
            raise HTTPException(422,'Stock tag too long')
        with connect() as db:
            item=db.execute('''SELECT i.*,l.name AS location_name,p.name AS current_holder
                FROM items i JOIN locations l ON l.id=i.location_id
                LEFT JOIN parties p ON p.id=i.custodian_party_id
                WHERE i.tag=?''',(tag.strip().upper(),)).fetchone()
            if not item: raise HTTPException(404,'Stock tag not found')
            item=dict(item);ident=item['id']
            events=[]
            def event(when,kind,reference,details,source):
                events.append({'at':when,'kind':kind,'reference':reference,
                               'details':details,'source':source})
            for r in db.execute('SELECT action,voucher_no,note,created_at FROM movements WHERE item_id=?',(ident,)):
                event(r['created_at'],r['action'],r['voucher_no'],r['note'],'STOCK_MOVEMENT')
            receipts=[dict(r) for r in db.execute('''SELECT receipt_no,net_cost_inr,supplier_invoice_no,received_at
                 FROM purchase_receipts WHERE item_id=?''',(ident,))]
            for r in receipts:
                event(r['received_at'],'PURCHASE_RECEIPT',r['receipt_no'],
                      'Recorded purchase cost INR '+r['net_cost_inr'],'PURCHASE')
            for r in db.execute('''SELECT j.bag_no,j.process,j.status,j.created_at,j.closed_at,p.name AS party_name
                 FROM job_bags j JOIN parties p ON p.id=j.party_id WHERE j.item_id=?''',(ident,)):
                event(r['created_at'],'KARIGAR_ISSUE',r['bag_no'],r['party_name']+' · '+r['process'],'JOB_BAG')
                if r['closed_at']:
                    event(r['closed_at'],'KARIGAR_RECEIVED',r['bag_no'],r['status'],'JOB_BAG')
            production=[]
            for r in db.execute('''SELECT o.id,o.order_no,o.status,o.created_at,o.completed_at,s.step_number,
                s.stage_name,s.status AS stage_status,s.input_g,s.output_g,s.recovered_g,s.process_loss_g,
                s.labour_inr,s.completed_at AS stage_completed
                FROM production_orders o JOIN production_stages s ON s.production_order_id=o.id
                WHERE o.item_id=? ORDER BY o.created_at,s.step_number''',(ident,)):
                d=dict(r);production.append(d)
                if d['step_number']==1:
                    event(d['created_at'],'PRODUCTION_OPEN',d['order_no'],'Production route opened','MANUFACTURING')
                if d['stage_completed']:
                    event(d['stage_completed'],'PRODUCTION_STAGE',d['order_no'],
                          f"{d['stage_name']}: input {d['input_g']} g, output {d['output_g']} g, recovered {d['recovered_g']} g, loss {d['process_loss_g']} g",'MANUFACTURING')
            custody=[]
            for r in db.execute('''SELECT l.id,l.status,l.source_line_id,d.voucher_no,d.action,d.created_at,
                p.name AS recipient
                FROM party_custody_lines l JOIN party_custody_documents d ON d.id=l.document_id
                LEFT JOIN parties p ON p.id=d.to_party_id WHERE l.item_id=?''',(ident,)):
                d=dict(r);custody.append(d)
                event(d['created_at'],'CUSTODY_'+d['action'],d['voucher_no'],
                      (d['recipient'] or 'Returned to SMD')+' · '+d['status'],'JANGAD')
            # Return/transfer vouchers refer to the original issue line through custody
            # events, rather than creating a second physical issue line for a return.
            for r in db.execute('''SELECT e.action,e.created_at,d.voucher_no,d.action AS document_action
                FROM party_custody_events e
                JOIN party_custody_lines l ON l.id=e.line_id
                JOIN party_custody_documents d ON d.id=e.document_id
                WHERE l.item_id=? AND e.action='RETURNED' ''',(ident,)):
                event(r['created_at'],'CUSTODY_RETURN',r['voucher_no'],
                      'Physical piece received from the prior holder','JANGAD')
            counts=[]
            for r in db.execute('''SELECT c.id,c.status,c.started_at,c.completed_at,l.name AS location_name,
                CASE WHEN e.tag IS NOT NULL THEN 1 ELSE 0 END AS expected,
                CASE WHEN s.tag IS NOT NULL THEN 1 ELSE 0 END AS scanned
                FROM stock_counts c JOIN locations l ON l.id=c.location_id
                LEFT JOIN stock_count_expected e ON e.count_id=c.id AND e.tag=?
                LEFT JOIN stock_scans s ON s.count_id=c.id AND s.tag=?
                WHERE e.tag IS NOT NULL OR s.tag IS NOT NULL''',(item['tag'],item['tag'])):
                d=dict(r);counts.append(d)
                event(d['started_at'],'STOCK_COUNT',d['id'],
                      ('Expected' if d['expected'] else 'Not in count snapshot')+'; '+
                      ('scanned' if d['scanned'] else 'not scanned'),'PHYSICAL_COUNT')
            variances=[dict(r) for r in db.execute('''SELECT id,count_id,variance_kind,status,resolution_note,created_at,reviewed_at
                 FROM stock_variance_cases WHERE tag=?''',(item['tag'],))]
            for r in variances:
                event(r['created_at'],'STOCK_VARIANCE',r['count_id'],
                      r['variance_kind']+' · '+r['status'],'RECONCILIATION')
                if r['reviewed_at']:
                    event(r['reviewed_at'],'STOCK_REVIEW',r['count_id'],
                          r['status']+' · '+r['resolution_note'],'RECONCILIATION')
            orders=[dict(r) for r in db.execute('''SELECT o.id,o.order_no,o.status,o.created_at,o.confirmed_at,
                o.cancelled_at,ol.quoted_inr FROM sales_orders o
                JOIN sales_order_lines ol ON ol.order_id=o.id WHERE ol.item_id=?''',(ident,))]
            for o in orders:
                event(o['created_at'],'CUSTOMER_ORDER',o['order_no'],
                      'Quoted INR '+o['quoted_inr'],'ORDER')
                if o['confirmed_at']:event(o['confirmed_at'],'ORDER_RESERVED',o['order_no'],'Reserved stock tag','ORDER')
                if o['cancelled_at']:event(o['cancelled_at'],'ORDER_CANCELLED',o['order_no'],'Order cancelled','ORDER')
            invoices=[dict(r) for r in db.execute('''SELECT si.id,si.invoice_no,si.dispatched_at,sii.quoted_inr,sii.cost_inr
                FROM sales_invoices si JOIN sales_invoice_items sii ON sii.invoice_id=si.id
                WHERE sii.item_id=?''',(ident,))]
            for inv in invoices:
                event(inv['dispatched_at'],'SALE_POSTED',inv['invoice_no'],
                      'Sale INR '+inv['quoted_inr']+' · book cost INR '+inv['cost_inr'],'SALES')
            returns=[dict(r) for r in db.execute('''SELECT sr.return_no,sr.created_at,srl.quoted_inr,srl.cost_inr,
                sr.note FROM sales_return_lines srl JOIN sales_returns sr ON sr.id=srl.return_id
                WHERE srl.item_id=?''',(ident,))]
            for r in returns:
                event(r['created_at'],'SALE_RETURN',r['return_no'],
                      'Reinstated INR '+r['cost_inr']+' · '+r['note'],'RETURN')
            scales=[dict(r) for r in db.execute('''SELECT captured_at,measured_g,assessment,device_label
                FROM scale_weighings WHERE item_id=? ORDER BY captured_at DESC LIMIT 30''',(ident,))]
            for r in scales:
                event(r['captured_at'],'SCALE_EVIDENCE',r['device_label'],
                      r['measured_g']+' g · '+r['assessment'],'WEIGHING')
            reservation=db.execute('SELECT order_id FROM item_reservations WHERE item_id=?',(ident,)).fetchone()
            active_job=db.execute("SELECT bag_no FROM job_bags WHERE item_id=? AND status='ISSUED'",(ident,)).fetchone()
            active_prod=db.execute("SELECT order_no FROM production_orders WHERE item_id=? AND status='OPEN'",(ident,)).fetchone()
            active_custody=db.execute("SELECT id FROM party_custody_lines WHERE item_id=? AND status='OUTSTANDING'",(ident,)).fetchone()
            missing=unresolved_missing(db,ident)
            issues=[]
            def warn(code,message):issues.append({'code':code,'message':message})
            if missing:warn('UNRESOLVED_MISSING_COUNT','The piece is missing from an unresolved physical stock count')
            if active_job and item['custody']!='AT_KARIGAR':warn('JOB_CUSTODY_CONFLICT','Open job bag without artisan custody')
            if item['custody']=='AT_KARIGAR' and not active_job:warn('UNLINKED_KARIGAR_CUSTODY','Artisan custody without an open job bag')
            if active_custody and item['custody']!='JANGAD_OUT':warn('PARTY_CUSTODY_CONFLICT','Outstanding custody voucher without outgoing stock status')
            if item['custody']=='JANGAD_OUT' and not active_custody:warn('UNLINKED_JANGAD','Outgoing stock has no current multi-piece custody voucher; check historical manual transfers')
            if item['custody']=='OWN_STOCK' and item['custodian_party_id'] is not None:warn('STOCK_HOLDER_CONFLICT','Stock on premises has a third-party custodian')
            if item['custody']=='SOLD' and not invoices:warn('UNLINKED_SOLD_STATUS','Sold stock does not link to a posted sale invoice')
            if item['custody']=='SOLD' and item['ownership']!='THIRD_PARTY':warn('SOLD_OWNERSHIP','Sold tag is still marked company-owned')
            if reservation and item['custody']!='OWN_STOCK':warn('RESERVATION_CUSTODY_CONFLICT','Reserved stock is no longer on site')
            if reservation and (active_prod or active_job or active_custody):warn('DOUBLE_COMMITMENT','Stock reservation overlaps an active workflow')
            if active_prod and (active_job or active_custody or item['custody']!='OWN_STOCK'):warn('PRODUCTION_CONFLICT','Manufacturing route overlaps another stock movement')
            ready=(item['ownership']=='OWNED' and item['custody']=='OWN_STOCK' and
                   not reservation and not active_prod and not active_job and not active_custody and not missing)
        events.sort(key=lambda e:(e['at'],e['source'],e['kind'],e['reference']))
        return {'tag':item['tag'],'item_id':ident,'sku':item['sku'],'description':item['description'],
                'current':{'ownership':item['ownership'],'custody':item['custody'],
                           'holder':item['current_holder'],'location':item['location_name'],
                           'gross_g':item['gross_g'],'fine_g':item['fine_g'],'diamond_ct':item['diamond_ct']},
                'purchase_cost_inr':receipts[0]['net_cost_inr'] if receipts else None,
                'ready_for_new_commitment':ready and not issues,'issues':issues,
                'source_counts':{'movements':sum(e['source']=='STOCK_MOVEMENT' for e in events),
                                'custody_vouchers':len(custody),'production_stages':len(production),
                                'stock_counts':len(counts),'variance_cases':len(variances),
                                'orders':len(orders),'sale_invoices':len(invoices),'sale_returns':len(returns)},
                'timeline':events}

    @router.get('/api/reports/lifecycle-exceptions')
    def lifecycle_exceptions(limit:int=Query(200,ge=1,le=500),user=Depends(auth)):
        """Compact read-only exception list; source of truth remains in individual records."""
        with connect() as db:
            issues=[]
            for r in db.execute('''SELECT i.tag,'UNRESOLVED_MISSING_COUNT' AS issue
                FROM items i JOIN stock_variance_cases v ON v.tag=i.tag
                WHERE v.variance_kind='MISSING' AND v.status IN ('OPEN','INVESTIGATING','ESCALATED')
                UNION ALL
                SELECT i.tag,'JOB_CUSTODY_CONFLICT' FROM items i JOIN job_bags j ON i.id=j.item_id
                WHERE j.status='ISSUED' AND i.custody<>'AT_KARIGAR'
                UNION ALL
                SELECT i.tag,'UNLINKED_KARIGAR_CUSTODY' FROM items i WHERE i.custody='AT_KARIGAR'
                AND NOT EXISTS (SELECT 1 FROM job_bags j WHERE j.item_id=i.id AND j.status='ISSUED')
                UNION ALL
                SELECT i.tag,'PARTY_CUSTODY_CONFLICT' FROM items i JOIN party_custody_lines l ON l.item_id=i.id
                WHERE l.status='OUTSTANDING' AND i.custody<>'JANGAD_OUT'
                UNION ALL
                SELECT i.tag,'RESERVATION_CUSTODY_CONFLICT' FROM items i JOIN item_reservations r ON r.item_id=i.id
                WHERE i.custody<>'OWN_STOCK'
                UNION ALL
                SELECT i.tag,'PRODUCTION_CONFLICT' FROM items i JOIN production_orders p ON p.item_id=i.id
                WHERE p.status='OPEN' AND i.custody<>'OWN_STOCK'
                UNION ALL
                SELECT i.tag,'SOLD_WITHOUT_INVOICE' FROM items i WHERE i.custody='SOLD'
                AND NOT EXISTS (SELECT 1 FROM sales_invoice_items s WHERE s.item_id=i.id)
                ORDER BY tag LIMIT ?''',(limit,)):
                issues.append(dict(r))
        return {'count':len(issues),'capped':len(issues)==limit,'exceptions':issues}

    @router.get('/api/sales/returns')
    def sales_returns(user=Depends(auth)):
        with connect() as db:
            rows=[dict(r) for r in db.execute('''SELECT sr.*,s.invoice_no,l.name AS location_name
                FROM sales_returns sr JOIN sales_invoices s ON s.id=sr.invoice_id
                JOIN locations l ON l.id=sr.location_id ORDER BY sr.created_at DESC LIMIT 200''')]
            for r in rows:
                r['tags']=[x['tag'] for x in db.execute('''SELECT i.tag FROM sales_return_lines l
                    JOIN items i ON i.id=l.item_id WHERE l.return_id=? ORDER BY i.tag''',(r['id'],))]
            return rows

    @router.post('/api/sales/returns',status_code=201)
    def post_sales_return(body:SalesReturnCreate,user=Depends(auth)):
        """Atomic physical return and reversing ledger voucher, with source invoice linkage.

        Only untaxed prototype invoices are supported. Settlements/refunds are separate.
        """
        m.require_owner(user)
        tags=[t.strip().upper() for t in body.tags]
        if len(set(tags))!=len(tags):raise HTTPException(422,'Each physical tag may appear only once')
        try:
            with m.transaction() as db:
                inv=db.execute('SELECT * FROM sales_invoices WHERE id=?',(body.invoice_id,)).fetchone()
                if not inv:raise HTTPException(404,'Sale invoice not found')
                if Decimal(inv['output_tax_inr'])!=0:
                    raise HTTPException(409,'Returns for tax-bearing invoices require a verified statutory credit note workflow')
                loc=m.require_row(db,'locations',body.location_id)
                if loc['kind']=='EXTERNAL':raise HTTPException(422,'Returned stock must be received into an internal physical location')
                doc_lines=db.execute('''SELECT l.item_id,i.tag,i.custody,i.ownership,i.custodian_party_id,
                    l.quoted_inr,l.cost_inr,p.inventory_account_id
                    FROM sales_invoice_items l JOIN items i ON i.id=l.item_id
                    JOIN purchase_receipts p ON p.item_id=i.id
                    WHERE l.invoice_id=?''',(body.invoice_id,)).fetchall()
                by_tag={r['tag']:r for r in doc_lines}
                selected=[]
                for tag in tags:
                    r=by_tag.get(tag)
                    if not r:raise HTTPException(422,'Tag '+tag+' is not on this invoice')
                    if (r['custody']!='SOLD' or r['ownership']!='THIRD_PARTY' or
                        r['custodian_party_id']!=inv['customer_id']):
                        raise HTTPException(409,'Tag '+tag+' is not currently held by the invoiced customer')
                    if db.execute('SELECT 1 FROM sales_return_lines WHERE invoice_id=? AND item_id=?',
                                  (body.invoice_id,r['item_id'])).fetchone():
                        raise HTTPException(409,'Tag '+tag+' was already returned')
                    selected.append(r)
                source=[dict(r) for r in db.execute('''SELECT a.id,a.type,a.unit,l.side FROM ledger_lines l
                    JOIN ledger_accounts a ON a.id=l.account_id WHERE l.voucher_id=?''',(inv['posted_voucher_id'],))]
                def one(kind,side):
                    candidates=[r['id'] for r in source if r['type']==kind and r['side']==side and r['unit']=='INR']
                    if len(candidates)!=1:
                        raise HTTPException(409,'Source sale voucher has ambiguous '+kind+' accounts')
                    return candidates[0]
                receivable=one('ASSET','DR');sales_acct=one('REVENUE','CR');cogs=one('EXPENSE','DR')
                subtotal=sum((Decimal(r['quoted_inr']) for r in selected),Decimal('0.00'))
                cost=sum((Decimal(r['cost_inr']) for r in selected),Decimal('0.00'))
                inventory_totals=defaultdict(Decimal)
                for r in selected:
                    inventory_totals[r['inventory_account_id']]+=Decimal(r['cost_inr'])
                lines=[(sales_acct,'DR',subtotal),(receivable,'CR',subtotal),(cogs,'CR',cost)]
                lines.extend((account,'DR',total) for account,total in inventory_totals.items())
                voucher=m._integrated_voucher(db,user,'RETURN-'+body.return_no.upper(),
                    'Stock returned against invoice '+inv['invoice_no'],lines)
                rid=m.uid();stamp=m.now()
                db.execute('''INSERT INTO sales_returns
                    (id,return_no,invoice_id,location_id,subtotal_inr,cost_inr,posted_voucher_id,
                     created_by,created_at,note) VALUES(?,?,?,?,?,?,?,?,?,?)''',
                   (rid,body.return_no.upper(),body.invoice_id,body.location_id,
                    f'{subtotal:.2f}',f'{cost:.2f}',voucher,user['user_id'],stamp,body.note.strip()))
                for r in selected:
                    old=m.require_row(db,'items',r['item_id'])
                    db.execute('''UPDATE items SET custody='OWN_STOCK',ownership='OWNED',
                         location_id=?,custodian_party_id=NULL,updated_at=? WHERE id=?''',
                        (body.location_id,stamp,r['item_id']))
                    fresh=m.require_row(db,'items',r['item_id'])
                    m.record(db,user,r['item_id'],'SALE_RETURN',body.return_no.upper(),old,fresh,body.note)
                    db.execute('''INSERT INTO sales_return_lines
                        (id,return_id,invoice_id,item_id,quoted_inr,cost_inr) VALUES(?,?,?,?,?,?)''',
                        (m.uid(),rid,body.invoice_id,r['item_id'],r['quoted_inr'],r['cost_inr']))
                m.append_business_audit(db,user,'SALE_RETURN_POSTED',rid,
                    {'return_no':body.return_no.upper(),'invoice_no':inv['invoice_no'],
                     'tags':tags,'subtotal_inr':f'{subtotal:.2f}','cost_inr':f'{cost:.2f}',
                     'refund_auto_issued':False})
            return {'id':rid,'return_no':body.return_no.upper(),'returned_tags':len(selected),
                    'subtotal_inr':f'{subtotal:.2f}','reinstated_cost_inr':f'{cost:.2f}',
                    'voucher_id':voucher,'refund_issued':False}
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409,'Return reference or physical tag is already used') from exc

    app.include_router(router)
