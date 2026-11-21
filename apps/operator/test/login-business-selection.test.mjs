import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');

test('Windows operator sign-in requires explicit selected business for ambiguous email',()=>{
 const source=read('main.jsx');
 assert.match(source,/\[loginOrganisations,setLoginOrganisations\]=useState\(\[\]\)/);
 assert.match(source,/\[chosenOrganisationId,setChosenOrganisationId\]=useState\(''\)/);
 assert.match(source,/if\(chosenOrganisationId\)payload\.organisationId=chosenOrganisationId/);
 assert.match(source,/if\(result\.organisationSelectionRequired\)/);
 assert.match(source,/setLoginOrganisations\(result\.organisations\)/);
 assert.match(source,/Choose your business<select required value=\{chosenOrganisationId\}/);
 assert.match(source,/value="">Select an organisation/);
 assert.match(source,/Open selected business/);
});
test('a business-bound auth token is checked against the current /me session identity',()=>{
 const source=read('main.jsx');
 assert.match(source,/if\(typeof result\.token!=='string'\)/);
 assert.match(source,/const profile=await api\('\/v1\/auth\/me',\{\},result\.token\)/);
 assert.match(source,/if\(profile\.organisation_id!==result\.organisationId\)/);
 assert.match(source,/setPrincipal\(profile\);setToken\(result\.token\)/);
});
test('credential changes and logout discard older organisation choices',()=>{
 const source=read('main.jsx');
 assert.match(source,/setEmail\(e\.target\.value\);setLoginOrganisations\(\[\]\);setChosenOrganisationId\(''\)/);
 assert.match(source,/setPassword\(e\.target\.value\);setLoginOrganisations\(\[\]\);setChosenOrganisationId\(''\)/);
 assert.match(source,/setPassword\(''\);setEmail\(''\);setLoginOrganisations\(\[\]\)/);
 assert.match(source,/setChosenOrganisationId\(''\)/);
});
test('sidebar displays the logged-in business rather than a misleading shared workspace',()=>{
 const source=read('main.jsx');
 assert.match(source,/principal\?\.organisation_name\|\|'SMD Workspace'/);
});
