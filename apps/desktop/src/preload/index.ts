import { contextBridge, ipcRenderer } from 'electron';

export interface BcisApiBridge {
  getApiBaseUrl: () => Promise<string>;
  setApiBaseUrl: (url: string) => Promise<boolean>;
  getAppVersion: () => Promise<string>;
  print: () => Promise<boolean>;
}

const apiBridge: BcisApiBridge = {
  getApiBaseUrl: () => ipcRenderer.invoke('config:getApiBaseUrl'),
  setApiBaseUrl: (url: string) => ipcRenderer.invoke('config:setApiBaseUrl', url),
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  print: () => ipcRenderer.invoke('window:print'),
};

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('bcisApi', apiBridge);
  } catch (error) {
    console.error('Failed to expose preload bridge in main world:', error);
  }
} else {
  // @ts-ignore
  window.bcisApi = apiBridge;
}
