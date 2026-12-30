const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { probeVideo } = require("./media/probe");
const { trimVideo, splitVideo, cancelTrim } = require("./media/trimmer");
const { inspectCrop, cropVideo, cancelCrop } = require("./media/cropper");

const { inspectMerge, mergeVideo, cancelMerge, MAX_CLIPS } = require("./media/merger");

const videoExtensions = ["mp4", "mkv", "mov", "avi", "webm", "m4v", "mpeg", "mpg", "wmv", "flv", "3gp"];
const selectedFilesByContents = new Map();
const previewArtifacts = new Map();

async function importVideo(ownerId, filePath) {
    const metadata = await probeVideo(filePath);
    const importedPaths = selectedFilesByContents.get(ownerId) || new Set();
    importedPaths.add(path.resolve(filePath));
    selectedFilesByContents.set(ownerId, importedPaths);

    return {
        name: path.basename(filePath),
        path: filePath,
        fileUrl: require("node:url").pathToFileURL(filePath).href,
        size: metadata.format?.size ? Number(metadata.format.size) : null,
        duration: metadata.format?.duration ? Number(metadata.format.duration) : null,
        format: metadata.format?.format_long_name || metadata.format?.format_name || "Unknown",
        bitrate: metadata.format?.bit_rate ? Number(metadata.format.bit_rate) : null,
        streams: (metadata.streams || []).map(stream => ({
          type: stream.codec_type,
          codec: stream.codec_name,
          frameRate: stream.avg_frame_rate || stream.r_frame_rate || null,
          bitrate: stream.bit_rate ? Number(stream.bit_rate) : null,
          width: stream.width || null,
          height: stream.height || null,
          sampleRate: stream.sample_rate || null,
          channels: stream.channels || null,
          duration: stream.duration ? Number(stream.duration) : null
        }))
    };
}

