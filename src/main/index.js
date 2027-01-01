const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { MediaSession } = require("./media/session-media");
const { trimVideo, splitVideo, cancelTrim } = require("./media/trimmer");
const { captureOutputSnapshot } = require("./media/output-file");
const { inspectCrop, cropVideo, cancelCrop } = require("./media/cropper");
const { rotateVideo, cancelRotate } = require("./media/rotator");

const { inspectMerge, mergeVideo, cancelMerge, MAX_CLIPS } = require("./media/merger");
const { inspectAudio, extractAudio, cancelAudio, MAX_AUDIO_CLIPS } = require("./media/audio-extractor");

const { registerSttHandlers } = require("./media/stt-ipc");
const { WindowTaskRegistry } = require("./window-task-registry");

const videoExtensions = ["mp4", "mkv", "mov", "avi", "webm", "m4v", "mpeg", "mpg", "wmv", "flv", "3gp"];
const audioExtensions = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "oga", "opus", "wma", "aiff", "aif", "alac", "ape", "ac3", "amr", "caf"];
const mediaExtensions = [...new Set([...videoExtensions, ...audioExtensions])];
const sessions = new Map();
const windowTasks = new WindowTaskRegistry();
const windowClosures = new Map();

function trackWindowTask(event, cancel, operation) {
  return windowTasks.run(event.sender.id, cancel, operation);
}

function closeWindowResources(ownerId) {
  if (!windowClosures.has(ownerId)) {
    const closing = (async () => {
      await windowTasks.close(ownerId);
      const media = sessions.get(ownerId);
      if (media) await media.close();
      sessions.delete(ownerId);
    })();
    windowClosures.set(ownerId, closing);
    closing.catch(() => {
      if (windowClosures.get(ownerId) === closing) windowClosures.delete(ownerId);
    });
  }
  return windowClosures.get(ownerId);
}
function session(event) {
  const media = sessions.get(event.sender.id);
  if (!media || media.closed) throw new Error("The media session is unavailable.");
  return media;
}
function destination(file) {
  return path.join(path.dirname(file.originalPath || file.path), file.name);
}

