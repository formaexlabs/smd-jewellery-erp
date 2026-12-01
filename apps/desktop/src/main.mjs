import {app,BrowserWindow,dialog,ipcMain,Menu,safeStorage,session} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validateLocalDatabaseUrl,validateLocalPostgresAdminUrl,validateDesktopRequest,isLocalAuthTransitionPath} from './config.mjs';
import {createCloudClient} from './cloud-client.mjs';
import {createSyncCoordinator} from './sync-coordinator.mjs';
import {verifyCoreLocalSchema} from './schema-preflight.mjs';
import {createLocalPostgresBackup,verifyLocalPostgresBackup} from './local-postgres-backup.mjs';
import {restoreLocalPostgresBackup,discardLocalPostgresRestore} from './local-postgres-restore.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const dev=!app.isPackaged&&process.env.SMD_DESKTOP_DEV==='1';
const testModeAtBoot=process.env.SMD_TEST_MODE==='1';
const apiModule=()=>dev?path.resolve(here,'../../api/src/server.mjs'):
  path.join(app.getAppPath(),'api/src/server.mjs');
let window=null,service=null,message='',closing=false,syncCoordinator=null,syncInitPromise=null;
let setupInProgress=false,connectedDatabaseUrl=null,backupInProgress=false,restoreInProgress=false,restoreActivated=false,quitAfterBackup=false;
let desktopAuthEpoch=0;
const settingsPath=()=>path.join(app.getPath('userData'),'local-database.v1.json');
const pendingRestorePath=()=>path.join(app.getPath('userData'),'pending-local-restore.v1.json');
const previousDatabasePath=()=>path.join(app.getPath('userData'),'previous-local-database.v1.json');
async function savePreviousDatabaseUrl(value){
 const validated=validateLocalDatabaseUrl(value);
 if(!safeStorage.isEncryptionAvailable())throw Error('Windows secure storage is unavailable');
 const file=previousDatabasePath(),temp=file+'.pending';
 await fs.mkdir(path.dirname(file),{recursive:true});
 try{
  await fs.writeFile(temp,JSON.stringify({version:1,
   ciphertext:safeStorage.encryptString(validated).toString('base64')}),{mode:0o600});
  await fs.rename(temp,file);
 }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
}
async function loadPreviousDatabaseUrl(){
 let raw;
 try{raw=JSON.parse(await fs.readFile(previousDatabasePath(),'utf8'));}
 catch(error){if(error.code==='ENOENT')return null;throw Error('Previous database recovery settings are unreadable');}
 if(raw?.version!==1||typeof raw.ciphertext!=='string')
  throw Error('Previous database recovery settings are invalid');
 if(!safeStorage.isEncryptionAvailable())throw Error('Windows secure storage is unavailable');
 try{return validateLocalDatabaseUrl(safeStorage.decryptString(Buffer.from(raw.ciphertext,'base64')));}
 catch{throw Error('Previous database settings cannot be decrypted by this Windows user');}
}
async function clearPreviousDatabaseUrl(){
 await fs.rm(previousDatabasePath(),{force:true});
}

