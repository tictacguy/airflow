import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('airflow', {
  call: (name: string, ...args: unknown[]) => ipcRenderer.invoke('call', name, ...args),
  on: (fn: (p: unknown) => void) => { ipcRenderer.on('push', (_e, p) => fn(p)) }
})
