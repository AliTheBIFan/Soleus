const {test}=require("node:test");
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const {getMediaBinary}=require("../src/main/media/binaries");
const {inspectAudio,extractAudio,cancelAudio,parseSettings}=require("../src/main/media/audio-extractor");
const ffmpeg=args=>execFileSync(getMediaBinary("ffmpeg"),["-hide_banner","-v","error","-y",...args],{maxBuffer:8*1024*1024});
const probe=(file,extra)=>JSON.parse(execFileSync(getMediaBinary("ffprobe"),["-v","error",...extra,"-of","json",file],{maxBuffer:8*1024*1024}));
const packets=(file,track=0)=>probe(file,["-select_streams","a:"+track,"-show_packets","-show_data_hash","sha256"]).packets.map(p=>p.data_hash);
const track=(path,track=0)=>({path,track});
const original={format:"original"};
const convert={format:"mp3",sampleRate:44100,channels:1,bitrate:128};
test("Audio output settings are strictly validated and original cannot implicitly permit conversion",()=>{
  assert.deepEqual(parseSettings({...original,bitrate:320,silence:true}),original);
  assert.deepEqual(parseSettings(convert),{...convert,silence:false});
  assert.throws(()=>parseSettings({format:"mp3 -f mp4",sampleRate:48000,channels:2}),/Unsupported/);
  assert.throws(()=>parseSettings({...convert,bitrate:123}),/bitrate/);
  assert.throws(()=>parseSettings({...convert,channels:6}),/Unsupported/);
  assert.throws(()=>parseSettings({format:"flac",sampleRate:48000,channels:2,bitDepth:32}),/bit depth/);
});
test("Actual audio-only extraction verifies packet order, track selection, conversion, silence, cancellation and source protection",{timeout:180000},async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-extractor-test-"));
  try{
    const make=(name,codec,rate,frequencies)=>{
      const file=path.join(dir,name),args=["-f","lavfi","-i","color=black:s=96x64:r=10:d=1.2"];
      for(const frequency of frequencies)args.push("-f","lavfi","-i","sine=frequency="+frequency+":sample_rate="+rate+":duration=1.2");
      args.push("-map","0:v:0");frequencies.forEach((_,i)=>args.push("-map",(i+1)+":a:0"));
      args.push("-c:v","libx264","-pix_fmt","yuv420p");
      if(codec)args.push("-c:a",codec);
      ffmpeg([...args,"-t","1.2",file]);return file;
    };
    const a=make("a.mp4","aac",48000,[330,550]),b=make("b.mp4","aac",48000,[880]),m=make("mp3.mkv","libmp3lame",44100,[450]),
      s=make("silent.mp4",null,0,[]), f=make("flac.mkv","flac",48000,[660]),p=make("pcm.mkv","pcm_s16le",48000,[400]),o=make("opus.mkv","libopus",48000,[700]);
    const before=await fs.readFile(a), inputs=[track(a,1),track(b),track(a,1)];
    const initial=await inspectAudio(inputs,original);
    assert.equal(initial.ready,true);assert.equal(initial.extension,".m4a");assert.equal(initial.sources[0].tracks.length,2);
    assert.ok(initial.duration>3.5&&initial.duration<3.8);assert.ok(initial.estimatedBytes>0);
    const out=async(name,clips,settings)=>{
      const plan=await inspectAudio(clips,settings);assert.equal(plan.ready,true,plan.error);
      const outputPath=path.join(dir,name+plan.extension),progress=[];
      const result=await extractAudio({jobId:name,clips,settings,outputPath,onProgress:value=>progress.push(value)});
      assert.equal(progress[0],0);assert.equal(progress.at(-1),100);assert.ok(progress.every((n,i)=>i===0||n>=progress[i-1]));
      const meta=probe(outputPath,["-show_streams","-show_format"]);
      assert.equal(meta.streams.length,1);assert.equal(meta.streams[0].codec_type,"audio");
      assert.equal(meta.streams[0].codec_name,plan.codec);assert.equal(Number(meta.streams[0].sample_rate),plan.sampleRate);assert.equal(meta.streams[0].channels,plan.channels);
      assert.equal(result.size,(await fs.stat(outputPath)).size);return {result,meta,outputPath,plan};
    };
    const copied=await out("copy",inputs,original);
    assert.equal(copied.result.reencoded,false);
    assert.deepEqual(packets(copied.outputPath),[...packets(a,1),...packets(b),...packets(a,1)]);
    for(const [name,file,ext] of [["mp3",m,".mp3"],["flac",f,".mka"],["pcm",p,".wav"],["opus",o,".opus"]]){
      const joined=await out("copy-"+name,[track(file),track(file)],original);
      assert.equal(joined.plan.extension,ext);assert.equal(joined.result.reencoded,false);assert.ok(joined.result.duration>2.2);
    }
    const single=await out("single-flac",[track(f)],original);assert.equal(single.plan.extension,".flac");
    const pureAudio=path.join(dir,"voice.wav");
    ffmpeg(["-f","lavfi","-i","sine=frequency=440:sample_rate=48000:duration=1.2","-c:a","pcm_s16le",pureAudio]);
    const audioOnly=await out("pure-audio",[track(pureAudio)],original);
    assert.equal(audioOnly.result.reencoded,false);
    assert.equal(audioOnly.meta.streams[0].codec_type,"audio");
    assert.equal((await inspectAudio([track(a),track(m)],original)).ready,false);
    assert.equal((await inspectAudio([track(a),track(s)],original)).ready,false);
    assert.equal((await inspectAudio([track(a),track(s)],convert)).ready,false);
    assert.equal((await inspectAudio([track(s)],{...convert,silence:true})).ready,false);
    await assert.rejects(inspectAudio([track(a,5)],original),/unavailable/);
    const converted=await out("mixed",[track(a),track(s),track(m)],{...convert,silence:true});
    assert.equal(converted.result.reencoded,true);assert.ok(converted.result.duration>3.4&&converted.result.duration<3.9);
    const samples=ffmpeg(["-ss","1.5","-i",converted.outputPath,"-t","0.4","-map","0:a:0","-f","s16le","-"]);
    assert.ok(samples.length>1000);assert.ok(samples.every(byte=>byte===0),"Explicit silent clip should decode to silence");
    for(const settings of [
      {format:"aac",sampleRate:48000,channels:2,bitrate:192},
      {format:"opus",sampleRate:48000,channels:1,bitrate:96},
      {format:"flac",sampleRate:44100,channels:2,bitDepth:24},
      {format:"wav",sampleRate:32000,channels:1,bitDepth:16}
    ]){
      const result=await out("converted-"+settings.format,[track(a,1),track(m)],settings);
      assert.equal(result.result.reencoded,true);assert.ok(result.result.duration>2.2);
      if(settings.bitDepth)assert.equal(Number(result.meta.streams[0].bits_per_raw_sample||result.meta.streams[0].bits_per_sample),settings.bitDepth);
    }
    const existing=path.join(dir,"existing.mp3");await fs.writeFile(existing,"existing");
    await assert.rejects(extractAudio({jobId:"exists",clips:[track(a)],settings:convert,outputPath:existing}),/Existing files/);
    assert.equal(await fs.readFile(existing,"utf8"),"existing");
    await assert.rejects(extractAudio({jobId:"bad-extension",clips:[track(a)],settings:original,outputPath:a}),/extension/);
    const canceled=path.join(dir,"canceled.mp3");
    await assert.rejects(extractAudio({jobId:"cancel",clips:inputs,settings:convert,outputPath:canceled,onProgress:n=>{if(n>=5)cancelAudio("cancel");}}),/canceled/i);
    await assert.rejects(fs.stat(canceled),{code:"ENOENT"});
    assert.deepEqual(await fs.readFile(a),before);
    assert.ok(!(await fs.readdir(dir)).some(name=>name.startsWith(".soleus-audio-")));
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
