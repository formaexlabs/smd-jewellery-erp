// P1 domain contract: pure validation only. NOT A POSTING ENGINE.
// Storage-layer authorisation, original documents, account ownership, and
// atomic cloud/local commits are mandatory before any transaction is posted.
import {createHash} from 'node:crypto';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ATOMS=/^-?[1-9][0-9]{0,17}$/;
const MAX_ATOMS=999999999999999999n;
const DOMAINS=Object.freeze(['JEWELLERY','BULLION','STONE','KARIGAR','JANGAD','ACCOUNTING']);
const UNITS=Object.freeze(['INR_PAISE','GOLD_FINE_MG','SILVER_FINE_MG','PLATINUM_FINE_MG','STONE_1E4_CT']);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 (Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null)&&
 Object.values(Object.getOwnPropertyDescriptors(o)).every(d=>own(d,'value'));
const fields=(input,expected)=>{
 if(!record(input)||Object.keys(input).length!==expected.length||
  expected.some(k=>!own(input,k)))throw Error('Unexpected or missing canonical posting fields');
};
const uuid=(v,label)=>{
 if(typeof v!=='string'||!UUID.test(v)||/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(v))
  throw Error('Invalid '+label+' UUID');
 return v.toLowerCase();
};
const integerAtoms=value=>{
 if(typeof value!=='string'||!ATOMS.test(value))
  throw Error('Posting amounts must be nonzero signed integer strings');
 const amount=BigInt(value);
 if(amount>MAX_ATOMS||amount< -MAX_ATOMS)
  throw Error('Posting amount outside allowed exact-integer range');
 return amount;
};
const sort=(a,b)=>a<b?-1:a>b?1:0; // ASCII-only keys: stable across ICU and OS versions
const UNIT_PRECISION=Object.freeze({
 INR_PAISE:2,GOLD_FINE_MG:3,SILVER_FINE_MG:3,
 PLATINUM_FINE_MG:3,STONE_1E4_CT:4
});

// No float conversion and never silently rounds a financial/metal amount.
export function decimalToPostingAtoms(unit,value){
 if(!Object.prototype.hasOwnProperty.call(UNIT_PRECISION,unit))
  throw Error('Unsupported posting unit');
 if(typeof value!=='string'||!(/^-?(0|[1-9][0-9]{0,17})(?:\.[0-9]+)?$/).test(value))
  throw Error('Amount must be an exact plain decimal string');
 const precision=UNIT_PRECISION[unit];
 const sign=value.startsWith('-')?-1n:1n;
 const [whole,frac='']=value.replace(/^-/, '').split('.');
 if(frac.length>precision)throw Error('Excess decimal precision; rounding forbidden');
 const scale=10n**BigInt(precision);
 const atoms=sign*(BigInt(whole)*scale+BigInt((frac.padEnd(precision,'0'))||'0'));
 if(atoms>MAX_ATOMS||atoms< -MAX_ATOMS)
  throw Error('Posting amount outside allowed exact-integer range');
 if(atoms===0n&&sign<0n)throw Error('Negative zero amount forbidden');
 return atoms.toString();
}

export function postingAtomsToDecimal(unit,value){
 if(!Object.prototype.hasOwnProperty.call(UNIT_PRECISION,unit))
  throw Error('Unsupported posting unit');
 if(typeof value!=='string'||!(/^-?(0|[1-9][0-9]{0,17})$/).test(value))
  throw Error('Invalid canonical atom string');
 const atoms=BigInt(value);
 if(atoms>MAX_ATOMS||atoms< -MAX_ATOMS||value==='-0')
  throw Error('Invalid exact atom range');
 const precision=UNIT_PRECISION[unit],scale=10n**BigInt(precision);
 const magnitude=atoms<0n?-atoms:atoms;
 return (atoms<0n?'-':'')+(magnitude/scale).toString()+'.'+
  (magnitude%scale).toString().padStart(precision,'0');
}

// Balances each unit on its OWN ledger. Gold cannot compensate for an INR
// imbalance, and a floating-point or scientific-notation input is rejected.
export function createCanonicalPosting(input){
 fields(input,['schema','organisationId','operationId','actorId','deviceId',
  'domain','intent','expectedVersions','lines']);
 if(input.schema!=='SMD_POSTING_COMMAND_V1')throw Error('Unsupported posting protocol');
 if(!DOMAINS.includes(input.domain))throw Error('Unknown jewellery ERP domain');
 if(typeof input.intent!=='string'||!/^[A-Z][A-Z0-9_]{1,39}$/.test(input.intent))
  throw Error('Invalid posting intent');
 if(!Array.isArray(input.expectedVersions)||input.expectedVersions.length>64)
  throw Error('Invalid expected entity-version list');
 if(!Array.isArray(input.lines)||input.lines.length<2||input.lines.length>100)
  throw Error('Balanced journal needs 2–100 posting lines');
 // Array.map/every skip holes. A sparse journal must never appear balanced
 // merely because no actual lines were visited.
 for(const [name,items] of [['posting lines',input.lines],
   ['expected entity versions',input.expectedVersions]]){
  for(let i=0;i<items.length;i++)
   if(!Object.prototype.hasOwnProperty.call(items,i))
    throw Error('Sparse '+name+' are not allowed');
 }
 const expectedVersions=input.expectedVersions.map(v=>{
  fields(v,['entityKind','entityId','version']);
  if(typeof v.entityKind!=='string'||!/^[A-Z][A-Z0-9_]{1,31}$/.test(v.entityKind)||
     !Number.isSafeInteger(v.version)||v.version<0||v.version>2147483647)
   throw Error('Invalid optimistic entity version');
  return Object.freeze({entityKind:v.entityKind,
   entityId:uuid(v.entityId,'expected entity'),version:v.version});
 });
 const versionIds=new Set();
 for(const v of expectedVersions){
  const key=v.entityKind+':'+v.entityId;
  if(versionIds.has(key))throw Error('Duplicate expected entity/version reference');
  versionIds.add(key);
 }
 expectedVersions.sort((a,b)=>sort(a.entityKind+':'+a.entityId,b.entityKind+':'+b.entityId));
 const totals=new Map(),used=new Set();
 const lines=input.lines.map(line=>{
  fields(line,['accountId','unit','deltaAtoms']);
  const accountId=uuid(line.accountId,'ledger account');
  if(!UNITS.includes(line.unit))throw Error('Unsupported posting unit');
  const key=line.unit+':'+accountId;
  if(used.has(key))throw Error('Duplicate account/unit posting line');
  used.add(key);
  const amount=integerAtoms(line.deltaAtoms);
  totals.set(line.unit,(totals.get(line.unit)||0n)+amount);
  return Object.freeze({accountId,unit:line.unit,deltaAtoms:amount.toString()});
 });
 for(const [unit,net] of totals)
  if(net!==0n)throw Error('Unbalanced posting for '+unit);
 lines.sort((a,b)=>sort(a.unit+':'+a.accountId,b.unit+':'+b.accountId));
 const canonical=Object.freeze({schema:'SMD_POSTING_COMMAND_V1',
  organisationId:uuid(input.organisationId,'organisation'),
  operationId:uuid(input.operationId,'operation'),
  actorId:uuid(input.actorId,'operator'),
  deviceId:uuid(input.deviceId,'device'),
  domain:input.domain,intent:input.intent,
  expectedVersions:Object.freeze(expectedVersions),lines:Object.freeze(lines)});
 const fingerprint=createHash('sha256').update(JSON.stringify(canonical),'utf8').digest('hex');
 return Object.freeze({canonical,fingerprint});
}
