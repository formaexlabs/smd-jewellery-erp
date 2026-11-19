import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import electron from 'electron';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
if(!process.env.DATABASE_URL)console.warn('No DATABASE_URL set; desktop will open secure local setup.');
console.log('SMD desktop development: run npm run dev:operator in a second terminal.');
const child=spawn(electron,[path.join(root,'apps/desktop/src/main.mjs')],{
 cwd:root,stdio:'inherit',env:{...process.env,SMD_DESKTOP_DEV:'1'}
});
child.on('error',err=>{console.error('Electron launch failed:',err.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code??1;});
