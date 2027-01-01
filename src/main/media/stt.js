"use strict";
const fs=require("node:fs");
const fsp=require("node:fs/promises");
const path=require("node:path");
const os=require("node:os");
const {spawn}=require("node:child_process");
const {getMediaBinary}=require("./binaries");
const subs=require("../../shared/subtitles");
const model=require("./stt-models");
const jobs=new Map();
const MAX_FILES=50, MAX_WORDS=250000;
function check(job){if(job.controller.signal.aborted)throw Error("Operation canceled.");}
async function withJob(id,action) {
  if(typeof id!=="string"||!id||jobs.has(id))throw Error("Invalid or duplicate subtitle job.");
  const job={controller:new AbortController(),child:null};jobs.set(id,job);
  try{return await action(job);}finally{jobs.delete(id);}
}
function cancel(id){const job=jobs.get(id);if(!job)return false;job.controller.abort();job.child?.kill();return true;}
function processRun(job,exe,args,{cwd,onLine,onErrLine,collect=false}={}){
  check(job);
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,args,{cwd,windowsHide:true,stdio:["ignore","pipe","pipe"]});job.child=child;
    let output="",stderr="",failure=null,done=false;
    function stop(error){if(!failure)failure=error;child.kill();}
    function read(stream,listener,isError){
      stream.setEncoding("utf8");let pending="";
      stream.on("data",chunk=>{
        try{
          if(isError)stderr=(stderr+chunk).slice(-10000);else if(collect){output+=chunk;if(output.length>32*1024*1024)throw Error("Process output too large.");}
          if(listener){pending+=chunk;if(pending.length>1024*1024)throw Error("Invalid worker output.");const lines=pending.split(/\r?\n/);pending=lines.pop();lines.forEach(line=>listener(line));}
        }catch(error){stop(error);}
      });
      stream.on("end",()=>{try{if(pending&&listener)listener(pending);}catch(error){stop(error);}});
    }
    read(child.stdout,onLine,false);read(child.stderr,onErrLine,true);
    function finish(error){if(done)return;done=true;if(job.child===child)job.child=null;error?reject(error):resolve(output);}
    child.once("error",err=>finish(Error("Could not start "+path.basename(exe)+": "+err.message)));
    child.once("close",code=>finish(job.controller.signal.aborted?Error("Operation canceled."):failure|| (code===0?null:Error(stderr.trim()||path.basename(exe)+" exited with code "+code))));
  });
}
const ff=(job,args,opts)=>processRun(job,getMediaBinary("ffmpeg"),["-hide_banner","-nostdin","-loglevel","error","-xerror",...args],opts);
const probe=async(job,file)=>JSON.parse(await processRun(job,getMediaBinary("ffprobe"),["-v","error","-show_streams","-show_format","-of","json",file],{collect:true}));
const videoStreams=d=>d.streams.filter(s=>s.codec_type==="video"&&!s.disposition?.attached_pic);
const audioStreams=d=>d.streams.filter(s=>s.codec_type==="audio");
const durationMs=d=>Math.round(Number(d.format?.duration)*1000);
function validSource(d){
  const duration=durationMs(d);if((!videoStreams(d).length&&!audioStreams(d).length)||!Number.isSafeInteger(duration)||duration<=0||duration>subs.MAX_MS)throw Error("Source has no supported audio or video duration.");return duration;
}
function transcriptionSettings(request){
  if(!request||!["fa","en"].includes(request.language)||![1,4,8].includes(request.beam)||!Number.isSafeInteger(request.track)||request.track<0)throw Error("Invalid language, quality or audio track.");
  const hotwords=String(request.hotwords||"").trim();if(hotwords.length>4000||hotwords.split(/\r?\n/).length>100)throw Error("Use up to 100 phrases, 4,000 characters.");
  return {language:request.language,beam:request.beam,track:request.track,hotwords};
}
function progressLine(report,start,end,duration){
  return line=>{if(line.startsWith("out_time_us=")){const us=Number(line.slice(12));if(Number.isFinite(us)&&duration>0)report(start+(end-start)*Math.max(0,Math.min(1,us/(duration*1000))));}};
}
function reporter(callback){let last=-1;return (percent,stage)=>{const n=Math.max(last,Math.min(100,Math.round(percent)));if(n!==last||stage){last=n;callback(n,stage);} };}
async function transcribe({jobId,inputPath,settings,onProgress=()=>{}}){
  settings=transcriptionSettings(settings);
  return withJob(jobId,async job=>{
    let directory;const report=reporter(onProgress);
    try{
      report(0,"Preparing audio");const meta=await probe(job,inputPath),duration=validSource(meta);
      const stream=audioStreams(meta)[settings.track];if(!stream)throw Error("The selected audio track does not exist.");
      const loc=model.locations();
      if((await processRun(job,loc.worker,["--version"],{collect:true})).trim()!==model.WORKER_VERSION)throw Error("Install the matching Soleus TinyASR worker.");
      directory=await fsp.mkdtemp(path.join(os.tmpdir(),"soleus-stt-"));
      const files=await model.unpackModels(directory,job.controller.signal);
      const pcm=path.join(directory,"audio.s16le");
      const hot=path.join(directory,"phrases.txt");await fsp.writeFile(hot,settings.hotwords,"utf8");
      // Preserve media time relative to its start; fill leading audio delay and
      // timestamp gaps rather than shifting the first spoken word to time zero.
      await ff(job,["-copyts","-start_at_zero","-i",inputPath,"-map","0:"+stream.index,"-vn","-sn","-dn","-af","aresample=16000:async=1000:first_pts=0","-ac","1","-ar","16000","-t",String(duration/1000),"-c:a","pcm_s16le","-f","s16le","-progress","pipe:2","-nostats","-n",pcm],{onErrLine:progressLine(report,0,20,duration)});
      check(job);const size=(await fsp.stat(pcm)).size;if(!size||size%2)throw Error("No usable audio was decoded.");
      report(20,"Recognizing speech locally");
      const words=[];let complete=false,reportedDuration=0;
      await processRun(job,files.worker,[files.model,files.vad,pcm,settings.language,String(settings.beam),String(Math.max(1,Math.min(4,os.availableParallelism?.()||os.cpus().length))),hot],{onLine:line=>{
        if(!line.trim())return;const item=JSON.parse(line);
        if(complete)throw Error("Unexpected output after worker completion.");
        if(item.type==="word"){
          if(words.length>=MAX_WORDS||typeof item.text!=="string"||item.text.length>subs.MAX_TEXT||!Number.isFinite(item.start)||!Number.isFinite(item.end)||item.start<0||item.end<item.start)throw Error("Invalid or excessive recognition output.");
          words.push({text:item.text,start:item.start,end:item.end,join:item.join===true});
        }else if(item.type==="progress"){if(Number.isFinite(item.seconds))report(20+78*Math.max(0,Math.min(1,item.seconds/(size/32000))),"Recognizing speech locally");}
        else if(item.type==="done"&&Number.isFinite(item.seconds)){complete=true;reportedDuration=item.seconds;}
        else throw Error("Invalid recognition protocol.");
      }});
      check(job);if(!complete||Math.abs(reportedDuration-size/32000)>.1)throw Error("Recognition worker did not finish the complete source.");
      const cues=subs.wordsToCues(words,duration);
      report(100,"Transcription complete");return {cues,language:settings.language,duration,wordCount:words.length};
    }finally{if(directory)await fsp.rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
  });
}
function exportSettings(request) {
  const mode=request?.mode,format=request?.format;
  if(mode==="sidecar"&&["srt","vtt","txt","json"].includes(format))return {mode,format,extension:"."+format};
  if(!["soft","burn"].includes(mode)||!["mkv","mp4"].includes(format))throw Error("Invalid subtitle export mode/container.");
  if(!["fa","en","und"].includes(request.language))throw Error("Invalid subtitle language.");
  const result={mode,format,extension:"."+format,language:request.language,defaultTrack:request.defaultTrack===true};
  if(mode==="burn"){
    if(!Number.isFinite(request.fontSize)||request.fontSize<1||request.fontSize>200||!["bottom","center","top"].includes(request.position)||![18,23,28].includes(request.crf)||!["white","yellow","black"].includes(request.color)||!["Arial","Tahoma","DejaVu Sans","Vazirmatn","B Nazanin","B Koodak"].includes(request.font))throw Error("Invalid burn-in subtitle style.");
    const margin=request.margin??18;
    if(!Number.isInteger(margin)||margin<0||margin>500)throw Error("Invalid subtitle edge margin.");
    const padding=request.padding===true,paddingPosition=request.paddingPosition||"bottom",paddingSize=request.paddingSize??100,paddingColor=request.paddingColor||"black";
    if(!["bottom","top","both"].includes(paddingPosition)||!Number.isInteger(paddingSize)||paddingSize<40||paddingSize>500||paddingSize%2!==0||!["black","white"].includes(paddingColor))throw Error("Invalid subtitle background padding.");
    Object.assign(result,{fontSize:request.fontSize,position:request.position,crf:request.crf,color:request.color,font:request.font,margin,padding,paddingPosition,paddingSize,paddingColor});
  }return result;
}
function styleFilter(s){
  const color=s.color==="yellow"?"&H0000FFFF":s.color==="black"?"&H00000000":"&H00FFFFFF";
  const alignment=s.position==="top"?8:s.position==="center"?5:2;
  const top=s.padding&&(s.paddingPosition==="top"||s.paddingPosition==="both")?s.paddingSize:0;
  const bottom=s.padding&&(s.paddingPosition==="bottom"||s.paddingPosition==="both")?s.paddingSize:0;
  const filters=[];if(top||bottom)filters.push("pad=iw:ih+"+(top+bottom)+":0:"+top+":color="+s.paddingColor);
  filters.push("subtitles=caption.srt:force_style='FontName="+s.font+",FontSize="+s.fontSize+",PrimaryColour="+color+",OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment="+alignment+",MarginV="+s.margin+"'");
  return filters.join(",");
}
async function saveExclusive(temp,target,job){
  check(job);
  try{await fsp.link(temp,target);}catch(error){if(!["EPERM","ENOTSUP","EOPNOTSUPP","EXDEV","ENOSYS"].includes(error.code))throw error;check(job);await fsp.copyFile(temp,target,fs.constants.COPYFILE_EXCL);}
}
function assertPreserved(source,output,settings,videoIndex){
  const a=source.streams,b=output.streams;
  const expected=settings.mode==="soft"?a.length+1:a.length;
  if(b.length!==expected)throw Error("Output track count is different; no output was saved.");
  for(let i=0;i<a.length;i++){
    const original=a[i],after=b[i];
    if(original.codec_type!==after.codec_type||(!(settings.mode==="burn"&&i===videoIndex)&&original.codec_name!==after.codec_name))throw Error("An existing track was changed or lost; no output was saved.");
    if(settings.mode==="burn"&&i===videoIndex&&after.codec_name!=="h264")throw Error("Unexpected video encoder result.");
  }
  if(settings.mode==="soft"&&b.at(-1)?.codec_type!=="subtitle")throw Error("The new subtitle track was not found.");
}
async function exportSubtitle({jobId,inputPath,outputPath,cues,settings,onProgress=()=>{}}) {
  settings=exportSettings(settings);
  return withJob(jobId,async job=>{
    let directory;const report=reporter(onProgress);
    try{
      if(typeof outputPath!=="string"||path.extname(outputPath).toLowerCase()!==settings.extension)throw Error("Keep the selected output extension.");
      if(path.resolve(inputPath)===path.resolve(outputPath)||fs.existsSync(outputPath))throw Error("Choose a new file; existing files are never overwritten.");
      const source=await probe(job,inputPath),duration=validSource(source);cues=subs.validate(cues,duration);if(!cues.length)throw Error("Add at least one subtitle cue.");
      if(settings.mode!=="sidecar"&&!videoStreams(source).length)throw Error("Embedded subtitles and burn-in require a video source. Choose a separate subtitle or text file.");
      directory=await fsp.mkdtemp(path.join(path.dirname(outputPath),".soleus-subtitle-"));
      const output=path.join(directory,"output"+settings.extension);
      report(0,"Preparing subtitle output");
      if(settings.mode==="sidecar"){await fsp.writeFile(output,subs.serialize(cues,settings.format),{flag:"wx",encoding:"utf8"});}
      else{
        const caption=path.join(directory,"caption.srt");await fsp.writeFile(caption,subs.serialize(cues,"srt"),"utf8");
        const args=["-i",inputPath], subtitleIndex=source.streams.filter(s=>s.codec_type==="subtitle").length;
        const video=videoStreams(source)[0],videoOrdinal=source.streams.filter(s=>s.codec_type==="video").findIndex(s=>s.index===video.index);
        if(settings.mode==="soft"){
          args.push("-i",caption,"-map","0","-map","1:0","-c","copy","-c:s:"+subtitleIndex,settings.format==="mkv"?"srt":"mov_text",
            "-metadata:s:s:"+subtitleIndex,"language="+({fa:"fas",en:"eng",und:"und"}[settings.language]),"-metadata:s:s:"+subtitleIndex,"title=Soleus subtitles",
            "-disposition:s:"+subtitleIndex,settings.defaultTrack?"default":"0");
        }else args.push("-map","0","-c","copy","-c:v:"+videoOrdinal,"libx264","-filter:v:"+videoOrdinal,styleFilter(settings),"-preset","medium","-crf",String(settings.crf),"-pix_fmt:v:"+videoOrdinal,"yuv420p");
        args.push("-map_metadata","0","-map_chapters","0",...(settings.format==="mp4"?["-movflags","+faststart"]:[]),"-progress","pipe:2","-nostats","-n",output);
        report(5,settings.mode==="soft"?"Copying video/audio streams":"Burning subtitles into video");
        try{await ff(job,args,{cwd:directory,onErrLine:progressLine(report,5,92,duration)});}
        catch(error){check(job);throw Error((settings.mode==="soft"?"Cannot copy these streams into the chosen container. Try MKV, MP4 or a separate subtitle file; no automatic re-encode was performed.":"Burn-in failed. Ensure FFmpeg supports libass and libx264, the font is installed and copied tracks fit the container.")+" FFmpeg: "+error.message);}

        const inspected=await probe(job,output);
        assertPreserved(source,inspected,settings,video.index);
        if(Math.abs(durationMs(inspected)-duration)>Math.max(250,duration*.001))throw Error("Video output duration differs from the source.");
        if(settings.mode==="soft"){
          const extracted=await ff(job,["-i",output,"-map","0:s:"+subtitleIndex,"-c:s","srt","-f","srt","-"],{collect:true});
          const actual=subs.parse(extracted,"srt");
          // AAC priming can shift all MKV timestamps equally when remuxing
          // from MP4. Verify the caption against the corresponding video frame,
          // not a presumed container time origin.
          const relativeStart=d=>(Number(videoStreams(d)[0].start_time)||0)-(Number(d.format.start_time)||0);
          const shift=Math.round((relativeStart(inspected)-relativeStart(source))*1000);
          if(actual.length!==cues.length||actual.some((c,i)=>Math.abs(c.start-cues[i].start-shift)>3||Math.abs(c.end-cues[i].end-shift)>3||c.text!==cues[i].text))throw Error("Embedded subtitle times or text differ from the draft. Use a sidecar or another container.");
        }
      }
      report(98,"Saving verified output");const size=(await fsp.stat(output)).size;check(job);await saveExclusive(output,outputPath,job);
      report(100,"Export complete");return {outputPath,size,reencoded:settings.mode==="burn",mode:settings.mode};
    }finally{if(directory)await fsp.rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
  });
}
module.exports={transcribe,exportSubtitle,exportSettings,transcriptionSettings,cancel,MAX_FILES,withJob,processRun};
