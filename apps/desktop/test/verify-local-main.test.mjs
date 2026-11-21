import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const script=readFileSync(new URL('../../../scripts/Verify-SMD-Local.ps1',import.meta.url),'utf8');

test('Windows desktop source validation accepts merged main and reviewed branches',()=>{
 assert.match(script,/\$requiredFoundation\s*=\s*@\(/);
 for(const path of [
  'apps/api/db/010_isolated_jangad_custody.sql',
  'apps/api/src/server.mjs',
  'apps/operator/src/main.jsx',
  'apps/desktop/src/main.mjs'
 ])assert.ok(script.includes("'"+path+"'"),'Missing required desktop marker: '+path);
 assert.doesNotMatch(script,/if \(\$branch -ne 'rebuild\/smd-erp-production-foundation-2026'\)/);
 assert.match(script,/Not the SMD Windows desktop rebuild/);
});
test('installer cannot bypass disposable PostgreSQL acceptance',()=>{
 assert.match(script,/\$BuildInstaller -and -not \$RequireDatabase/);
 assert.match(script,/Run-Npm 'test:postgres:acceptance'/);
 assert.match(script,/SMD_TEST_DATABASE_URL/);
 assert.doesNotMatch(script,/vercel deploy|supabase db push/);
});