function registerMediaHandlers() {
  registerSttHandlers({ipcMain,BrowserWindow,dialog,session,destination});
  ipcMain.handle("media:import", async event => {
    const selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Import media", properties: ["openFile", "multiSelections"],
      filters: [
        { name: "Supported media", extensions: mediaExtensions },
        { name: "Video files", extensions: videoExtensions },
        { name: "Audio files", extensions: audioExtensions }
      ]
    });
    if (selection.canceled) return { canceled: true, files: [], errors: [] };
    const files = [], errors = [];
    for (const filePath of selection.filePaths) {
      try {
        const file = await session(event).import(filePath);
        if (!(file.duration > 0) || !file.streams.some(stream => stream.type === "video" || stream.type === "audio")) {
          throw new Error("No usable audio or video stream or duration.");
        }
        files.push(file);
      } catch (error) { errors.push(path.basename(filePath) + ": " + error.message); }
    }
    return { files, errors };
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
        const file = await session(event).import(filePath);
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
      return session(event).get(clip.path).path;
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
    const original = destination(session(event).get(request.clips[0].path));
    const output = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Save merged video",
      defaultPath: path.join(path.dirname(original), path.basename(original, path.extname(original)) + "_merged" + extension),
      filters: [{ name: "Video", extensions: [extension.slice(1)] }]
    });
    if (output.canceled || !output.filePath) return { canceled: true };
    const id = event.sender.id + ":merge:" + request.jobId;
    return trackWindowTask(event, () => cancelMerge(id), async () => {
      const onProgress = percent => {
        if (!event.sender.isDestroyed()) event.sender.send("media:merge-progress", { jobId: request.jobId, percent });
      };
      const task = mergeVideo({ jobId: id, files, outputPath: output.filePath, mode: request.mode, audioRepair:request.audioRepair, onProgress });
      onProgress(0);
      return { canceled: false, ...await task };
    });
  });
  ipcMain.on("media:cancel-merge", (event, jobId) => {
    if (typeof jobId === "string") cancelMerge(event.sender.id + ":merge:" + jobId);
  });

  // Resolve every audio-extractor input against this window's Media
  // catalogue. Renderer paths and encoder arguments are never trusted.
  function audioClips(event, clips) {
    if (!Array.isArray(clips) || clips.length < 1 || clips.length > MAX_AUDIO_CLIPS) {
      throw new Error("Add between 1 and " + MAX_AUDIO_CLIPS + " video clips.");
    }
    return clips.map(clip => {
      if (!clip || typeof clip.path !== "string" || !Number.isSafeInteger(clip.track) || clip.track < 0) {
        throw new Error("Invalid audio extraction clip.");
      }
      return { path: session(event).get(clip.path).path, track: clip.track };
    });
  }
  ipcMain.handle("media:inspect-audio", (event, clips, settings) => inspectAudio(audioClips(event, clips), settings));
  ipcMain.handle("media:extract-audio", async (event, request) => {
    if (!request || typeof request.jobId !== "string" || !request.jobId) throw new Error("Invalid audio extraction request.");
    const clips = audioClips(event, request.clips);
    const plan = await inspectAudio(clips, request.settings);
    if (!plan.ready) throw new Error(plan.error);
    if (event.sender.isDestroyed()) return { canceled: true };
    const original = destination(session(event).get(clips[0].path));
    const output = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Save extracted audio",
      defaultPath: path.join(path.dirname(original), path.basename(original, path.extname(original)) + "_audio" + plan.extension),
      filters: [{ name: "Audio (" + plan.extension.slice(1).toUpperCase() + ")", extensions: [plan.extension.slice(1)] }]
    });
    if (output.canceled || !output.filePath || event.sender.isDestroyed()) return { canceled: true };
    // Re-authorize after the dialog. The engine checks fresh stream metadata
    // and the output extension again before writing.
    const authorized = audioClips(event, request.clips);
    const id = event.sender.id + ":audio:" + request.jobId;
    return trackWindowTask(event, () => cancelAudio(id), async () => {
      const onProgress = percent => {
        if (!event.sender.isDestroyed()) event.sender.send("media:audio-progress", { jobId: request.jobId, percent });
      };
      return { canceled: false, ...await extractAudio({
        jobId: id, clips: authorized, settings: request.settings, outputPath: output.filePath, onProgress
      }) };
    });
  });
  ipcMain.on("media:cancel-audio", (event, jobId) => {
    if (typeof jobId === "string") cancelAudio(event.sender.id + ":audio:" + jobId);
  });

  ipcMain.handle("media:trim", async (event, request) => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    if (!request || typeof request.jobId !== "string" || typeof request.inputPath !== "string") {
      throw new Error("Invalid trim request.");
    }
    const quality=request.quality==null?"stream-copy":request.quality;
    if(!["stream-copy","exact"].includes(quality))throw new Error("Unknown trim quality mode.");
    const file=session(event).get(request.inputPath);
    const selectedPath = file.path;
    const extension = path.extname(selectedPath);
    if (!extension) throw new Error("The source video has no file extension.");
    const baseName = path.basename(selectedPath, extension);
    const output = await dialog.showSaveDialog(ownerWindow, {
      title: "Save trimmed video",
      defaultPath: path.join(path.dirname(destination(file)), `${baseName}_trimmed${extension}`),
      filters: [{ name: "Source format", extensions: [extension.replace(/^\./, "")] }],
      properties: process.platform === "linux" ? ["showOverwriteConfirmation"] : []
    });

    if (output.canceled || !output.filePath) return { canceled: true };
    return trackWindowTask(event, () => {
      const id = event.sender.id + ":trim:" + request.jobId;
      cancelTrim(id);
      cancelCrop(id + "-crop");
      cancelCrop(event.sender.id + ":trim-crop:" + request.jobId);
    }, async control => {
      const expectedOutput = captureOutputSnapshot(output.filePath);
      const overwrite = expectedOutput !== null;
      const mode = request.mode === "remove" ? "remove" : request.mode === "keep" ? "keep" : null;
      if (!mode) throw new Error("Choose whether to keep or remove the selected range.");

      const combined = request.crop != null;
      const tempDir = combined ? await fs.mkdtemp(path.join(os.tmpdir(), "soleus-edit-")) : null;
      const intermediate = combined ? path.join(tempDir, "trimmed" + extension) : output.filePath;
      const id = event.sender.id + ":trim:" + request.jobId;
      try {
        if (control.canceled) throw new Error("Trim canceled because its window is closing.");
        const result = await trimVideo({
          jobId: id, inputPath: selectedPath, outputPath: intermediate,
          start: request.start, end: request.end, duration: request.duration, mode, quality,
          overwrite: !combined && overwrite, expectedOutput: combined ? null : expectedOutput,
          onProgress: percent => {
            if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent: combined ? percent / 2 : percent });
          }
        });
        if (!combined) return { canceled: false, outputPath: result.outputPath, size: result.size };
        if (control.canceled) throw new Error("Trim canceled because its window is closing.");
        const cropped = await cropVideo({
          jobId: event.sender.id + ":trim-crop:" + request.jobId,
          inputPath: intermediate, outputPath: output.filePath, rect: request.crop, overwrite, expectedOutput,
          onProgress: percent => {
            if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent: 50 + percent / 2 });
          }
        });
        return { canceled: false, outputPath: cropped.outputPath, size: cropped.size };
      } finally {
        if (tempDir) await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
      }
    });
  });


  ipcMain.handle("media:split", async (event, request) => {
    const ownerWindow = BrowserWindow.fromWebContents(event.sender);
    if (!request || typeof request.jobId !== "string" || typeof request.inputPath !== "string") throw new Error("Invalid split request.");
    const quality=request.quality==null?"stream-copy":request.quality;
    if(!["stream-copy","exact"].includes(quality))throw new Error("Unknown split quality mode.");
    const inputPath = session(event).get(request.inputPath).path;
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
    const id = event.sender.id + ":split:" + request.jobId;
    return trackWindowTask(event, () => cancelTrim(id), async control => {
      if (control.canceled) throw new Error("Split canceled because its window is closing.");
      const result = await splitVideo({
        jobId: id,
        inputPath,
        outputDirectory,
        segmentSeconds: request.segmentSeconds,
        duration: request.duration,
        quality,
        onProgress: percent => { if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent }); }
      });
      return { canceled: false, outputDirectory: result.outputDirectory, files: result.files };
    });
  });

  ipcMain.handle("media:inspect-crop", (event, inputPath) => inspectCrop(session(event).get(inputPath).path));
  ipcMain.handle("media:edit-preview", (event, request) => {
    if (!request || !["crop", "trim", "rotate"].includes(request.kind)) throw new Error("Invalid edit request.");
    const editRequest = { ...request, jobId: typeof request.jobId === "string" && request.jobId ? request.jobId : require("node:crypto").randomUUID() };
    const id = event.sender.id + ":edit:" + editRequest.jobId;
    const cancel = () => {
      if (editRequest.kind === "crop") cancelCrop(id);
      else if (editRequest.kind === "trim") { cancelTrim(id); cancelCrop(id + "-crop"); }
      else cancelRotate(id);
    };
    return trackWindowTask(event, cancel, control => session(event).createEdit(editRequest, percent => {
      if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: editRequest.jobId, percent });
    }, control));
  });
  ipcMain.on("media:cancel-edit-preview", (event, jobId) => {
    if (typeof jobId === "string") {
      const id = event.sender.id + ":edit:" + jobId;
      cancelRotate(id);
      cancelCrop(id);
      cancelTrim(id);
      cancelCrop(id + "-crop");
    }
  });
  ipcMain.handle("media:remove", (event, inputPath) => session(event).remove(inputPath));
  ipcMain.handle("media:cleanup-removed", (event, inputPath) => session(event).cleanupRemoved(inputPath));


  ipcMain.handle("media:export-edit", async (event, request) => {
    if (!request || typeof request.jobId !== "string" || typeof request.inputPath !== "string") {
      throw new Error("Invalid video export request.");
    }
    const file = session(event).get(request.inputPath);
    const extension = path.extname(file.path);
    if (!extension) throw new Error("The source video has no file extension.");
    const original = file.originalPath || file.path;
    const baseName = path.basename(original, path.extname(original));
    const output = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Export edited video",
      defaultPath: path.join(path.dirname(original), baseName + "_edited" + extension),
      filters: [{ name: "Original format", extensions: [extension.slice(1)] }]
    });
    if (output.canceled || !output.filePath) return { canceled: true };
    if (path.resolve(output.filePath) === path.resolve(file.path)) {
      throw new Error("Choose a different output file. The current edit must not be overwritten.");
    }
    if (request.rotation != null) {
      const jobId = event.sender.id + ":export-rotate:" + request.jobId;
      return trackWindowTask(event, () => cancelRotate(jobId), async () => ({
        canceled: false, ...await rotateVideo({
          jobId, inputPath: file.path, outputPath: output.filePath, scope: "whole",
          degrees: request.rotation.degrees, rect: request.rotation.rect,
          onProgress: percent => {
            if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent });
          }
        })
      }));
    }
    await fs.copyFile(file.path, output.filePath, require("node:fs").constants.COPYFILE_EXCL);
    const stats = await fs.stat(output.filePath);
    if (!stats.size) {
      await fs.rm(output.filePath, { force: true });
      throw new Error("The exported video is empty.");
    }
    return { canceled: false, outputPath: output.filePath, size: stats.size };
  });

  ipcMain.handle("media:crop", async (event, request) => {
    if (!request || typeof request.jobId !== "string" || !request.rect) throw new Error("Invalid crop request.");
    const file = session(event).get(request.inputPath);
    const inputPath = file.path;
    const extension = path.extname(inputPath);
    const baseName = path.basename(inputPath, extension);
    const output = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: "Save cropped video (no re-encode)",
      defaultPath: path.join(path.dirname(destination(file)), baseName + "_cropped" + extension),
      filters: [{ name: "Original format", extensions: [extension.slice(1)] }],
      properties: process.platform === "linux" ? ["showOverwriteConfirmation"] : []
    });
    if (output.canceled || !output.filePath) return { canceled: true };
    const expectedOutput = captureOutputSnapshot(output.filePath);
    const overwrite = expectedOutput !== null;
    const id = event.sender.id + ":crop:" + request.jobId;
    return trackWindowTask(event, () => cancelCrop(id), async () => {
      const result = await cropVideo({
        jobId: id,
        inputPath, outputPath: output.filePath, rect: request.rect, overwrite, expectedOutput,
        onProgress: percent => {
          if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent });
        }
      });
      return { canceled: false, ...result };
    });
  });

  // Backward-compatible rotation IPC: rotating always creates a temporary
  // session edit. It must never open a save dialog; exporting is a separate action.
  ipcMain.handle("media:rotate", (event, request) => {
    if (!request || typeof request.jobId !== "string" || !["whole", "frame"].includes(request.scope) ||
        !["left", "right"].includes(request.direction)) throw new Error("Invalid rotation request.");
    const id = event.sender.id + ":edit:" + request.jobId;
    return trackWindowTask(event, () => cancelRotate(id), control => session(event).createEdit({ ...request, kind: "rotate" }, percent => {
      if (!event.sender.isDestroyed()) event.sender.send("media:trim-progress", { jobId: request.jobId, percent });
    }, control));
  });
  ipcMain.on("media:cancel-rotate", (event, jobId) => {
    if (typeof jobId === "string") cancelRotate(event.sender.id + ":edit:" + jobId);
  });

  ipcMain.on("media:cancel-crop", (event, jobId) => {
    if (typeof jobId === "string") {
      cancelCrop(event.sender.id + ":crop:" + jobId);
      cancelCrop(event.sender.id + ":" + jobId);
      cancelRotate(event.sender.id + ":" + jobId);
    }
  });

  ipcMain.on("media:cancel-trim", (event, jobId) => {
    if (typeof jobId === "string") {
      cancelTrim(event.sender.id + ":trim:" + jobId);
      cancelTrim(event.sender.id + ":split:" + jobId);
      cancelCrop(event.sender.id + ":trim-crop:" + jobId);
      cancelTrim(jobId); // Backward compatibility with older jobs.
      cancelCrop(event.sender.id + ":" + jobId);
    }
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
    icon: path.join(__dirname, "../../resources/soleus-icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const ownerId = window.webContents.id;
  const media = new MediaSession(ownerId);
  sessions.set(ownerId, media);
  window.webContents.once("destroyed", () => {
    closeWindowResources(ownerId).catch(error => console.error("Window media cleanup failed:", error));
  });

  window.loadFile(path.join(__dirname, "../renderer/index.html"));
  window.once("ready-to-show", () => window.show());
}

let shutdownPromise = null;
let shutdownReady = false;
app.on("before-quit", event => {
  if (shutdownReady) return;
  event.preventDefault();
  if (!shutdownPromise) {
    shutdownPromise = (async () => {
      const owners = new Set([...sessions.keys(), ...windowTasks.ownerIds()]);
      const results = await Promise.allSettled([...owners].map(ownerId => closeWindowResources(ownerId)));
      for (const result of results) {
        if (result.status === "rejected") console.error("A window's media cleanup failed:", result.reason);
      }
    })().catch(error => {
      console.error("Application media shutdown cleanup failed:", error);
    }).finally(() => {
      shutdownReady = true;
      app.quit();
    });
  }
});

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
