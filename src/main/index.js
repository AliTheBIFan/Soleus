const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("node:path");
const { probeVideo } = require("./media/probe");

function registerMediaHandlers() {
  ipcMain.handle("media:select-and-probe", async event => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    const selection = await dialog.showOpenDialog(ownerWindow, {
      title: "Select a video",
      properties: ["openFile"],
      filters: [{
        name: "Video files",
        extensions: ["mp4", "mkv", "mov", "avi", "webm", "m4v", "mpeg", "mpg", "wmv", "flv", "3gp"]
      }]
    });

    if (selection.canceled || selection.filePaths.length === 0) {
      return { canceled: true };
    }

    const filePath = selection.filePaths[0];
    const metadata = await probeVideo(filePath);

    return {
      canceled: false,
      file: {
        name: path.basename(filePath),
        path: filePath,
        size: metadata.format?.size ? Number(metadata.format.size) : null,
        duration: metadata.format?.duration ? Number(metadata.format.duration) : null,
        format: metadata.format?.format_long_name || metadata.format?.format_name || "Unknown",
        streams: (metadata.streams || []).map(stream => ({
          type: stream.codec_type,
          codec: stream.codec_name,
          width: stream.width || null,
          height: stream.height || null,
          sampleRate: stream.sample_rate || null,
          channels: stream.channels || null,
          duration: stream.duration ? Number(stream.duration) : null
        }))
      }
    };
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: "#111318",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  window.loadFile(path.join(__dirname, "../renderer/index.html"));
  window.once("ready-to-show", () => window.show());
}

app.whenReady().then(() => {
  registerMediaHandlers();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
