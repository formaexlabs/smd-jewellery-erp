import test from 'node:test';
import assert from 'node:assert/strict';
import {stockHistoryTitle} from '../src/stock-history-label.mjs';

test('Jangad issue and return retain party and immutable voucher identity',()=>{
 const evidence={party_name:'Synthetic Exhibition Partner',voucher_code:'JA-0123',
   location_before:'Vault A',location_after:'Vault A'};
 assert.equal(stockHistoryTitle({...evidence,type:'JANGAD_ISSUED'}),
   'Issued on Jangad · Synthetic Exhibition Partner · JA-0123');
 assert.equal(stockHistoryTitle({...evidence,type:'JANGAD_RETURNED'}),
   'Returned from Jangad · Synthetic Exhibition Partner · JA-0123');
 assert.doesNotMatch(stockHistoryTitle({...evidence,type:'JANGAD_RETURNED'}),
   /sale|sold|receipt|relocat/i);
});
test('normal receipt, movement and void stay clearly distinct from custody',()=>{
 assert.equal(stockHistoryTitle({type:'RECEIVED',location_after:'Vault A'}),
  'Stock received · Vault A');
 assert.equal(stockHistoryTitle({type:'RELOCATED',location_after:'Tray 2'}),
  'Relocated · Tray 2');
 assert.equal(stockHistoryTitle({type:'VOIDED',location_after:'Vault B'}),
  'Receipt voided');
});
test('malformed or unknown history events cannot claim a real sale or relocation',()=>{
 for(const event of [null,{}, {type:'JANGAD_ISSUED'},
  {type:'JANGAD_RETURNED',party_name:'Party'},
  {type:'RELOCATED',location_after:null},
  {type:'UNKNOWN',location_after:'Vault A'}]){
  assert.match(stockHistoryTitle(event),/Unverified/);
 }
});
