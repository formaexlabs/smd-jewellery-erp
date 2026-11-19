'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('smdDesktop',Object.freeze({
 request:params=>ipcRenderer.invoke('smd:request',params),
 configure:url=>ipcRenderer.invoke('smd:configure',url),
 status:()=>ipcRenderer.invoke('smd:status'),
 platform:'win32'
}));