async function savePendingRestoreUrl(value){
 const validated=validateLocalDatabaseUrl(value);
 const databaseName=decodeURIComponent(new URL(validated).pathname.slice(1));
 if(!/^smd_restore_stage_[0-9a-f]{32}$/.test(databaseName))
  throw Error('Only a generated SMD staging database can be saved for activation');
 if(!safeStorage.isEncryptionAvailable())throw Error('Windows secure storage is unavailable');
 const file=pendingRestorePath(),temp=file+'.pending';
 await fs.mkdir(path.dirname(file),{recursive:true});
 try{
  await fs.writeFile(temp,JSON.stringify({version:1,
   ciphertext:safeStorage.encryptString(validated).toString('base64')}),{mode:0o600});
  await fs.rename(temp,file);
 }finally{await fs.rm(temp,{force:true}).catch(()=>{});}
}
async function loadPendingRestoreUrl(){
 let raw;
 try{raw=JSON.parse(await fs.readFile(pendingRestorePath(),'utf8'));}
 catch(error){if(error.code==='ENOENT')return null;throw Error('Staged restore settings are unreadable');}
 if(raw?.version!==1||typeof raw.ciphertext!=='string')
  throw Error('Staged restore settings are invalid');
 if(!safeStorage.isEncryptionAvailable())
  throw Error('Windows secure storage is unavailable');
 try{return validateLocalDatabaseUrl(safeStorage.decryptString(Buffer.from(raw.ciphertext,'base64')));}
 catch{throw Error('Staged restore settings cannot be decrypted by this Windows user');}
}
async function clearPendingRestore(){
 await fs.rm(pendingRestorePath(),{force:true});
}
function checkSender(e){
 if(!window||e.sender!==window.webContents||e.senderFrame!==window.webContents.mainFrame)
   throw Error('Untrusted desktop window');
}
function readableError(err){
 if(err?.code)return 'Local database connection failed. Check that PostgreSQL is running and the credentials are correct.';
 return err instanceof Error?err.message:'Local desktop setup failed';
}
async function storedUrl(){
 let raw;try{raw=JSON.parse(await fs.readFile(settingsPath(),'utf8'))}
 catch(e){if(e.code==='ENOENT')return null;throw Error('Saved database settings are unreadable')}
 if(raw?.version!==1||typeof raw.ciphertext!=='string')throw Error('Unsupported saved database settings');
 if(!safeStorage.isEncryptionAvailable())throw Error('Windows secure storage is unavailable');
 try{return validateLocalDatabaseUrl(safeStorage.decryptString(Buffer.from(raw.ciphertext,'base64')))}
 catch{throw Error('Saved settings cannot be decrypted by this Windows user')}
}
async function saveUrl(value){
 if(!safeStorage.isEncryptionAvailable())throw Error('Windows secure storage is unavailable');
 const file=settingsPath(),temp=file+'.pending';
 await fs.mkdir(path.dirname(file),{recursive:true});
 try{
  await fs.writeFile(temp,JSON.stringify({version:1,ciphertext:safeStorage.encryptString(value).toString('base64')}),{mode:0o600});
  await fs.rename(temp,file);
 }finally{await fs.rm(temp,{force:true}).catch(()=>{})}
}
async function verifyLocalSchema(url){
 // Check ALL core tables and immutable business history, not merely presence
 // of the organisation and manufacturing modules.
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({connectionString:url,max:1,connectionTimeoutMillis:4000,statement_timeout:5000});
 try{
  await verifyCoreLocalSchema(pool);
 }finally{await pool.end()}
}
async function startLocalService(url){
 if(service)return;
 validateLocalDatabaseUrl(url);
 await verifyLocalSchema(url);
 process.env.DATABASE_URL=url;
 process.env.SMD_ALLOWED_ORIGIN='http://127.0.0.1:5173';
 process.env.SMD_EMBEDDED_MODE='1';
 delete process.env.SMD_TEST_MODE;
 // Fastify runs embedded. No HTTP listener or hosted web service.
 const {app:api,db}=await import(pathToFileURL(apiModule()).href);
 await api.ready();
 service={api,db};
 connectedDatabaseUrl=url;
}
async function showSetup(text){
 message=String(text||'Connect to a local SMD PostgreSQL database.');
 await window.loadFile(path.join(here,'setup.html'));
}
async function showOperator(){
 if(dev)await window.loadURL('http://127.0.0.1:5173');
 else await window.loadFile(path.join(app.getAppPath(),'ui/index.html'));
}
function createWindow(){
 window=new BrowserWindow({
  width:1400,height:880,minWidth:960,minHeight:650,show:false,
  title:'SMD Jewellery ERP',backgroundColor:'#f4f6f8',
  webPreferences:{
   preload:path.join(here,'preload.cjs'),contextIsolation:true,nodeIntegration:false,
   sandbox:true,webviewTag:false,webSecurity:true
  }
 });
 window.once('ready-to-show',()=>window?.show());
 window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 window.webContents.on('will-navigate',event=>event.preventDefault());
 window.webContents.on('will-attach-webview',event=>event.preventDefault());
 window.on('closed',()=>{window=null});
}
async function cloudSettings(){
 const filename=dev?
  path.resolve(here,'../../../cloud/smd-cloud-public.json'):
  path.join(app.getAppPath(),'cloud-config.json');
 try{return JSON.parse(await fs.readFile(filename,'utf8'));}
 catch(e){if(e.code==='ENOENT')return null;throw new Error('Cloud configuration is invalid');}
}
async function localPrincipal(localToken){
 if(!service||typeof localToken!=='string'||!/^[a-f0-9]{64}$/.test(localToken))
  throw new Error('Sign in locally before connecting Supabase');
 const result=await service.api.inject({
  method:'GET',url:'/v1/auth/me',
  headers:{authorization:'Bearer '+localToken}
 });
 if(result.statusCode!==200)throw new Error('Local session expired; sign in again');
 const profile=result.json();
 if(!profile.user_id||!profile.organisation_id||!profile.email)
  throw new Error('Local operator identity is unavailable');
 return profile;
}
async function syncEngine(){
 if(!service)throw new Error('Local database unavailable');
 if(syncCoordinator)return syncCoordinator;
 if(syncInitPromise)return syncInitPromise;
 // Publish a single in-flight initialization promise before awaiting settings.
 const promise=(async()=>{
  const config=await cloudSettings();
  if(!config)throw new Error('SMD Supabase sync is not configured');
  const current=service;
  if(!current)throw new Error('Local service closed during cloud setup');
  const coordinator=createSyncCoordinator({
   db:current.db,cloud:createCloudClient(config),
   // Production EXEs never enable the financial/stock pilot implicitly.
   enablePilotStock:dev&&process.env.SMD_ENABLE_CLOUD_STOCK_PILOT==='1'
  });
  if(current!==service)throw new Error('Local service changed during cloud setup');
  return coordinator;
 })();
 syncInitPromise=promise;
 try{
  const result=await promise;
  if(!syncCoordinator)syncCoordinator=result;
  return syncCoordinator;
 }finally{if(syncInitPromise===promise)syncInitPromise=null;}
}
function installMenu(){
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'SMD',submenu:[
    {label:'About SMD ERP',click:()=>dialog.showMessageBox(window,{
      type:'info',title:'SMD Jewellery ERP',message:'SMD Jewellery ERP — Desktop Preview',
      detail:'Locally operated development build. Not approved for live financial stock.'})},
    {type:'separator'},{role:'quit'}]},
  {label:'Edit',submenu:[{role:'undo'},{role:'redo'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
  {label:'View',submenu:[{role:'zoomIn'},{role:'zoomOut'},{role:'resetZoom'}]}
 ]));
}
ipcMain.handle('smd:status',e=>{checkSender(e);return {ready:!!service,message}});
ipcMain.handle('smd:configure',async(e,connection)=>{
 checkSender(e);
 // Reserve before the first await: no two setup submissions may select
 // different databases while a previous setup is still in progress.
 if(setupInProgress)return {ok:false,error:'Database setup is already in progress'};
 setupInProgress=true;
 try{
  if(service){
   if(typeof connection==='string'&&connection.length&&
     validateLocalDatabaseUrl(connection)!==connectedDatabaseUrl)
    return {ok:false,error:'A different database is already connected. Restart SMD to change it.'};
   // Failed UI loading is retryable without replacing the database service.
   if(connectedDatabaseUrl)await saveUrl(connectedDatabaseUrl);
   await showOperator();
   message='';
   return {ok:true,reused:true};
  }
  const url=validateLocalDatabaseUrl(connection);
  await startLocalService(url);
  await saveUrl(url);
  message='';
  await showOperator();
  return {ok:true,reused:false};
 }catch(err){return {ok:false,error:readableError(err)}}
 finally{setupInProgress=false;}
});
ipcMain.handle('smd:backup:create',async(e,input)=>{
 checkSender(e);
 if(!service||!connectedDatabaseUrl)
  throw Error('The local SMD database is not connected');
 if(backupInProgress||restoreInProgress)throw Error('Another database backup or restore operation is already in progress');
 if(testModeAtBoot||process.env.SMD_TEST_MODE==='1'||
   (process.env.SMD_TEST_DATABASE_URL&&connectedDatabaseUrl===process.env.SMD_TEST_DATABASE_URL))
  throw Error('Backups are disabled for disposable test databases');
 const principal=await localPrincipal(input?.localToken);
 if(principal.role!=='ADMIN')
  throw Error('Only an organisation administrator can create a database backup');
 if(typeof input?.passphrase!=='string')
  throw Error('Enter a separate recovery passphrase');
 backupInProgress=true;
 try{
  const stamp=new Date().toISOString().replace(/[:.]/g,'-');
  const selection=await dialog.showSaveDialog(window,{
   title:'Create encrypted SMD database backup',
   buttonLabel:'Save encrypted backup',
   defaultPath:path.join(app.getPath('documents'),'SMD-ERP-'+stamp+'.smdbackup'),
   filters:[{name:'SMD encrypted database backup',extensions:['smdbackup']}],
   showOverwriteConfirmation:false
  });
  if(selection.canceled||!selection.filePath)return {cancelled:true};
  const saved=await createLocalPostgresBackup({
   databaseUrl:connectedDatabaseUrl,
   targetPath:path.extname(selection.filePath).toLowerCase()==='.smdbackup'
    ?selection.filePath:selection.filePath+'.smdbackup',
   passphrase:input.passphrase
  });
  return {
   saved:true,filename:path.basename(saved.path),
   bytes:saved.bytes,sourceBytes:saved.sourceBytes,format:saved.format
  };
 }finally{
  backupInProgress=false;
  if(quitAfterBackup){quitAfterBackup=false;app.quit();}
 }
});
ipcMain.handle('smd:backup:verify',async(e,input)=>{
 checkSender(e);
 if(backupInProgress||restoreInProgress)throw Error('Another database backup or restore operation is already in progress');
 if(typeof input?.passphrase!=='string')
  throw Error('Enter the recovery phrase for this backup');
 backupInProgress=true;
 try{
  const selection=await dialog.showOpenDialog(window,{
   title:'Verify an encrypted SMD database backup',
   buttonLabel:'Verify backup',
   properties:['openFile'],
   filters:[{name:'SMD encrypted database backup',extensions:['smdbackup']}]
  });
  if(selection.canceled||!selection.filePaths?.[0])return {cancelled:true};
  const verified=await verifyLocalPostgresBackup({
   backupPath:selection.filePaths[0],
   passphrase:input.passphrase
  });
  return {
   verified:true,filename:path.basename(selection.filePaths[0]),
   entries:verified.entries,sourceBytes:verified.sourceBytes,
   format:verified.format
  };
 }finally{
  backupInProgress=false;
  if(quitAfterBackup){quitAfterBackup=false;app.quit();}
 }
});
ipcMain.handle('smd:backup:restore-stage',async(e,input)=>{
 checkSender(e);
 if(backupInProgress||restoreInProgress)
  throw Error('Another database backup or restore operation is already in progress');
 restoreInProgress=true;
 try{
  if(testModeAtBoot||process.env.SMD_TEST_MODE==='1')
   throw Error('Database restore is disabled in disposable test mode');
  if(!safeStorage.isEncryptionAvailable())
   throw Error('Windows secure storage is required before creating a staging restore');
  if(typeof input?.passphrase!=='string')
   throw Error('Enter the recovery phrase for this backup');
  if(await loadPendingRestoreUrl())
   throw Error('A verified staging database is already waiting for activation');
  let applicationDatabaseUrl;
  if(service){
   const principal=await localPrincipal(input?.localToken);
   if(principal.role!=='ADMIN')
    throw Error('Only a local organisation administrator can stage a restore');
   applicationDatabaseUrl=connectedDatabaseUrl;
  }else{
   applicationDatabaseUrl=validateLocalDatabaseUrl(input?.applicationDatabaseUrl);
  }
  if(process.env.SMD_TEST_DATABASE_URL&&
     applicationDatabaseUrl===process.env.SMD_TEST_DATABASE_URL)
   throw Error('Database restore is disabled for disposable test databases');
  const adminDatabaseUrl=validateLocalPostgresAdminUrl(input?.adminDatabaseUrl);
  const selection=await dialog.showOpenDialog(window,{
   title:'Restore an encrypted SMD backup into a new staging database',
   buttonLabel:'Verify & restore to staging',
   properties:['openFile'],
   filters:[{name:'SMD encrypted database backup',extensions:['smdbackup']}]
  });
  if(selection.canceled||!selection.filePaths?.[0])return {cancelled:true};
  const restored=await restoreLocalPostgresBackup({
   adminDatabaseUrl,applicationDatabaseUrl,
   backupPath:selection.filePaths[0],passphrase:input.passphrase
  });
  try{await savePendingRestoreUrl(restored.databaseUrl);}
  catch(error){
   let cleanup='The staging database was removed.';
   try{
    await discardLocalPostgresRestore({
     adminDatabaseUrl,stagedDatabaseUrl:restored.databaseUrl
    });
   }catch(cleanupError){
    cleanup='Staging database cleanup failed; do not use '+restored.databaseName+
     '. '+String(cleanupError?.message||cleanupError);
   }
   throw Error('The restored staging database '+restored.databaseName+
    ' passed schema checks, but its protected activation record could not be saved. '+
    cleanup+' '+String(error?.message||error));
  }
  return {staged:true,databaseName:restored.databaseName,
   entries:restored.entries,sourceBytes:restored.sourceBytes,
   schema:restored.schema};
 }finally{
  restoreInProgress=false;
  if(quitAfterBackup){quitAfterBackup=false;app.quit();}
 }
});
ipcMain.handle('smd:backup:restore-pending',e=>{
 checkSender(e);
 return loadPendingRestoreUrl().then(value=>value?{
  available:true,databaseName:decodeURIComponent(new URL(value).pathname.slice(1))
 }:{available:false});
});
ipcMain.handle('smd:backup:restore-activate',async(e,input)=>{
 checkSender(e);
 if(testModeAtBoot||process.env.SMD_TEST_MODE==='1')
  throw Error('Database restore activation is disabled in disposable test mode');
 if(backupInProgress||restoreInProgress)
  throw Error('Another database backup or restore operation is already in progress');
 restoreInProgress=true;
 try{
  if(input?.acknowledgedSchemaOnly!==true)
   throw Error('Acknowledge that schema preflight is not full business-ledger validation before activation');
  if(service){
   const principal=await localPrincipal(input?.localToken);
   if(principal.role!=='ADMIN')
    throw Error('Only a local organisation administrator can activate a restored database');
  }
  const stagedUrl=await loadPendingRestoreUrl();
  if(!stagedUrl)throw Error('There is no verified staging database to activate');
  const stagedName=decodeURIComponent(new URL(stagedUrl).pathname.slice(1));
  if(!/^smd_restore_stage_[0-9a-f]{32}$/.test(stagedName))
   throw Error('Staged restore target is not a generated SMD staging database');
  await verifyLocalSchema(stagedUrl);
  // Keep the previous connection encrypted so an administrator can switch
  // back if the restored copy fails operational review. Its database is never
  // passed to pg_restore and is never modified by this workflow.
  const previousUrl=service?connectedDatabaseUrl:await storedUrl();
  if(previousUrl&&previousUrl!==stagedUrl)await savePreviousDatabaseUrl(previousUrl);
  await saveUrl(stagedUrl);
  await clearPendingRestore().catch(()=>{});
  restoreActivated=true;
  return {activated:true,restartRequired:true,
   databaseName:decodeURIComponent(new URL(stagedUrl).pathname.slice(1))};
 }finally{
  restoreInProgress=false;
  if(quitAfterBackup){quitAfterBackup=false;app.quit();}
 }
});
ipcMain.handle('smd:backup:restore-discard',async(e,input)=>{
 checkSender(e);
 if(testModeAtBoot||process.env.SMD_TEST_MODE==='1')
  throw Error('Staging database discard is disabled in disposable test mode');
 if(backupInProgress||restoreInProgress)
  throw Error('Another database backup or restore operation is already in progress');
 if(input?.acknowledgedDiscard!==true)
  throw Error('Confirm that you want to discard the unused staging database');
 restoreInProgress=true;
 try{
  if(service){
   const principal=await localPrincipal(input?.localToken);
   if(principal.role!=='ADMIN')
    throw Error('Only a local organisation administrator can discard a staging database');
  }
  const stagedUrl=await loadPendingRestoreUrl();
  if(!stagedUrl)throw Error('There is no pending staging database to discard');
  const activeUrl=service?connectedDatabaseUrl:await storedUrl();
  if(activeUrl===stagedUrl)
   throw Error('The staging database is currently the active connection and cannot be discarded');
  const adminDatabaseUrl=validateLocalPostgresAdminUrl(input?.adminDatabaseUrl);
  const result=await discardLocalPostgresRestore({
   adminDatabaseUrl,stagedDatabaseUrl:stagedUrl
  });
  await clearPendingRestore();
  return {discarded:true,missing:result.missing===true,databaseName:result.databaseName};
 }finally{
  restoreInProgress=false;
  if(quitAfterBackup){quitAfterBackup=false;app.quit();}
 }
});
ipcMain.handle('smd:backup:restore-previous',e=>{
 checkSender(e);
 return loadPreviousDatabaseUrl().then(value=>value?{
  available:true,databaseName:decodeURIComponent(new URL(value).pathname.slice(1))
 }:{available:false});
});
ipcMain.handle('smd:backup:restore-rollback',async(e,input)=>{
 checkSender(e);
 if(testModeAtBoot||process.env.SMD_TEST_MODE==='1')
  throw Error('Database rollback is disabled in disposable test mode');
 if(backupInProgress||restoreInProgress)
  throw Error('Another database backup or restore operation is already in progress');
 if(input?.acknowledgedRollback!==true)
  throw Error('Confirm that you want to reconnect to the previous database');
 restoreInProgress=true;
 try{
  if(service){
   const principal=await localPrincipal(input?.localToken);
   if(principal.role!=='ADMIN')
    throw Error('Only a local organisation administrator can switch back to the previous database');
  }
  const previousUrl=await loadPreviousDatabaseUrl();
  if(!previousUrl)throw Error('No previous database connection is available');
  await verifyLocalSchema(previousUrl);
  await saveUrl(previousUrl);
  await clearPreviousDatabaseUrl().catch(()=>{});
  restoreActivated=true;
  return {rolledBack:true,restartRequired:true,
   databaseName:decodeURIComponent(new URL(previousUrl).pathname.slice(1))};
 }finally{
  restoreInProgress=false;
  if(quitAfterBackup){quitAfterBackup=false;app.quit();}
 }
});
ipcMain.handle('smd:backup:restore-restart',e=>{
 checkSender(e);
 if(!restoreActivated)throw Error('Activate a verified staging database before restarting');
 app.relaunch();
 app.exit(0);
 return {restarting:true};
});
ipcMain.handle('smd:sync:status',async(e,localToken)=>{
 checkSender(e);
 const local=await localPrincipal(localToken);
 const config=await cloudSettings();
 if(!config)return {configured:false,connected:false,auditOnly:true,
  message:'Cloud sync needs the signed desktop public configuration'};
 try{return {configured:true,...await (await syncEngine()).status(local)}}
 catch{return {configured:true,connected:false,auditOnly:true,
  message:'Local sync migration 006 is required; this is not a full stock sync'};}
});
ipcMain.handle('smd:sync:connect',async(e,input)=>{
 checkSender(e);
 const expectedAuthEpoch=desktopAuthEpoch;
 const assertLocalSession=()=>{
  if(expectedAuthEpoch!==desktopAuthEpoch)
   throw new Error('Local operator changed during cloud pairing');
 };
 const local=await localPrincipal(input?.localToken);
 assertLocalSession();
 if(typeof input?.email!=='string'||typeof input?.password!=='string'||
    input.email.length>254||input.password.length>1024)
   throw new Error('Invalid Supabase sign-in fields');
 const engine=await syncEngine();
 assertLocalSession();
 const result=await engine.link(local,{email:input.email,password:input.password});
 if(expectedAuthEpoch!==desktopAuthEpoch){
  // The completed remote login already minted an Auth session.
  // Clearing local tokens here would abandon that remote session.
  // Require confirmed local-scope revocation or preserve the original
  // pairing so the operator can explicitly retry secure sign-out.
  const logout=await engine.revokeCurrent();
  if(!logout?.revoked)
   throw Error('Local operator changed; cloud session revocation not confirmed');
  throw new Error('Local operator changed during cloud pairing; cloud session revoked');
 }
 return result;
});
ipcMain.handle('smd:sync:run',async(e,localToken)=>{
 checkSender(e);
 const local=await localPrincipal(localToken);
 const engine=await syncEngine();
 const s=await engine.status(local);
 if(!s.connected)throw new Error('Connect the matching cloud operator account first');
 return engine.syncOnce();
});
ipcMain.handle('smd:sync:verify-pilot-mirror',async(e,localToken)=>{
  checkSender(e);
  if(!dev||process.env.SMD_ENABLE_CLOUD_STOCK_PILOT!=='1')
    throw new Error('Canonical stock audit is available only in SMD developer builds');
  const authenticatedEpoch=desktopAuthEpoch;
  const local=await localPrincipal(localToken);
  if(authenticatedEpoch!==desktopAuthEpoch)
    throw new Error('Local account changed while starting cloud audit');
  const engine=await syncEngine();
  if(authenticatedEpoch!==desktopAuthEpoch)
    throw new Error('Local account changed while preparing cloud audit');
  const verified=await engine.verifyPilotMirror(local);
  if(authenticatedEpoch!==desktopAuthEpoch)
    throw new Error('Local account changed during cloud audit');
  return verified;
});
ipcMain.handle('smd:sync:disconnect',async(e,localToken)=>{
 checkSender(e);
 const local=await localPrincipal(localToken);
 if(!syncCoordinator)return {ok:true};
 const s=await syncCoordinator.status(local);
 if(!s.connected&&!s.pendingCloudSignOut)
  throw new Error('Cloud connection belongs to another local operator');
 const revoked=await syncCoordinator.revokeCurrent();
 if(!revoked.revoked)throw new Error('Cloud session revocation was not confirmed');
 return {ok:true,revoked:true};
});
ipcMain.handle('smd:stock-pilot:command',async(e,input)=>{
 checkSender(e);
 if(!dev||process.env.SMD_ENABLE_CLOUD_STOCK_PILOT!=='1')
  throw new Error('Cloud stock command pilot is restricted to development builds');
 const authEpoch=desktopAuthEpoch;
 const local=await localPrincipal(input?.localToken);
 if(authEpoch!==desktopAuthEpoch)throw new Error('Local operator switched');
 if(!input||typeof input.operationId!=='string'||
    typeof input.command!=='object'||!input.command||Array.isArray(input.command)||
    !['RECEIVE','RELOCATE'].includes(input.command.kind)||
    JSON.stringify(input.command).length>4096)
  throw new Error('Invalid cloud stock pilot command');
 const engine=await syncEngine();
 if(authEpoch!==desktopAuthEpoch)throw new Error('Local operator switched');
 const state=await engine.status(local);
 if(!state.pilotProjectionEnabled)
  throw new Error('Cloud stock command pilot is disabled');
 // A previously paired local operator may queue a request while disconnected.
 // This does not update inventory; the authenticated cloud RPC must accept it.
 const result=await engine.queuePilotCommand(local,input.operationId,input.command);
 if(authEpoch!==desktopAuthEpoch)
  throw new Error('Operator switched after queuing; inspect the pending operation ID');
 return result;
});
ipcMain.handle('smd:request',async(e,data)=>{
 checkSender(e);
 if(!service)throw Error('The local SMD service is not connected');
 const p=validateDesktopRequest(data),headers={};
 if(p.authorization)headers.authorization='Bearer '+p.authorization;
 if(p.idempotencyKey)headers['idempotency-key']=p.idempotencyKey;
 if(p.body!==null)headers['content-type']='application/json';
 // The cloud pairing must be invalidated BEFORE awaiting any local
 // account switch, not after it has already completed.
 if(isLocalAuthTransitionPath(p.path)){
   // On logout/account switch, revoke the paired Auth session first.
   // Offline failure must not be mistaken for confirmed server sign-out.
   if(syncCoordinator){
    const logout=await syncCoordinator.revokeCurrent();
    if(!logout.revoked&&logout.reason!=='NO_PAIRED_CLOUD_SESSION')
     throw new Error('Cloud Auth revocation was not confirmed');
   }
   desktopAuthEpoch++;
   syncCoordinator?.disconnect();
 }
 const result=await service.api.inject({
  method:p.method,url:p.path,headers,...(p.body!==null?{payload:p.body}:{})
 });
 let value;try{value=result.json()}catch{value={error:'Invalid local service response'}}
 return {statusCode:result.statusCode,data:value};
});
app.whenReady().then(async()=>{
 app.setAppUserModelId('in.smd.jewellery.erp');
 session.defaultSession.setPermissionRequestHandler((_wc,_name,cb)=>cb(false));
 session.defaultSession.setPermissionCheckHandler(()=>false);
 installMenu();createWindow();
 setupInProgress=true;
 try{
  await showSetup('Checking the local database…');
  const url=dev&&process.env.DATABASE_URL?
    validateLocalDatabaseUrl(process.env.DATABASE_URL):await storedUrl();
  if(!url){await showSetup('First-time setup: connect to PostgreSQL on this Windows computer.');return}
  await startLocalService(url);
  await showOperator();
 }catch(e){await showSetup(readableError(e))}
 finally{setupInProgress=false;}
}).catch(e=>{dialog.showErrorBox('Desktop startup failed',readableError(e));app.quit()});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',e=>{
 if(backupInProgress||restoreInProgress){
  e.preventDefault();quitAfterBackup=true;
  if(window&&!window.isDestroyed())void dialog.showMessageBox(window,{
   type:'info',title:'Encrypted archive operation in progress',
   message:'SMD will close after the current archive operation finishes.',
   detail:'The encrypted archive is being created or verified. The application will wait before closing.'
  }).catch(()=>{});
  return;
 }
 if(!service||closing)return;
 e.preventDefault();closing=true;
 const old=service;service=null;
 const linkedCloud=syncCoordinator;syncCoordinator=null;syncInitPromise=null;
 // On OS shutdown/offline the remote Auth session may remain active.
 // Attempt server revocation before clearing local credentials and exit.
 const revoke=linkedCloud?linkedCloud.revokeCurrent()
  .catch(()=>{
   // An offline OS shutdown cannot prove that server logout occurred.
   // Never call a local-only disconnect and label it secure revocation.
   // Durable encrypted pending-revocation recovery is a P0 release gate.
   console.error('Cloud Auth sign-out unverified during desktop shutdown');
  }):Promise.resolve();
 Promise.allSettled([revoke,old.api.close(),old.db.end()]).then(()=>app.quit());
});
