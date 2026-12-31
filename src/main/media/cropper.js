const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { getMediaBinary } = require("./binaries");
const { probeVideo } = require("./probe");
const { streamRotation } = require("./rotator");

const activeJobs = new Map();
const extensions = new Set([".mp4", ".mov", ".m4v", ".mkv"]);
const sides = ["left", "right", "top", "bottom"];

function run(args, { job, timeout = 0, onLine = () => {}, onErrorLine = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    if (job?.canceled) return reject(new Error("Crop canceled."));
    const child = spawn(getMediaBinary("ffmpeg"), args, { windowsHide: true });
    if (job) job.child = child;
    let stderr = "", out = "", err = "", timedOut = false, callbackError = null;
    const timer = timeout ? setTimeout(() => { timedOut = true; child.kill(); }, timeout) : null;
    function consume(chunk, previous, callback) {
      const lines = (previous + chunk).split(/\r?\n/);
      const remainder = lines.pop() || "";
      try { for (const line of lines) callback(line); }
      catch (error) { callbackError = error; child.kill(); }
      return remainder;
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { out = consume(chunk, out, onLine); });
    child.stderr.on("data", chunk => {
      stderr = (stderr + chunk).slice(-6000);
      err = consume(chunk, err, onErrorLine);
    });
    child.once("error", error => {
      clearTimeout(timer);
      reject(new Error("Could not start FFmpeg: " + error.message));
    });
    child.once("close", code => {
      clearTimeout(timer);
      if (job?.child === child) job.child = null;
      if (job?.canceled) return reject(new Error("Crop canceled."));
      if (timedOut) return reject(new Error("Timed out while inspecting the video bitstream."));
      if (callbackError) return reject(callbackError);
      try { if (out) onLine(out); if (err) onErrorLine(err); }
      catch (error) { return reject(error); }
      if (code !== 0) return reject(new Error("FFmpeg could not process this video without re-encoding. " + stderr.trim()));
      resolve();
    });
  });
}

// Read the absolute SPS crop margins, not ffprobe's coded_width/height (which
// can already include the conformance crop). This also preserves existing padding.
function createSpsReader(codec, onGeometry) {
  let fields = null;
  const h264 = codec === "h264";
  function flush() {
    if (!fields) return;
    const f = fields;
    fields = null;
    if ((f.chroma_format_idc ?? (h264 ? 1 : -1)) !== 1 || f.separate_colour_plane_flag ||
        (h264 && f.frame_mbs_only_flag !== 1)) {
      throw new Error("Only progressive 4:2:0 video is supported for no-re-encode cropping.");
    }
    const codedWidth = h264 ? (f.pic_width_in_mbs_minus1 + 1) * 16 : f.pic_width_in_luma_samples;
    const codedHeight = h264 ? (f.pic_height_in_map_units_minus1 + 1) * 16 : f.pic_height_in_luma_samples;
    const flag = h264 ? f.frame_cropping_flag : f.conformance_window_flag;
    if (!Number.isInteger(codedWidth) || !Number.isInteger(codedHeight) || ![0, 1].includes(flag)) {
      throw new Error("Could not identify the coded frame geometry.");
    }
    const offsets = Object.fromEntries(sides.map(side => {
      const units = flag ? f[h264 ? "frame_crop_" + side + "_offset" : "conf_win_" + side + "_offset"] : 0;
      if (!Number.isInteger(units) || units < 0) throw new Error("Invalid crop margins in the video bitstream.");
      return [side, units * 2];
    }));
    const width = codedWidth - offsets.left - offsets.right;
    const height = codedHeight - offsets.top - offsets.bottom;
    if (width <= 0 || height <= 0) throw new Error("Invalid visible frame geometry.");
    onGeometry({ codedWidth, codedHeight, width, height, ...offsets });
  }
  return {
    line(line) {
      const trace = /^\[trace_headers @ [^\]]+\]\s*(.*)$/.exec(line);
      if (!trace) return;
      if (trace[1] === "Sequence Parameter Set") { flush(); fields = {}; return; }
      if (!fields) return;
      const field = /^\d+\s+([\w\[\]]+)\s+[01]+\s*=\s*(-?\d+)\s*$/.exec(trace[1]);
      if (field) fields[field[1]] = Number(field[2]);
      else flush();
    },
    finish: flush
  };
}

function sameGeometry(a, b) {
  return a && b && ["codedWidth", "codedHeight", "width", "height", ...sides].every(key => a[key] === b[key]);
}

