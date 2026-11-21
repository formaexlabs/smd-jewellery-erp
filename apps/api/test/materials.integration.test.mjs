import {assertDisposableDatabaseUrl} from './helpers/test-database-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {toMillis} from '../src/validation.mjs';

// No real-business or default database may be used for this opt-in integration suite.
const url=process.env.SMD_TEST_DATABASE_URL;
// Guard even when the integration suite is run directly, bypassing PowerShell.
if(url)assertDisposableDatabaseUrl(url);
if(!url){
  test('Bullion & karigar integration skipped without disposable database URL',
    {skip:'Apply migrations 001-004 to dedicated smd_erp_test first'},()=>{});
}else{
  let parsed;
  try{parsed=new URL(url);}catch{throw Error('Invalid isolated test URL');}
  if(!['postgres:','postgresql:'].includes(parsed.protocol)||parsed.pathname!=='/smd_erp_test')
    throw Error('Refusing materials integration against any database other than smd_erp_test');
  process.env.DATABASE_URL=url;
  process.env.SMD_ALLOWED_ORIGIN='http://localhost:5173';
  process.env.SMD_TEST_MODE='1';
  const [{app,db},{default:argon2}]=await Promise.all([
    import('../src/server.mjs'),import('argon2')
  ]);
  const uid=()=>randomUUID();
  async function principal(role='ADMIN'){
    const org=(await db.query('INSERT INTO organisations(name) VALUES ($1) RETURNING id',
      ['Materials isolation '+uid()])).rows[0].id;
    const email='materials-'+uid()+'@example.invalid',pass='temporary-integration-pass-321';
    const id=(await db.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id',
      [email,await argon2.hash(pass)])).rows[0].id;
    await db.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',
      [org,id,role]);
    const login=await app.inject({method:'POST',url:'/v1/auth/login',payload:{email,password:pass}});
    assert.equal(login.statusCode,200,login.body);
    return {org,id,token:login.json().token};
  }
  const call=(who,method,url,payload,key)=>app.inject({method,url,payload,
    headers:{...(who?{authorization:'Bearer '+who.token}:{}),
      ...(key?{'idempotency-key':key}:{})}
  });
  async function lot(who,id){
    const res=await call(who,'GET','/v1/bullion/lots?limit=100');
    assert.equal(res.statusCode,200,res.body);
    return res.json().items.find(x=>x.id===id);
  }
  async function job(who,id){
    const res=await call(who,'GET','/v1/karigar/jobs/'+id+'/reconciliation');
    assert.equal(res.statusCode,200,res.body);
    return res.json();
  }
  test('Source metal is conserved through jewellery, karigar issue and partial return',async()=>{
    try{
      const owner=await principal(),unrelated=await principal();
      const receipt={lotCode:'SRC-'+uid().slice(0,10).toUpperCase(),
        metal:'GOLD',purityPermille:'916.0',weightG:'100.000',
        location:'Vault A',reason:'Verified physical intake and assay'};
      const receiptKey=uid();
      const got=await call(owner,'POST','/v1/bullion/lots',receipt,receiptKey);
      assert.equal(got.statusCode,201,got.body);
      const lotId=got.json().lotId;
      const retried=await call(owner,'POST','/v1/bullion/lots',receipt,receiptKey);
      assert.equal(retried.statusCode,201);
      assert.equal(retried.json().lotId,lotId);
      assert.equal((await lot(owner,lotId)).available_weight_g,'100.000');

      const tag=await call(owner,'POST','/v1/inventory/receive',{
        tagCode:'TAG-'+uid().slice(0,10).toUpperCase(),
        description:'Measured gold necklace',
        category:'Necklaces',metal:'GOLD',purityPermille:'916.0',
        grossWeightG:'12.000',deductionWeightG:'2.000',location:'Vault A'
      },uid());
      assert.equal(tag.statusCode,201,tag.body);
      const tagId=tag.json().item.id;
      const linkPayload={lotId,expectedLotVersion:1,expectedItemVersion:1,
        weightG:'10.000',reason:'Exact source-metal provenance for weighed piece'};
      const allocationKey=uid();
      const linked=await call(owner,'POST','/v1/jewellery/'+tagId+'/bom/metal',linkPayload,allocationKey);
      assert.equal(linked.statusCode,200,linked.body);
      assert.equal((await call(owner,'POST','/v1/jewellery/'+tagId+'/bom/metal',linkPayload,allocationKey)).json().allocationId,
        linked.json().allocationId);
      assert.equal((await lot(owner,lotId)).available_weight_g,'90.000');
      const bom=await call(owner,'GET','/v1/jewellery/'+tagId+'/bom');
      assert.equal(bom.statusCode,200,bom.body);
      assert.equal(bom.json().metalSources.length,1);
      assert.equal(bom.json().metalTotals.allocated_weight_g,'10.000');
      assert.equal((await call(owner,'POST','/v1/inventory/'+tagId+'/void',{
        expectedVersion:bom.json().item.row_version,
        reason:'Do not void a tag with linked metal source'
      },uid())).statusCode,409);

      const createdKarigar=await call(owner,'POST','/v1/karigars',
        {karigarCode:'K-'+uid().slice(0,10).toUpperCase(),name:'Test Craft Unit'},uid());
      assert.equal(createdKarigar.statusCode,201,createdKarigar.body);
      const newJob=await call(owner,'POST','/v1/karigar/jobs',{
        jobCode:'WIP-'+uid().slice(0,10).toUpperCase(),
        karigarId:createdKarigar.json().karigarId,
        description:'Custody for controlled raw metal handling'
      },uid());
      assert.equal(newJob.statusCode,201,newJob.body);
      const jobId=newJob.json().jobId;

      const issue20={lotId,expectedJobVersion:1,expectedLotVersion:(await lot(owner,lotId)).row_version,
        weightG:'20.000',reason:'Verified twenty grams handed to craft unit'};
      const issued=await call(owner,'POST','/v1/karigar/jobs/'+jobId+'/issues',issue20,uid());
      assert.equal(issued.statusCode,200,issued.body);
      const issueId=issued.json().issueId;
      assert.equal((await lot(owner,lotId)).available_weight_g,'70.000');

      const jobAfter=await job(owner,jobId);
      assert.equal(jobAfter.metals[0].outstanding_g,'20.000');
      const issue10={lotId,expectedJobVersion:jobAfter.job.row_version,
        expectedLotVersion:(await lot(owner,lotId)).row_version,weightG:'10.000',
        reason:'Parallel physical issue version conflict check'};
      const [r1,r2]=await Promise.all([
        call(owner,'POST','/v1/karigar/jobs/'+jobId+'/issues',issue10,uid()),
        call(owner,'POST','/v1/karigar/jobs/'+jobId+'/issues',issue10,uid())
      ]);
      assert.deepEqual([r1.statusCode,r2.statusCode].sort((a,b)=>a-b),[200,409]);
      const raceIssue=(r1.statusCode===200?r1:r2).json().issueId;
      assert.equal((await lot(owner,lotId)).available_weight_g,'60.000');

      const beforeReturn=await job(owner,jobId);
      assert.equal(beforeReturn.metals[0].outstanding_g,'30.000');
      assert.equal((await call(owner,'POST','/v1/karigar/jobs/'+jobId+'/reconcile',{
        expectedJobVersion:beforeReturn.job.row_version,reason:'Should not close with material outstanding'
      },uid())).statusCode,409);
      assert.equal((await call(owner,'POST','/v1/karigar/issues/'+issueId+'/returns',{
        expectedJobVersion:beforeReturn.job.row_version,weightG:'8.000',
        reason:'Quality check omitted',sameAssayConfirmed:false
      },uid())).statusCode,400);

      const returned8=await call(owner,'POST','/v1/karigar/issues/'+issueId+'/returns',{
        expectedJobVersion:beforeReturn.job.row_version,weightG:'8.000',
        reason:'Verified original assay on raw metal return',sameAssayConfirmed:true
      },uid());
      assert.equal(returned8.statusCode,200,returned8.body);
      assert.equal((await lot(owner,lotId)).available_weight_g,'68.000');
      const after8=await job(owner,jobId);
      assert.equal((await call(owner,'POST','/v1/karigar/issues/'+issueId+'/returns',{
        expectedJobVersion:after8.job.row_version,weightG:'13.000',
        reason:'Exceeds outstanding weight and must fail',sameAssayConfirmed:true
      },uid())).statusCode,409);

      const returned12=await call(owner,'POST','/v1/karigar/issues/'+issueId+'/returns',{
        expectedJobVersion:after8.job.row_version,weightG:'12.000',
        reason:'Remaining same-assay metal weighed and returned',sameAssayConfirmed:true
      },uid());
      assert.equal(returned12.statusCode,200,returned12.body);
      const after12=await job(owner,jobId);
      assert.equal(after12.metals[0].outstanding_g,'10.000');
      const returned10=await call(owner,'POST','/v1/karigar/issues/'+raceIssue+'/returns',{
        expectedJobVersion:after12.job.row_version,weightG:'10.000',
        reason:'Additional same-assay issue returned and verified',sameAssayConfirmed:true
      },uid());
      assert.equal(returned10.statusCode,200,returned10.body);
      const settled=await job(owner,jobId);
      assert.equal(settled.metals[0].outstanding_g,'0.000');
      assert.equal((await call(owner,'POST','/v1/karigar/jobs/'+jobId+'/reconcile',{
        expectedJobVersion:settled.job.row_version,reason:'All raw metal source custody fully reconciled'
      },uid())).statusCode,200);
      assert.equal((await job(owner,jobId)).job.status,'RECONCILED');
      assert.equal((await lot(owner,lotId)).available_weight_g,'90.000');

      // Material conservation across the three exclusive physical states.
      const totals=await db.query(`SELECT
        (SELECT available_weight_g FROM bullion_lots WHERE organisation_id=$1 AND id=$2)::text AS available_g,
        (SELECT COALESCE(sum(weight_g),0) FROM bullion_jewellery_allocations WHERE organisation_id=$1 AND lot_id=$2)::text AS linked_g,
        (SELECT COALESCE(sum(i.weight_g-COALESCE(r.returned,0)),0)
          FROM karigar_issues i LEFT JOIN LATERAL
          (SELECT sum(weight_g) AS returned FROM karigar_returns
           WHERE organisation_id=i.organisation_id AND issue_id=i.id) r ON true
          WHERE i.organisation_id=$1 AND i.lot_id=$2)::text AS wip_g,
        (SELECT COALESCE(sum(weight_delta_g),0) FROM bullion_events
          WHERE organisation_id=$1 AND lot_id=$2)::text AS event_g`,[owner.org,lotId]);
      const v=totals.rows[0];
      assert.equal(toMillis(v.available_g)+toMillis(v.linked_g)+toMillis(v.wip_g),toMillis('100.000'));
      assert.equal(v.event_g,v.available_g);
      assert.equal((await call(unrelated,'GET','/v1/bullion/lots/'+lotId+'/history')).statusCode,404);
      assert.equal((await call(unrelated,'GET','/v1/karigar/jobs/'+jobId+'/reconciliation')).statusCode,404);
      assert.equal((await call(unrelated,'GET','/v1/jewellery/'+tagId+'/bom')).statusCode,404);
      assert.equal((await call(null,'POST','/v1/bullion/lots',receipt,uid())).statusCode,401);
      await assert.rejects(
        db.query('DELETE FROM bullion_events WHERE organisation_id=$1',[owner.org]),/immutable/i);
      await assert.rejects(
        db.query('DELETE FROM karigar_issues WHERE organisation_id=$1',[owner.org]),/immutable/i);
      await assert.rejects(
        db.query('DELETE FROM bullion_jewellery_allocations WHERE organisation_id=$1',[owner.org]),/immutable/i);

      // 110 newer wrong-assay lots must not hide an older available 916‰
      // source behind the unfiltered first page.
      const lotPrefix='TST-PAGE-'+uid().slice(0,8).toUpperCase()+'-';
      await db.query(`INSERT INTO bullion_lots(
        organisation_id,lot_code,metal,purity_permille,received_weight_g,
        available_weight_g,location,note,created_by)
        SELECT $1,$2||lpad(n::text,4,'0'),'GOLD',999.0,
          1.000,1.000,'Test tray','Synthetic alternate assay lot',$3
        FROM generate_series(1,110) n`,
        [owner.org,lotPrefix,owner.id]);
      const unfiltered=await call(owner,'GET','/v1/bullion/lots?metal=GOLD&limit=100');
      assert.equal(unfiltered.statusCode,200,unfiltered.body);
      assert.equal(unfiltered.json().items.some(x=>x.id===lotId),false);
      const eligible=await call(owner,'GET',
        '/v1/bullion/lots?metal=GOLD&purityPermille=916.0&availableOnly=true&limit=100');
      assert.equal(eligible.statusCode,200,eligible.body);
      assert.equal(eligible.json().items.some(x=>x.id===lotId),true,
        'A valid older same-assay source must still be discoverable');
      assert.ok(eligible.json().items.every(x=>String(x.purity_permille)==='916.0'&&
        Number(x.available_weight_g)>0));
      const unrelatedLots=await call(unrelated,'GET',
        '/v1/bullion/lots?metal=GOLD&purityPermille=999.0&availableOnly=true');
      assert.equal(unrelatedLots.statusCode,200);
      assert.equal(unrelatedLots.json().items.length,0);

      // 205 additional craftspersons + the original must all appear via
      // stable tenant-scoped cursor navigation, including the last one.
      const craftPrefix='TST-K-'+uid().slice(0,8).toUpperCase()+'-';
      await db.query(`INSERT INTO karigars(
        organisation_id,karigar_code,name,created_by)
        SELECT $1,$2||lpad(n::text,4,'0'),
          'Synthetic Craftsperson '||lpad(n::text,4,'0'),$3
        FROM generate_series(1,205) n`,
        [owner.org,craftPrefix,owner.id]);
      const seen=new Set();let cursor=null;
      for(let page=0;page<4;page++){
        const qp=new URLSearchParams({limit:'100'});
        if(cursor)qp.set('cursor',cursor);
        const response=await call(owner,'GET','/v1/karigars?'+qp);
        assert.equal(response.statusCode,200,response.body);
        for(const artisan of response.json().items){
          assert.equal(seen.has(artisan.id),false,'Keyset cursor may not repeat a karigar');
          seen.add(artisan.id);
        }
        cursor=response.json().nextCursor;
        if(!cursor)break;
      }
      assert.equal(seen.size,206);
      assert.equal(cursor,null,'Karigar register must reach the last page');
      const lastArtisan=await call(owner,'GET',
        '/v1/karigars?q='+encodeURIComponent('Synthetic Craftsperson 0205'));
      assert.equal(lastArtisan.statusCode,200,lastArtisan.body);
      assert.equal(lastArtisan.json().items.length,1);
      assert.equal(lastArtisan.json().items[0].name,'Synthetic Craftsperson 0205');
      const foreignArtisan=await call(unrelated,'GET',
        '/v1/karigars?q='+encodeURIComponent('Synthetic Craftsperson 0205'));
      assert.equal(foreignArtisan.statusCode,200);
      assert.equal(foreignArtisan.json().items.length,0);
    }finally{
      await app.close();await db.end();
    }
  });
}
