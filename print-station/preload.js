"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("printDesk", {
  getState: () => ipcRenderer.invoke("state:get"),
  onState: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("state-update", listener);
    return () => ipcRenderer.removeListener("state-update", listener);
  },
  saveConfig: (data) => ipcRenderer.invoke("config:save", data),
  savePrintSettings: (data) => ipcRenderer.invoke("print-settings:save", data),
  listPrinters: () => ipcRenderer.invoke("printers:list"),
  getPreview: (kind, id) => ipcRenderer.invoke("jobs:preview", { kind, id }),
  printJob: (kind, id) => ipcRenderer.invoke("jobs:print", { kind, id }),
  openPdf: (kind, id) => ipcRenderer.invoke("jobs:open", { kind, id }),
  sendTestOrder: () => ipcRenderer.invoke("print:test-order"),
  refresh: () => ipcRenderer.invoke("app:refresh"),
});
