import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("rizzy", {
  platform: process.platform,
  ask: (text: string) => ipcRenderer.invoke("rizzy:ask", String(text)),
  onSpeak: (cb: (t: string) => void) => {
    const h = (_: unknown, t: string) => cb(t);
    ipcRenderer.on("rizzy:speak", h);
    return () => ipcRenderer.removeListener("rizzy:speak", h);
  },
  onToggleListen: (cb: () => void) => {
    const h = () => cb();
    ipcRenderer.on("rizzy:toggle-listen", h);
    return () => ipcRenderer.removeListener("rizzy:toggle-listen", h);
  },
});
