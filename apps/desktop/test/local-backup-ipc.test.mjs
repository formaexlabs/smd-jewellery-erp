import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../src/main.mjs',import.meta.url),'utf8');
const bridge=readFileSync(new URL('../src/preload.cjs',import.meta.url),'utf8');
const backup=readFileSync(new URL('../src/local-postgres-backup.mjs',import.meta.url),'utf8');
const restore=readFileSync(new URL('../src/local-postgres-restore.mjs',import.meta.url),'utf8');
const setup=readFileSync(new URL('../src/setup.html',import.meta.url),'utf8');
const setupScript=readFileSync(new URL('../src/setup.js',import.meta.url),'utf8');

test('native backup IPC is bound to the live local administrator and native save dialog',()=>{
 assert.match(source,/ipcMain\.handle\('smd:backup:create'/);
 assert.match(source,/const principal=await localPrincipal\(input\?\.localToken\)/);
 assert.match(source,/if\(principal\.role!=='ADMIN'\)/);
 assert.match(source,/dialog\.showSaveDialog\(window/);
 assert.match(source,/createLocalPostgresBackup\(/);
 assert.match(source,/process\.env\.SMD_TEST_MODE==='1'/);
 assert.match(bridge,/createLocalBackup:input=>ipcRenderer\.invoke\('smd:backup:create',input\)/);
});
test('application exit is deferred while a backup or restore operation is active',()=>{
 assert.match(source,/if\(backupInProgress\|\|restoreInProgress\)\{\s*e\.preventDefault\(\);quitAfterBackup=true/);
 assert.match(source,/if\(quitAfterBackup\)\{quitAfterBackup=false;app\.quit\(\);\}/);
});
test('pg_dump uses a local-only database URL and never places the password in argv',()=>{
 assert.match(backup,/validateLocalDatabaseUrl\(databaseUrl\)/);
 assert.match(backup,/PGPASSWORD:password/);
 assert.match(backup,/--format=custom/);
 assert.match(backup,/--no-owner/);
 assert.match(backup,/--no-acl/);
 assert.match(backup,/--no-password/);
 assert.match(backup,/--file=-/);
 assert.match(backup,/encryptBackupStream\(child\.stdout/);
 assert.doesNotMatch(backup,/shell:\s*true/);
 assert.doesNotMatch(backup,/DATABASE_URL:/);
});
test('failed pg_dump completion prevents publication and terminates its child process',()=>{
 assert.match(backup,/validateComplete:\(\)=>completed/);
 assert.match(backup,/processFailure\|\|error/);
 assert.match(backup,/child\.kill\(\)/);
});


test('offline archive verification is read-only and does not require a database login',()=>{
 assert.match(source,/ipcMain\.handle\('smd:backup:verify'/);
 assert.match(source,/dialog\.showOpenDialog\(window/);
 assert.match(source,/verifyLocalPostgresBackup\(/);
 assert.doesNotMatch(source.slice(source.indexOf("ipcMain.handle('smd:backup:verify'"),source.indexOf("ipcMain.handle('smd:backup:restore-stage'")),/localPrincipal|connectedDatabaseUrl|service\./);
 assert.match(bridge,/verifyLocalBackup:input=>ipcRenderer\.invoke\('smd:backup:verify',input\)/);
 const verifier=backup.slice(backup.indexOf('export async function verifyLocalPostgresBackup'));
 assert.match(verifier,/spawnImpl\('pg_restore',\['--list'\]/);
 assert.match(verifier,/decryptBackupStream\(backupPath,passphrase,child\.stdin/);
 assert.doesNotMatch(verifier,/--dbname|--create|--clean/);
});
test('restore IPC is local-only, administrator-gated and activates only a verified staging database',()=>{
 assert.match(source,/ipcMain\.handle\('smd:backup:restore-stage'/);
 assert.match(source,/validateLocalPostgresAdminUrl/);
 assert.match(source,/restoreLocalPostgresBackup\(/);
 assert.match(source,/savePendingRestoreUrl\(restored\.databaseUrl\)/);
 assert.match(source,/A verified staging database is already waiting for activation/);
 assert.match(source,/ipcMain\.handle\('smd:backup:restore-activate'/);
 assert.match(source,/await verifyLocalSchema\(stagedUrl\)/);
 assert.match(source,/acknowledgedSchemaOnly!==true/);
 assert.match(source,/savePreviousDatabaseUrl\(previousUrl\)/);
 assert.match(source,/previous-local-database\.v1\.json/);
 assert.match(source,/safeStorage\.encryptString\(validated\)/);
 assert.match(source,/safeStorage\.decryptString/);
 assert.match(source,/ipcMain\.handle\('smd:backup:restore-previous'/);
 assert.match(source,/ipcMain\.handle\('smd:backup:restore-rollback'/);
 assert.match(source,/ipcMain\.handle\('smd:backup:restore-discard'/);
 assert.match(source,/acknowledgedDiscard!==true/);
 assert.match(source,/activeUrl===stagedUrl/);
 assert.match(source,/discardLocalPostgresRestore\(/);
 assert.match(bridge,/discardLocalRestore:input=>ipcRenderer\.invoke\('smd:backup:restore-discard',input\)/);
 assert.match(source,/acknowledgedRollback!==true/);
 assert.match(source,/await verifyLocalSchema\(previousUrl\)/);
 assert.match(bridge,/rollbackPreviousDatabase:input=>ipcRenderer\.invoke\('smd:backup:restore-rollback',input\)/);
 assert.match(source,/smd_restore_stage_/);
 assert.match(source,/app\.relaunch\(\)/);
 assert.match(source,/restoreInProgress/);
 assert.match(source,/Database restore is disabled in disposable test mode/);
 assert.match(source,/Database restore activation is disabled in disposable test mode/);
 assert.match(source,/Database rollback is disabled in disposable test mode/);
 assert.match(bridge,/restoreLocalBackup:input=>ipcRenderer\.invoke\('smd:backup:restore-stage',input\)/);
 assert.match(bridge,/activateLocalRestore:input=>ipcRenderer\.invoke\('smd:backup:restore-activate',input\)/);
 assert.doesNotMatch(restore,/--clean|--create/);
 assert.match(restore,/--single-transaction/);
 assert.match(restore,/DROP DATABASE/);
});
test('first-run setup exposes restore when the original local database is unavailable',()=>{
 assert.match(setup,/id="restore-stage-form"/);
 assert.match(setup,/id="restore-admin-url"/);
 assert.match(setup,/id="restore-app-url"/);
 assert.match(setup,/id="restore-acknowledge"/);
 assert.match(setup,/id="previous-database-recovery"/);
 assert.match(setup,/id="rollback-acknowledge"/);
 assert.match(setup,/id="restore-discard"/);
 assert.match(setup,/id="restore-discard-acknowledge"/);
 assert.match(setupScript,/window\.smdDesktop\.restoreLocalBackup/);
 assert.match(setupScript,/window\.smdDesktop\.activateLocalRestore/);
 assert.match(setupScript,/window\.smdDesktop\.restartAfterRestore/);
 assert.match(setupScript,/acknowledgedSchemaOnly:true/);
 assert.match(setupScript,/pendingPreviousDatabase/);
 assert.match(setupScript,/rollbackPreviousDatabase/);
 assert.match(setupScript,/discardLocalRestore/);
});
test('first-run setup can verify a backup without any local database or login',()=>{
 assert.match(setup,/id="backup-verify-form"/);
 assert.match(setup,/id="backup-recovery-phrase"/);
 assert.match(setup,/does not restore or change any data/);
 assert.match(setupScript,/window\.smdDesktop\.verifyLocalBackup\(\{passphrase\}\)/);
 assert.match(setupScript,/verifyPhrase\.value=''/);
});
