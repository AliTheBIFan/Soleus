const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { getMediaBinary } = require("../src/main/media/binaries");
const { inspectCrop, cropVideo, cancelCrop, calculateCrop } = require("../src/main/media/cropper");
const { captureOutputSnapshot } = require("../src/main/media/output-file");
const ffmpeg = args => execFileSync(getMediaBinary("ffmpeg"), ["-hide_banner", "-loglevel", "error", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const geometry = { codedWidth: 336, codedHeight: 256, width: 322, height: 242, left: 0, right: 14, top: 0, bottom: 14 };
const rect = { x: 20, y: 10, width: 290, height: 222 };

test("crop offsets preserve source padding; invalid rectangles are rejected", () => {
  assert.deepEqual(calculateCrop(geometry, rect), { ...geometry, width: 290, height: 222, left: 20, right: 26, top: 10, bottom: 24 });
  for (const invalid of [{...rect,x:1}, {...rect,width:0}, {...rect,height:244}, {...rect,x:Infinity}, {...rect,x:-2}, {x:0,y:0,width:322,height:242}]) {
    assert.throws(() => calculateCrop(geometry, invalid));
  }
});

function hashes(file, args) {
  return ffmpeg(["-i", file, ...args, "-f", "framemd5", "-"])
    .split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.split(",").pop().trim());
}

for (const [codec, encoder, extension] of [["h264","libx264","mp4"], ["h264","libx264","mkv"], ["h264","libx264","mov"], ["hevc","libx265","mp4"], ["hevc","libx265","mkv"], ["hevc","libx265","m4v"]]) {
  test(codec + " " + extension + ": the visible pixels and audio packets match, including pre-existing padding", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-crop-test-"));
    try {
      const inputPath = path.join(dir, "source." + extension);
      const outputPath = path.join(dir, "output." + extension);
      const output2 = path.join(dir, "second." + extension);
      ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=322x242:rate=5", "-f", "lavfi", "-i", "sine=frequency=440",
        "-t", "1", "-c:v", encoder, ...(codec === "hevc" ? ["-x265-params", "pools=1:frame-threads=1:log-level=error"] : []),
        "-c:a", "aac", ...(extension === "m4v" ? ["-f", "mp4"] : []), inputPath]);
      assert.deepEqual(await inspectCrop(inputPath), { supported: true, width: 322, height: 242, codec, step: 2 });
      const result = await cropVideo({ jobId: "first", inputPath, outputPath, rect });
      assert.equal(result.width, 290);
      assert.equal(result.height, 222);
      // The MP4 sample entry's dimensions must agree with the updated SPS.
      if (extension === "mp4" || extension === "m4v") {
        const bytes = fs.readFileSync(outputPath);
        const tag = Buffer.from(codec === "h264" ? "avc1" : "hev1");
        let sampleEntry = -1;
        for (let at = bytes.indexOf(tag); at >= 0; at = bytes.indexOf(tag, at + 4)) {
          if (at >= 4 && at + 32 <= bytes.length && bytes.readUInt32BE(at - 4) >= 86 &&
              bytes.readUInt32BE(at - 4) <= bytes.length - at + 4) { sampleEntry = at; break; }
        }
        assert(sampleEntry >= 0);
        assert.equal(bytes.readUInt16BE(sampleEntry + 28), 290);
        assert.equal(bytes.readUInt16BE(sampleEntry + 30), 222);
      }
      assert.deepEqual(hashes(inputPath, ["-an", "-vf", "crop=290:222:20:10"]), hashes(outputPath, ["-an"]));
      assert.deepEqual(hashes(inputPath, ["-map", "0:a", "-c", "copy"]), hashes(outputPath, ["-map", "0:a", "-c", "copy"]));
      const originalOutput = fs.readFileSync(outputPath);
      await assert.rejects(cropVideo({jobId:"exists",inputPath,outputPath,rect}), /already|existing/i);
      assert.deepEqual(fs.readFileSync(outputPath), originalOutput);
      if (codec === "h264" && extension === "mp4") {
        const overwritePath = path.join(dir, "overwrite.mp4");
        const oldDestination = Buffer.from("previous destination");
        fs.writeFileSync(overwritePath, oldDestination);
        const expectedOutput = captureOutputSnapshot(overwritePath);
        await assert.rejects(cropVideo({
          jobId: "overwrite-failure", inputPath, outputPath: overwritePath,
          rect: { ...rect, width: 500 }, overwrite: true
        }), /rectangle/i);
        assert.deepEqual(fs.readFileSync(overwritePath), oldDestination);

        const overwritten = await cropVideo({
          jobId: "overwrite-success", inputPath, outputPath: overwritePath, rect, overwrite: true, expectedOutput
        });
        assert.equal(overwritten.width, 290);
        assert.equal(overwritten.height, 222);
        assert.deepEqual(hashes(inputPath, ["-an", "-vf", "crop=290:222:20:10"]), hashes(overwritePath, ["-an"]));
      }
      // Re-cropping must add to the existing nonzero left/top margins.
      await cropVideo({jobId:"second",inputPath:outputPath,outputPath:output2,rect:{x:10,y:12,width:250,height:190}});
      assert.deepEqual(hashes(inputPath, ["-an", "-vf", "crop=250:190:30:22"]), hashes(output2, ["-an"]));
      const canceledPath = path.join(dir, "canceled." + extension);
      await assert.rejects(cropVideo({
        jobId:"cancel",inputPath,outputPath:canceledPath,rect,onProgress:percent=>{ if (percent === 0) cancelCrop("cancel"); }
      }), /canceled/i);
      assert(!fs.existsSync(canceledPath));
      assert(!fs.readdirSync(dir).some(name => name.startsWith(".soleus-crop-")));
    } finally { fs.rmSync(dir, {recursive:true,force:true}); }
  });
}

test("unsupported codec is rejected rather than re-encoded", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soleus-crop-test-"));
  try {
    const inputPath = path.join(dir, "source.mkv");
    const outputPath = path.join(dir, "output.mkv");
    ffmpeg(["-f","lavfi","-i","testsrc2=size=320x240:rate=1","-t","1","-c:v","mpeg4",inputPath]);
    assert.equal((await inspectCrop(inputPath)).supported,false);
    await assert.rejects(cropVideo({jobId:"unsupported",inputPath,outputPath,rect}), /H\.264/);
    assert(!fs.existsSync(outputPath));
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
