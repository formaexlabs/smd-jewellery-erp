import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/BackupWorkbench.jsx',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');

test('local backup screen requires an ADMIN role and the native desktop bridge',()=>{
 assert.match(source,/const isAdmin=principal\?\.role==='ADMIN'/);
 assert.match(source,/window\.smdDesktop\.createLocalBackup/);
 assert.match(source,/if\(!isAdmin\)/);
 assert.match(source,/localToken:token,passphrase/);
 assert.match(app,/active==='backups'&&isAdmin\?<BackupWorkbench/);
 assert.match(app,/\(id==='settings'\|\|id==='backups'\)&&!isAdmin/);
});
test('recovery phrase is confirmed, byte-limited, and cleared after IPC completes',()=>{
 assert.match(source,/new TextEncoder\(\)\.encode\(passphrase\)\.length/);
 assert.match(source,/byteLength<16\|\|byteLength>1024/);
 assert.match(source,/passphrase!==confirmation/);
 assert.match(source,/setPassphrase\(''\);setConfirmation\(''\);/);
 assert.match(source,/autoComplete="new-password"/);
});
test('screen does not claim cloud upload, restore, or scheduling are complete',()=>{
 assert.match(source,/No stock or accounting data is uploaded to Vercel or Supabase/);
 assert.match(source,/Staged restore preview/);
 assert.match(source,/never stores this phrase/);
 assert.match(source,/[Nn]o backup file was created/);
});


test('restore stages a new database and requires a separate administrator activation',()=>{
 assert.match(source,/window\.smdDesktop\.restoreLocalBackup/);
 assert.match(source,/if\(!isAdmin\)/);
 assert.match(source,/localToken:token,adminDatabaseUrl,passphrase/);
 assert.match(source,/Verified staging database/);
 assert.match(source,/current database is never the restore target/);
 assert.match(source,/window\.smdDesktop\.activateLocalRestore/);
 assert.match(source,/window\.smdDesktop\.restartAfterRestore/);
 assert.match(source,/Activate restored copy & restart/);
 assert.match(source,/restoreAcknowledged/);
 assert.match(source,/acknowledgedSchemaOnly:true/);
 assert.match(source,/Full metal, stone, journal and cross-module ledger reconciliation is still required/);
 assert.match(source,/pendingPreviousDatabase/);
 assert.match(source,/rollbackPreviousDatabase/);
 assert.match(source,/Switch back & restart/);
 assert.match(source,/rollbackAcknowledged/);
 assert.match(source,/setAdminDatabaseUrl\(''\)/);
 assert.match(source,/discardLocalRestore/);
 assert.match(source,/discardAcknowledged/);
 assert.match(source,/Discard unused staging database/);
});
test('backup verification is available before sign-in and never modifies a database',()=>{
 assert.match(source,/export function BackupVerification/);
 assert.match(source,/window\.smdDesktop\.verifyLocalBackup\(\{passphrase\}\)/);
 assert.match(source,/Available from first-run setup and before sign-in/);
 assert.match(source,/without connecting to/);
 assert.match(source,/Nothing was restored/);
 assert.match(app,/import BackupWorkbench,\{BackupVerification\}/);
 assert.match(app,/<BackupVerification compact\/>/);
});
