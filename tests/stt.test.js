"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const {execFileSync}=require("node:child_process");
const {getMediaBinary}=require("../src/main/media/binaries");
const speech=require("../src/main/media/stt");
const models=require("../src/main/media/stt-models");
const subs=require("../src/shared/subtitles");
const cues=[{start:500,end:1500,text:"سلام دنیا & hello"},{start:1700,end:2600,text:"آزمایش دوم < test"}];
const ffmpeg=(...args)=>execFileSync(getMediaBinary("ffmpeg"),["-hide_banner","-v","error",...args],{maxBuffer:16*1024*1024});
const probe=(file,...args)=>JSON.parse(execFileSync(getMediaBinary("ffprobe"),["-v","error",...args,"-of","json",file],{maxBuffer:16*1024*1024}));
const packets=(file,stream)=>probe(file,"-select_streams",stream,"-show_packets","-show_data_hash","sha256").packets.map(p=>p.data_hash);
test("Subtitle formats, Persian text and timestamps round-trip; validation rejects overlaps",()=>{
  for(const format of ["srt","vtt","json"])assert.deepEqual(subs.parse(subs.serialize(cues,format),format),cues);
  assert.match(subs.serialize(cues,"txt"),/سلام دنیا/);
  assert.equal(subs.time(3723456),"01:02:03.456");
  assert.equal(subs.parseTime("01:02:03,456"),3723456);
  assert.equal(subs.parseTime("00:62:00.000"),null);
  assert.throws(()=>subs.validate([cues[1],cues[0]]),/ordering/);
  assert.throws(()=>subs.validate(cues,2000),/time range/);
  assert.deepEqual(subs.shift(cues,-1000,1100),[{start:0,end:500,text:cues[0].text},{start:700,end:1100,text:cues[1].text}]);
  const words=[{start:.1,end:.4,text:"سلام"},{start:.45,end:.7,text:"دنیا!"},{start:1.8,end:2.1,text:"آزمایش"},{start:2.05,end:2.4,text:"دوم"}];
  assert.deepEqual(subs.wordsToCues(words,2500),[{start:100,end:700,text:"سلام دنیا!"},{start:1800,end:2400,text:"آزمایش دوم"}]);
  assert.throws(()=>speech.exportSettings({mode:"burn",format:"mp4",language:"fa",font:"Arial,evil",fontSize:22,position:"bottom",crf:23,color:"white"}),/style/);
  assert.throws(()=>speech.transcriptionSettings({language:"fa,en",beam:4,track:0}),/Invalid/);
});
test("Real subtitle exports: sidecars, selectable MKV and MP4, burn-in, cancellation and source protection",{timeout:120000},async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-stt-test-"));
  try{
    const source=path.join(dir,"input video's فارسی.mp4");
    ffmpeg("-y","-f","lavfi","-i","color=c=black:s=320x180:d=3:r=25","-f","lavfi","-i","sine=frequency=500:duration=3","-c:v","libx264","-c:a","aac","-t","3",source);
    const before=await fs.readFile(source);
    const make=async(mode,format,name=mode+"."+format,extra={})=>{
      const outputPath=path.join(dir,name),progress=[];
      const result=await speech.exportSubtitle({jobId:name,inputPath:source,outputPath,cues,settings:{mode,format,language:"fa",font:"DejaVu Sans",fontSize:22,position:"bottom",crf:23,color:"white",...extra},onProgress:n=>progress.push(n)});
      assert.equal(progress.at(-1),100);assert.ok(progress.every((n,i)=>!i||n>=progress[i-1]));return {outputPath,result};
    };
    for(const format of ["srt","vtt","json","txt"]){
      const {outputPath,result}=await make("sidecar",format);assert.equal(result.reencoded,false);
      if(format!=="txt")assert.deepEqual(subs.parse(await fs.readFile(outputPath,"utf8"),format),cues);
    }
    for(const format of ["mkv","mp4"]){
      const {outputPath,result}=await make("soft",format);assert.equal(result.reencoded,false);
      const info=probe(outputPath,"-show_streams").streams;
      assert.equal(info.length,3);assert.equal(info[2].codec_type,"subtitle");assert.match(info[2].codec_name,/subrip|mov_text/);
      assert.deepEqual(packets(outputPath,"v:0"),packets(source,"v:0"));
      assert.deepEqual(packets(outputPath,"a:0"),packets(source,"a:0"));
    }
    const {outputPath,result}=await make("burn","mkv");assert.equal(result.reencoded,true);assert.deepEqual(packets(outputPath,"a:0"),packets(source,"a:0"));
    assert.equal(probe(outputPath,"-show_streams").streams.length,2);
    const pixels=ffmpeg("-ss","0.9","-i",outputPath,"-map","0:v:0","-frames:v","1","-pix_fmt","gray","-f","rawvideo","-");
    assert.ok(pixels.some(v=>v>120),"Burned subtitles should visibly change the black frame.");
    const saved=path.join(dir,"existing.srt");await fs.writeFile(saved,"existing");
    await assert.rejects(make("sidecar","srt","existing.srt"),/never overwritten/);assert.equal(await fs.readFile(saved,"utf8"),"existing");
    await assert.rejects(speech.exportSubtitle({jobId:"cancel",inputPath:source,outputPath:path.join(dir,"cancel.mkv"),cues,settings:{mode:"soft",format:"mkv",language:"fa"},onProgress:n=>{if(n===5)speech.cancel("cancel");}}),/canceled/i);
    await assert.rejects(fs.stat(path.join(dir,"cancel.mkv")),{code:"ENOENT"});
    assert.deepEqual(await fs.readFile(source),before);assert.ok(!(await fs.readdir(dir)).some(f=>f.startsWith(".soleus-subtitle-")));
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test("Burn-in settings validate font, alignment, margin and canvas padding",()=>{
  const base={mode:"burn",format:"mkv",language:"fa",font:"Vazirmatn",fontSize:14,position:"center",color:"black",crf:23,margin:24,padding:true,paddingPosition:"both",paddingSize:100,paddingColor:"white"};
  for(const fontSize of [10,11,12,13,14,15,16,17.5,22,40,120,200])assert.equal(speech.exportSettings({...base,fontSize}).fontSize,fontSize);
  for(const fontSize of [0,0.5,201,NaN,Infinity])assert.throws(()=>speech.exportSettings({...base,fontSize}),/style/);
  const accepted=speech.exportSettings(base);assert.equal(accepted.position,"center");assert.equal(accepted.padding,true);assert.equal(accepted.paddingPosition,"both");
  assert.throws(()=>speech.exportSettings({...base,font:"Arial,evil"}),/style/);assert.throws(()=>speech.exportSettings({...base,paddingSize:41}),/padding/);
});
test("FFmpeg transcription prep keeps delayed speech aligned; worker protocol, errors and cancellation are enforced",{skip:process.platform==="win32",timeout:120000},async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-stt-protocol-"));
  const originalLocations=models.locations,originalUnpack=models.unpackModels;
  try{
    const source=path.join(dir,"delayed.mp4");
    ffmpeg("-y","-f","lavfi","-i","color=s=160x96:d=3:r=25","-itsoffset","0.8","-f","lavfi","-i","sine=frequency=400:duration=2","-c:v","libx264","-c:a","aac","-t","3",source);
    const worker=path.join(dir,"worker");await fs.writeFile(worker,`#!/usr/bin/env node
const fs=require("fs");const a=process.argv.slice(2);if(a[0]==="--version"){console.log(${JSON.stringify(models.WORKER_VERSION)});process.exit(0);}
const pcm=fs.readFileSync(a[2]);if(!pcm.subarray(0,16000).every(x=>x===0)){console.error("leading silence lost");process.exit(3);}
console.log(JSON.stringify({type:"word",start:0.8,end:1.2,text:"سلام",join:false}));
console.log(JSON.stringify({type:"progress",seconds:1.2}));console.log(JSON.stringify({type:"done",seconds:pcm.length/32000}));`,{mode:0o755});
    models.locations=()=>({worker});models.unpackModels=async()=>({worker,model:"mock-model",vad:"mock-vad"});
    const result=await speech.transcribe({jobId:"success",inputPath:source,settings:{track:0,language:"fa",beam:4}});
    assert.deepEqual(result.cues,[{start:800,end:1200,text:"سلام"}]);
    await assert.rejects(speech.transcribe({jobId:"no-track",inputPath:source,settings:{track:1,language:"fa",beam:4}}),/does not exist/);
    await assert.rejects(speech.transcribe({jobId:"cancel-rec",inputPath:source,settings:{track:0,language:"fa",beam:4},onProgress:n=>{if(n>=20)speech.cancel("cancel-rec");}}),/canceled/i);
    await fs.writeFile(worker,`#!/usr/bin/env node
if(process.argv[2]==="--version")console.log(${JSON.stringify(models.WORKER_VERSION)});else console.log("{}");`,{mode:0o755});
    await assert.rejects(speech.transcribe({jobId:"bad-protocol",inputPath:source,settings:{track:0,language:"fa",beam:4}}),/protocol/);
  }finally{models.locations=originalLocations;models.unpackModels=originalUnpack;await fs.rm(dir,{recursive:true,force:true});}
});
test("Runtime manifest pins only two verified, compressed model files",()=>{
  assert.equal(models.MODEL_FILES.length,2);
  assert.deepEqual(models.MODEL_FILES.map(x=>x.name),["en-fa.tzf.gz","silero_vad.onnx.gz"]);
  assert.ok(models.MODEL_FILES.every(x=>/^[a-f0-9]{64}$/.test(x.hash)));
});
test("STT IPC authorizes every media path, handles independent batch results and cancels remaining items",async()=>{
  const {registerSttHandlers}=require("../src/main/media/stt-ipc"),{EventEmitter}=require("node:events");
  const sender=new EventEmitter();sender.id=1;sender.isDestroyed=()=>false;sender.send=()=>{};
  const event={sender},handlers=new Map(),listeners=new Map(),calls=[];
  const files=new Map([["/media/a.mp4",{path:"/media/a.mp4",name:"a.mp4",duration:3}],["/other/a.mp4",{path:"/other/a.mp4",name:"a.mp4",duration:3}]]);
  let dialogs=0;
  registerSttHandlers({ipcMain:{handle:(name,fn)=>handlers.set(name,fn),on:(name,fn)=>listeners.set(name,fn)},BrowserWindow:{fromWebContents:()=>({})},dialog:{showOpenDialog:async()=>{dialogs++;return {filePaths:["/outputs"],canceled:false};}},session:()=>({get:p=>{if(!files.has(p))throw Error("Unauthorized media");return files.get(p);}}),destination:file=>file.path});
  const originalExport=speech.exportSubtitle,originalTranscribe=speech.transcribe;
  try{
    speech.exportSubtitle=async request=>{calls.push(request);return {outputPath:request.outputPath};};
    const items=[...files.keys()].map(path=>({path,cues,language:"fa"}));
    const request={jobId:"batch",items,settings:{mode:"sidecar",format:"srt"}};
    await assert.rejects(handlers.get("media:stt-export")(event,{...request,items:[...items,{path:"/untrusted/private.mp4",cues}]}),/Unauthorized/);
    assert.equal(dialogs,0);assert.equal(calls.length,0);
    const result=await handlers.get("media:stt-export")(event,request);
    assert.deepEqual(result.results.map(x=>x.outputPath),["/outputs/a.srt","/outputs/a_2.srt"]);
    speech.transcribe=async request=>{calls.push(request);listeners.get("media:stt-cancel")(event,"recognize");return {cues};};
    const recognition=await handlers.get("media:stt-transcribe")(event,{jobId:"recognize",items:items.map(x=>({path:x.path,settings:{track:0,language:"fa",beam:4}}))});
    assert.equal(recognition.canceled,true);assert.equal(recognition.results.length,1);assert.deepEqual(recognition.results[0].cues,cues);
    assert.equal(sender.listenerCount("destroyed"),0);
  }finally{speech.exportSubtitle=originalExport;speech.transcribe=originalTranscribe;}
});
