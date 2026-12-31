const {test}=require("node:test");
const assert=require("node:assert/strict");
const {describeMerge,parseRepair}=require("../src/main/media/merge-audio");
const {inspectMerge,mergeVideo,cancelMerge}=require("../src/main/media/merger");
const {getMediaBinary}=require("../src/main/media/binaries");
const {execFileSync}=require("node:child_process");
const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");

const video=(overrides={})=>({index:0,codec_type:"video",codec_name:"h264",width:160,height:96,pix_fmt:"yuv420p",time_base:"1/12800",duration:"1",extradata_hash:"v",...overrides});
const audio=(overrides={})=>({index:1,codec_type:"audio",codec_name:"aac",profile:"LC",sample_rate:"48000",channels:2,channel_layout:"stereo",time_base:"1/48000",extradata_hash:"a",extradata_size:5,extradata:"\n00000000: 1190 56e5 00                             ..V..\n",...overrides});
const source=(file,streams)=>({file,duration:1,format:{size:"1000",format_name:"mov,mp4"},streams});
const a=source("a.mp4",[video(),audio()]), b=source("b.mp4",[video()]);
const match={kind:"silence",codec:"aac",sampleRate:48000,channels:2};
const convert={kind:"convert",codec:"mp3",sampleRate:44100,channels:1};

test("track repair options are derived from actual tracks; original metadata remains intact",()=>{
  const original=describeMerge([a,b,a]);
  assert.deepEqual(original.issues.map(i=>i.code),["track-layout"]);
  assert.equal(original.repairOptions.missing,1);
  assert.equal(original.repairOptions.hasAudio,2);
  assert.equal(original.repairOptions.match.codec,"aac");
  const repaired=describeMerge([b,a,a],match);
  assert.equal(repaired.canCopy,true);
  assert.deepEqual(repaired.issues,[]);
  assert.deepEqual(repaired.audioRepair.actions,["Silent audio added","Original audio copied","Original audio copied"]);
  assert.equal(repaired.sources[0].streams.length,1);
  assert.equal(repaired.copy.verify,true);
  const removed=describeMerge([a,b],{kind:"remove"});
  assert.equal(removed.canCopy,true);
  assert.equal(removed.sources[0].streams.length,2);
  assert.deepEqual(removed.audioRepair.actions,["Audio removed","Video only"]);
});

test("repair cannot silently authorize conversion, remove unrelated tracks or resolve video issues",()=>{
  const mismatch=source("c.mp4",[video({width:192,height:128}),audio({codec_name:"mp3",sample_rate:"44100",channels:1,channel_layout:"mono",extradata_hash:null})]);
  const invalid=describeMerge([a,b,mismatch],match);
  assert.equal(invalid.canCopy,false);
  assert.match(invalid.repairError,/no longer matches/);
  const normalized=describeMerge([a,b,mismatch],convert);
  assert.equal(normalized.repairError,null);
  assert.deepEqual(normalized.issues.map(i=>i.code),["video:1:resolution"]);
  assert.equal(normalized.normalizeExtension,".mp4");
  const multi=source("multi.mp4",[video(),audio(),audio({index:2})]);
  assert.equal(describeMerge([a,multi]).repairOptions.match,null);
  assert.equal(describeMerge([a,multi],convert).audioRepair.extra,1);
  assert.equal(describeMerge([a,multi],{kind:"remove"}).canCopy,true);
  const subtitle=source("sub.mp4",[video(),audio(),{index:2,codec_type:"subtitle",codec_name:"mov_text"}]);
  assert.ok(describeMerge([a,subtitle],{kind:"remove"}).repairError);
  assert.ok(describeMerge([a,b],convert,new Set(["aac"])).repairError);
  assert.throws(()=>parseRepair({kind:"convert",codec:"aac; dangerous",sampleRate:48000,channels:2}),/Unsupported/);
  assert.throws(()=>parseRepair({kind:"convert",codec:"opus",sampleRate:44100,channels:2}),/Unsupported/);
  assert.throws(()=>parseRepair({kind:"silence",codec:"flac",sampleRate:48000,channels:2}),/Unsupported/);
});

