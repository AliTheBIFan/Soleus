// Per-window catalogue. Temporary edits are independent media files and can
// be consumed by every editing tool, but never survive the owning window.
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");
const { randomUUID } = require("node:crypto");
const { probeVideo } = require("./probe");
const { trimVideo } = require("./trimmer");
const { cropVideo } = require("./cropper");
const { rotateVideo } = require("./rotator");

async function describe(filePath, job = null) {
  const metadata = await probeVideo(filePath, job);
  const duration = Number(metadata.format?.duration);
  const streams = (metadata.streams || []).map(stream => ({
    type: stream.codec_type, codec: stream.codec_name, attachedPic: stream.disposition?.attached_pic === 1,
    frameRate: stream.avg_frame_rate || stream.r_frame_rate || null,
    bitrate: Number(stream.bit_rate) || null,
    width: stream.width || null, height: stream.height || null,
    sampleRate: stream.sample_rate || null, channels: stream.channels || null,
    duration: Number(stream.duration) || null
  }));
  const hasVideo = streams.some(stream => stream.type === "video" && !stream.attachedPic);
  const hasAudio = streams.some(stream => stream.type === "audio");
  if (!Number.isFinite(duration) || duration <= 0 || (!hasVideo && !hasAudio)) {
    throw new Error("No usable audio or video stream or duration.");
  }
  const stats = await fs.stat(filePath);
  return {
    path: filePath, revision: stats.mtimeMs, name: path.basename(filePath), fileUrl: pathToFileURL(filePath).href,
    size: Number(metadata.format?.size) || stats.size,
    duration, streams, format: metadata.format?.format_long_name || metadata.format?.format_name || "Unknown",
    bitrate: Number(metadata.format?.bit_rate) || null
  };
}