async function inspect(inputPath, job) {
  if (!extensions.has(path.extname(inputPath).toLowerCase())) {
    throw new Error("This mode currently supports MP4, MOV, M4V and MKV containers.");
  }
  const metadata = await probeVideo(inputPath);
  const videos = (metadata.streams || []).filter(s => s.codec_type === "video");
  const stream = videos[0];
  if (videos.length !== 1 || stream.disposition?.attached_pic || !["h264", "hevc"].includes(stream.codec_name)) {
    throw new Error("Select a file with one H.264 (AVC) or H.265 (HEVC) video stream.");
  }
  if (!/^yuvj?420p(?:\d+(?:le|be))?$/.test(stream.pix_fmt || "") ||
      (stream.field_order && !["progressive", "unknown"].includes(stream.field_order))) {
    throw new Error("Only progressive 4:2:0 video is supported.");
  }
  if ((stream.sample_aspect_ratio && !["1:1", "0:1", "N/A"].includes(stream.sample_aspect_ratio)) ||
      stream.side_data_list?.some(s => s.side_data_type === "Display Matrix") ||
      Number(stream.tags?.rotate || 0) !== 0) {
    throw new Error("Rotated, mirrored or non-square-pixel videos are not supported in this mode.");
  }
  const availableFilters = new Set();
  await run(["-hide_banner", "-bsfs"], { job, timeout: 5000, onLine: line => availableFilters.add(line.trim()) });
  if (!availableFilters.has("trace_headers") || !availableFilters.has(stream.codec_name === "h264" ? "h264_metadata" : "hevc_metadata")) {
    throw new Error("The installed FFmpeg build lacks the required bitstream filters.");
  }
  let geometry;
  const reader = createSpsReader(stream.codec_name, next => {
    if (geometry && !sameGeometry(geometry, next)) throw new Error("Videos with changing frame geometry are not supported.");
    geometry = next;
  });
  await run(["-hide_banner", "-nostdin", "-loglevel", "info", "-i", inputPath,
    "-map", "0:v:0", "-c", "copy", "-bsf:v", "trace_headers", "-frames:v", "1", "-f", "null", "-"],
    { job, timeout: 20000, onErrorLine: reader.line });
  reader.finish();
  if (!geometry || geometry.width !== stream.width || geometry.height !== stream.height) {
    throw new Error("The video display size does not match its bitstream. This file cannot be safely cropped in this mode.");
  }
  if (geometry.width < 2 || geometry.height < 2 || geometry.width % 2 || geometry.height % 2) {
    throw new Error("The source dimensions must be even.");
  }
  return { geometry, stream, metadata };
}

async function inspectCrop(inputPath) {
  try {
    const { geometry, stream } = await inspect(inputPath);
    return { supported: true, width: geometry.width, height: geometry.height, codec: stream.codec_name, step: 2 };
  } catch (error) {
    // A rotated display matrix cannot be cropped with the bitstream-only
    // path. Allow a visible draft for normal quarter-turn sources instead,
    // and explicitly mark that confirming a crop requires encoding.
    if (extensions.has(path.extname(inputPath).toLowerCase()) && /Rotated, mirrored or non-square/.test(error.message)) {
      try {
        const metadata = await probeVideo(inputPath);
        const videos = (metadata.streams || []).filter(s => s.codec_type === "video");
        const stream = videos[0];
        const display = stream?.side_data_list?.find(s => s.side_data_type === "Display Matrix");
        const matrix = display?.displaymatrix?.trim().split(/\n/).map(line => line.split(":").at(-1).trim().split(/\s+/).map(Number));
        const normalMatrix = !display || (matrix?.length === 3 && matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0] > 0);
        const angle = Number(display?.rotation ?? stream?.tags?.rotate);
        const rotation = streamRotation(stream);
        if (videos.length === 1 && !stream.disposition?.attached_pic && ["h264", "hevc"].includes(stream.codec_name) &&
            /^yuvj?420p(?:\d+(?:le|be))?$/.test(stream.pix_fmt || "") &&
            (!stream.field_order || ["progressive", "unknown"].includes(stream.field_order)) &&
            (!stream.sample_aspect_ratio || ["1:1", "0:1", "N/A"].includes(stream.sample_aspect_ratio)) &&
            normalMatrix && Number.isFinite(angle) && Math.abs(angle % 90) < .01 && rotation &&
            [stream.width, stream.height].every(n => Number.isSafeInteger(n) && n >= 2 && n % 2 === 0)) {
          const swapped = rotation % 180 !== 0;
          return { supported: true, width: swapped ? stream.height : stream.width, height: swapped ? stream.width : stream.height,
            codec: stream.codec_name, step: 2, requiresReencode: true };
        }
      } catch {}
    }
    return { supported: false, reason: error.message };
  }
}

