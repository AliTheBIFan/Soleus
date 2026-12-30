const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("soleus", {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  media: {
    selectAndProbeVideo: () => ipcRenderer.invoke("media:select-and-probe"),
    inspectCrop: inputPath => ipcRenderer.invoke("media:inspect-crop", inputPath),
    createCropPreview: request => ipcRenderer.invoke("media:crop-preview", request),
    cropVideo: request => ipcRenderer.invoke("media:crop", request),
    cancelCrop: jobId => ipcRenderer.send("media:cancel-crop", jobId),
    trimVideo: request => ipcRenderer.invoke("media:trim", request),
    splitVideo: request => ipcRenderer.invoke("media:split", request),
    cancelTrim: jobId => ipcRenderer.send("media:cancel-trim", jobId),
    onTrimProgress: callback => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on("media:trim-progress", listener);
      return () => ipcRenderer.removeListener("media:trim-progress", listener);
    }
  }
});
