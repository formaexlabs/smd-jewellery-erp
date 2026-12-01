// Pure security boundary shared by the desktop host and its tests.
export function validateLocalDatabaseUrl(value){
 if(typeof value!=='string'||value.length>2048)throw Error('Enter a local PostgreSQL connection URL');
 let u;try{u=new URL(value)}catch{throw Error('Invalid PostgreSQL URL')}
 if(!['postgres:','postgresql:'].includes(u.protocol))throw Error('PostgreSQL is required');
 if(!['localhost','127.0.0.1'].includes(u.hostname))
   throw Error('Database must run on this computer; remote hosts are not allowed');
 if(!u.username||!u.password)throw Error('Use a dedicated local database account and password');
 if(u.search||u.hash)throw Error('Connection parameters are not allowed');
 const database=decodeURIComponent(u.pathname.slice(1));
 if(!/^[a-zA-Z][a-zA-Z0-9_]{1,62}$/.test(database)||
   ['postgres','template0','template1','smd_erp_test'].includes(database.toLowerCase()))
   throw Error('Choose a dedicated, non-test SMD ERP database');
 return value;
}
// Maintenance connection for non-destructive restore staging only.
// It may connect only to the local postgres maintenance database.
export function validateLocalPostgresAdminUrl(value){
 if(typeof value!=='string'||value.length>2048)
  throw Error('Enter a local PostgreSQL maintenance connection URL');
 let u;try{u=new URL(value)}catch{throw Error('Invalid PostgreSQL maintenance URL')}
 if(!['postgres:','postgresql:'].includes(u.protocol))
  throw Error('PostgreSQL is required for restore staging');
 if(!['localhost','127.0.0.1'].includes(u.hostname))
  throw Error('Restore administration must use PostgreSQL on this computer');
 if(!u.username||!u.password)
  throw Error('Enter a local maintenance account and password');
 if(u.search||u.hash)throw Error('Connection parameters are not allowed');
 if(decodeURIComponent(u.pathname.slice(1)).toLowerCase()!=='postgres')
  throw Error('The restore administrator URL must connect to the postgres maintenance database');
 return value;
}
export function validateDesktopRequest(data){
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid desktop request');
 const {path,method='GET',body=null,authorization=null,idempotencyKey=null}=data;
 // Only validate the pathname as a local SMD endpoint. Query search values
 // may legitimately contain asterisks or dots and are checked by API routes.
 if(typeof path!=='string'||path.length>4096||/[\\#\x00-\x1f\x7f]/.test(path))
   throw Error('Only local ERP routes are permitted');
 const queryAt=path.indexOf('?');
 const pathname=queryAt===-1?path:path.slice(0,queryAt);
 if(!/^\/v1\/[A-Za-z0-9/_-]+$/.test(pathname)||pathname.includes('//')||
    pathname.split('/').some(segment=>segment==='.'||segment==='..'))
   throw Error('Only local ERP routes are permitted');
 if(queryAt!==-1)new URLSearchParams(path.slice(queryAt+1));
 if(!['GET','POST','PATCH'].includes(method))throw Error('Unsupported API method');
 if(body!==null&&(typeof body!=='string'||Buffer.byteLength(body,'utf8')>65536))
   throw Error('Invalid or oversized request body');
 if(method==='GET'&&body!==null)throw Error('GET may not have a body');
 if(authorization!==null&&(typeof authorization!=='string'||!/^[a-f0-9]{64}$/.test(authorization)))
   throw Error('Invalid session token');
 if(idempotencyKey!==null&&(typeof idempotencyKey!=='string'||!/^[a-zA-Z0-9_-]{12,128}$/.test(idempotencyKey)))
   throw Error('Invalid request key');
 return {path,method,body,authorization,idempotencyKey};
}

// Used by the desktop host after validating the request path; query text
// never prevents a real local account transition from invalidating cloud auth.
export function isLocalAuthTransitionPath(path){
 if(typeof path!=='string')return false;
 const pathname=path.split('?',1)[0];
 return pathname==='/v1/auth/login'||pathname==='/v1/auth/logout';
}
