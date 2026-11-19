// Safety gate shared by EVERY write-capable SMD PostgreSQL integration test.
// Never rely on the database NAME alone: pg connection-string query parameters
// can override the apparent host/database and target an external server.
export function assertDisposableDatabaseUrl(value){
 if(typeof value!=='string'||!value)
  throw new Error('SMD_TEST_DATABASE_URL must be a local disposable PostgreSQL URL');
 let parsed;
 try{parsed=new URL(value);}
 catch{throw new Error('Invalid disposable PostgreSQL test URL');}
 if(!['postgres:','postgresql:'].includes(parsed.protocol)||
    parsed.pathname!=='/smd_erp_test'||
    !['localhost','127.0.0.1','[::1]'].includes(parsed.hostname)||
    parsed.search!==''||parsed.hash!=='')
  throw new Error('Refusing nonlocal/overridden database URL: use postgres://localhost/smd_erp_test without query parameters or fragments');
 return value;
}
