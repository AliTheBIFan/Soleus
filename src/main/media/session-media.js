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

async function describe(filePath) {
  const metadata = await probeVideo(filePath);
  const duration = Number(metadata.format?.duration);
  const streams = (metadata.streams || []).map(stream => ({
    type: stream.codec_type, codec: stream.codec_name,
    frameRate: stream.avg_frame_rate || stream.r_frame_rate || null,
    bitrate: Number(stream.bit_rate) || null,
    width: stream.width || null, height: stream.height || null,
    sampleRate: stream.sample_rate || null, channels: stream.channels || null,
    duration: Number(stream.duration) || null
  }));
  if (!Number.isFinite(duration) || duration <= 0 || !streams.some(stream => stream.type === "video")) {
    throw new Error("No usable video or duration.");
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
    const previous = this.files.get(resolved);
    if (previous?.editKind) throw new Error("This temporary video is already in Edited Videos.");
    const file = await describe(resolved);
    if (this.closed) throw new Error("The media session is closed.");
    this.files.set(resolved, file);
    return file;
  }
  // Only a successfully created and probed file is published to the catalogue.
  async createEdit(request) {
    if (!request || !["crop", "trim"].includes(request.kind)) throw new Error("Invalid edit request.");
    const source = this.get(request.inputPath);
    const extension = path.extname(source.path);
    if (!extension) throw new Error("The source has no file extension.");
    if (request.kind === "trim") {
      const { start, end, mode } = request;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start ||
          end > source.duration + .001 || !["keep", "remove"].includes(mode) ||
          (mode === "remove" && source.duration - (end - start) <= .02)) throw new Error("Select a valid range with video remaining.");
    }
    const originalPath = source.originalPath || source.path;
    const version = ++this.nextVersion;
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "soleus-preview-"));
    const label = request.kind === "crop" ? "cropped" : "trimmed";
    const outputPath = path.join(directory, path.basename(originalPath, path.extname(originalPath)).slice(0, 100) + "_" + label + "_" + version + extension);
    const jobId = this.ownerId + ":edit:" + randomUUID();
    try {
      if (this.closed) throw new Error("The media session is closed.");
      if (request.kind === "crop") {
        await cropVideo({ jobId, inputPath: source.path, outputPath, rect: request.rect });
      } else {
        await trimVideo({
          jobId, inputPath: source.path, outputPath, start: request.start,
          end: Math.min(request.end, source.duration), duration: source.duration, mode: request.mode, onProgress: () => {}
        });
      }
      const file = { ...await describe(outputPath), editKind: request.kind, editVersion: version, originalPath, sourcePath: source.path };
      if (this.closed) throw new Error("The media session is closed.");
      this.directories.add(directory);
      this.files.set(file.path, file);
      return file;
    } catch (error) {
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
      throw error;
    }
  }
  async close() {
    this.closed = true;
    this.files.clear();
    const directories = [...this.directories];
    this.directories.clear();
    await Promise.all(directories.map(directory => fs.rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 })));
  }
}
module.exports = { MediaSession };
