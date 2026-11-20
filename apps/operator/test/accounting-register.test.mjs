import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');

test('accounting register is enabled as an explicitly read-only local tool',()=>{
 const root=read('main.jsx');
 const view=read('LocalAccounting.jsx');
 assert.match(root,/\['accounting','Accounting register',BookOpen,true\]/);
 assert.match(root,/active==='accounting'\?<LocalAccounting/);
 assert.match(view,/api\('\/v1\/accounting\/local-ledger\?limit=50'\)/);
 assert.match(view,/principal\?\.role==='ADMIN'/);
 assert.match(view,/formatLedgerAtoms\(a\.balanceAtoms,a\.unit\)/);
 assert.match(view,/result\.readOnly!==true/);
 assert.match(view,/result\.cloudConfirmed!==false/);
 assert.match(view,/result\.stockLinked!==false/);
 assert.match(view,/result\.gstCertified!==false/);
 assert.doesNotMatch(view,/method:['"]POST['"]/);
});
test('operator messaging never labels isolated journal as a completed financial product',()=>{
 const view=read('LocalAccounting.jsx');
 assert.match(view,/Preliminary local records only/);
 assert.match(view,/No sales, purchases, Jangad settlement, GST return or cloud accounting/);
 assert.match(view,/A balanced isolated journal is not a certified/);
 assert.match(view,/An exact ledger balance or unit could not be verified/);
 assert.match(view,/Administrator access required/);
});

test('tenant switches cannot reuse a prior accounting or custody panel state',()=>{
 const root=read('main.jsx');
 const accounting=read('LocalAccounting.jsx');
 assert.match(root,/JangadWorkbench key=\{principal\?\.organisation_id\+':'\+principal\?\.user_id\}/);
 assert.match(root,/LocalAccounting key=\{principal\?\.organisation_id\+':'\+principal\?\.user_id\}/);
 assert.match(accounting,/const organisationId=principal\?\.organisation_id\?\?null/);
 assert.match(accounting,/const userId=principal\?\.user_id\?\?null/);
 assert.match(accounting,/setSnapshot\(null\);\s*if\(!canRead\)/);
 assert.match(accounting,/\[api,canRead,organisationId,userId,revision\]/);
 assert.match(accounting,/!loading&&data&&/);
});
