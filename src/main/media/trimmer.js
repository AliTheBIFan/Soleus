const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { getMediaBinary } = require("./binaries");
const { cropVideo } = require("./cropper");
const ffmpegPath = getMediaBinary("ffmpeg");
const activeJobs = new Map();

function parseClock(value) {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value || "");
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function runFfmpeg(args, jobId, onProgress, progressStart, progressWeight, totalDuration) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    const job = activeJobs.get(jobId) || {};
    job.child = child;
    activeJobs.set(jobId, job);
    let stdoutBuffer = "";
    let stderr = "";
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      stdoutBuffer += chunk;
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const separator = line.indexOf("=");
        if (separator < 0 || line.slice(0, separator) !== "out_time") continue;
        const elapsed = parseClock(line.slice(separator + 1));
        if (elapsed !== null && totalDuration > 0) {
          const percent = ((progressStart + Math.min(progressWeight, elapsed)) / totalDuration) * 100;
          onProgress(Math.min(99, Math.max(0, Math.round(percent))));
        }
      }
    });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", error => finish(new Error("Could not start FFmpeg: " + error.message)));
    child.on("close", code => {
      if (code === 0) finish();
      else finish(new Error(stderr.trim() || "FFmpeg failed with exit code " + code + "."));
    });
  });
}

function trimVideo({ jobId, inputPath, outputPath, start, end, duration, mode = "keep", crop = null, onProgress }) {
  return new Promise(async (resolve, reject) => {
    let tempDirectory = null;
    let outputMayBeOwned = false;
    const cleanup = () => {
      if (tempDirectory) {
        try { fs.rmSync(tempDirectory, { recursive: true, force: true }); } catch {}
        tempDirectory = null;
      }
    };
    const fail = error => {
      activeJobs.delete(jobId);
      try { if (outputMayBeOwned && fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
      cleanup();
      reject(error);
    };

    try {
      if (!ffmpegPath) throw new Error("FFmpeg binary is unavailable for this platform.");
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error("The selected range is invalid.");
      if (!Number.isFinite(duration) || duration <= 0 || end > duration + 0.05) throw new Error("The video duration or selected range is invalid.");
      if (!["keep", "remove"].includes(mode)) throw new Error("Unknown edit mode.");
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) throw new Error("The source video could not be found.");
      if (fs.existsSync(outputPath)) throw new Error("The output file already exists. Choose a different name.");

      outputMayBeOwned = true;
      activeJobs.set(jobId, { child: null, outputPath, cancelRequested: false });
      let workingInputPath = inputPath;
      if (crop) {
        tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-edit-"));
        workingInputPath = path.join(tempDirectory, "cropped" + path.extname(inputPath));
        await cropVideo({
          jobId: jobId + "-crop",
          inputPath,
          outputPath: workingInputPath,
          rect: crop,
          onProgress: percent => onProgress(Math.min(30, Math.round(percent * 0.3)))
        });
      }

      if (mode === "keep") {
        const segmentDuration = end - start;
        await runFfmpeg(
          ["-hide_banner","-loglevel","error","-ss",String(start),"-i",workingInputPath,"-t",String(segmentDuration),"-map","0","-c","copy","-avoid_negative_ts","make_zero","-progress","pipe:1","-nostats","-n",outputPath],
          jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p), 0, segmentDuration, segmentDuration
        );
      } else {
        const firstDuration = start;
        const secondDuration = duration - end;
        const remainingDuration = firstDuration + secondDuration;
        if (remainingDuration <= 0.02) throw new Error("Removing this selection would leave no video to export.");

        tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-cut-"));
        const parts = [];

        if (firstDuration > 0.02) {
          const first = path.join(tempDirectory, "part-1" + path.extname(outputPath));
          await runFfmpeg(
            ["-hide_banner","-loglevel","error","-i",workingInputPath,"-t",String(firstDuration),"-map","0","-c","copy","-avoid_negative_ts","make_zero","-progress","pipe:1","-nostats","-n",first],
            jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p), 0, firstDuration, remainingDuration
          );
          parts.push(first);
        }

        if (secondDuration > 0.02) {
          const second = path.join(tempDirectory, "part-2" + path.extname(outputPath));
          await runFfmpeg(
            ["-hide_banner","-loglevel","error","-ss",String(end),"-i",workingInputPath,"-map","0","-c","copy","-avoid_negative_ts","make_zero","-progress","pipe:1","-nostats","-n",second],
            jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p), firstDuration, secondDuration, remainingDuration
          );
          parts.push(second);
        }

        const concatList = path.join(tempDirectory, "concat.txt");
        const quote = value => value.replace(/\\/g, "/").replace(/'/g, "'\\''");
        fs.writeFileSync(concatList, parts.map(file => "file '" + quote(file) + "'").join("\n"), "utf8");

        await runFfmpeg(
          ["-hide_banner","-loglevel","error","-f","concat","-safe","0","-i",concatList,"-map","0","-c","copy","-progress","pipe:1","-nostats","-n",outputPath],
          jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p), 0, remainingDuration, remainingDuration
        );
      }

      if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size <= 0) throw new Error("FFmpeg did not create a valid output file.");
      const stats = fs.statSync(outputPath);
      activeJobs.delete(jobId);
      cleanup();
      onProgress(100);
      resolve({ outputPath, size: stats.size });
    } catch (error) {
      fail(error);
    }
  });
}


