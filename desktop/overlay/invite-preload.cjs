const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("emberInvite", (action, id) => ipcRenderer.invoke("ember-invite", action, id));
