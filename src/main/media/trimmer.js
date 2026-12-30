const { spawn } = require("node:child_process");
const fs = require("node:fs");
const { getMediaBinary } = require("./binaries");
const ffmpegPath = getMediaBinary("ffmpeg");

const activeJobs = new Map();

function parseClock(value) {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value || "");
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function trimVideo({ jobId, inputPath, outputPath, start, end, onProgress }) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error("FFmpeg binary is unavailable for this platform."));
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      return reject(new Error("The selected trim range is invalid."));
    }
    if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) {
      return reject(new Error("The source video could not be found."));
    }
    if (fs.existsSync(outputPath)) {
      return reject(new Error("The output file already exists. Choose a different name."));
    }

    const duration = end - start;
    const args = [
      "-hide_banner",
      "-loglevel", "error",
      "-ss", String(start),
      "-i", inputPath,
      "-t", String(duration),
      "-map", "0",
      "-c", "copy",
      "-avoid_negative_ts", "make_zero",
      "-progress", "pipe:1",
      "-nostats",
      "-n",
      outputPath
    ];

    const child = spawn(ffmpegPath, args, { windowsHide: true });
    const job = { child, outputPath };
    activeJobs.set(jobId, job);

    let stdoutBuffer = "";
    let stderr = "";
    let settled = false;

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      activeJobs.delete(jobId);
      if (error) {
        try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
        reject(error);
      } else {
        resolve(value);
      }
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      stdoutBuffer += chunk;
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const separator = line.indexOf("=");
        if (separator < 0) continue;
        const key = line.slice(0, separator);
        const value = line.slice(separator + 1);
        if (key === "out_time") {
          const elapsed = parseClock(value);
          if (elapsed !== null) onProgress(Math.min(99, Math.round((elapsed / duration) * 100)));
        } else if (key === "progress" && value === "end") {
          onProgress(100);
        }
      }
    });
    child.stderr.on("data", chunk => { stderr += chunk; });

    child.on("error", error => finish(new Error(`Could not start FFmpeg: ${error.message}`)));
    child.on("close", code => {
      if (code === 0 && fs.existsSync(outputPath)) {
        const stats = fs.statSync(outputPath);
        if (stats.size > 0) {
          finish(null, { outputPath, size: stats.size });
          return;
        }
      }
      finish(new Error(stderr.trim() || `FFmpeg failed with exit code ${code}.`));
    });
  });
}

function cancelTrim(jobId) {
  const job = activeJobs.get(jobId);
  if (!job) return false;
  job.child.kill();
  return true;
}

module.exports = { trimVideo, cancelTrim };
