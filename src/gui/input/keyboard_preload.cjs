const { contextBridge, ipcRenderer } = require("electron")
contextBridge.exposeInMainWorld("keyboard", { send: value => ipcRenderer.send("jazu-keyboard", value) })
