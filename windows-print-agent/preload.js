const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  onStatusUpdate: (callback) => ipcRenderer.on("status-update", (_event, data) => callback(data)),
  onConfigInfo: (callback) => ipcRenderer.on("config-info", (_event, data) => callback(data)),
  setAutoStart: (enabled) => ipcRenderer.send("set-auto-start", enabled),
});
