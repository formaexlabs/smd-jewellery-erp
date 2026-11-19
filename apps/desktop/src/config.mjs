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
export function validateDesktopRequest(data){
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid desktop request');
 const {path,method='GET',body=null,authorization=null,idempotencyKey=null}=data;
 if(typeof path!=='string'||path.length>4096||!/^\/v1\/[a-zA-Z0-9/_?&=.%+~-]+$/.test(path)||
   path.includes('..')||path.includes('//'))throw Error('Only local ERP routes are permitted');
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
