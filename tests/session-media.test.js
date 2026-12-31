const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { getMediaBinary } = require("../src/main/media/binaries");
const { MediaSession } = require("../src/main/media/session-media");
const { trimVideo } = require("../src/main/media/trimmer");
const { inspectMerge, mergeVideo } = require("../src/main/media/merger");
const ffmpeg = args => execFileSync(getMediaBinary("ffmpeg"), ["-hide_banner", "-loglevel", "error", ...args]);
const packetHashes = (file, stream) => ffmpeg(["-i", file, "-map", stream, "-c", "copy", "-f", "framemd5", "-"]).toString()
  .split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.split(",").pop().trim());

const frameHashes = file => ffmpeg(["-i", file, "-map", "0:v", "-f", "framemd5", "-"]).toString()
  .split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.split(",").pop().trim());

test("real session edits are separately authorized, have real metadata, merge and clean up without altering sources", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "soleus-session-test-"));
  const session = new MediaSession(1), other = new MediaSession(2);
  const transient = [];
  try {
    const source = path.join(dir, "اصل.mp4");
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=160x120:rate=10:duration=4", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
      "-t", "4", "-c:v", "libx264", "-g", "10", "-bf", "0", "-c:a", "aac", source]);
    const originalBytes = await fs.readFile(source);
    const original = await session.import(source);
    assert.equal(original.streams[0].width, 160);
    assert.throws(() => other.get(source), /Import/);
    const first = await session.createEdit({ kind: "crop", inputPath: source, rect:{ x: 20, y: 10, width: 120, height: 100 } });
    transient.push(first.path);
    const second = await session.createEdit({ kind: "crop", inputPath: source, rect:{ x: 0, y: 0, width: 140, height: 110 } });
    transient.push(second.path);
    assert.notEqual(first.path, second.path);
    assert.equal(first.streams[0].width, 120);
    assert.equal(second.streams[0].width, 140);
    assert.equal(session.get(source).streams[0].width, 160);
    assert.equal(first.originalPath, source);
    assert.equal(first.size, (await fs.stat(first.path)).size);
    assert.deepEqual(packetHashes(first.path, "0:a"), packetHashes(source, "0:a"));
    assert.throws(() => other.get(first.path), /Import/);
    const trimmed = await session.createEdit({ kind: "trim", inputPath: first.path, start: 0, end: 2, mode: "keep" });
    transient.push(trimmed.path);
    assert.equal(trimmed.sourcePath, first.path);
    assert.equal(trimmed.originalPath, source);
    assert.equal(trimmed.streams[0].width, 120);
    assert(trimmed.duration >= 1.9 && trimmed.duration < 2.2, String(trimmed.duration));
    const sourcePackets = packetHashes(first.path, "0:v"), trimmedPackets = packetHashes(trimmed.path, "0:v");
    assert.deepEqual(trimmedPackets, sourcePackets.slice(0, trimmedPackets.length));
    const cut = await session.createEdit({kind:"trim",inputPath:source,start:1,end:3,mode:"remove"});
    transient.push(cut.path);
    assert(cut.duration >= 1.9 && cut.duration < 2.3, String(cut.duration));
    const plan = await inspectMerge([first.path, trimmed.path]);
    assert.equal(plan.canCopy, true, plan.reason);
    const out = path.join(dir, "merged.mp4");
    await mergeVideo({jobId:"session-merge",files:[first.path,trimmed.path,first.path],outputPath:out,mode:"copy",onProgress:()=>{}});
    const decoded = frameHashes(first.path);
    assert.deepEqual(frameHashes(out), [...decoded, ...frameHashes(trimmed.path), ...decoded]);
    await assert.rejects(session.createEdit({kind:"crop",inputPath:source,rect:{x:1,y:1,width:120,height:100}}));
    await assert.rejects(session.createEdit({kind:"trim",inputPath:source,start:0,end:4,mode:"remove"}));
    assert.equal(session.files.size,5);
    // An existing export destination, including a source, must never be deleted.
    await assert.rejects(trimVideo({jobId:"existing",inputPath:source,outputPath:source,start:0,end:1,duration:4,onProgress:()=>{}}), /already exists/);
    assert.deepEqual(await fs.readFile(source), originalBytes);
    await session.close();
    for (const file of transient) await assert.rejects(fs.stat(file), {code:"ENOENT"});
    assert.deepEqual(await fs.readFile(source), originalBytes);
  } finally { await session.close(); await other.close(); await fs.rm(dir, {recursive:true,force:true}); }
});
