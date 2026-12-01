// Enforce the supported PostgreSQL floor before migrations or acceptance.
// server_version_num is PostgreSQL's numeric major/minor build identifier.
export function assertPostgres16(serverVersionNum){
 const version=typeof serverVersionNum==='number'
  ?serverVersionNum
  :typeof serverVersionNum==='string'&&/^\\d+$/.test(serverVersionNum)
   ?Number(serverVersionNum):NaN;
 if(!Number.isSafeInteger(version)||version<160000)
  throw Error('PostgreSQL 16 or newer is required');
 return version;
}