const ffmpeg=args=>execFileSync(getMediaBinary("ffmpeg"),["-hide_banner","-v","error","-y",...args],{maxBuffer:8*1024*1024});
const probe=(file,extra=[])=>JSON.parse(execFileSync(getMediaBinary("ffprobe"),["-v","error",...extra,"-of","json",file],{maxBuffer:8*1024*1024}));
const hashes=file=>ffmpeg(["-i",file,"-map","0:v:0","-f","framemd5","-"]).toString().split("\n").filter(x=>/^0,/.test(x)).map(x=>x.split(",").pop().trim());
const packets=file=>probe(file,["-select_streams","a:0","-show_packets","-show_data_hash","sha256"]).packets.map(p=>p.data_hash);
const peak=(file,time)=>{
  const data=ffmpeg(["-ss",String(time),"-i",file,"-t","0.25","-map","0:a:0","-f","s16le","-"]);
  assert.ok(data.length>0);
  let max=0;for(let i=0;i+1<data.length;i+=2)max=Math.max(max,Math.abs(data.readInt16LE(i)));
  return max;
};

test("actual track repairs: remove, match silence (both AAC header forms), convert formats, repeat and protect sources",async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-audio-"));
  try{
    const make=(name,size,codec,rate,channels)=>{
      const file=path.join(dir,name);
      const args=["-f","lavfi","-i","testsrc2=s="+size+":r=25:d=1"];
      if(codec)args.push("-f","lavfi","-i","sine=frequency=523:sample_rate="+rate,"-c:a",codec,"-ac",String(channels));
      ffmpeg([...args,"-c:v","libx264","-pix_fmt","yuv420p","-t","1",file]);
      return file;
    };
    const av=make("a video.mp4","160x96","aac",48000,2);
    const silent=make("video-only.mp4","160x96");
    const mp3=make("mp3.mp4","160x96","libmp3lame",44100,1);
    const files=[av,silent,av];
    const before=await fs.readFile(av);
    const expected=[...hashes(av),...hashes(silent),...hashes(av)];
    const initial=await inspectMerge(files);
    assert.equal(initial.repairOptions.match.codec,"aac");
    assert.deepEqual(initial.issues.map(i=>i.code),["track-layout"]);
    const out=async(name,repair,inputs=files,mode="copy")=>{
      const plan=await inspectMerge(inputs,repair);
      const file=path.join(dir,name+(mode==="copy"?plan.extension:plan.normalizeExtension));
      const result=await mergeVideo({jobId:name,files:inputs,outputPath:file,mode,audioRepair:repair});
      return {file,result,plan,meta:probe(file,["-show_streams","-show_format"])};
    };
    const removed=await out("removed",{kind:"remove"});
    assert.equal(removed.result.audioReencoded,false);
    assert.equal(removed.meta.streams.length,1);
    assert.deepEqual(hashes(removed.file),expected);
    const filled=await out("filled",match);
    assert.equal(filled.result.audioReencoded,false);
    assert.deepEqual(hashes(filled.file),expected);
    const originalPackets=packets(av), joined=packets(filled.file);
    assert.deepEqual(joined.slice(0,originalPackets.length),originalPackets);
    assert.deepEqual(joined.slice(-originalPackets.length),originalPackets);
    assert.ok(peak(filled.file,.25)>1000);assert.ok(peak(filled.file,1.25)<20);assert.ok(peak(filled.file,2.25)>1000);
    // A two-byte ASC is common in AAC copied from ADTS. Generate silence
    // with matching configuration rather than re-encoding the original.
    const adts=path.join(dir,"audio.aac"), fromAdts=path.join(dir,"from-adts.mp4");
    ffmpeg(["-i",av,"-map","0:a:0","-c","copy","-f","adts",adts]);
    ffmpeg(["-i",av,"-i",adts,"-map","0:v:0","-map","1:a:0","-c","copy",fromAdts]);
    assert.equal(probe(fromAdts,["-show_streams"]).streams.find(t=>t.codec_type==="audio").extradata_size,2);
    const asc=await out("filled-asc",match,[silent,fromAdts]);
    assert.deepEqual(hashes(asc.file),[...hashes(silent),...hashes(fromAdts)]);
    assert.deepEqual(packets(asc.file).slice(-packets(fromAdts).length),packets(fromAdts));
    const mp3Match={kind:"silence",codec:"mp3",sampleRate:44100,channels:1};
    const mp3Filled=await out("mp3-silence",mp3Match,[mp3,silent,mp3]);
    assert.equal(mp3Filled.result.audioReencoded,false);
    assert.deepEqual(hashes(mp3Filled.file),[...hashes(mp3),...hashes(silent),...hashes(mp3)]);
    assert.ok(peak(mp3Filled.file,1.25)<20);
    const formats=(await inspectMerge([av,silent])).repairOptions.formats;
    for(const [codec,encoder] of [["opus","libopus"],["ac3","ac3"]]){
      if(!formats.some(f=>f.codec===codec))continue;
      const clip=make(codec+".mkv","160x96",encoder,48000,2);
      const repair={kind:"silence",codec,sampleRate:48000,channels:2};
      const result=await out(codec+"-silence",repair,[clip,silent,clip]);
      assert.equal(result.result.audioReencoded,false);
      assert.deepEqual(hashes(result.file),[...hashes(clip),...hashes(silent),...hashes(clip)]);
      assert.ok(peak(result.file,1.25)<20);
    }
    const inputs=[av,silent,mp3,av], allFrames=inputs.flatMap(hashes);
    const available=(await inspectMerge(inputs)).repairOptions.formats;
    for(const codec of ["aac","mp3","opus","ac3","flac"].filter(c=>available.some(f=>f.codec===c))){
      const repair={kind:"convert",codec,sampleRate:48000,channels:2};
      const result=await out("convert-"+codec,repair,inputs);
      assert.equal(result.result.mode,"copy");
      assert.equal(result.result.audioReencoded,true);
      assert.deepEqual(hashes(result.file),allFrames);
      const track=result.meta.streams.find(t=>t.codec_type==="audio");
      assert.equal(track.codec_name,codec);
      assert.equal(Number(track.sample_rate),48000);
      assert.equal(track.channels,2);
      assert.ok(peak(result.file,1.25)<20,"silent middle section: "+codec);
      assert.ok(peak(result.file,2.25)>1000,"audio retained: "+codec);
      assert.ok(Math.abs(Number(result.meta.format.duration)-4)<.2);
    }
    const portrait=make("different.mp4","96x128");
    const both=await out("combined",convert,[av,portrait],"normalize");
    assert.equal(both.plan.canCopy,false);
    assert.equal(both.result.mode,"normalize");
    assert.equal(both.meta.streams.find(t=>t.codec_type==="audio").codec_name,"mp3");
    assert.equal(both.meta.streams.find(t=>t.codec_type==="audio").channels,1);
    assert.equal(both.meta.streams.find(t=>t.codec_type==="video").width,160);
    assert.ok(Math.abs(Number(both.meta.format.duration)-2)<.25);
    const invalidPath=path.join(dir,"invalid.mp4");
    await assert.rejects(mergeVideo({jobId:"invalid",files:inputs,mode:"normalize",audioRepair:match,outputPath:invalidPath}),/no longer matches/);
    await assert.rejects(fs.access(invalidPath),/ENOENT/);
    const canceled=path.join(dir,"canceled.mp4");
    const task=mergeVideo({jobId:"cancel-audio",files,mode:"copy",audioRepair:convert,outputPath:canceled,onProgress:p=>{if(p>0)cancelMerge("cancel-audio");}});
    await assert.rejects(task,/canceled/);
    await assert.rejects(fs.access(canceled),/ENOENT/);
    assert.deepEqual(await fs.readFile(av),before);
    assert.equal((await fs.readdir(dir)).some(n=>n.startsWith(".soleus-merge-")),false);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
});

