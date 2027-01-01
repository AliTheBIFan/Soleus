const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { getMediaBinary } = require("../src/main/media/binaries");
const { MediaSession } = require("../src/main/media/session-media");
const { trimVideo, splitVideo } = require("../src/main/media/trimmer");
const { inspectMerge, mergeVideo } = require("../src/main/media/merger");
const ffmpeg = args => execFileSync(getMediaBinary("ffmpeg"), ["-hide_banner", "-loglevel", "error", ...args]);
const packetHashes = (file, stream) => ffmpeg(["-i", file, "-map", stream, "-c", "copy", "-f", "framemd5", "-"]).toString()
  .split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.split(",").pop().trim());

const frameHashes = file => ffmpeg(["-i", file, "-map", "0:v", "-f", "framemd5", "-"]).toString()
  .split(/\r?\n/).filter(line => /^\d+,/.test(line)).map(line => line.split(",").pop().trim());
const mediaDuration=file=>Number(execFileSync(getMediaBinary("ffprobe"),["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",file]).toString().trim());

test("audio-only media imports and trims, but cannot be cropped",async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-audio-session-test-")),session=new MediaSession(6);
  try{
    const source=path.join(dir,"voice.wav");
    ffmpeg(["-f","lavfi","-i","sine=frequency=440:sample_rate=48000:duration=3","-c:a","pcm_s16le",source]);
    const before=await fs.readFile(source),file=await session.import(source);
    assert.ok(file.streams.some(stream=>stream.type==="audio"));
    assert.equal(file.streams.some(stream=>stream.type==="video"),false);
    await assert.rejects(session.createEdit({kind:"crop",inputPath:source,rect:{x:0,y:0,width:100,height:100}}),/Crop and rotation require a video source/);
    const edited=await session.createEdit({kind:"trim",inputPath:source,start:.5,end:2.5,mode:"keep"});
    assert.ok(edited.streams.some(stream=>stream.type==="audio"));
    assert.equal(edited.streams.some(stream=>stream.type==="video"),false);
    assert.ok(Math.abs(edited.duration-2)<.15);
    const exact=await session.createEdit({kind:"trim",inputPath:source,start:.537,end:2.463,mode:"keep",quality:"exact"});
    assert.equal(exact.streams.some(stream=>stream.type==="video"),false);
    assert.ok(Math.abs(exact.duration-1.926)<.08,String(exact.duration));
    assert.deepEqual(await fs.readFile(source),before);
  }finally{await session.close();await fs.rm(dir,{recursive:true,force:true});}
});
test("Exact Cut honors sub-keyframe timestamps and Equal Split forces keyframes at each segment boundary",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-exact-trim-test-"));
 try{
  const source=path.join(dir,"long-gop.mp4");
  ffmpeg(["-f","lavfi","-i","testsrc2=size=160x120:rate=10:duration=4","-f","lavfi","-i","anullsrc=r=48000:cl=stereo",
   "-t","4","-c:v","libx264","-g","40","-keyint_min","40","-sc_threshold","0","-bf","0","-pix_fmt","yuv420p","-c:a","aac",source]);
  const original=await fs.readFile(source),out=path.join(dir,"exact.mp4");
  await trimVideo({jobId:"exact-cut",inputPath:source,outputPath:out,start:1.3,end:2.7,duration:4,mode:"keep",quality:"exact",onProgress:()=>{}});
  assert.equal(frameHashes(out).length,14);
  assert.ok(Math.abs(mediaDuration(out)-1.4)<.12,String(mediaDuration(out)));
  const removed=path.join(dir,"removed.mp4");
  await trimVideo({jobId:"exact-remove",inputPath:source,outputPath:removed,start:1.3,end:2.7,duration:4,mode:"remove",quality:"exact",onProgress:()=>{}});
  assert.equal(frameHashes(removed).length,26);
  const split=await splitVideo({jobId:"exact-split",inputPath:source,outputDirectory:path.join(dir,"segments"),segmentSeconds:1,duration:4,quality:"exact",onProgress:()=>{}});
  assert.equal(split.files.length,4);
  assert.deepEqual(split.files.map(file=>frameHashes(file.path).length),[10,10,10,10]);
  assert.deepEqual(await fs.readFile(source),original);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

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
    const rotated = await session.createEdit({kind:"rotate",inputPath:source,scope:"whole",direction:"right"});
    transient.push(rotated.path);
    assert.equal(rotated.editKind,"rotate");
    assert.equal(rotated.rotationScope,"whole");
    assert.equal(rotated.rotationDirection,"right");
    assert.equal(typeof rotated.rotationReencoded,"boolean");
    const rotatedFrame = await session.createEdit({
      kind:"rotate",inputPath:source,scope:"frame",direction:"left",
      rect:{x:20,y:20,width:100,height:80}
    });
    transient.push(rotatedFrame.path);
    assert.deepEqual([rotatedFrame.streams[0].width,rotatedFrame.streams[0].height],[80,100]);
    assert.equal(rotatedFrame.rotationReencoded,true);
    assert.deepEqual(packetHashes(rotatedFrame.path,"0:a"),packetHashes(source,"0:a"));
    assert.deepEqual(await fs.readFile(source),originalBytes);
    const plan = await inspectMerge([first.path, trimmed.path]);
    assert.equal(plan.canCopy, true, plan.reason);
    const out = path.join(dir, "merged.mp4");
    await mergeVideo({jobId:"session-merge",files:[first.path,trimmed.path,first.path],outputPath:out,mode:"copy",onProgress:()=>{}});
    const decoded = frameHashes(first.path);
    assert.deepEqual(frameHashes(out), [...decoded, ...frameHashes(trimmed.path), ...decoded]);
    await assert.rejects(session.createEdit({kind:"crop",inputPath:source,rect:{x:1,y:1,width:120,height:100}}));
    await assert.rejects(session.createEdit({kind:"trim",inputPath:source,start:0,end:4,mode:"remove"}));
    assert.equal(session.files.size,7);
    // An existing export destination, including a source, must never be deleted.
    await assert.rejects(trimVideo({jobId:"existing",inputPath:source,outputPath:source,start:0,end:1,duration:4,onProgress:()=>{}}), /already exists/);
    assert.deepEqual(await fs.readFile(source), originalBytes);
    await session.close();
    for (const file of transient) await assert.rejects(fs.stat(file), {code:"ENOENT"});
    assert.deepEqual(await fs.readFile(source), originalBytes);
  } finally { await session.close(); await other.close(); await fs.rm(dir, {recursive:true,force:true}); }
});

