const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("soleus", {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node
  },
  media: {
    importMedia: () => ipcRenderer.invoke("media:import"),
    importMergeVideos: () => ipcRenderer.invoke("media:merge-import"),
    inspectMerge: (clips, audioRepair=null) => ipcRenderer.invoke("media:inspect-merge", clips,audioRepair),
    mergeVideos: request => ipcRenderer.invoke("media:merge", request),
    cancelMerge: jobId => ipcRenderer.send("media:cancel-merge", jobId),
    onMergeProgress: callback => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on("media:merge-progress", listener);
      return () => ipcRenderer.removeListener("media:merge-progress", listener);
    },
    inspectAudio: (clips, settings) => ipcRenderer.invoke("media:inspect-audio", clips, settings),
    extractAudio: request => ipcRenderer.invoke("media:extract-audio", request),
    cancelAudio: jobId => ipcRenderer.send("media:cancel-audio", jobId),
    onAudioProgress: callback => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on("media:audio-progress", listener);
      return () => ipcRenderer.removeListener("media:audio-progress", listener);
    },
    sttStatus: () => ipcRenderer.invoke("media:stt-status"),
    sttInstall: jobId => ipcRenderer.invoke("media:stt-install",jobId),
    sttTranscribe: request => ipcRenderer.invoke("media:stt-transcribe",request),
    sttImportSubtitle: () => ipcRenderer.invoke("media:stt-import-subtitle"),
    sttExport: request => ipcRenderer.invoke("media:stt-export",request),
    sttCancel: jobId => ipcRenderer.send("media:stt-cancel",jobId),
    onSttProgress: callback => {
      const listener = (_event,payload) => callback(payload);
      ipcRenderer.on("media:stt-progress",listener);
      return () => ipcRenderer.removeListener("media:stt-progress",listener);
    },
    inspectCrop: inputPath => ipcRenderer.invoke("media:inspect-crop", inputPath),
    removeMedia: inputPath => ipcRenderer.invoke("media:remove", inputPath),
    cleanupRemovedMedia: inputPath => ipcRenderer.invoke("media:cleanup-removed", inputPath),
    createEditPreview: request => ipcRenderer.invoke("media:edit-preview", request),
    cancelEditPreview: jobId => ipcRenderer.send("media:cancel-edit-preview", jobId),
    exportVideo: request => ipcRenderer.invoke("media:export-edit", request),
    cropVideo: request => ipcRenderer.invoke("media:crop", request),
    rotateVideo: request => ipcRenderer.invoke("media:rotate", request),
    cancelRotate: jobId => ipcRenderer.send("media:cancel-rotate", jobId),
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
