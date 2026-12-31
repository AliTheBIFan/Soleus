"use strict";

const {VIDEO,NORMAL_AUDIO,getTarget,audioBitrate}=require("./merge-encoding");
const positive=value=>Number.isFinite(Number(value)) && Number(value)>0;
const number=value=>positive(value)?Number(value):0;
const video=source=>source.streams.find(s=>s.codec_type==="video"&&!s.disposition?.attached_pic);
const audio=source=>source.streams.filter(s=>s.codec_type==="audio");
const seconds=(stream,source)=>number(stream?.duration)||source.duration;
const sum=values=>values.reduce((a,b)=>a+b,0);
const fps=value=>{const [n,d]=String(value||"").split("/").map(Number);return number(d?n/d:n)||30;};

// Matroska frequently supplies stream statistics in tags rather than
// bit_rate/duration. Prefer actual byte counts; use bitrate when available.
function tag(stream,name){
  const tags=stream.tags||{};
  const key=Object.keys(tags).find(k=>k.toUpperCase()===name)||
    Object.keys(tags).find(k=>k.toUpperCase().startsWith(name+"-"));
  return key?number(tags[key]):0;
}
function knownBytes(stream,source){
  const size=tag(stream,"NUMBER_OF_BYTES");
  const rate=number(stream.bit_rate)||tag(stream,"BPS");
  return size || (rate?rate*seconds(stream,source)/8:0);
}
function fileBytes(source){
  return number(source.format?.size)||number(source.format?.bit_rate)*source.duration/8;
}
function encodedAudioBytes(target,duration,silent=false){
  let rate=audioBitrate(target);
  // AAC/Opus and lossless formats need far fewer bits for pure silence.
  // MP3 and AC-3 use the configured constant bitrate.
  if(silent){
    if(target.codec==="aac")rate=(target.channels===1?3000:5000)*Math.max(.25,target.sampleRate/48000);
    if(target.codec==="opus")rate=2500;
    if(target.codec==="flac")rate=3000;
  }
  // FLAC is content-dependent. Estimate 50% of 24-bit PCM, not an
  // invented fixed encoder setting.
  if(!rate)rate=number(target.sampleRate)*number(target.channels)*24*.5;
  return rate*duration/8;
}
function fallbackAudioBytes(stream,source){
  const target={codec:stream.codec_name||"",sampleRate:number(stream.sample_rate)||48000,channels:number(stream.channels)||2};
  if(target.codec.startsWith("pcm_")){
    const bits=number(stream.bits_per_sample)||number(stream.bits_per_raw_sample)||16;
    return target.sampleRate*target.channels*bits*seconds(stream,source)/8;
  }
  if(target.codec==="flac"||audioBitrate(target))return encodedAudioBytes(target,seconds(stream,source));
  return 96000*target.channels*seconds(stream,source)/8;
}
function sourcePayload(source){
  const v=video(source), total=fileBytes(source);
  if(!v)return {video:0,audio:[]};
  // If stream statistics are absent, share the residual container bytes
  // using typical audio rates and reserve the rest for video. The estimate
  // never allocates more payload than the known file size.
  let videoBytes=knownBytes(v,source);
  const a=audio(source).map(stream=>knownBytes(stream,source)||fallbackAudioBytes(stream,source));
  if(total){
    if(videoBytes){
      videoBytes=Math.min(videoBytes,total);
      const audioTotal=sum(a), room=Math.max(0,total-videoBytes);
      if(audioTotal>room && audioTotal>0)for(let i=0;i<a.length;i++)a[i]*=room/audioTotal;
    }else{
      const audioTotal=sum(a);
      if(audioTotal>total*.9 && audioTotal>0)for(let i=0;i<a.length;i++)a[i]*=total*.9/audioTotal;
      videoBytes=Math.max(0,total-sum(a));
    }
  }else if(!videoBytes){
    videoBytes=number(v.width)*number(v.height)*fps(v.avg_frame_rate||v.r_frame_rate)*.1*seconds(v,source)/8;
  }
  return {video:videoBytes,audio:a};
}

function normalizedVideoBytes(source,payload,target,duration){
  const v=video(source), sourceFps=fps(v.avg_frame_rate||v.r_frame_rate);
  const pixels=number(v.width)*number(v.height);
  const targetPixels=number(target.width)*number(target.height);
  const targetFps=fps(target.fps);
  // CRF controls quality, not bitrate: infer coding complexity from source
  // video rate/pixel rate, then account for output resolution/FPS, codec
  // and the fixed H.264 quality setting. This is deliberately a heuristic.
  const ratio={hevc:1.45,av1:1.55,vp9:1.25,mpeg4:.7,mpeg2video:.6,mjpeg:.15,rawvideo:.02}[v.codec_name]||1;
  const observed=pixels?payload.video*8/(Math.max(.001,seconds(v,source))*pixels*sourceFps):0;
  const complexity=observed?Math.max(.012,Math.min(.35,observed*ratio)):.1;
  const quality=Math.pow(2,(18-VIDEO.crf)/6);
  return complexity*quality*targetPixels*targetFps*duration/8;
}
function overhead(bytes,count){
  // Small container/track headers and muxing tables; no temporary files
  // or disk working space are included in the final size.
  return bytes>0?Math.round(bytes*1.005+count*1024):0;
}

function estimateMergeSizes(sources,repair=null,{canCopy=true,repairError=null}={}){
  if(!sources.length||repairError||sources.some(s=>!video(s)||!positive(s.duration)))return {copy:null,normalize:null};
  const target=getTarget(sources[0]), useAudio=sources.some(s=>audio(s).length);
  let copy=0,normalize=0;
  for(const source of sources){
    const payload=sourcePayload(source), a=audio(source);
    const duration=repair?.kind==="remove"?seconds(video(source),source):source.duration;
    let copiedAudio=0,normalizedAudio=0;
    if(!repair){
      copiedAudio=sum(payload.audio);
      if(useAudio)normalizedAudio=encodedAudioBytes(NORMAL_AUDIO,duration,!a.length);
    }else if(repair.kind==="silence"){
      copiedAudio=a.length?payload.audio[0]:encodedAudioBytes(repair,duration,true);
      normalizedAudio=copiedAudio;
    }else if(repair.kind==="convert"){
      copiedAudio=normalizedAudio=encodedAudioBytes(repair,duration,!a.length);
    }
    copy+=!repair?(fileBytes(source)||payload.video+copiedAudio):payload.video+copiedAudio;
    normalize+=normalizedVideoBytes(source,payload,target,duration)+normalizedAudio;
  }
  return {
    copy:canCopy?repair?overhead(copy,sources.length):Math.round(copy):null,
    normalize:Number.isFinite(normalize)?overhead(normalize,sources.length):null
  };
}
module.exports={estimateMergeSizes,encodedAudioBytes};
