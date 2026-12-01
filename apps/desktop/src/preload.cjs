'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('smdDesktop',Object.freeze({
 request:params=>ipcRenderer.invoke('smd:request',params),
 createLocalBackup:input=>ipcRenderer.invoke('smd:backup:create',input),
 verifyLocalBackup:input=>ipcRenderer.invoke('smd:backup:verify',input),
 configure:url=>ipcRenderer.invoke('smd:configure',url),
 status:()=>ipcRenderer.invoke('smd:status'),
 syncStatus:localToken=>ipcRenderer.invoke('smd:sync:status',localToken),
 syncConnect:input=>ipcRenderer.invoke('smd:sync:connect',input),
 syncRun:localToken=>ipcRenderer.invoke('smd:sync:run',localToken),
 syncVerifyPilotMirror:localToken=>ipcRenderer.invoke('smd:sync:verify-pilot-mirror',localToken),
 syncDisconnect:localToken=>ipcRenderer.invoke('smd:sync:disconnect',localToken),
 stockPilotCommand:input=>ipcRenderer.invoke('smd:stock-pilot:command',input),
 platform:'win32'
}));