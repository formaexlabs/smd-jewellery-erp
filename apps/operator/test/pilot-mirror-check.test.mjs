import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyPilotMirrorChain} from '../src/pilot-mirror-check.mjs';

const remote={verified:true,reason:'MIRROR_MATCHED_AT_SNAPSHOT',
 localCursor:2,checkedEvents:2,pilotOnly:true,realInventoryAffected:false};
const local={consistent:true,status:'SHADOW_VERIFIED',cursor:2,events:2,
 items:1,pilotOnly:true,realInventoryAffected:false};

test('only matching nonempty cloud+local QC pilot journal/projection is verified',async()=>{
 const ordered=[];
 const result=await verifyPilotMirrorChain({
  readRemote:async()=>{ordered.push('remote');return remote;},
  readLocal:async()=>{ordered.push('local');return local;}
 });
 assert.deepEqual(ordered,['remote','local']);
 assert.equal(result.localProjectionChecked,true);
 assert.equal(result.verified,true);
 assert.equal(result.localCursor,2);
});

test('cloud-ahead, incomplete and empty pilot are never reported as matching',async()=>{
 for(const reason of ['CLOUD_AHEAD','AUDIT_BOUND_EXCEEDED','EMPTY_PILOT']){
  let reads=0;
  const r=await verifyPilotMirrorChain({
   readRemote:async()=>({...remote,verified:false,reason}),
   readLocal:async()=>{reads++;return local;}
  });
  assert.equal(r.verified,false);
  assert.equal(reads,0,'A failed remote verification never claims projection parity');
 }
});

test('stale local cursor and projection drift reject successful cloud verification',async()=>{
 for(const bad of [
  {...local,cursor:1},{...local,events:1},
  {...local,status:'EMPTY_SHADOW'},
  {...local,consistent:false},
  {...local,realInventoryAffected:true},
  {...local,pilotOnly:false}
 ]){
  await assert.rejects(verifyPilotMirrorChain({
   readRemote:async()=>remote,readLocal:async()=>bad
  }),/Local projected QC cache/);
 }
});

test('malformed remote success, zero events and unrecognized statuses fail closed',async()=>{
 for(const bad of [
  {...remote,pilotOnly:false},
  {...remote,realInventoryAffected:true},
  {...remote,localCursor:0,checkedEvents:0},
  {...remote,checkedEvents:1},
  {...remote,reason:'UNVERIFIED'},
  {...remote,verified:false,reason:'UNRECOGNIZED'},
  {...remote,localCursor:'2'}
 ]){
  await assert.rejects(verifyPilotMirrorChain({
   readRemote:async()=>bad,readLocal:async()=>local
  }));
 }
});

test('errors from either proof propagate and cannot become approved',async()=>{
 await assert.rejects(verifyPilotMirrorChain({
  readRemote:async()=>{throw Error('Cloud session expired');},
  readLocal:async()=>local
 }),/expired/);
 await assert.rejects(verifyPilotMirrorChain({
  readRemote:async()=>remote,
  readLocal:async()=>{throw Error('Local PostgreSQL unavailable');}
 }),/unavailable/);
});