test("regression: first clip has no audio, second AAC-LC mono 44.1 kHz with equivalent but different ASC",async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-aac-regression-"));
  try{
    const silent=path.join(dir,"video only.mp4"), native=path.join(dir,"native.mp4");
    ffmpeg(["-f","lavfi","-i","testsrc2=s=160x96:r=25:d=3.2","-c:v","libx264","-pix_fmt","yuv420p",silent]);
    const make=(file,channels=1,pce=false)=>ffmpeg(["-f","lavfi","-i","testsrc2=s=160x96:r=25:d=2.4","-f","lavfi","-i","sine=frequency=523:sample_rate=44100","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-ac",String(channels),...(pce?["-aac_pce","1"]:[]),"-t","2.4",file]);
    make(native);
    const audioMeta=file=>probe(file,["-select_streams","a:0","-show_streams","-show_data_hash","sha256"]).streams[0];
    // Change only the decoder metadata in an MP4 esds descriptor; no
    // packet is changed. Both configurations are ordinary AAC-LC. In
    // the old build this file triggers the user's exact export error.
    const padded=path.join(dir,"padded ASC.mp4");
    const bytes=await fs.readFile(native);
    const header=Buffer.from("120856e500","hex");
    const esds=bytes.indexOf(Buffer.from("esds")), offset=bytes.indexOf(header,esds);
    assert.ok(esds>0 && offset>esds && offset-esds<128);
    Buffer.from("1208000000","hex").copy(bytes,offset);
    await fs.writeFile(padded,bytes);
    assert.notEqual(audioMeta(padded).extradata_hash,audioMeta(native).extradata_hash);
    assert.equal(audioMeta(padded).profile,"LC");
    assert.deepEqual(packets(padded),packets(native));
    assert.ok(peak(padded,.5)>1000);
    const mono={kind:"silence",codec:"aac",sampleRate:44100,channels:1};
    const run=async(name,files,repair,silentAt,toneAt)=>{
      const plan=await inspectMerge(files,repair);
      assert.ok(plan.canCopy,plan.repairError||plan.reason);
      assert.equal(plan.repairOptions.match.codec,"aac");
      const output=path.join(dir,name+plan.extension);
      const originals=await Promise.all([...new Set(files)].map(async file=>[file,await fs.readFile(file)]));
      const result=await mergeVideo({jobId:name,files,outputPath:output,mode:"copy",audioRepair:repair});
      assert.equal(result.mode,"copy");
      assert.equal(result.audioReencoded,false);
      assert.deepEqual(hashes(output),files.flatMap(hashes));
      const joined=packets(output);
      const first=files[0],last=files.at(-1);
      if(first!==silent)assert.deepEqual(joined.slice(0,packets(first).length),packets(first));
      if(last!==silent)assert.deepEqual(joined.slice(-packets(last).length),packets(last));
      for(const file of [...new Set(files.filter(file=>file!==silent))]){
        const original=packets(file);
        // Each original packet sequence has to occur unchanged at least
        // once for each use of this clip on the timeline.
        const count=joined.reduce((n,value,i)=>n+(value===original[0]&&original.every((hash,j)=>joined[i+j]===hash)?1:0),0);
        assert.ok(count>=files.filter(f=>f===file).length);
      }
      assert.equal(audioMeta(output).channels,repair.channels);
      assert.equal(Number(audioMeta(output).sample_rate),repair.sampleRate);
      assert.ok(peak(output,silentAt)<20);
      assert.ok(peak(output,toneAt)>1000);
      for(const [file,original] of originals)assert.deepEqual(await fs.readFile(file),original);
    };
    await run("first-silent",[silent,padded],mono,.5,3.7);
    await run("last-silent",[padded,silent],mono,2.9,.5);
    await run("different-asc-repeated",[silent,padded,native,padded],mono,.5,3.7);
    for(const channels of [1,2]){
      const pce=path.join(dir,"pce-"+channels+".mp4");
      make(pce,channels,true);
      const plan={...mono,channels};
      await run("pce- first-"+channels,[silent,pce],plan,.5,3.7);
      await run("pce-last-"+channels,[pce,silent],plan,2.9,.5);
    }
    assert.equal((await fs.readdir(dir)).some(n=>n.startsWith(".soleus-merge-")),false);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
