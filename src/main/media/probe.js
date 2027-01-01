const { spawn } = require("node:child_process");
const { getMediaBinary } = require("./binaries");
const ffprobePath = getMediaBinary("ffprobe");

function isCanceled(job) {
  return !!(job?.canceled || job?.cancelRequested);
}

function probeVideo(filePath, job = null) {
  return new Promise((resolve, reject) => {
    if (!ffprobePath) {
      reject(new Error("FFprobe binary is unavailable for this platform."));
      return;
    }
    if (isCanceled(job)) {
      reject(new Error("Media inspection canceled."));
      return;
    }

    const args = [
      "-v", "error",
      "-show_format",
      "-show_streams",
      "-of", "json",
      filePath
    ];
    const child = spawn(ffprobePath, args, { windowsHide: true });
    if (job) job.child = child;
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (job?.child === child) job.child = null;
      if (error) reject(error);
      else resolve(value);
    };

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, 20000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });

    child.once("error", error => {
      finish(new Error("Could not start FFprobe: " + error.message));
    });

    child.once("close", code => {
      if (isCanceled(job)) {
        finish(new Error("Media inspection canceled."));
        return;
      }
      if (timedOut) {
        finish(new Error("FFprobe timed out while reading this file."));
        return;
      }
      if (code !== 0) {
        finish(new Error(stderr.trim() || "FFprobe exited with code " + code + "."));
        return;
      }
      try {
        finish(null, JSON.parse(stdout));
      } catch {
        finish(new Error("FFprobe returned invalid metadata."));
      }
    });
  });
}

module.exports = { probeVideo };
