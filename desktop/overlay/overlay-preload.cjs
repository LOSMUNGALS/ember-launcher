const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("emberOverlay", {
  onShow: (callback) => ipcRenderer.on("ember-overlay-show", (_event, card) => callback(card)),
  done: () => ipcRenderer.send("ember-overlay-done"),
});