function splitVideo({ jobId, inputPath, outputDirectory, segmentSeconds, duration, onProgress }) {
  return new Promise(async (resolve, reject) => {
    let outputFiles = [];
    const cleanup = () => {
      for (const file of outputFiles) { try { fs.unlinkSync(file); } catch {} }
      try { if (outputDirectory && fs.existsSync(outputDirectory)) fs.rmSync(outputDirectory, { recursive: true, force: true }); } catch {}
    };
    try {
      if (!Number.isFinite(segmentSeconds) || segmentSeconds <= 0) throw new Error("Segment duration must be greater than zero.");
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("The source video duration is invalid.");
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) throw new Error("The source video could not be found.");
      if (!outputDirectory || fs.existsSync(outputDirectory)) throw new Error("The output folder already exists or is invalid.");
      fs.mkdirSync(outputDirectory, { recursive: false });
      const extension = path.extname(inputPath);
      const pattern = path.join(outputDirectory, "segment-%03d" + extension);
      activeJobs.set(jobId, { child: null, outputPath: outputDirectory, cancelRequested: false });
      await runFfmpeg(
        ["-hide_banner","-loglevel","error","-i",inputPath,"-map","0","-c","copy","-f","segment","-segment_time",String(segmentSeconds),"-reset_timestamps","1","-segment_start_number","1","-progress","pipe:1","-nostats","-n",pattern],
        jobId, onProgress, 0, duration, duration
      );
      outputFiles = fs.readdirSync(outputDirectory).filter(name => name.startsWith("segment-") && name.endsWith(extension)).sort().map(name => path.join(outputDirectory, name));
      if (!outputFiles.length || outputFiles.some(file => !fs.statSync(file).size)) throw new Error("FFmpeg did not create valid segment files.");
      const files = outputFiles.map(file => ({ path: file, name: path.basename(file), size: fs.statSync(file).size }));
      activeJobs.delete(jobId);
      onProgress(100);
      resolve({ outputDirectory, files });
    } catch (error) {
      activeJobs.delete(jobId);
      cleanup();
      reject(error);
    }
  });
}

function cancelTrim(jobId) {
  const job = activeJobs.get(jobId);
  if (!job) return false;
  job.cancelRequested = true;
  if (job.child) job.child.kill();
  return true;
}

module.exports = { trimVideo, splitVideo, cancelTrim };
