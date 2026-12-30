const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { getMediaBinary } = require("./binaries");

const jobs = new Map();
const MAX_CLIPS = 200;
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const videoStream = source => source.streams.find(s => s.codec_type === "video" && !s.disposition?.attached_pic);
const audioStream = source => source.streams.find(s => s.codec_type === "audio");
const sum = values => values.reduce((a, b) => a + b, 0);

function run(binary, args, job, onLine = () => {}, collect = false) {
  return new Promise((resolve, reject) => {
    if (job?.canceled) return reject(new Error("Merge canceled."));
    const child = spawn(getMediaBinary(binary), args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    if (job) job.child = child;
    let buffer = "", stdout = "", stderr = "", settled = false;
    const timer = binary === "ffprobe" ? setTimeout(() => { child.kill(); finish(new Error("FFprobe timed out.")); }, 30000) : null;
    function finish(error) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (job?.child === child) job.child = null;
      error ? reject(error) : resolve(stdout);
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      if (collect) stdout += chunk;
      else {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();
        lines.forEach(onLine);
      }
    });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-14000); });
    child.on("error", error => finish(new Error("Could not start " + binary + ": " + error.message)));
    child.on("close", code => finish(job?.canceled ? new Error("Merge canceled.") : code === 0 ? null :
      new Error(stderr.trim() || binary + " exited with code " + code)));
  });
}

async function inspect(file, job) {
  const data = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-show_data_hash", "sha256", "-of", "json", file], job, undefined, true));
  const v = videoStream(data);
  if (!v || !positive(v.width) || !positive(v.height) || !positive(data.format?.duration)) {
    throw new Error(path.basename(file) + ": no usable video or duration.");
  }
  return { ...data, file, duration: Number(data.format.duration) };
}

function signature(stream) {
  const fields = ["codec_type", "codec_name", "profile", "level", "codec_tag_string", "time_base",
    "width", "height", "pix_fmt", "sample_aspect_ratio", "field_order", "r_frame_rate",
    "color_range", "color_space", "color_transfer", "color_primaries", "chroma_location",
    "sample_fmt", "sample_rate", "channels", "channel_layout", "bits_per_raw_sample", "extradata_hash"];
  return JSON.stringify([fields.map(key => stream[key] ?? null), stream.side_data_list ?? [], stream.disposition ?? {}, stream.tags?.language ?? null]);
}

function describe(sources) {
  const first = sources[0];
  const format = first.format.format_name;
  const ext = path.extname(first.file).toLowerCase();
  const supported = [".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi", ".mpeg", ".mpg", ".wmv", ".flv", ".3gp"];
  let reason = "";
  // Only simple video/audio layouts are eligible. Avoid silently losing tracks or
  // concatenating differing codec initialization data, time bases or orientations.
  const simple = s => s.streams.filter(x => x.codec_type === "video").length === 1 &&
    s.streams.filter(x => x.codec_type === "audio").length <= 1 &&
    s.streams.every(x => ["video", "audio"].includes(x.codec_type)) &&
    !s.streams.some(x => x.disposition?.attached_pic) &&
    !s.streams.some(x => ["h264", "hevc", "av1", "aac", "opus", "vorbis"].includes(x.codec_name) && !x.extradata_hash);
  if (!supported.includes(ext) || !sources.every(s => s.format.format_name === format)) reason = "Container formats differ or are unsupported for direct copy.";
  else if (!sources.every(simple)) reason = "Track layouts or codec initialization data need normalization.";
  else if (sources.some(s => s.streams.length !== first.streams.length ||
    s.streams.some((stream, i) => signature(stream) !== signature(first.streams[i])))) reason = "Codec, resolution, frame rate, audio, or stream parameters differ.";
  // Large gaps between track ends can cause visible pauses or audio drift.
  else if (sources.some(s => s.streams.some(x => positive(x.duration) && Math.abs(Number(x.duration) - s.duration) > 0.25))) reason = "Audio and video durations differ.";
  return { canCopy: !reason, reason, extension: !reason ? ext : ".mp4",
    duration: sum(sources.map(s => s.duration)),
    extraTracks: sources.some(s => s.streams.filter(x => x.codec_type === "video").length > 1 ||
      s.streams.filter(x => x.codec_type === "audio").length > 1 || s.streams.some(x => !["video","audio"].includes(x.codec_type) || x.disposition?.attached_pic)) };
}

async function readSources(files, job) {
  if (!Array.isArray(files) || files.length < 2 || files.length > MAX_CLIPS) throw new Error("Add between 2 and " + MAX_CLIPS + " clips.");
  const cache = new Map(), result = [];
  for (const file of files) {
    if (!cache.has(file)) cache.set(file, await inspect(file, job));
    result.push(cache.get(file));
  }
  return result;
}
async function inspectMerge(files) { return describe(await readSources(files)); }

function concatLine(file) {
  if (/[\r\n\0]/.test(file)) throw new Error("A file path contains an unsupported line break.");
  const absolute = path.resolve(file);
  const local = process.platform === "win32" ? absolute.replace(/\\/g, "/") : absolute;
  return "file 'file:" + local.replace(/'/g, "'\\''") + "'";
}

function ffmpeg(args, job, duration, report) {
  return run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", "-progress", "pipe:1", "-nostats", ...args], job, line => {
    if (line.startsWith("out_time_us=")) {
      const seconds = Number(line.slice(12)) / 1e6;
      if (Number.isFinite(seconds)) report(Math.max(0, Math.min(1, seconds / duration)));
    }
  });
}

