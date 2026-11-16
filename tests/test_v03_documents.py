"""Procurement, goods movement, and accounting must be atomic with no double-sale."""
import sqlite3
from decimal import Decimal
import pytest
import db
from test_workflows import env, item_base, post


def accounts(c,h):
    result={}
    for code,kind in [('INVENTORY','ASSET'),('PAYABLE','LIABILITY'),('INPUT-TAX','ASSET'),
                      ('AR','ASSET'),('SALES','REVENUE'),('OUTPUT-TAX','LIABILITY'),('COGS','EXPENSE')]:
        result[code]=post(c,h,'/api/ledger/accounts',
                          {'code':code,'name':code,'type':kind,'unit':'INR'})['id']
    return result


def purchase(c,h,a,**changes):
    supplier=post(c,h,'/api/parties',{'name':'Supplier ABC','kind':'SUPPLIER'})['id']
    data={'receipt_no':'GRN-100','supplier_id':supplier,'supplier_invoice_no':'V-923',
          'item':item_base(), 'net_cost_inr':'200000.00','input_tax_inr':'6000.00',
          'inventory_account_id':a['INVENTORY'], 'payable_account_id':a['PAYABLE'],
          'input_tax_account_id':a['INPUT-TAX']}
    data.update(changes)
    return post(c,h,'/api/purchases',data),data


def test_purchase_creates_stock_journal_and_source_cost_atomically(env):
    c,h=env;a=accounts(c,h)
    result,data=purchase(c,h,a)
    assert c.get('/api/items/'+result['item_id']).json()['tag']=='SMD-A001'
    purchase_record=c.get('/api/purchases').json()[0]
    assert purchase_record['net_cost_inr']=='200000.00'
    assert purchase_record['supplier_invoice_no']=='V-923'
    vouchers=c.get('/api/ledger/vouchers').json()
    assert len(vouchers)==1
    assert sorted((x['side'],x['amount']) for x in vouchers[0]['lines'])==[
        ('CR','206000.00'),('DR','200000.00'),('DR','6000.00')]
    # Original source documents cannot be revised silently, even via SQL.
    with db.connect() as conn:
        with pytest.raises(sqlite3.IntegrityError,match='immutable'):
            conn.execute('DELETE FROM purchase_receipts WHERE id=?',(result['id'],))
    failed=c.post('/api/purchases',headers=h,json=data)
    assert failed.status_code==409
    assert len(c.get('/api/items').json())==1
    assert len(c.get('/api/ledger/vouchers').json())==1


def test_complete_purchase_to_sale_posts_cogs_without_stock_duplication(env):
    c,h=env;a=accounts(c,h)
    received,_=purchase(c,h,a)
    karigar=post(c,h,'/api/parties',{'name':'Karigar','kind':'KARIGAR'})['id']
    bag=post(c,h,'/api/job-bags',{'bag_no':'JB-203','item_id':received['item_id'],
                                'party_id':karigar,'process':'Hallmarking'})['id']
    post(c,h,'/api/job-bags/'+bag+'/receive',{'note':'Finished goods received'})
    customer=post(c,h,'/api/parties',{'name':'Retail Client','kind':'CUSTOMER'})['id']
    order=post(c,h,'/api/orders',{'order_no':'SO-205','customer_id':customer,
      'lines':[{'item_id':received['item_id'],'quoted_inr':'300000.00'}]})['id']
    post(c,h,'/api/orders/'+order+'/confirm',{})
    details={'invoice_no':'INV-100','receivable_account_id':a['AR'],
             'sales_account_id':a['SALES'],'cogs_account_id':a['COGS'],
             'output_tax_account_id':a['OUTPUT-TAX'],'output_tax_inr':'9000.00'}
    invoice=post(c,h,'/api/orders/'+order+'/dispatch',details)
    assert invoice['status']=='DISPATCHED'
    assert invoice['total_inr']=='309000.00'
    assert invoice['cost_inr']=='200000.00'
    item=c.get('/api/items/'+received['item_id']).json()
    assert item['custody']=='SOLD'
    assert item['ownership']=='THIRD_PARTY'
    assert item['location_id']=='dispatch-external'
    assert item['reserved_order_id'] is None
    assert c.get('/api/orders').json()[0]['fulfillment_status']=='DISPATCHED'
    assert len(c.get('/api/sales-invoices').json())==1
    assert c.post('/api/orders/'+order+'/dispatch',headers=h,json=details).status_code==409
    assert c.post('/api/orders/'+order+'/cancel',headers=h,json={}).status_code==409
    vouchers=c.get('/api/ledger/vouchers').json()
    assert len(vouchers)==2
    assert sum(Decimal(l['amount']) * (1 if l['side']=='DR' else -1)
               for l in vouchers[0]['lines'])==0
    assert len(next(v for v in vouchers if v['voucher_no']=='SALE-INV-100')['lines'])==5
    balances={x['code']:Decimal(x['net_debit_balance']) for x in c.get('/api/ledger/accounts').json()}
    assert balances['INVENTORY']==0
    assert balances['COGS']==Decimal('200000.00')
    assert balances['AR']==Decimal('309000.00')
    assert balances['PAYABLE']==Decimal('-206000.00')
    assert balances['SALES']==Decimal('-300000.00')
    assert balances['OUTPUT-TAX']==Decimal('-9000.00')


def test_unvalued_stock_and_missing_tax_account_block_dispatch_without_side_effects(env):
    c,h=env;a=accounts(c,h)
    customer=post(c,h,'/api/parties',{'name':'Customer One','kind':'CUSTOMER'})['id']
    item=post(c,h,'/api/items',item_base())['id']  # no purchase cost
    order=post(c,h,'/api/orders',{'order_no':'SO-1','customer_id':customer,
      'lines':[{'item_id':item,'quoted_inr':'150.00'}]})['id']
    post(c,h,'/api/orders/'+order+'/confirm',{})
    dispatch={'invoice_no':'INV-1','receivable_account_id':a['AR'],
      'sales_account_id':a['SALES'],'cogs_account_id':a['COGS'],'output_tax_inr':'0'}
    assert c.post(f'/api/orders/{order}/dispatch',headers=h,json=dispatch).status_code==409
    assert c.get('/api/items/'+item).json()['custody']=='OWN_STOCK'
    assert c.get('/api/items/'+item).json()['reserved_order_id']==order
    assert c.get('/api/sales-invoices').json()==[]
    assert c.get('/api/ledger/vouchers').json()==[]


def test_purchase_rejects_invalid_accounts_supplier_or_ownership(env):
    c,h=env;a=accounts(c,h)
    owner=post(c,h,'/api/parties',{'name':'Buyer One','kind':'CUSTOMER'})['id']
    data={'receipt_no':'R-1','supplier_id':owner,'item':item_base(),
         'net_cost_inr':'150','inventory_account_id':a['INVENTORY'],
         'payable_account_id':a['PAYABLE']}
    assert c.post('/api/purchases',headers=h,json=data).status_code==422
    supplier=post(c,h,'/api/parties',{'name':'Vendor One','kind':'SUPPLIER'})['id']
    data['supplier_id']=supplier;data['item']['ownership']='THIRD_PARTY'
    assert c.post('/api/purchases',headers=h,json=data).status_code==422
    data['item']['ownership']='OWNED';data['inventory_account_id']=a['SALES']
    assert c.post('/api/purchases',headers=h,json=data).status_code==422
    assert c.get('/api/items').json()==[]
    assert c.get('/api/ledger/vouchers').json()==[]
