const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { getMediaBinary } = require("../src/main/media/binaries");
const { probeVideo } = require("../src/main/media/probe");
const { rotateVideo, cancelRotate } = require("../src/main/media/rotator");

const ffmpeg = args => execFileSync(getMediaBinary("ffmpeg"), ["-hide_banner", "-loglevel", "error", ...args], {
  stdio: ["ignore", "pipe", "pipe"]
});
const packetHashes = (file, stream) => ffmpeg(["-i", file, "-map", stream, "-c", "copy", "-f", "framemd5", "-"])
  .toString().split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.split(",").pop().trim());
const rotation = stream => {
  const matrix = stream.side_data_list?.find(item => item.side_data_type === "Display Matrix");
  if (matrix && Number.isFinite(Number(matrix.rotation))) return ((-Math.round(Number(matrix.rotation) / 90) * 90) % 360 + 360) % 360;
  return ((Math.round(Number(stream.tags?.rotate || 0) / 90) * 90) % 360 + 360) % 360;
};
async function fixture(dir) {
  const input = path.join(dir, "source.mp4");
  ffmpeg([
    "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=12:duration=1.5",
    "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.5",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", input
  ]);
  return input;
}

test("whole-video rotation verifies orientation and preserves copied audio packets", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "soleus-rotate-test-"));
  try {
    const inputPath = await fixture(dir);
    const outputPath = path.join(dir, "right.mp4");
    const sourceAudio = packetHashes(inputPath, "0:a");
    const sourceBytes = await fsp.readFile(inputPath);
    const result = await rotateVideo({ jobId: "whole-right", inputPath, outputPath, scope: "whole", direction: "right" });
    const metadata = await probeVideo(outputPath);
    const video = metadata.streams.find(stream => stream.codec_type === "video");
    assert.equal(result.scope, "whole");
    assert.equal(typeof result.reencoded, "boolean");
    if (result.reencoded) {
      assert.deepEqual([video.width, video.height, rotation(video)], [240, 320, 0]);
    } else {
      assert.deepEqual([video.width, video.height, rotation(video)], [320, 240, 90]);
    }
    assert.deepEqual(packetHashes(outputPath, "0:a"), sourceAudio);
    assert.deepEqual(await fsp.readFile(inputPath), sourceBytes);
    await assert.rejects(rotateVideo({ jobId: "overwrite", inputPath, outputPath, scope: "whole", direction: "left" }), /new output|existing/i);
    assert.deepEqual(await fsp.readFile(inputPath), sourceBytes);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("selected-frame rotation crops and turns the requested rectangle, copying audio", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "soleus-rotate-frame-test-"));
  try {
    const inputPath = await fixture(dir);
    const outputPath = path.join(dir, "frame.mp4");
    const audio = packetHashes(inputPath, "0:a");
    const result = await rotateVideo({
      jobId: "selected-frame", inputPath, outputPath, scope: "frame", direction: "right",
      rect: { x: 20, y: 30, width: 100, height: 80 }
    });
    const metadata = await probeVideo(outputPath);
    const video = metadata.streams.find(stream => stream.codec_type === "video");
    assert.deepEqual([video.width, video.height, rotation(video)], [80, 100, 0]);
    assert.equal(result.reencoded, true);
    assert.deepEqual(packetHashes(outputPath, "0:a"), audio);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("rotation rejects invalid requests and cancellation never publishes a partial file", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "soleus-rotate-cancel-test-"));
  try {
    const inputPath = await fixture(dir);
    const invalidOutput = path.join(dir, "invalid.mp4");
    await assert.rejects(rotateVideo({
      jobId: "invalid-frame", inputPath, outputPath: invalidOutput, scope: "frame", direction: "right",
      rect: { x: 1, y: 0, width: 100, height: 80 }
    }), /selected frame/i);
    assert.equal(fs.existsSync(invalidOutput), false);

    const canceledOutput = path.join(dir, "canceled.mp4");
    await assert.rejects(rotateVideo({
      jobId: "cancel-me", inputPath, outputPath: canceledOutput, scope: "whole", direction: "right",
      onProgress: percent => { if (percent === 0) cancelRotate("cancel-me"); }
    }), /canceled/i);
    assert.equal(fs.existsSync(canceledOutput), false);
    assert.equal((await fsp.readdir(dir)).some(name => name.startsWith(".soleus-rotate-")), false);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("confirmed rotation uses displayed coordinates, supports cumulative angles and preserves audio", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "soleus-rotation-draft-"));
  try {
    const inputPath = await fixture(dir);
    const original = await fsp.readFile(inputPath);
    const audio = packetHashes(inputPath, "0:a");
    const outputPath = path.join(dir, "combined.mp4");
    const result = await rotateVideo({
      jobId: "draft-combined", inputPath, outputPath, scope: "whole", degrees: 90,
      rect: { x: 20, y: 36, width: 80, height: 100, fill: "crop" }
    });
    assert.deepEqual([result.width,result.height,result.reencoded],[80,100,true]);
    assert.deepEqual(packetHashes(outputPath,"0:a"),audio);
    const expected = ffmpeg(["-i",inputPath,"-vf","transpose=clock,crop=80:100:20:36","-frames:v","1","-f","rawvideo","-pix_fmt","yuv420p","-"]);
    const actual = ffmpeg(["-i",outputPath,"-frames:v","1","-f","rawvideo","-pix_fmt","yuv420p","-"]);
    assert.equal(expected.length,actual.length);
    const averageError=actual.reduce((sum,v,i)=>sum+Math.abs(v-expected[i]),0)/actual.length;
    assert.ok(averageError < 5, "confirmed pixels must match the rotated selection (allow encoding loss)");
    const rotatedPath=path.join(dir,"whole180.mp4");
    const whole=await rotateVideo({jobId:"draft-180",inputPath,outputPath:rotatedPath,scope:"whole",degrees:180});
    assert.deepEqual([whole.width,whole.height],[320,240]);
    assert.deepEqual(packetHashes(rotatedPath,"0:a"),audio);
    if (!whole.reencoded) assert.deepEqual(packetHashes(rotatedPath,"0:v"),packetHashes(inputPath,"0:v"));
    const cropInfo=await require("../src/main/media/cropper").inspectCrop(rotatedPath);
    assert.equal(cropInfo.supported,true);
    assert.deepEqual([cropInfo.width,cropInfo.height],[320,240]);
    const next=path.join(dir,"recrop.mp4");
    const recrop=await rotateVideo({jobId:"draft-recrop",inputPath:rotatedPath,outputPath:next,scope:"whole",degrees:0,
      rect:{x:20,y:36,width:80,height:100,fill:"crop"}});
    assert.deepEqual([recrop.width,recrop.height],[80,100]);
    assert.deepEqual(packetHashes(next,"0:a"),audio);
    const fillPath=path.join(dir,"fill.mp4");
    const filled=await rotateVideo({jobId:"draft-fill",inputPath,outputPath:fillPath,scope:"whole",degrees:270,
      rect:{x:20,y:36,width:80,height:100,fill:"black",center:true}});
    assert.deepEqual([filled.width,filled.height,filled.reencoded],[240,320,true]);
    assert.deepEqual(packetHashes(fillPath,"0:a"),audio);
    assert.deepEqual(await fsp.readFile(inputPath),original);
  } finally {
    await fsp.rm(dir,{recursive:true,force:true});
  }
});
