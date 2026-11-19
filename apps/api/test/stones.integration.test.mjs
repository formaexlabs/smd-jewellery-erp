import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {toMillis} from '../src/validation.mjs';

const url=process.env.SMD_TEST_DATABASE_URL;
if(!url){
  test('Stone packet integration requires a disposable PostgreSQL database',{
    skip:'Set SMD_TEST_DATABASE_URL to dedicated smd_erp_test with 001 + 002 migrations'
  },()=>{});
}else{
  let parsed;
  try{parsed=new URL(url);}catch{throw new Error('Invalid test database URL');}
  if(parsed.pathname!=='/smd_erp_test')throw new Error('Refusing non-disposable PostgreSQL test database');
  process.env.DATABASE_URL=url;
  process.env.SMD_ALLOWED_ORIGIN='http://localhost:5173';
  process.env.SMD_TEST_MODE='1';

  const [{app,db},{default:argon2}]=await Promise.all([
    import('../src/server.mjs'),import('argon2')
  ]);
  const unique=()=>randomUUID();
  async function user(organisation,role='ADMIN'){
    const address='packet-'+unique()+'@example.invalid',password='disposable-test-only-pass-123';
    const org=(await db.query('INSERT INTO organisations(name) VALUES ($1) RETURNING id',[organisation])).rows[0].id;
    const id=(await db.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) RETURNING id',
      [address,await argon2.hash(password)])).rows[0].id;
    await db.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',[org,id,role]);
    const login=await app.inject({method:'POST',url:'/v1/auth/login',payload:{email:address,password}});
    assert.equal(login.statusCode,200,login.body);
    return {token:login.json().token,org,id};
  }
  const call=(principal,method,path,payload,key)=>app.inject({
    method,url:path,
    headers:{
      ...(principal?{authorization:'Bearer '+principal.token}:{}),
      ...(key?{'idempotency-key':key}:{})
    },payload
  });
  async function page(principal,q=''){
    const r=await call(principal,'GET','/v1/stones/packets?limit=100'+(q?'&q='+encodeURIComponent(q):''));
    assert.equal(r.statusCode,200,r.body);
    return r.json().items;
  }
  test('stone packets conserve carats and pieces through split/merge/relocate with tenant and version controls',async()=>{
    try{
      const owner=await user('Stone test company '+unique()),other=await user('Unrelated company '+unique());
      const code='LOOSE-'+unique().slice(0,10);
      const base={packetCode:code,family:'NATURAL_DIAMOND',stoneType:'Diamond',shape:'Round',
        sieveSize:'+2-6.5',colorGrade:'G',clarityGrade:'VS1',cutGrade:'Very Good',
        pieces:100,carats:'12.125',location:'Main vault'};
      const receiptKey=unique();
      const received=await call(owner,'POST','/v1/stones/packets',base,receiptKey);
      assert.equal(received.statusCode,201,received.body);
      const id=received.json().packetId;
      const retry=await call(owner,'POST','/v1/stones/packets',base,receiptKey);
      assert.equal(retry.json().packetId,id);
      const duplicateCode=await call(owner,'POST','/v1/stones/packets',base,unique());
      assert.equal(duplicateCode.statusCode,409);

      const secondReceipt=await call(owner,'POST','/v1/stones/packets',
        {...base,packetCode:'SECOND-'+unique().slice(0,10),pieces:10,carats:'2.500'},unique());
      assert.equal(secondReceipt.statusCode,201,secondReceipt.body);
      const secondId=secondReceipt.json().packetId;

      let listing=await page(owner,code);
      const parent=listing.find(x=>x.id===id);
      assert.ok(parent);
      const splitBody={expectedVersion:parent.row_version,newPacketCode:'CHILD-'+unique().slice(0,10),
        pieces:20,carats:'3.125',reason:'Regrade subset into independent packet'};
      const splitKey=unique();
      const split=await call(owner,'POST','/v1/stones/packets/'+id+'/split',splitBody,splitKey);
      assert.equal(split.statusCode,200,split.body);
      const childId=split.json().childId;
      assert.equal((await call(owner,'POST','/v1/stones/packets/'+id+'/split',splitBody,splitKey)).json().childId,childId);
      const stale=await call(owner,'POST','/v1/stones/packets/'+id+'/split',
        {...splitBody,newPacketCode:'STALE-'+unique().slice(0,10)},unique());
      assert.equal(stale.statusCode,409);

      listing=await page(owner,code);
      const updated=listing.find(x=>x.id===id);
      assert.equal(updated.carats,'9.000');
      assert.equal(updated.pieces,80);
      const [r1,r2]=await Promise.all([
        call(owner,'POST','/v1/stones/packets/'+id+'/split',
          {expectedVersion:updated.row_version,newPacketCode:'RACEA-'+unique().slice(0,10),pieces:5,carats:'1.000',reason:'Parallel transaction A'},unique()),
        call(owner,'POST','/v1/stones/packets/'+id+'/split',
          {expectedVersion:updated.row_version,newPacketCode:'RACEB-'+unique().slice(0,10),pieces:5,carats:'1.000',reason:'Parallel transaction B'},unique())
      ]);
      assert.deepEqual([r1.statusCode,r2.statusCode].sort((a,b)=>a-b),[200,409]);
      const target=(await page(owner,code)).find(x=>x.id===id);
      const source=(await page(owner)).find(x=>x.id===secondId);

      const merged=await call(owner,'POST','/v1/stones/packets/merge',{
        targetId:id,targetVersion:target.row_version,sourceId:secondId,
        sourceVersion:source.row_version,reason:'Recombine exactly matching parcels'
      },unique());
      assert.equal(merged.statusCode,200,merged.body);
      assert.equal((await page(owner)).some(x=>x.id===secondId),false);
      const finalTarget=(await page(owner,code)).find(x=>x.id===id);
      const relocated=await call(owner,'POST','/v1/stones/packets/'+id+'/relocate',{
        expectedVersion:finalTarget.row_version,location:'Showroom safe',
        reason:'Custody transfer to showroom safe'
      },unique());
      assert.equal(relocated.statusCode,200,relocated.body);

      assert.equal((await call(other,'GET','/v1/stones/packets/'+id+'/history')).json().events.length,0);
      assert.equal((await call(other,'POST','/v1/stones/packets/'+id+'/split',{
        ...splitBody,expectedVersion:finalTarget.row_version
      },unique())).statusCode,404);
      assert.equal((await call(null,'GET','/v1/stones/summary')).statusCode,401);
      const summary=await call(owner,'GET','/v1/stones/summary');
      assert.equal(summary.statusCode,200);
      const diamondGroup=summary.json().groups.find(x=>x.family==='NATURAL_DIAMOND');
      assert.equal(diamondGroup.carats,'14.625');
      assert.equal(diamondGroup.pieces,'110');

      const conservation=await db.query(`SELECT p.id,p.carats,p.pieces,
        coalesce(sum(e.carats_delta),0)::text AS event_carats,
        coalesce(sum(e.pieces_delta),0)::bigint AS event_pieces
        FROM stone_packets p JOIN stone_packet_events e
          ON e.organisation_id=p.organisation_id AND e.packet_id=p.id
        WHERE p.organisation_id=$1 GROUP BY p.id`,[owner.org]);
      assert.equal(conservation.rows.length,4);
      for(const p of conservation.rows){
        assert.equal(toMillis(String(p.carats)),toMillis(String(p.event_carats)),p.id);
        assert.equal(BigInt(p.pieces),BigInt(p.event_pieces),p.id);
      }
      const audit=await db.query("SELECT event_type FROM stone_packet_events WHERE organisation_id=$1",[owner.org]);
      assert.ok(audit.rows.some(x=>x.event_type==='MERGE_OUT'));
      assert.ok(audit.rows.some(x=>x.event_type==='MERGE_IN'));
      await assert.rejects(db.query('DELETE FROM stone_packet_events WHERE organisation_id=$1',[owner.org]),/immutable/i);
    }finally{
      await app.close();await db.end();
    }
  });
}
