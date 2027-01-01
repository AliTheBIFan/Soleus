const fs = require("node:fs");

function captureOutputSnapshot(filePath) {
  try {
    const stats = fs.lstatSync(filePath);
    if (!stats.isFile()) throw new Error("The selected output path exists and is not a regular file.");
    return {
      dev: stats.dev,
      ino: stats.ino,
      size: stats.size,
      mtimeMs: stats.mtimeMs,
      ctimeMs: stats.ctimeMs
    };
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function matchesSnapshot(current, expected) {
  return current && expected &&
    current.dev === expected.dev &&
    current.ino === expected.ino &&
    current.size === expected.size &&
    current.mtimeMs === expected.mtimeMs &&
    current.ctimeMs === expected.ctimeMs;
}

function publishOutput(tempPath, outputPath, { overwrite = false, expectedOutput = null } = {}) {
  let replaceExisting = overwrite;

  // The save dialog's confirmation applies to the file the user saw there.
  // Do not silently replace a different file that appeared while processing.
  if (replaceExisting && expectedOutput) {
    const current = captureOutputSnapshot(outputPath);
    if (current && !matchesSnapshot(current, expectedOutput)) {
      throw new Error("The destination changed after overwrite was confirmed. Nothing was replaced; choose the file again.");
    }
    if (!current) replaceExisting = false;
  }

  if (replaceExisting) {
    // tempPath is created beside outputPath, so this is a same-volume rename.
    // The previous destination remains intact until the completed file is ready.
    fs.renameSync(tempPath, outputPath);
    return;
  }

  try {
    // Hard-link publication is atomic and refuses to replace a file created
    // after the initial existence check.
    fs.linkSync(tempPath, outputPath);
  } catch (error) {
    if (!["EPERM", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS"].includes(error.code)) throw error;
    fs.copyFileSync(tempPath, outputPath, fs.constants.COPYFILE_EXCL);
  }
}

module.exports = { captureOutputSnapshot, publishOutput };
