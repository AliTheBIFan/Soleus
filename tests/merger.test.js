const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { getMediaBinary } = require("../src/main/media/binaries");
const { inspectMerge, mergeVideo, cancelMerge } = require("../src/main/media/merger");
const ffmpeg = args => execFileSync(getMediaBinary("ffmpeg"), ["-hide_banner","-loglevel","error", "-y", ...args], { stdio: ["ignore","pipe","pipe"] });
const probe = file => JSON.parse(execFileSync(getMediaBinary("ffprobe"), ["-v","error","-show_streams","-show_format","-of","json",file]));
const hashes = file => ffmpeg(["-i",file,"-map","0:v:0","-f","framemd5","-"]).toString().split("\n").filter(line => /^0,/.test(line)).map(line => line.split(",").pop().trim());
test("merge order, repeat clips, explicit normalization, cancellation and output protection", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "soleus-merge-test-"));
  try {
    const make = (name, color, size, rate, audio) => {
      const file = path.join(dir,name);
      const args = ["-f","lavfi","-i",`color=c=${color}:size=${size}:rate=${rate}:duration=1`];
      if (audio) args.push("-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-c:a","aac","-shortest");
      ffmpeg([...args,"-c:v","libx264","-pix_fmt","yuv420p","-t","1",file]); return file;
    };
    const a = make("a file's test.mp4","red","160x90",25,true);
    const b = make("b بنفش.mp4","blue","160x90",25,true);
    const c = make("different.mp4","yellow","96x128",30,false);
    const files = [b,a,b];
    const plan = await inspectMerge(files);
    assert.equal(plan.canCopy,true,plan.reason);
    assert.equal(plan.extension,".mp4");
    assert.deepEqual(plan.issues,[]);
    assert.equal(plan.sources.length,3);
    assert.equal(plan.sources[0].streams.length,2);
    assert.equal(plan.sources[0].streams[0].width,160);
    assert.equal(plan.sources[0].streams[1].sampleRate,48000);
    assert.equal(plan.sources[0].size,(await fs.stat(b)).size);
    const one = await inspectMerge([b]);
    assert.equal(one.sources.length,1);
    await assert.rejects(mergeVideo({jobId:"one",files:[b],outputPath:path.join(dir,"single.mp4"),mode:"copy"}),/between 2/);
    const output = path.join(dir,"copy.mp4");
    const progress = [];
    const result = await mergeVideo({jobId:"copy",files,outputPath:output,mode:"copy",onProgress:p=>progress.push(p)});
    assert.equal(result.mode,"copy");
    assert.equal(progress.at(-1),100);
    assert.deepEqual(hashes(output),[...hashes(b),...hashes(a),...hashes(b)]);
    assert.ok(Math.abs(Number(probe(output).format.duration)-3)<.2);
    const original = await fs.readFile(a);
    await assert.rejects(mergeVideo({jobId:"protect",files,outputPath:a,mode:"copy"}),/already exists/);
    assert.deepEqual(await fs.readFile(a),original);
    const incompatible = await inspectMerge([a,c]);
    assert.equal(incompatible.canCopy,false);
    assert.deepEqual(incompatible.issues.find(issue=>issue.code==="video:1:resolution").groups,[
      {value:"160 × 90",clipIndexes:[0]},{value:"96 × 128",clipIndexes:[1]}
    ]);
    assert.ok(incompatible.issues.some(issue=>issue.code==="track-layout"));
    assert.ok(!incompatible.issues.some(issue=>issue.code==="video:1:frame-rate"));
    assert.equal(incompatible.sources[1].streams.length,1);
    await assert.rejects(mergeVideo({jobId:"reject",files:[a,c],outputPath:path.join(dir,"bad.mp4"),mode:"copy"}),/Re-encode/);
    const normalized = path.join(dir,"normalized.mp4");
    await mergeVideo({jobId:"normalize",files:[a,c,a],outputPath:normalized,mode:"normalize"});
    const meta = probe(normalized);
    assert.equal(meta.streams.find(s=>s.codec_type==="video").width,160);
    assert.equal(meta.streams.find(s=>s.codec_type==="video").height,90);
    assert.equal(meta.streams.find(s=>s.codec_type==="audio").codec_name,"aac");
    assert.ok(Math.abs(Number(meta.format.duration)-3)<.3);
    const canceled = path.join(dir,"canceled.mp4");
    const task = mergeVideo({jobId:"cancel",files,outputPath:canceled,mode:"copy"});
    assert.equal(cancelMerge("cancel"),true);
    await assert.rejects(task,/canceled/);
    await assert.rejects(fs.access(canceled),/ENOENT/);
    assert.equal((await fs.readdir(dir)).some(name=>name.startsWith(".soleus-merge-")),false);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});