function getTarget(first) {
  const video = videoStream(first);
  const rotation = Math.abs(Number(video.side_data_list?.find(s => s.rotation !== undefined)?.rotation || 0)) % 180;
  const sar = (video.sample_aspect_ratio || "1:1").split(":").map(Number);
  const displayWidth = video.width * (positive(sar[0]) && positive(sar[1]) ? sar[0] / sar[1] : 1);
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  const [w, h] = rotation === 90 ? [video.height, displayWidth] : [displayWidth, video.height];
  const [n, d] = (video.avg_frame_rate || "30/1").split("/").map(Number);
  const fps = n / d;
  return { width: even(w), height: even(h), fps: fps >= 1 && fps <= 60 ? n + "/" + d : "30" };
}

async function normalize(source, target, output, job, report, useAudio) {
  const v = videoStream(source), a = audioStream(source);
  const duration = source.duration;
  const { width, height, fps } = target;
  const args = ["-xerror", "-i", source.file];
  if (useAudio && !a) args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
  // First restore square pixels, then fit without stretching and letterbox.
  const vf = "scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=" + width + ":" + height +
    ":force_original_aspect_ratio=decrease:force_divisible_by=2,pad=" + width + ":" + height +
    ":(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=" + fps + ",format=yuv420p,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=" + duration;
  args.push("-map", "0:" + v.index, "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p");
  if (useAudio) args.push("-map", a ? "0:" + a.index : "1:a:0", "-af", "aresample=48000:async=1:first_pts=0,apad", "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k");
  else args.push("-an");
  args.push("-t", String(duration), "-map_metadata", "-1", "-map_chapters", "-1", "-n", output);
  await ffmpeg(args, job, duration, report);
}

async function mergeVideo({ jobId, files, outputPath, mode, onProgress = () => {} }) {
  if (jobs.has(jobId)) throw new Error("A merge is already running.");
  if (!["copy", "normalize"].includes(mode)) throw new Error("Choose a merge mode.");
  const job = { canceled: false, child: null };
  jobs.set(jobId, job);
  let directory;
  const report = p => onProgress(Math.max(0, Math.min(99, Math.round(p))));
  try {
    const sources = await readSources(files, job);
    const plan = describe(sources);
    if (mode === "copy" && !plan.canCopy) throw new Error(plan.reason + " Choose Re-encode to merge these files.");
    const extension = mode === "copy" ? plan.extension : ".mp4";
    if (path.extname(outputPath).toLowerCase() !== extension) throw new Error("Save the result with the " + extension + " extension.");
    // Do not overwrite even if the save dialog allowed an existing filename.
    try { await fs.lstat(outputPath); throw new Error("Output already exists. Choose a new filename."); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    directory = await fs.mkdtemp(path.join(path.dirname(path.resolve(outputPath)), ".soleus-merge-"));
    const resultPath = path.join(directory, "result" + extension);
    let inputs = files;
    if (mode === "normalize") {
      const target = getTarget(sources[0]), useAudio = sources.some(audioStream);
      const cache = new Map();
      const unique = [...new Map(sources.map(s => [s.file, s])).values()];
      let elapsed = 0;
      const total = sum(unique.map(s => s.duration));
      for (const source of unique) {
        const output = path.join(directory, "clip-" + cache.size + ".mp4");
        await normalize(source, target, output, job, p => report(90 * (elapsed + p * source.duration) / total), useAudio);
        cache.set(source.file, output);
        elapsed += source.duration;
      }
      inputs = files.map(file => cache.get(file));
    }
    const list = path.join(directory, "concat.ffconcat");
    await fs.writeFile(list, "ffconcat version 1.0\n" + inputs.map(concatLine).join("\n") + "\n", "utf8");
    const args = ["-f", "concat", "-safe", "0", "-i", list, "-map", "0", "-c", "copy", "-map_chapters", "-1"];
    if ([".mp4", ".mov", ".m4v", ".3gp"].includes(extension)) args.push("-movflags", "+faststart");
    args.push("-n", resultPath);
    // FFmpeg may adjust small AAC priming DTS overlaps at clip boundaries.
    // The streams are copied, not decoded; validate the result before publishing.
    await ffmpeg(args, job, plan.duration, p => report(mode === "copy" ? p * 99 : 90 + p * 9));
    const verified = await inspect(resultPath, job);
    const stats = await fs.stat(resultPath);
    if (!stats.size || Math.abs(verified.duration - plan.duration) > Math.max(1, sources.length * 0.25)) {
      throw new Error("Output duration did not match the timeline. No file was saved.");
    }
    if (job.canceled) throw new Error("Merge canceled.");
    // Exclusive publication protects sources and any concurrently created output.
    await fs.copyFile(resultPath, outputPath, require("node:fs").constants.COPYFILE_EXCL);
    onProgress(100);
    return { outputPath, size: stats.size, mode };
  } finally {
    jobs.delete(jobId);
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
function cancelMerge(jobId) {
  const job = jobs.get(jobId);
  if (!job) return false;
  job.canceled = true;
  job.child?.kill();
  return true;
}
module.exports = { inspectMerge, mergeVideo, cancelMerge, MAX_CLIPS };