function calculateCrop(geometry, rect) {
  const { x, y, width, height } = rect || {};
  if (![x, y, width, height].every(n => Number.isSafeInteger(n) && n >= 0 && n % 2 === 0) ||
      width < 2 || height < 2 || x + width > geometry.width || y + height > geometry.height) {
    throw new Error("Enter an in-bounds crop rectangle with even pixel values and a positive size.");
  }
  if (x === 0 && y === 0 && width === geometry.width && height === geometry.height) {
    throw new Error("Select a smaller area before exporting.");
  }
  return {
    codedWidth: geometry.codedWidth, codedHeight: geometry.codedHeight, width, height,
    left: geometry.left + x, top: geometry.top + y,
    right: geometry.right + geometry.width - x - width,
    bottom: geometry.bottom + geometry.height - y - height
  };
}

async function cropVideo({ jobId, inputPath, outputPath, rect, onProgress = () => {} }) {
  if (activeJobs.has(jobId)) throw new Error("A crop with this ID is already running.");
  if (path.extname(outputPath).toLowerCase() !== path.extname(inputPath).toLowerCase()) {
    throw new Error("Keep the original file extension.");
  }
  if (path.resolve(inputPath) === path.resolve(outputPath) || fs.existsSync(outputPath)) {
    throw new Error("Choose a new output file. Existing files are never overwritten.");
  }
  const fill = rect?.fill ?? "crop";
  if (!["crop", "black", "white"].includes(fill)) throw new Error("Invalid outside-area mode.");
  const job = { child: null, canceled: false };
  activeJobs.set(jobId, job);
  let tempDir;
  function checkCanceled() { if (job.canceled) throw new Error("Crop canceled."); }
  try {
    onProgress(0);
    const { geometry, stream, metadata } = await inspect(inputPath, job);
    checkCanceled();
    const fillRect = fill !== "crop" && rect.center === true ? {
      ...rect,
      x: Math.round(((geometry.width - rect.width) / 2) / 2) * 2,
      y: Math.round(((geometry.height - rect.height) / 2) / 2) * 2
    } : rect;
    const target = calculateCrop(geometry, fillRect);
    if (fill !== "crop") {
      rect = fillRect;
      const ext = path.extname(outputPath);
      tempDir = fs.mkdtempSync(path.join(path.dirname(outputPath), ".soleus-crop-"));
      const tempPath = path.join(tempDir, "output" + ext);
      const duration = Number(metadata.format?.duration);
      const muxer = ext.toLowerCase() === ".m4v" ? ["-f", "mp4"] : [];
      const draw = [
        rect.y > 0 ? "drawbox=x=0:y=0:w=iw:h=" + rect.y + ":color=" + fill + ":t=fill" : "",
        geometry.height - rect.y - rect.height > 0 ? "drawbox=x=0:y=" + (rect.y+rect.height) + ":w=iw:h=" + (geometry.height-rect.y-rect.height) + ":color=" + fill + ":t=fill" : "",
        rect.x > 0 ? "drawbox=x=0:y=" + rect.y + ":w=" + rect.x + ":h=" + rect.height + ":color=" + fill + ":t=fill" : "",
        geometry.width-rect.x-rect.width > 0 ? "drawbox=x=" + (rect.x+rect.width) + ":y=" + rect.y + ":w=" + (geometry.width-rect.x-rect.width) + ":h=" + rect.height + ":color=" + fill + ":t=fill" : ""
      ].filter(Boolean).join(",");
      await run(["-hide_banner","-nostdin","-loglevel","error","-i",inputPath,"-map","0","-map_metadata","0","-map_chapters","0","-c","copy","-c:v:0","libx264","-pix_fmt","yuv420p","-vf",draw,"-progress","pipe:1","-nostats",...muxer,"-n",tempPath], {job,onLine:line=>{
        if(line.startsWith("out_time_us=")&&duration>0) onProgress(Math.max(0,Math.min(95,Math.round(Number(line.slice(12))/1e6/duration*95))));
      }});
      checkCanceled();
      onProgress(96);
      const verified = await inspect(tempPath,job);
      const inputStreams=metadata.streams||[], outputStreams=verified.metadata.streams||[];
      if(verified.geometry.width!==geometry.width || verified.geometry.height!==geometry.height || verified.stream.codec_name!=="h264" || inputStreams.length!==outputStreams.length || inputStreams.some((stream,i)=>stream.codec_type!==outputStreams[i].codec_type || (stream.codec_type!=="video" && stream.codec_name!==outputStreams[i].codec_name))) throw new Error("Fill output verification failed.");
      const size=fs.statSync(tempPath).size;
      if(!size) throw new Error("FFmpeg created an empty file.");
      checkCanceled();
      try { fs.linkSync(tempPath,outputPath); } catch(error) {
        if(!["EPERM","ENOTSUP","EOPNOTSUPP","EXDEV","ENOSYS"].includes(error.code)) throw error;
        await fs.promises.copyFile(tempPath,outputPath,fs.constants.COPYFILE_EXCL);
      }
      onProgress(100);
      return {outputPath,size,width:geometry.width,height:geometry.height};
    }
    const filter = (stream.codec_name === "h264" ? "h264_metadata" : "hevc_metadata") + "=" +
      sides.map(side => "crop_" + side + "=" + target[side]).join(":");
    // Parse every source SPS during the copy. A midstream geometry change
    // invalidates absolute crop offsets; fail rather than deliver a broken file.
    const reader = createSpsReader(stream.codec_name, next => {
      if (!sameGeometry(geometry, next)) throw new Error("The source changes frame geometry during playback. Crop canceled safely.");
    });
    tempDir = fs.mkdtempSync(path.join(path.dirname(outputPath), ".soleus-crop-"));
    const bitstreamPath = path.join(tempDir, "bitstream" + path.extname(outputPath));
    const tempPath = path.join(tempDir, "output" + path.extname(outputPath));
    const duration = Number(metadata.format?.duration);
    // FFmpeg guesses its legacy iPod muxer from .m4v, which rejects HEVC.
    // These are ISO-BMFF files; use the MP4 muxer explicitly for M4V.
    const muxer = path.extname(outputPath).toLowerCase() === ".m4v" ? ["-f", "mp4"] : [];
    await run(["-hide_banner", "-nostdin", "-loglevel", "info", "-i", inputPath,
      "-map", "0", "-map_metadata", "0", "-map_chapters", "0", "-c", "copy",
      "-bsf:v:0", "trace_headers," + filter, "-progress", "pipe:1", "-nostats", ...muxer, "-n", bitstreamPath],
      { job, onErrorLine: reader.line, onLine: line => {
        if (line.startsWith("out_time_us=") && duration > 0) {
          const time = Number(line.slice(12)) / 1e6;
          if (Number.isFinite(time)) onProgress(Math.max(0, Math.min(75, Math.round(time / duration * 75))));
        }
      } });
    reader.finish();
    checkCanceled();
    // The first mux may retain the source's container-level width/height
    // even when its SPS is updated. Re-open the updated stream and remux it
    // so the container header agrees with the bitstream. Both passes are copy-only.
    onProgress(75);
    await run(["-hide_banner", "-nostdin", "-loglevel", "error", "-i", bitstreamPath,
      "-map", "0", "-map_metadata", "0", "-map_chapters", "0", "-c", "copy",
      "-progress", "pipe:1", "-nostats", ...muxer, "-n", tempPath], {
      job, onLine: line => {
        if (line.startsWith("out_time_us=") && duration > 0) {
          const time = Number(line.slice(12)) / 1e6;
          if (Number.isFinite(time)) onProgress(Math.max(75, Math.min(95, 75 + Math.round(time / duration * 20))));
        }
      }
    });
    checkCanceled();
    onProgress(96);
    const verified = await inspect(tempPath, job);
    const inputStreams = metadata.streams || [], outputStreams = verified.metadata.streams || [];
    if (!sameGeometry(target, verified.geometry) || inputStreams.length !== outputStreams.length ||
        inputStreams.some((s, i) => s.codec_type !== outputStreams[i].codec_type || s.codec_name !== outputStreams[i].codec_name)) {
      throw new Error("Output verification failed: crop geometry or stream codecs did not match.");
    }
    checkCanceled();
    const size = fs.statSync(tempPath).size;
    if (!size) throw new Error("FFmpeg created an empty file.");
    // Publish atomically without replacing an existing file, even if it appeared
    // after the save dialog. FAT/exFAT may not support hard links.
    try { fs.linkSync(tempPath, outputPath); }
    catch (error) {
      if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS"].includes(error.code)) throw error;
      await fs.promises.copyFile(tempPath, outputPath, fs.constants.COPYFILE_EXCL);
    }
    onProgress(100);
    return { outputPath, size, width: target.width, height: target.height };
  } finally {
    activeJobs.delete(jobId);
    if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {} }
  }
}

function cancelCrop(jobId) {
  const job = activeJobs.get(jobId);
  if (!job) return;
  job.canceled = true;
  if (job.child) job.child.kill();
}

module.exports = { inspectCrop, cropVideo, cancelCrop, calculateCrop, createSpsReader };