class MediaSession {
  constructor(ownerId) {
    this.ownerId = ownerId;
    this.files = new Map();
    this.directories = new Set();
    this.removedDirectories = new Map();
    this.nextVersion = 0;
    this.closed = false;
  }
  get(inputPath) {
    if (typeof inputPath !== "string" || this.closed) throw new Error("Invalid media session.");
    const file = this.files.get(path.resolve(inputPath));
    if (!file) throw new Error("Import or select a saved edit before using this video.");
    return file;
  }
  async import(inputPath) {
    if (this.closed) throw new Error("The media session is closed.");
    const resolved = path.resolve(inputPath);
    if (this.removedDirectories.has(resolved)) throw new Error("This temporary edit was removed.");
    const previous = this.files.get(resolved);
    if (previous?.editKind) throw new Error("This temporary video is already in Edited Videos.");
    const file = await describe(resolved);
    if (this.closed) throw new Error("The media session is closed.");
    this.files.set(resolved, file);
    return file;
  }
  // Only a successfully created and probed file is published to the catalogue.
  async createEdit(request, onProgress = () => {}, control = null) {
    if (!request || !["crop", "trim", "rotate"].includes(request.kind)) throw new Error("Invalid edit request.");
    const source = this.get(request.inputPath);
    const extension = path.extname(source.path);
    if (!extension) throw new Error("The source has no file extension.");
    if (["crop", "rotate"].includes(request.kind) && !source.streams.some(stream => stream.type === "video" && !stream.attachedPic)) {
      throw new Error("Crop and rotation require a video source.");
    }
    if (request.kind === "trim") {
      const { start, end, mode } = request;
      const quality=request.quality==null?"stream-copy":request.quality;
      if(!["stream-copy","exact"].includes(quality))throw new Error("Unknown trim quality mode.");
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start ||
          end > source.duration + .001 || !["keep", "remove"].includes(mode) ||
          (mode === "remove" && source.duration - (end - start) <= .02)) throw new Error("Select a valid range with media remaining.");
    }
    if (request.kind === "rotate" && (
      !["whole", "frame"].includes(request.scope) || (request.degrees === undefined ? !["left", "right"].includes(request.direction) :
        request.scope !== "whole" || ![0,90,180,270].includes(request.degrees) || (!request.degrees && !request.rect)) ||
      (request.scope === "frame" && !request.rect)
    )) throw new Error("Choose a valid rotation target, direction and selected frame.");
    const originalPath = source.originalPath || source.path;
    const version = ++this.nextVersion;
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "soleus-preview-"));
    const label = request.kind === "crop" ? "cropped" : request.kind === "trim" ? "trimmed" :
      request.scope === "frame" ? "frame_rotated" : "rotated";
    const outputPath = path.join(directory, path.basename(originalPath, path.extname(originalPath)).slice(0, 100) + "_" + label + "_" + version + extension);
    const jobId = this.ownerId + ":edit:" + (typeof request.jobId === "string" && request.jobId ? request.jobId : randomUUID());
    const checkCanceled = () => { if (control?.canceled) throw new Error("Edit canceled because its window is closing."); };
    let rotationResult = null;
    try {
      if (this.closed) throw new Error("The media session is closed.");
      checkCanceled();
      if (request.kind === "crop") {
        await cropVideo({ jobId, inputPath: source.path, outputPath, rect: request.rect });
      } else if (request.kind === "trim") {
        await trimVideo({
          jobId, inputPath: source.path, outputPath, start: request.start,
          end: Math.min(request.end, source.duration), duration: source.duration, mode: request.mode,
          quality: request.quality == null ? "stream-copy" : request.quality, onProgress: () => {}
        });
      } else {
        rotationResult = await rotateVideo({
          jobId, inputPath: source.path, outputPath, scope: request.scope,
          direction: request.direction, degrees: request.degrees, rect: request.rect,
          onProgress: percent => onProgress(percent)
        });
      }
      checkCanceled();
      const file = {
        ...await describe(outputPath, control), editKind: request.kind, editVersion: version,
        originalPath, sourcePath: source.path,
        ...(rotationResult ? {
          rotationScope: request.scope, rotationDirection: request.direction, rotationDegrees: request.degrees,
          rotationReencoded: rotationResult.reencoded
        } : {})
      };
      if (this.closed) throw new Error("The media session is closed.");
      checkCanceled();
      this.directories.add(directory);
      this.files.set(file.path, file);
      return file;
    } catch (error) {
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
      throw error;
    }
  }
  // Unregister first, so no tool can open a removed file. The renderer
  // releases its players before asking to reclaim an owned temporary directory.
  remove(inputPath) {
    const file = this.get(inputPath);
    this.files.delete(file.path);
    const directory = path.dirname(file.path);
    if (file.editKind && this.directories.has(directory)) this.removedDirectories.set(file.path, directory);
    return { removed: true, temporary: this.removedDirectories.has(file.path) };
  }
  async cleanupRemoved(inputPath) {
    if (typeof inputPath !== "string") throw new Error("Invalid removed media path.");
    const resolved = path.resolve(inputPath);
    const directory = this.removedDirectories.get(resolved);
    if (!directory) return { cleaned: true };
    try {
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
      this.removedDirectories.delete(resolved);
      this.directories.delete(directory);
      return { cleaned: true };
    } catch {
      // A native decoder may still hold a handle (especially on Windows).
      // Keep the owned directory registered for window-close cleanup.
      return { cleaned: false };
    }
  }
  async close() {
    this.closed = true;
    this.files.clear();
    const directories = [...this.directories];
    this.removedDirectories.clear();
    const results = await Promise.allSettled(directories.map(directory =>
      fs.rm(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
    ));
    const failures = [];
    results.forEach((result, index) => {
      if (result.status === "fulfilled") this.directories.delete(directories[index]);
      else failures.push(result.reason);
    });
    if (failures.length) throw new AggregateError(failures, "Some temporary media directories could not be removed.");
  }
}
module.exports = { MediaSession };
