'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('smdDesktop',Object.freeze({
 request:params=>ipcRenderer.invoke('smd:request',params),
 configure:url=>ipcRenderer.invoke('smd:configure',url),
 status:()=>ipcRenderer.invoke('smd:status'),
 syncStatus:localToken=>ipcRenderer.invoke('smd:sync:status',localToken),
 syncConnect:input=>ipcRenderer.invoke('smd:sync:connect',input),
 syncRun:localToken=>ipcRenderer.invoke('smd:sync:run',localToken),
 syncDisconnect:localToken=>ipcRenderer.invoke('smd:sync:disconnect',localToken),
 platform:'win32'
}));