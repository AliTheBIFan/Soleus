const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { getMediaBinary } = require("../src/main/media/binaries");
const { trimVideo, splitVideo, cancelTrim } = require("../src/main/media/trimmer");
const { captureOutputSnapshot } = require("../src/main/media/output-file");

const ffmpeg = args => execFileSync(
  getMediaBinary("ffmpeg"),
  ["-hide_banner", "-loglevel", "error", ...args],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
);

function makeSource(filePath) {
  ffmpeg([
    "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=10",
    "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", filePath
  ]);
}

test("Trim replaces a confirmed destination only after a successful render", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-trim-test-"));
  try {
    const inputPath = path.join(dir, "source.mp4");
    const brokenInputPath = path.join(dir, "broken.mp4");
    makeSource(inputPath);

    const oldDestination = Buffer.from("existing destination must survive a failed export");
    const failedOutputPath = path.join(dir, "failed.mp4");
    fs.writeFileSync(failedOutputPath, oldDestination);
    fs.writeFileSync(brokenInputPath, "not a video");

    await assert.rejects(trimVideo({
      jobId: "failed-overwrite",
      inputPath: brokenInputPath,
      outputPath: failedOutputPath,
      start: 0.1, end: 0.8, duration: 1,
      mode: "keep", overwrite: true
    }));
    assert.deepEqual(fs.readFileSync(failedOutputPath), oldDestination);

    for (const mode of ["keep", "remove"]) {
      const outputPath = path.join(dir, mode + ".mp4");
      fs.writeFileSync(outputPath, oldDestination);
      const expectedOutput = captureOutputSnapshot(outputPath);

      await assert.rejects(trimVideo({
        jobId: mode + "-without-confirmation",
        inputPath, outputPath,
        start: 0.2, end: 0.6, duration: 1, mode
      }), /already exists/i);
      assert.deepEqual(fs.readFileSync(outputPath), oldDestination);

      const result = await trimVideo({
        jobId: mode + "-overwrite",
        inputPath, outputPath,
        start: 0.2, end: 0.6, duration: 1, mode, overwrite: true, expectedOutput
      });
      assert.equal(result.outputPath, outputPath);
      assert.ok(result.size > 0);
      assert.notDeepEqual(fs.readFileSync(outputPath), oldDestination);
      ffmpeg(["-i", outputPath, "-f", "null", "-"]);
    }

    assert(!fs.readdirSync(dir).some(name => name.startsWith(".soleus-trim-")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test("closing/canceling during Trim FFprobe preflight stops the child and removes temp data", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-trim-cancel-test-"));
  try {
    const inputPath = path.join(dir, "source.mp4");
    const outputPath = path.join(dir, "trimmed.mp4");
    makeSource(inputPath);
    const task = trimVideo({
      jobId: "trim-probe-cancel",
      inputPath, outputPath,
      start: 0.1, end: 0.8, duration: 1,
      mode: "keep", quality: "exact"
    });
    assert.equal(cancelTrim("trim-probe-cancel"), true);
    await assert.rejects(task, /cancel/i);
    assert.equal(fs.existsSync(outputPath), false);
    assert.equal(fs.readdirSync(dir).some(name => name.startsWith(".soleus-trim-")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Split never deletes an output directory it did not create", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-split-existing-test-"));
  try {
    const inputPath = path.join(dir, "source.mp4");
    const outputDirectory = path.join(dir, "segments");
    makeSource(inputPath);
    fs.mkdirSync(outputDirectory);
    fs.writeFileSync(path.join(outputDirectory, "keep.txt"), "do not delete");

    await assert.rejects(splitVideo({
      jobId: "split-existing-output",
      inputPath, outputDirectory,
      segmentSeconds: 0.25, duration: 1
    }), /already exists/i);
    assert.equal(fs.readFileSync(path.join(outputDirectory, "keep.txt"), "utf8"), "do not delete");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("closing/canceling during Split FFprobe preflight removes its output folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-split-cancel-test-"));
  try {
    const inputPath = path.join(dir, "source.mp4");
    const outputDirectory = path.join(dir, "segments");
    makeSource(inputPath);
    const task = splitVideo({
      jobId: "split-probe-cancel",
      inputPath, outputDirectory,
      segmentSeconds: 0.25, duration: 1,
      quality: "exact"
    });
    assert.equal(cancelTrim("split-probe-cancel"), true);
    await assert.rejects(task, /cancel/i);
    assert.equal(fs.existsSync(outputDirectory), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
