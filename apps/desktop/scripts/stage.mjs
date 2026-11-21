import {cp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const output=path.join(root,'apps/desktop/release-app');
const api=JSON.parse(await readFile(path.join(root,'apps/api/package.json'),'utf8'));
const desktop=JSON.parse(await readFile(path.join(root,'apps/desktop/package.json'),'utf8'));

// Generated release-app contains only the Electron shell, compiled operator
// UI, embedded API and production dependencies. Never stage .env or databases.
await rm(output,{recursive:true,force:true});
await mkdir(output,{recursive:true});
await cp(path.join(root,'apps/desktop/src'),path.join(output,'src'),{recursive:true});
await cp(path.join(root,'apps/api/src'),path.join(output,'api/src'),{recursive:true});
await cp(path.join(root,'apps/operator/dist'),path.join(output,'ui'),{recursive:true});
// The Supabase project URL and publishable key are PUBLIC application config.
// Never stage service-role keys, refresh tokens, or private database credentials.
await cp(path.join(root,'cloud/smd-cloud-public.json'),path.join(output,'cloud-config.json'));
const setupPath=path.join(output,'src/setup.html');
const setup=(await readFile(setupPath,'utf8'))
 .replace('../../operator/public/smd-logo.png','../ui/smd-logo.png');
await writeFile(setupPath,setup);
const uiPath=path.join(output,'ui/index.html');
const csp="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
const html=(await readFile(uiPath,'utf8')).replace('<head>',
 '<head><meta http-equiv="Content-Security-Policy" content="'+csp+'">');
await writeFile(uiPath,html);
const pkg={
 name:'smd-jewellery-desktop',version:'0.1.0',description:'SMD Jewellery ERP — Windows Desktop',
 private:true,type:'module',main:'src/main.mjs',
 dependencies:api.dependencies,
 devDependencies:{electron:desktop.devDependencies.electron},
 build:{
  appId:'in.smd.jewellery.erp',productName:'SMD Jewellery ERP',
  directories:{output:'../../../release'},
  asar:true,
  asarUnpack:['**/*.node'],
  files:['src/**/*','api/src/**/*','ui/**/*','cloud-config.json','package.json','node_modules/**/*','!**/*.map'],
  win:{target:['nsis']},
  nsis:{
    oneClick:false,perMachine:false,allowElevation:false,
    allowToChangeInstallationDirectory:true,
    artifactName:'SMD-Jewellery-ERP-Setup-${version}.${ext}'
  }
 }
};
await writeFile(path.join(output,'package.json'),JSON.stringify(pkg,null,2)+'\n');
console.log('Desktop release staging completed:',output);
console.log('No web server, secrets, PostgreSQL binaries or customer data are bundled.');
console.log('Installer needs local PostgreSQL provisioning and code signing before production.');