test("batch crop coordinates are identical on differently-sized original and edited files; incompatible files are excluded", async () => {
  const { cropIssue } = require("../src/renderer/scripts/crop-layout");
  const { inspectCrop } = require("../src/main/media/cropper");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "soleus-batch-test-"));
  const session = new MediaSession(3);
  try {
    const sources = [];
    for (const [name, size] of [["wide","160x120"],["large","192x144"],["small","48x48"]]) {
      const file = path.join(dir, name+".mp4");
      ffmpeg(["-f","lavfi","-i","testsrc2=size="+size+":rate=5:duration=1","-c:v","libx264","-g","5","-bf","0","-pix_fmt","yuv420p",file]);
      sources.push(await session.import(file));
    }
    const edited = await session.createEdit({kind:"crop",inputPath:sources[1].path,rect:{x:4,y:6,width:180,height:130}});
    const spec = {x:20,y:10,width:80,height:60,fill:"crop",center:false};
    const selected = [sources[0], edited, sources[2]];
    const originalBytes = await Promise.all(sources.map(file=>fs.readFile(file.path)));
    const results = [];
    for (const file of selected) {
      const reason = cropIssue(spec, await inspectCrop(file.path));
      if (reason) { assert.equal(file.path,sources[2].path); assert.match(reason,/does not fit/); continue; }
      const result = await session.createEdit({kind:"crop",inputPath:file.path,rect:spec});
      results.push(result);
      const expected = ffmpeg(["-i",file.path,"-map","0:v","-vf","crop=80:60:20:10","-f","framemd5","-"]).toString()
        .split(/\r?\n/).filter(line=>/^\d+,/.test(line)).map(line=>line.split(",").pop().trim());
      assert.deepEqual(frameHashes(result.path),expected);
      assert.equal(result.streams[0].width,80);assert.equal(result.streams[0].height,60);
    }
    assert.equal(results.length,2);
    assert.equal(results[0].sourcePath,sources[0].path);
    assert.equal(results[1].sourcePath,edited.path);
    for (const [idx,file] of sources.entries()) assert.deepEqual(await fs.readFile(file.path),originalBytes[idx]);
  } finally { await session.close(); await fs.rm(dir,{recursive:true,force:true}); }
});

test("distance trims copy packets from differently sized durations and removing media preserves originals and independent edits",async()=>{
  const {parseDistance,rangeForDuration}=require("../src/renderer/scripts/trim-distance");
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-distance-test-"));
  const session=new MediaSession(4),other=new MediaSession(5);
  try {
    const files=[],originalBytes=[],edits=[];
    const spec=parseDistance("1","1");
    for(const duration of [4,6]){
      const source=path.join(dir,duration+".mp4");
      ffmpeg(["-f","lavfi","-i","testsrc2=size=160x120:rate=10:duration="+duration,"-c:v","libx264","-g","10","-keyint_min","10","-sc_threshold","0","-bf","0","-pix_fmt","yuv420p",source]);
      const file=await session.import(source);files.push(file);originalBytes.push(await fs.readFile(source));
      const {range}=rangeForDuration(file.duration,spec);
      const edit=await session.createEdit({kind:"trim",inputPath:file.path,...range,mode:"keep"});edits.push(edit);
      assert.equal(edit.duration,duration-2);
      assert.deepEqual(packetHashes(edit.path,"0:v"),packetHashes(source,"0:v").slice(10,(duration-1)*10));
    }
    const descendant=await session.createEdit({kind:"trim",inputPath:edits[1].path,start:0,end:2,mode:"keep"});
    assert.throws(()=>other.remove(files[0].path),/Import/);
    assert.deepEqual(session.remove(files[0].path),{removed:true,temporary:false});
    assert.throws(()=>session.get(files[0].path),/Import/);
    assert.equal((await session.cleanupRemoved(files[0].path)).cleaned,true);
    assert.deepEqual(await fs.readFile(files[0].path),originalBytes[0]);
    assert.equal(session.get(edits[0].path).path,edits[0].path);
    assert.deepEqual(session.remove(edits[1].path),{removed:true,temporary:true});
    assert.throws(()=>session.get(edits[1].path),/Import/);
    assert.equal((await session.cleanupRemoved(edits[1].path)).cleaned,true);
    await assert.rejects(fs.stat(edits[1].path),{code:"ENOENT"});
    assert.equal(session.get(descendant.path).path,descendant.path);
    assert.equal(frameHashes(descendant.path).length,20);
    assert.deepEqual(await fs.readFile(files[1].path),originalBytes[1]);
    await session.import(files[0].path);
    assert.equal(session.get(files[0].path).path,files[0].path);
  } finally {await session.close();await other.close();await fs.rm(dir,{recursive:true,force:true});}
});
