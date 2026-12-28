const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("soleus", {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  media: {
    selectAndProbeVideo: () => ipcRenderer.invoke("media:select-and-probe")
  }
});
