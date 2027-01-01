const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { captureOutputSnapshot, publishOutput } = require("../src/main/media/output-file");

function withTempDirectory(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-output-file-test-"));
  try { run(dir); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("confirmed overwrite replaces the exact destination selected by the user", () => {
  withTempDirectory(dir => {
    const destination = path.join(dir, "output.mp4");
    const temporary = path.join(dir, "rendered.mp4");
    fs.writeFileSync(destination, "old file");
    const expectedOutput = captureOutputSnapshot(destination);
    fs.writeFileSync(temporary, "completed render");

    publishOutput(temporary, destination, { overwrite: true, expectedOutput });
    assert.equal(fs.readFileSync(destination, "utf8"), "completed render");
    assert.equal(fs.existsSync(temporary), false);
  });
});

test("a destination changed after confirmation is preserved and the stale overwrite is rejected", () => {
  withTempDirectory(dir => {
    const destination = path.join(dir, "output.mp4");
    const temporary = path.join(dir, "rendered.mp4");
    fs.writeFileSync(destination, "file the user confirmed");
    const expectedOutput = captureOutputSnapshot(destination);
    fs.writeFileSync(destination, "newer file from another process");
    fs.writeFileSync(temporary, "completed render");

    assert.throws(
      () => publishOutput(temporary, destination, { overwrite: true, expectedOutput }),
      /changed after overwrite was confirmed/i
    );
    assert.equal(fs.readFileSync(destination, "utf8"), "newer file from another process");
    assert.equal(fs.readFileSync(temporary, "utf8"), "completed render");
  });
});

test("a file created after a new-path selection is never overwritten", () => {
  withTempDirectory(dir => {
    const destination = path.join(dir, "output.mp4");
    const temporary = path.join(dir, "rendered.mp4");
    assert.equal(captureOutputSnapshot(destination), null);
    fs.writeFileSync(destination, "late file");
    fs.writeFileSync(temporary, "completed render");

    assert.throws(() => publishOutput(temporary, destination), { code: "EEXIST" });
    assert.equal(fs.readFileSync(destination, "utf8"), "late file");
  });
});

test("if the confirmed file disappears before publication, the output can still be created safely", () => {
  withTempDirectory(dir => {
    const destination = path.join(dir, "output.mp4");
    const temporary = path.join(dir, "rendered.mp4");
    fs.writeFileSync(destination, "old file");
    const expectedOutput = captureOutputSnapshot(destination);
    fs.unlinkSync(destination);
    fs.writeFileSync(temporary, "completed render");

    publishOutput(temporary, destination, { overwrite: true, expectedOutput });
    assert.equal(fs.readFileSync(destination, "utf8"), "completed render");
  });
});