function registerMediaHandlers() {
  ipcMain.handle("media:select-and-probe", async event => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    const selection = await dialog.showOpenDialog(ownerWindow, {
      title: "Select a video",
      properties: ["openFile"],
      filters: [{ name: "Video files", extensions: videoExtensions }]
    });

    if (selection.canceled || selection.filePaths.length === 0) return { canceled: true };

    return { canceled: false, file: await importVideo(event.sender.id, selection.filePaths[0]) };
  });

  ipcMain.handle("media:merge-import", async event => {
    const selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Import videos", properties: ["openFile", "multiSelections"],
      filters: [{ name: "Video files", extensions: videoExtensions }]
    });
    if (selection.canceled) return { canceled: true, files: [], errors: [] };
    const files = [], errors = [];
    for (const filePath of selection.filePaths) {
      try {
        const file = await importVideo(event.sender.id, filePath);
        if (!(file.duration > 0) || !file.streams.some(stream => stream.type === "video")) throw new Error("No usable video or duration.");
        files.push(file);
      } catch (error) { errors.push(path.basename(filePath) + ": " + error.message); }
    }
    return { files, errors };
  });

  function mergePaths(event, clips, minimum = 2) {
    if (!Array.isArray(clips) || clips.length < minimum || clips.length > MAX_CLIPS) throw new Error("Add between " + minimum + " and " + MAX_CLIPS + " clips.");
    return clips.map(clip => {
      if (!clip || typeof clip.path !== "string") throw new Error("Invalid clip.");
      const original = path.resolve(clip.path);
      if (!selectedFilesByContents.get(event.sender.id)?.has(original)) throw new Error("Import all clips before merging.");
      if (!clip.previewFileUrl) return original;
      const artifact = previewArtifacts.get(event.sender.id)?.get(clip.previewFileUrl);
      if (!artifact || artifact.inputPath !== original) throw new Error("The cropped clip preview is unavailable. Apply Crop again.");
      return artifact.outputPath;
    });
  }
  ipcMain.handle("media:inspect-merge", (event, clips, audioRepair) => inspectMerge(mergePaths(event, clips, 1),audioRepair));
  ipcMain.handle("media:merge", async (event, request) => {
    if (!request || typeof request.jobId !== "string" || !["copy", "normalize"].includes(request.mode)) throw new Error("Invalid merge request.");
    const files = mergePaths(event, request.clips);
    const plan = await inspectMerge(files,request.audioRepair);
    if (plan.repairError) throw new Error(plan.repairError);
    if (request.mode === "copy" && !plan.canCopy) throw new Error(plan.reason);
    const extension = request.mode === "copy" ? plan.extension : plan.normalizeExtension;
    const original = request.clips[0].path;
    const output = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Save merged video",
      defaultPath: path.join(path.dirname(original), path.basename(original, path.extname(original)) + "_merged" + extension),
      filters: [{ name: "Video", extensions: [extension.slice(1)] }]
    });
    if (output.canceled || !output.filePath) return { canceled: true };
    const id = event.sender.id + ":merge:" + request.jobId;
    const abort = () => cancelMerge(id);
    event.sender.once("destroyed", abort);
    try {
      const onProgress = percent => {
        if (!event.sender.isDestroyed()) event.sender.send("media:merge-progress", { jobId: request.jobId, percent });
      };
      const task = mergeVideo({ jobId: id, files, outputPath: output.filePath, mode: request.mode, audioRepair:request.audioRepair, onProgress });
      onProgress(0);
      return { canceled: false, ...await task };
    } finally { if (!event.sender.isDestroyed()) event.sender.removeListener("destroyed", abort); }
  });
  ipcMain.on("media:cancel-merge", (event, jobId) => {
    if (typeof jobId === "string") cancelMerge(event.sender.id + ":merge:" + jobId);
  });

  ipcMain.handle("media:trim", async (event, request) => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    if (!request || typeof request.jobId !== "string" || typeof request.inputPath !== "string") {
      throw new Error("Invalid trim request.");
    }

    const importedPaths = selectedFilesByContents.get(event.sender.id);
    const requestedPath = path.resolve(request.inputPath);
    if (!importedPaths || !importedPaths.has(requestedPath)) {
      throw new Error("Please import the source video again before trimming.");
    }

    const selectedPath = requestedPath;
    const extension = path.extname(selectedPath);
    if (!extension) throw new Error("The source video has no file extension.");
    const baseName = path.basename(selectedPath, extension);
    const output = await dialog.showSaveDialog(ownerWindow, {
      title: "Save trimmed video",
      defaultPath: path.join(path.dirname(selectedPath), `${baseName}_trimmed${extension}`),
      filters: [{ name: "Source format", extensions: [extension.replace(/^\./, "")] }]
    });

    if (output.canceled || !output.filePath) return { canceled: true };

    const mode = request.mode === "remove" ? "remove" : request.mode === "keep" ? "keep" : null;
    if (!mode) throw new Error("Choose whether to keep or remove the selected range.");

    const combined = request.crop != null;
    const tempDir = combined ? await fs.mkdtemp(path.join(os.tmpdir(), "soleus-edit-")) : null;
    const intermediate = combined ? path.join(tempDir, "trimmed" + extension) : output.filePath;
    try {
      const result = await trimVideo({
        jobId: request.jobId, inputPath: selectedPath, outputPath: intermediate,
        start: request.start, end: request.end, duration: request.duration, mode,
        onProgress: percent => {
          if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent: combined ? percent / 2 : percent });
        }
      });
      if (!combined) return { canceled: false, outputPath: result.outputPath, size: result.size };
      const cropped = await cropVideo({
        jobId: event.sender.id + ":" + request.jobId,
        inputPath: intermediate, outputPath: output.filePath, rect: request.crop,
        onProgress: percent => {
          if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent: 50 + percent / 2 });
        }
      });
      return { canceled: false, outputPath: cropped.outputPath, size: cropped.size };
    } finally {
      if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
    }
  });


  ipcMain.handle("media:split", async (event, request) => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    if (!request || typeof request.jobId !== "string" || typeof request.inputPath !== "string") throw new Error("Invalid split request.");
    const importedPaths = selectedFilesByContents.get(event.sender.id);
    const inputPath = path.resolve(request.inputPath);
    if (!importedPaths || !importedPaths.has(inputPath)) throw new Error("Please import the source video again before splitting.");
    const selection = await dialog.showOpenDialog(ownerWindow, {
      title: "Choose a folder for video segments",
      properties: ["openDirectory", "createDirectory"]
    });
    if (selection.canceled || !selection.filePaths.length) return { canceled: true };
    const baseName = path.basename(inputPath, path.extname(inputPath));
    const parent = selection.filePaths[0];
    let outputDirectory = path.join(parent, baseName + "_split");
    let suffix = 2;
    while (require("node:fs").existsSync(outputDirectory)) outputDirectory = path.join(parent, baseName + "_split_" + suffix++);
    const result = await splitVideo({
      jobId: request.jobId,
      inputPath,
      outputDirectory,
      segmentSeconds: request.segmentSeconds,
      duration: request.duration,
      onProgress: percent => { if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent }); }
    });
    return { canceled: false, outputDirectory: result.outputDirectory, files: result.files };
  });

  function getCropInput(event, inputPath) {
    if (typeof inputPath !== "string") throw new Error("Invalid crop input.");
    const resolved = path.resolve(inputPath);
    if (!selectedFilesByContents.get(event.sender.id)?.has(resolved)) {
      throw new Error("Please import the video before cropping.");
    }
    return resolved;
  }

  ipcMain.handle("media:inspect-crop", (event, inputPath) => inspectCrop(getCropInput(event, inputPath)));

  ipcMain.handle("media:crop-preview", async (event, request) => {
    if (!request || !request.rect) throw new Error("Invalid crop preview request.");
    const inputPath = getCropInput(event, request.inputPath);
    const key = event.sender.id;
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "soleus-preview-"));
    const outputPath = path.join(directory, "preview" + path.extname(inputPath));
    try {
      const result = await cropVideo({
        jobId: key + ":preview:" + Date.now(),
        inputPath,
        outputPath,
        rect: request.rect,
        onProgress: percent => {
          if (!event.sender.isDestroyed()) event.sender.send("media:crop-preview-progress", { percent });
        }
      });
      if (event.sender.isDestroyed()) throw new Error("Preview window was closed.");
      // Merge clips retain the applied crop at the time they were added.
      const fileUrl = require("node:url").pathToFileURL(outputPath).href;
      const artifacts = previewArtifacts.get(key) || new Map();
      artifacts.set(fileUrl, { directory, inputPath, outputPath });
      previewArtifacts.set(key, artifacts);
      return {
        fileUrl,
        width: result.width,
        height: result.height
      };
    } catch (error) {
      await fs.rm(directory, { recursive: true, force: true });
      throw error;
    }
  });

  ipcMain.handle("media:crop", async (event, request) => {
    if (!request || typeof request.jobId !== "string" || !request.rect) throw new Error("Invalid crop request.");
    const inputPath = getCropInput(event, request.inputPath);
    const extension = path.extname(inputPath);
    const baseName = path.basename(inputPath, extension);
    const output = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Save cropped video (no re-encode)",
      defaultPath: path.join(path.dirname(inputPath), baseName + "_cropped" + extension),
      filters: [{ name: "Original format", extensions: [extension.slice(1)] }]
    });
    if (output.canceled || !output.filePath) return { canceled: true };
    const result = await cropVideo({
      jobId: event.sender.id + ":" + request.jobId,
      inputPath, outputPath: output.filePath, rect: request.rect,
      onProgress: percent => {
        if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent });
      }
    });
    return { canceled: false, ...result };
  });

  ipcMain.on("media:cancel-crop", (event, jobId) => {
    if (typeof jobId === "string") cancelCrop(event.sender.id + ":" + jobId);
  });

  ipcMain.on("media:cancel-trim", (_event, jobId) => {
    if (typeof jobId === "string") { cancelTrim(jobId); cancelCrop(_event.sender.id + ":" + jobId); }
  });
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1240,
    height: 900,
    minWidth: 960,
    minHeight: 700,
    show: false,
    backgroundColor: "#111318",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const ownerId = window.webContents.id;
  window.webContents.once("destroyed", () => {
    const artifacts = previewArtifacts.get(ownerId);
    previewArtifacts.delete(ownerId);
    selectedFilesByContents.delete(ownerId);
    if (artifacts) for (const artifact of artifacts.values()) {
      fs.rm(artifact.directory, { recursive: true, force: true }).catch(() => {});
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
