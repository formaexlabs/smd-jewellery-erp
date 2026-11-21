import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// This suite is opt-in and MUST run against a disposable dedicated database only.
const url=process.env.SMD_TEST_DATABASE_URL;
// Guard even when the integration suite is run directly, bypassing PowerShell.
if(url)assertDisposableDatabaseUrl(url);
if(!url){
  test('PostgreSQL integration (requires SMD_TEST_DATABASE_URL)',{skip:'Set a disposable smd_erp_test database URL to execute'},()=>{});
}else{
  let dbName;
  try{dbName=new URL(url).pathname.slice(1);}catch{throw new Error('SMD_TEST_DATABASE_URL must be a PostgreSQL URL');}
  if(dbName!=='smd_erp_test'||!['postgres:','postgresql:'].includes(new URL(url).protocol))throw new Error('Refusing integration tests: URL must point to database named exactly smd_erp_test');
  process.env.DATABASE_URL=url;
  process.env.SMD_ALLOWED_ORIGIN='http://localhost:5173';
  process.env.SMD_TEST_MODE='1';
  const [{app,db},{default:argon2}]=await Promise.all([import('../src/server.mjs'),import('argon2')]);
  const distinct=()=>randomUUID();
  const account=async(orgName,role)=>{
    const address='stock-'+distinct()+'@example.invalid';
    const pass='random-only-test-secret-123';
    const org=(await db.query('INSERT INTO organisations(name) VALUES ($1) RETURNING id',[orgName])).rows[0].id;
    const user=(await db.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id',[address,await argon2.hash(pass)])).rows[0].id;
    await db.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES ($1,$2,$3)',[org,user,role]);
    const response=await app.inject({method:'POST',url:'/v1/auth/login',payload:{email:address,password:pass}});
    assert.equal(response.statusCode,200,response.body);
    return {org,user,token:response.json().token,email:address,password:pass};
  };
  const request=(account,method,url,payload,key)=>{
    const headers={authorization:'Bearer '+account.token,...(key?{'idempotency-key':key}:{})};
    return app.inject({method,url,headers,payload});
  };
  test('end-to-end receipt, idempotency, row locks, tenant isolation, immutable history, and controlled void',async()=>{
    try{
      const admin=await account('SMD test org '+distinct(),'ADMIN');
      const outsider=await account('Other test org '+distinct(),'ADMIN');
      const payload={tagCode:'TEST-'+distinct().slice(0,12),description:'22K ring receipt for isolated integration test',category:'Rings',metal:'GOLD',purityPermille:'916.0',grossWeightG:'12.345',deductionWeightG:'1.200',location:'Vault A'};
      const idem=distinct();
      const first=await request(admin,'POST','/v1/inventory/receive',payload,idem);
      assert.equal(first.statusCode,201,first.body);
      const item=first.json().item;
      const replay=await request(admin,'POST','/v1/inventory/receive',payload,idem);
      assert.equal(replay.statusCode,201);
      assert.equal(replay.json().item.id,item.id);
      const alternate=await request(admin,'POST','/v1/inventory/receive',{...payload,description:'Different request'},idem);
      assert.equal(alternate.statusCode,409);
      const otherHistory=await request(outsider,'GET','/v1/inventory/'+item.id+'/history');
      assert.equal(otherHistory.statusCode,200);
      assert.equal(otherHistory.json().events.length,0);
      const stock=await request(admin,'GET','/v1/inventory?status=AVAILABLE');
      assert.equal(stock.statusCode,200);
      const record=stock.json().items.find(i=>i.id===item.id);
      assert.ok(record);
      assert.equal(record.net_metal_weight_g,'11.145');
      assert.equal(record.fine_metal_weight_g,'10.209');
      const summary=await request(outsider,'GET','/v1/inventory/summary');
      assert.equal(summary.json().totals.item_count,0);
      const move={expectedVersion:item.row_version,location:'Tray 4',note:'Internal showroom allocation'};
      const [one,two]=await Promise.all([
        request(admin,'POST','/v1/inventory/'+item.id+'/relocate',move,distinct()),
        request(admin,'POST','/v1/inventory/'+item.id+'/relocate',{...move,location:'Tray 5'},distinct())
      ]);
      assert.deepEqual([one.statusCode,two.statusCode].sort((x,y)=>x-y),[200,409]);
      const won=one.statusCode===200?one:two;
      const version=won.json().item.row_version;
      const reversal=await request(admin,'POST','/v1/inventory/'+item.id+'/void',{expectedVersion:version,reason:'Duplicated physical stock receipt in test'},distinct());
      assert.equal(reversal.statusCode,200,reversal.body);
      const voidListing=await request(admin,'GET','/v1/inventory?status=VOIDED&q='+encodeURIComponent(payload.tagCode));
      assert.ok(voidListing.json().items.some(i=>i.id===item.id&&i.status==='VOIDED'));
      const activeAfterVoid=await request(admin,'GET','/v1/inventory?status=AVAILABLE&q='+encodeURIComponent(payload.tagCode));
      assert.equal(activeAfterVoid.statusCode,200);
      assert.equal(activeAfterVoid.json().items.some(i=>i.id===item.id),false);
      const history=await request(admin,'GET','/v1/inventory/'+item.id+'/history');
      assert.equal(history.statusCode,200);
      assert.deepEqual(new Set(history.json().events.map(x=>x.type)),new Set(['RECEIVED','RELOCATED','VOIDED']));
      assert.equal(history.json().nextCursor,null);

      // Insert 105 additional synthetic *immutable* historical movement
      // events in this disposable database to prove earlier pages are not
      // silently lost behind the original fixed 100-event history cap.
      await db.query(`INSERT INTO inventory_events(
        organisation_id,item_id,type,location_before,location_after,
        note,actor_id,occurred_at)
       SELECT $1,$2,'RELOCATED','Historical source tray',
        'Historical target tray',
        'Disposable historical audit record', $3,
        now()-make_interval(secs=>n)
       FROM generate_series(1,105) AS src(n)`,[admin.org,item.id,admin.user]);
      const expectedHistory=(await db.query(
        'SELECT count(*)::int AS n FROM inventory_events WHERE organisation_id=$1 AND item_id=$2',
        [admin.org,item.id])).rows[0].n;
      assert.equal(expectedHistory,108);
      const seen=new Set();
      let cursor=null,total=0,pages=0;
      do{
       const params=new URLSearchParams({limit:'23'});
       if(cursor)params.set('cursor',cursor);
       const page=await request(admin,'GET',
        '/v1/inventory/'+item.id+'/history?'+params);
       assert.equal(page.statusCode,200,page.body);
       assert.equal(page.json().cloudConfirmed,false);
       const entries=page.json().events;
       assert.ok(entries.length>0&&entries.length<=23);
       for(const event of entries){
        const identity=event.source_rank+':'+event.event_id;
        assert.equal(seen.has(identity),false,'History cursor repeated an event');
        seen.add(identity);total++;
       }
       cursor=page.json().nextCursor;
       pages++;
       assert.ok(pages<8,'History pagination failed to terminate');
      }while(cursor);
      assert.equal(total,expectedHistory,'Every immutable event must be accessible');
      assert.equal(pages,5);
      const maliciousCursor=await request(admin,'GET',
       '/v1/inventory/'+item.id+'/history?cursor=invalid!!');
      assert.equal(maliciousCursor.statusCode,400);
      const crossTenantHistory=await request(outsider,'GET',
       '/v1/inventory/'+item.id+'/history?limit=23');
      assert.equal(crossTenantHistory.statusCode,200);
      assert.deepEqual(crossTenantHistory.json().events,[]);

      await assert.rejects(
        db.query('DELETE FROM inventory_events WHERE organisation_id=$1 AND item_id=$2',[admin.org,item.id]),
        /immutable/i
      );
      // Role changes apply to existing sessions; deactivation must revoke access.
      const staffEmail='viewer-'+distinct()+'@example.invalid';
      const initialPassword='new-operator-first-pass-123';
      const created=await request(admin,'POST','/v1/admin/operators',{email:staffEmail,password:initialPassword,role:'VIEWER'});
      assert.equal(created.statusCode,201,created.body);
      const staffId=created.json().operator.id;
      const login=await app.inject({method:'POST',url:'/v1/auth/login',payload:{email:staffEmail,password:initialPassword}});
      assert.equal(login.statusCode,200,login.body);
      const staff={token:login.json().token};
      const view=await request(staff,'GET','/v1/inventory/summary');
      assert.equal(view.statusCode,200);
      const denied=await request(staff,'POST','/v1/inventory/receive',{...payload,tagCode:'OTHER-'+distinct().slice(0,10)},distinct());
      assert.equal(denied.statusCode,403);
      const deniedAdmin=await request(staff,'GET','/v1/admin/operators');
      assert.equal(deniedAdmin.statusCode,403);
      const changeRole=await request(admin,'PATCH','/v1/admin/operators/'+staffId,{role:'STOCK_OPERATOR'});
      assert.equal(changeRole.statusCode,200,changeRole.body);
      const roleUpdated=await request(staff,'GET','/v1/auth/me');
      assert.equal(roleUpdated.json().role,'STOCK_OPERATOR');
      const deactivate=await request(admin,'PATCH','/v1/admin/operators/'+staffId,{active:false});
      assert.equal(deactivate.statusCode,200,deactivate.body);
      const noAccess=await request(staff,'GET','/v1/auth/me');
      assert.equal(noAccess.statusCode,401);
      const lastAdmin=await request(admin,'PATCH','/v1/admin/operators/'+admin.user,{role:'VIEWER'});
      assert.equal(lastAdmin.statusCode,409);
      // A current operator may legitimately belong to two jewellers.
      // Never silently bind their new session to the first organisation.
      await db.query(
       "INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,'VIEWER')",
       [outsider.org,admin.user]);
      const ambiguous=await app.inject({method:'POST',url:'/v1/auth/login',
       payload:{email:admin.email,password:admin.password}});
      assert.equal(ambiguous.statusCode,200,ambiguous.body);
      assert.equal(ambiguous.json().organisationSelectionRequired,true);
      assert.equal(ambiguous.json().token,undefined);
      assert.deepEqual(new Set(ambiguous.json().organisations.map(x=>x.id)),
       new Set([admin.org,outsider.org]));
      const wrongPassword=await app.inject({method:'POST',url:'/v1/auth/login',
       payload:{email:admin.email,password:'deliberately-wrong-password'}});
      assert.equal(wrongPassword.statusCode,401);
      assert.equal(wrongPassword.json().organisations,undefined);
      const unavailable=await app.inject({method:'POST',url:'/v1/auth/login',
       payload:{email:admin.email,password:admin.password,organisationId:distinct()}});
      assert.equal(unavailable.statusCode,401);
      const selectedB=await app.inject({method:'POST',url:'/v1/auth/login',
       payload:{email:admin.email,password:admin.password,organisationId:outsider.org}});
      assert.equal(selectedB.statusCode,200,selectedB.body);
      assert.equal(selectedB.json().organisationId,outsider.org);
      assert.equal(typeof selectedB.json().token,'string');
      const tenantB={token:selectedB.json().token};
      const profileB=await request(tenantB,'GET','/v1/auth/me');
      assert.equal(profileB.statusCode,200);
      assert.equal(profileB.json().organisation_id,outsider.org);
      assert.equal(profileB.json().role,'VIEWER');
      assert.equal(typeof profileB.json().organisation_name,'string');
      const noCrossStock=await request(tenantB,'GET',
       '/v1/inventory?status=VOIDED');
      assert.equal(noCrossStock.statusCode,200);
      assert.equal(noCrossStock.json().items.some(x=>x.id===item.id),false,
       'One operator identity must not mix data from the other jeweller');
      const selectedA=await app.inject({method:'POST',url:'/v1/auth/login',
       payload:{email:admin.email,password:admin.password,organisationId:admin.org}});
      assert.equal(selectedA.statusCode,200,selectedA.body);
      assert.equal(selectedA.json().organisationId,admin.org);
      const profileA=await request({token:selectedA.json().token},'GET','/v1/auth/me');
      assert.equal(profileA.json().role,'ADMIN');
      assert.equal(profileA.json().organisation_id,admin.org);

      const changePassword=await request(admin,'POST','/v1/auth/change-password',{
        currentPassword:'random-only-test-secret-123',newPassword:'a-new-admin-password-for-testing-456'
      });
      assert.equal(changePassword.statusCode,200,changePassword.body);
      const passwordEvent=await db.query("SELECT count(*)::int AS n FROM operator_events WHERE organisation_id=$1",[admin.org]);
      assert.ok(passwordEvent.rows[0].n>=3);
      const passwordAudit=await db.query(`SELECT count(*)::int AS n FROM operator_events
        WHERE organisation_id=$1 AND actor_user_id=$2 AND target_user_id=$2
          AND action='PASSWORD_CHANGED'`,[admin.org,admin.user]);
      assert.equal(passwordAudit.rows[0].n,1);
      await assert.rejects(db.query('DELETE FROM operator_events WHERE organisation_id=$1',[admin.org]),/immutable/i);
    }finally{
      await app.close();await db.end();
    }
  });
}
