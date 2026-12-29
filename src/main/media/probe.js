const { spawn } = require("node:child_process");
const { getMediaBinary } = require("./binaries");
const ffprobePath = getMediaBinary("ffprobe");

function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    if (!ffprobePath) {
      reject(new Error("FFprobe binary is unavailable for this platform."));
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
    let stdout = "";
    let stderr = "";
    let settled = false;

    const timeout = setTimeout(() => {
      child.kill();
      if (!settled) {
        settled = true;
        reject(new Error("FFprobe timed out while reading this file."));
      }
    }, 20000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });

    child.on("error", error => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(new Error(`Could not start FFprobe: ${error.message}`));
      }
    });

    child.on("close", code => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;

      if (code !== 0) {
        reject(new Error(stderr.trim() || `FFprobe exited with code ${code}.`));
        return;
      }

      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error("FFprobe returned invalid metadata."));
      }
    });
  });
}

module.exports = { probeVideo };
