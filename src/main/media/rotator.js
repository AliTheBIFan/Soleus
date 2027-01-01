const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { getMediaBinary } = require("./binaries");
const { probeVideo } = require("./probe");

const activeJobs = new Map();
const supportedExtensions = new Set([".mp4", ".mov", ".m4v", ".mkv"]);
function normalizeRotation(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return ((Math.round(n / 90) * 90) % 360 + 360) % 360;
}
function streamRotation(stream) {
  const display = stream.side_data_list?.find(item => item.side_data_type === "Display Matrix");
  if (display && Number.isFinite(Number(display.rotation))) return normalizeRotation(-Number(display.rotation));
  return normalizeRotation(stream.tags?.rotate ?? 0);
}
function run(args, job, onProgress, duration) {
  return new Promise((resolve, reject) => {
    if (job.canceled) return reject(new Error("Rotation canceled."));
    const child = spawn(getMediaBinary("ffmpeg"), args, { windowsHide: true });
    job.child = child;
    let stderr = "", pending = "", settled = false;
    const timer = setTimeout(() => { if (!settled) { job.timedOut = true; child.kill(); } }, 21600000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      pending += chunk;
      const lines = pending.split(/\r?\n/); pending = lines.pop() || "";
      for (const line of lines) if (line.startsWith("out_time_us=") && duration > 0) {
        const seconds = Number(line.slice(12)) / 1e6;
        if (Number.isFinite(seconds)) onProgress(Math.max(0, Math.min(95, Math.round(seconds / duration * 95))));
      }
    });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-7000); });
    child.once("error", error => {
      settled = true; clearTimeout(timer);
      reject(new Error("Could not start FFmpeg: " + error.message));
    });
    child.once("close", code => {
      settled = true; clearTimeout(timer);
      if (job.child === child) job.child = null;
      if (job.canceled) return reject(new Error("Rotation canceled."));
      if (job.timedOut) return reject(new Error("FFmpeg timed out while rotating the video."));
      if (code !== 0) return reject(new Error(stderr.trim() || "FFmpeg could not rotate this video."));
      resolve();
    });
  });
}
function muxerArgs(outputPath) {
  return path.extname(outputPath).toLowerCase() === ".m4v" ? ["-f", "mp4"] : [];
}
async function publish(tempPath, outputPath) {
  if (!fs.existsSync(tempPath) || fs.statSync(tempPath).size <= 0) throw new Error("FFmpeg did not create a valid output file.");
  try { await fsp.link(tempPath, outputPath); }
  catch (error) {
    if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS"].includes(error.code)) throw error;
    await fsp.copyFile(tempPath, outputPath, fs.constants.COPYFILE_EXCL);
  }
  return fs.statSync(outputPath).size;
}
function validateRect(rect, stream) {
  const { x, y, width, height } = rect || {};
  if (![x,y,width,height].every(n => Number.isSafeInteger(n) && n >= 0 && n % 2 === 0) ||
      width < 2 || height < 2 || x + width > stream.width || y + height > stream.height) {
    throw new Error("The selected frame is invalid or outside the source video.");
  }
  return { x, y, width, height };
}
function physicalRotationFilter(degrees) {
  if (degrees === 90) return "transpose=clock";
  if (degrees === 180) return "hflip,vflip";
  if (degrees === 270) return "transpose=cclock";
  return null;
}
async function rotateVideo({ jobId, inputPath, outputPath, scope, direction, degrees: requestedDegrees, rect, onProgress = () => {} }) {
  if (typeof jobId !== "string" || activeJobs.has(jobId)) throw new Error("Invalid or duplicate rotation job.");
  if (!supportedExtensions.has(path.extname(inputPath).toLowerCase()) ||
      path.extname(outputPath).toLowerCase() !== path.extname(inputPath).toLowerCase()) {
    throw new Error("Rotation currently supports MP4, MOV, M4V and MKV files. Keep the original file extension.");
  }
  if (!["whole", "frame"].includes(scope) ||
      (requestedDegrees === undefined ? !["left", "right"].includes(direction) :
        scope !== "whole" || ![0, 90, 180, 270].includes(requestedDegrees) || (!requestedDegrees && !rect))) {
    throw new Error("Choose a valid rotation target and direction.");
  }
  if (path.resolve(inputPath) === path.resolve(outputPath) || fs.existsSync(outputPath)) throw new Error("Choose a new output file. Existing files are never overwritten.");
  const job = { child: null, canceled: false, timedOut: false };
  activeJobs.set(jobId, job);
  let tempDir;
  try {
    tempDir = await fsp.mkdtemp(path.join(path.dirname(outputPath), ".soleus-rotate-"));
    const tempPath = path.join(tempDir, "rotated" + path.extname(outputPath));
    const degrees = requestedDegrees ?? (direction === "right" ? 90 : 270);
    onProgress(0);
    const metadata = await probeVideo(inputPath, job);
    const videos = (metadata.streams || []).filter(stream => stream.codec_type === "video");
    if (videos.length !== 1 || videos[0].disposition?.attached_pic) throw new Error("Rotation requires exactly one regular video stream (cover-art video streams are not supported).");
    const stream = videos[0];
    const duration = Number(metadata.format?.duration) || 0;
    if (scope === "frame") {
      if (streamRotation(stream) !== 0) throw new Error("Crop the frame only after removing the source video's existing rotation.");
      const area = validateRect(rect, stream);
      const videoFilter = "crop=" + area.width + ":" + area.height + ":" + area.x + ":" + area.y + "," + physicalRotationFilter(degrees);
      await run(["-hide_banner","-nostdin","-y","-i",inputPath,"-map","0:v:0","-map","0:a?","-map_metadata","0","-map_chapters","0",
        "-vf",videoFilter,"-c:v","libx264","-preset","medium","-crf","18","-pix_fmt","yuv420p","-c:a","copy",
        "-metadata:s:v:0","rotate=0","-progress","pipe:1","-nostats",...muxerArgs(tempPath),tempPath], job, onProgress, duration);
      if (job.canceled) throw new Error("Rotation canceled.");
      onProgress(97);
      const verified = await probeVideo(tempPath, job);
      const out = (verified.streams || []).find(item => item.codec_type === "video");
      if (!out || out.width !== area.height || out.height !== area.width) throw new Error("Rotated frame verification failed.");
      const size = await publish(tempPath, outputPath);
      onProgress(100);
      return { outputPath, size, width: out.width, height: out.height, reencoded: true, scope };
    }

    const targetRotation = (streamRotation(stream) + degrees) % 360;
    // New editor: a crop is a final rectangle in DISPLAY coordinates,
    // after the whole-video rotation. The frame-only button never calls
    // this function. Render the confirmed combined edit in a single pass.
    if (rect) {
      const swapped = targetRotation % 180 !== 0;
      const frame = { width: swapped ? stream.height : stream.width, height: swapped ? stream.width : stream.height };
      const area = validateRect(rect, frame);
      const fill = rect.fill ?? "crop";
      if (!["crop", "black", "white"].includes(fill)) throw new Error("Invalid outside-area mode.");
      if (fill !== "crop" && rect.center === true) {
        area.x = Math.round((frame.width - area.width) / 4) * 2;
        area.y = Math.round((frame.height - area.height) / 4) * 2;
      }
      const filters = [physicalRotationFilter(degrees)];
      if (fill === "crop") {
        filters.push("crop=" + area.width + ":" + area.height + ":" + area.x + ":" + area.y);
      } else {
        const {x,y,width,height} = area;
        if (y) filters.push("drawbox=x=0:y=0:w=iw:h=" + y + ":color=" + fill + ":t=fill");
        if (frame.height-y-height) filters.push("drawbox=x=0:y=" + (y+height) + ":w=iw:h=" + (frame.height-y-height) + ":color=" + fill + ":t=fill");
        if (x) filters.push("drawbox=x=0:y=" + y + ":w=" + x + ":h=" + height + ":color=" + fill + ":t=fill");
        if (frame.width-x-width) filters.push("drawbox=x=" + (x+width) + ":y=" + y + ":w=" + (frame.width-x-width) + ":h=" + height + ":color=" + fill + ":t=fill");
      }
      const videoFilter = filters.filter(Boolean).join(",") || "null";
      await run(["-hide_banner","-nostdin","-y","-i",inputPath,"-map","0","-map_metadata","0","-map_chapters","0",
        "-vf",videoFilter,"-c","copy","-c:v:0","libx264","-preset","medium","-crf","18","-pix_fmt","yuv420p",
        "-metadata:s:v:0","rotate=0","-progress","pipe:1","-nostats",...muxerArgs(tempPath),tempPath], job, onProgress, duration);
      if (job.canceled) throw new Error("Rotation canceled.");
      onProgress(97);
      const verified = await probeVideo(tempPath, job);
      const out = (verified.streams || []).find(item => item.codec_type === "video");
      const expected = fill === "crop" ? area : frame;
      if (!out || out.width !== expected.width || out.height !== expected.height || streamRotation(out) !== 0) throw new Error("Rotated edit verification failed.");
      if (job.canceled) throw new Error("Rotation canceled.");
      const size = await publish(tempPath, outputPath);
      onProgress(100);
      return { outputPath, size, width: out.width, height: out.height, reencoded: true, scope };
    }
    let metadataOnly = false;
    // New FFmpeg versions no longer set a display matrix using rotate
    // metadata. Prefer their input-side display_rotation override; keep
    // the old spelling as a fallback for older builds.
    for (const modern of [true, false]) {
      try {
        const inputOptions = modern ? ["-display_rotation:v:0", String(-targetRotation)] : [];
        const outputOptions = modern ? [] : ["-metadata:s:v:0", "rotate=" + (-targetRotation)];
        await run(["-hide_banner","-nostdin","-y",...inputOptions,"-i",inputPath,"-map","0","-map_metadata","0","-map_chapters","0",
          "-c","copy",...outputOptions,"-progress","pipe:1","-nostats",...muxerArgs(tempPath),tempPath],
          job, onProgress, duration);
        if (!job.canceled) {
          const check = await probeVideo(tempPath, job);
          const out = (check.streams || []).find(item => item.codec_type === "video");
          metadataOnly = !!out && streamRotation(out) === targetRotation;
        }
      } catch (error) {
        if (job.canceled) throw error;
      }
      if (metadataOnly) break;
      try { await fsp.rm(tempPath, { force: true }); } catch {}
    }
    if (job.canceled) throw new Error("Rotation canceled.");
    if (metadataOnly) {
      onProgress(97);
      if (job.canceled) throw new Error("Rotation canceled.");
      const size = await publish(tempPath, outputPath);
      onProgress(100);
      return { outputPath, size, width: targetRotation % 180 ? stream.height : stream.width, height: targetRotation % 180 ? stream.width : stream.height, reencoded: false, scope };
    }

    try { await fsp.rm(tempPath, { force: true }); } catch {}
    const filter = physicalRotationFilter(degrees);
    const inputArgs = ["-hide_banner","-nostdin","-y"];
    inputArgs.push("-i",inputPath,"-map","0","-map_metadata","0","-map_chapters","0",
      "-c","copy","-c:v:0","libx264","-preset","medium","-crf","18","-pix_fmt","yuv420p");
    if (filter) inputArgs.push("-vf",filter);
    inputArgs.push("-metadata:s:v:0","rotate=0","-progress","pipe:1","-nostats",...muxerArgs(tempPath),tempPath);
    await run(inputArgs, job, onProgress, duration);
    if (job.canceled) throw new Error("Rotation canceled.");
    onProgress(97);
    const verified = await probeVideo(tempPath, job);
    const out = (verified.streams || []).find(item => item.codec_type === "video");
    const swapped = targetRotation === 90 || targetRotation === 270;
    if (!out || out.width !== (swapped ? stream.height : stream.width) ||
        out.height !== (swapped ? stream.width : stream.height) || streamRotation(out) !== 0) {
      throw new Error("Rotated video verification failed.");
    }
    if (job.canceled) throw new Error("Rotation canceled.");
    const size = await publish(tempPath, outputPath);
    onProgress(100);
    return { outputPath, size, width: out.width, height: out.height, reencoded: true, scope };
  } finally {
    activeJobs.delete(jobId);
    if (tempDir) { try { await fsp.rm(tempDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); } catch {} }
  }
}
function cancelRotate(jobId) {
  const job = activeJobs.get(jobId);
  if (!job) return;
  job.canceled = true;
  if (job.child) job.child.kill();
}
module.exports = { rotateVideo, cancelRotate, streamRotation };