test("FFprobe report uses the real media streams, including codec, audio parameters and cropped output", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"soleus-inspector-test-"));
  try {
    const a = path.join(dir,"original.mp4");
    const b = path.join(dir,"different codec.mp4");
    const c = path.join(dir,"cropped.mp4");
    ffmpeg(["-f","lavfi","-i","color=c=blue:s=192x128:r=25:d=1",
      "-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-c:v","libx264","-c:a","aac","-t","1",a]);
    ffmpeg(["-f","lavfi","-i","color=c=yellow:s=192x128:r=25:d=1",
      "-f","lavfi","-i","anullsrc=r=44100:cl=mono","-c:v","mpeg4","-c:a","aac","-t","1",b]);
    const plan = await inspectMerge([a,b,a]);
    assert.equal(plan.canCopy,false);
    assert.deepEqual(plan.issues.find(x=>x.code==="video:1:codec").groups,[
      {value:"H264",clipIndexes:[0,2]},{value:"MPEG4",clipIndexes:[1]}
    ]);
    assert.deepEqual(plan.issues.find(x=>x.code==="audio:1:sample-rate").groups,[
      {value:"48000 Hz",clipIndexes:[0,2]},{value:"44100 Hz",clipIndexes:[1]}
    ]);
    assert.equal(plan.sources[1].streams[1].channels,1);
    assert.ok(plan.issues.some(issue=>issue.code==="audio:1:channels"));
    const {cropVideo}=require("../src/main/media/cropper");
    await cropVideo({jobId:"inspect-crop",inputPath:a,outputPath:c,rect:{x:16,y:8,width:160,height:112}});
    const crop = await inspectMerge([a,c]);
    assert.equal(crop.canCopy,false);
    assert.equal(crop.sources[1].size,(await fs.stat(c)).size);
    assert.equal(crop.sources[1].streams[0].width,160);
    assert.equal(crop.sources[1].streams[0].height,112);
    assert.deepEqual(crop.issues.find(x=>x.code==="video:1:resolution").groups,[
      {value:"192 × 128",clipIndexes:[0]},{value:"160 × 112",clipIndexes:[1]}
    ]);
    assert.equal((await inspectMerge([c,c])).canCopy,true);
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});

// Use the decoder planes, not a converted rawvideo output, when checking
// sequences whose color metadata changes between clips.
function decodedFrames(file) {
  const result = spawnSync(getMediaBinary("ffmpeg"), ["-hide_banner","-nostdin","-v","info","-xerror","-noautorotate",
    "-i",file,"-map","0:v:0","-vf","showinfo","-fps_mode","passthrough",
    "-enc_time_base:v","1/1000000","-f","null","-"],{encoding:"utf8",maxBuffer:4*1024*1024});
  assert.equal(result.status,0,result.stderr);
  const frames = [...result.stderr.matchAll(/\bchecksum:([0-9A-Fa-f]+)\s+plane_checksum:\[([^\]]*)\]/g)].map(m=>m[1]+":"+m[2]);
  assert.ok(frames.length);
  return frames;
}
for (const codec of ["libx264","libx265"]) {
  test(codec + " handles different color, frame rate, time base and decoder headers without re-encoding", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(),"soleus-copy-verify-"));
    try {
      const make = (name, rate, matrix, timescale, audio) => {
        const file = path.join(dir,name);
        const args = ["-f","lavfi","-i", "testsrc2=s=192x128:r="+rate+":d=1"];
        if (audio) args.push("-f","lavfi","-i","anullsrc=r=48000:cl=stereo","-c:a","aac");
        args.push("-c:v",codec,"-pix_fmt","yuv420p","-colorspace",matrix,"-color_primaries",matrix,
          "-color_trc",matrix,"-video_track_timescale",String(timescale),"-t","1");
        if (codec === "libx265") args.push("-x265-params","pools=1:frame-threads=1:log-level=error");
        ffmpeg([...args,file]); return file;
      };
      const a = make("a.mp4",25,"bt709",12800,true), b = make("b.mp4",30,"smpte170m",90000,true);
      const c = make("c.mp4",30,"smpte170m",90000,false);
      const va = probe(a).streams[0], vb = probe(b).streams[0];
      assert.notEqual(va.color_space,vb.color_space);
      assert.notEqual(va.time_base,vb.time_base);
      const report = await inspectMerge([a,b,a]);
      assert.equal(report.canCopy,true,report.reason);
      assert.deepEqual(report.issues,[]);
      assert.equal(report.copy.headers,true);
      assert.equal(report.copy.verify,true);
      const incompatible = await inspectMerge([a,c]);
      assert.deepEqual(incompatible.issues.map(x=>x.code),["track-layout"]);
      const output = path.join(dir,"output.mp4");
      assert.equal((await mergeVideo({jobId:codec+"-verify",files:[a,b,a],outputPath:output,mode:"copy"})).mode,"copy");
      assert.deepEqual(decodedFrames(output),[...decodedFrames(a),...decodedFrames(b),...decodedFrames(a)]);
      assert.equal(probe(output).streams.length,2);
      assert.ok(Math.abs(Number(probe(output).format.duration)-3)<.2);
      if (codec === "libx264") {
        const mkv = path.join(dir,"b.mkv");
        ffmpeg(["-i",b,"-map","0:a","-map","0:v","-c","copy",mkv]);
        const mixed = await inspectMerge([a,mkv]);
        assert.equal(mixed.canCopy,true,mixed.reason);
        assert.deepEqual(mixed.issues,[]);
        const mixedOutput = path.join(dir,"mixed"+mixed.extension);
        await mergeVideo({jobId:"mixed-verify",files:[a,mkv],outputPath:mixedOutput,mode:"copy"});
        assert.deepEqual(decodedFrames(mixedOutput),[...decodedFrames(a),...decodedFrames(mkv)]);
      }
    } finally { await fs.rm(dir,{recursive:true,force:true}); }
  });
}
