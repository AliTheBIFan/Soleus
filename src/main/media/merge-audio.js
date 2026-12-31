"use strict";

const path = require("node:path");
const { describe } = require("./merge-compatibility");
const {aacLcConfig,sameDecoderConfiguration}=require("./aac-config");
const {audioBitrate}=require("./merge-encoding");
const {estimateMergeSizes}=require("./merge-estimate");

// A fixed list of encoders and parameters, rather than accepting FFmpeg
// arguments from the renderer. Filter options are built only from these values.
const FORMATS = Object.freeze([
  { codec:"aac",  label:"AAC",  encoder:"aac",        rates:[44100,48000,32000,24000,22050,16000,12000,11025,8000,96000,88200,64000], mp4:true,  match:true },
  { codec:"mp3",  label:"MP3",  encoder:"libmp3lame", rates:[44100,48000,32000,24000,22050,16000,12000,11025,8000], mp4:true, match:true },
  { codec:"opus", label:"Opus", encoder:"libopus",     rates:[48000], mp4:false, match:true },
  { codec:"ac3",  label:"AC-3", encoder:"ac3",         rates:[48000,44100,32000], mp4:false, match:true },
  { codec:"flac", label:"FLAC (lossless)", encoder:"flac", rates:[44100,48000,96000,88200,32000], mp4:false, match:false }
]);
const DEFAULT_ENCODERS = new Set(FORMATS.map(f=>f.encoder).concat("pcm_f32le"));
const formatFor = codec => FORMATS.find(f=>f.codec === codec);
const audio = source => source.streams.filter(s=>s.codec_type === "audio");
const video = source => source.streams.find(s=>s.codec_type === "video" && !s.disposition?.attached_pic);
const layoutFor = channels => channels === 1 ? "mono" : "stereo";
const positive = value => Number.isFinite(Number(value)) && Number(value)>0;
const videoDuration = source => positive(video(source)?.duration) ? Number(video(source).duration) : source.duration;
const mp4Video = new Set(["h264","hevc","mpeg4","av1","mjpeg"]);
const movExtensions = new Set([".mp4",".m4v",".mov",".3gp"]);

function parseRepair(input) {
  if (input == null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid audio repair.");
  if (input.kind === "remove") return {kind:"remove"};
  if (!["silence","convert"].includes(input.kind)) throw new Error("Choose a valid audio repair.");
  const f = formatFor(input.codec);
  if (!f || !f.rates.includes(input.sampleRate) || ![1,2].includes(input.channels) ||
      (input.kind === "silence" && !f.match)) throw new Error("Unsupported audio repair format, sample rate or channel count.");
  return {kind:input.kind,codec:f.codec,sampleRate:input.sampleRate,channels:input.channels};
}
function targetFrom(stream) {
  if (!stream) return null;
  const format = formatFor(stream.codec_name);
  const sampleRate = Number(stream.sample_rate), channels = Number(stream.channels);
  if (!format || !format.rates.includes(sampleRate) || ![1,2].includes(channels)) return null;
  return {codec:format.codec,sampleRate,channels};
}
function matches(stream,target) {
  // A known nonstandard channel layout or a different AAC profile must not
  // be treated as compatible just because the sample rate and count match.
  return stream && stream.codec_name===target.codec && Number(stream.sample_rate)===target.sampleRate &&
    Number(stream.channels)===target.channels && (!stream.channel_layout || stream.channel_layout===layoutFor(target.channels)) &&
    (target.codec!=="aac" || stream.profile==="LC");
}
function formatLabel(target) {
  return formatFor(target.codec).label+" · "+(target.sampleRate/1000)+" kHz · "+(target.channels===1?"Mono":"Stereo");
}
function repairOptions(sources, encoders=DEFAULT_ENCODERS) {
  const tracks = sources.map(audio);
  const hasAudio = tracks.filter(a=>a.length).length;
  const missing = sources.length-hasAudio;
  const extra = tracks.reduce((n,a)=>n+Math.max(0,a.length-1),0);
  const eligible = sources.every(s=>s.streams.filter(t=>t.codec_type==="video").length===1 &&
    s.streams.every(t=>["video","audio"].includes(t.codec_type) && !t.disposition?.attached_pic));
  const formats = eligible && encoders.has("pcm_f32le") ? FORMATS.filter(f=>encoders.has(f.encoder)).map(f=>({
    codec:f.codec,label:f.label,rates:[...f.rates],mp4:f.mp4
  })) : [];
  const present = tracks.flatMap(a=>a.slice(0,1));
  const first = targetFrom(present[0]);
  const common = first && extra===0 && present.every(s=>matches(s,first));
  const supportedConfig = common && (first.codec!=="aac" || present.every(s=>aacLcConfig(s)));
  const exact = supportedConfig && formatFor(first.codec).match && encoders.has(formatFor(first.codec).encoder) &&
    present.every(s=>sameDecoderConfiguration(present[0],s));
  const match = eligible && exact ? {...first,kind:"silence",label:formatLabel(first)} : null;
  const matchReason=match?null:!eligible?"Audio repair is unavailable for this track layout.":!present.length?"No existing audio track to match.":extra?
    "Clips with multiple audio tracks cannot be matched by this option.":common && !supportedConfig?
    "This AAC decoder configuration cannot be reproduced safely by the silence encoder. Use Convert audio only or remove audio.":
    supportedConfig && formatFor(first.codec).match && !encoders.has(formatFor(first.codec).encoder)?
    "The matching silence encoder is not available. Choose an available audio format or remove audio.":
    "Existing audio does not share one supported decoder configuration. Convert audio only or remove it.";
  const preferred = first && formats.some(f=>f.codec===first.codec) ? first :
    formats.length ? {codec:formats.some(f=>f.codec==="aac")?"aac":formats[0].codec,sampleRate:48000,channels:2} : null;
  return {eligible,hasAudio,missing,extra,canRemove:eligible&&hasAudio>0,match,matchReason,formats,preferred,
    unavailable:!eligible?"Audio repair supports one video track per clip, with no subtitles, cover art or other non-audio tracks. Those tracks are never silently removed.":null};
}
function validate(sources, repair, options) {
  if (!options.eligible) return options.unavailable;
  if (repair.kind==="remove") return null;
  if (repair.kind==="convert") {
    if (!options.formats.some(f=>f.codec===repair.codec)) return "That audio encoder is not available. Choose a different format.";
    return null;
  }
  // Pin the chosen target: reordering clips must never change the format or
  // implicitly authorize transcoding. Adding a mismatching clip invalidates it.
  if (!options.match || !["codec","sampleRate","channels"].every(k=>options.match[k]===repair[k])) {
    return "The existing audio no longer matches the selected silence format. "+(options.matchReason||"Edit the repair or choose Convert audio only.");
  }
  return null;
}
function selectExtension(sources,repair,normalize=false) {
  // These are deliberately conservative container choices. Matroska supports
  // the additional audio codecs and avoids relabeling an unsupported MP4.
  if (repair.kind!=="remove" && !formatFor(repair.codec).mp4) return ".mkv";
  if (normalize) return ".mp4";
  const ext = path.extname(sources[0].file).toLowerCase();
  return movExtensions.has(ext) && sources.every(s=>mp4Video.has(video(s)?.codec_name)) ?
    (ext===".mov"?".mov":".mp4") : ".mkv";
}
function project(sources,repair) {
  return sources.map(source=>{
    const v = video(source), a = audio(source)[0];
    const duration = repair.kind==="remove" ? videoDuration(source) : source.duration;
    // This representation is only a prediction for compatibility analysis;
    // source Details below still come from the original FFprobe results.
    const streams = [{...v,index:0}];
    if (repair.kind!=="remove") {
      const config = repair.kind==="silence" ? (a || sources.flatMap(audio)[0]) : {};
      streams.push({...config,index:1,codec_type:"audio",codec_name:repair.codec,
        sample_rate:String(repair.sampleRate),channels:repair.channels,channel_layout:layoutFor(repair.channels),
        time_base:"1/"+repair.sampleRate,duration:repair.kind==="silence"&&a?a.duration??null:String(duration)});
    }
    return {...source,duration,streams};
  });
}
function describeMerge(sources,input=null,encoders=DEFAULT_ENCODERS) {
  const repair = parseRepair(input);
  const original = describe(sources);
  const options = repairOptions(sources,encoders);
  if (!repair) return {...original,estimatedBytes:estimateMergeSizes(sources,null,original),repairOptions:options,audioRepair:null,repairError:null,normalizeExtension:".mp4"};
  const error = validate(sources,repair,options);
  if (error) return {...original,estimatedBytes:{copy:null,normalize:null},repairOptions:options,audioRepair:repair,repairError:error,canCopy:false,reason:error,normalizeExtension:".mp4"};
  const effective = describe(project(sources,repair));
  const extension = selectExtension(sources,repair);
  return {...effective,estimatedBytes:estimateMergeSizes(sources,repair,effective),extension,normalizeExtension:selectExtension(sources,repair,true),
    sources:original.sources,repairOptions:options,repairError:null,
    audioRepair:{...repair,label:repair.kind==="remove"?"Remove all audio":formatLabel(repair),
      hasAudio:options.hasAudio,missing:options.missing,extra:options.extra,
      actions:sources.map(s=>repair.kind==="remove"?(audio(s).length?"Audio removed":"Video only"):
        audio(s).length?(repair.kind==="silence"?"Original audio copied":"Audio converted"):"Silent audio added")},
    copy:{...effective.copy,prepare:true,verify:true}};
}
function encoderArgs(target) {
  const f = formatFor(target.codec);
  if (!f) throw new Error("Unsupported audio encoder.");
  const args = ["-c:a",f.encoder,"-ar",String(target.sampleRate),"-ac",String(target.channels)];
  if (target.codec==="aac") args.push("-profile:a","aac_low");
  const bitrate=audioBitrate(target);
  if (bitrate) args.push("-b:a",String(bitrate));
  if (target.codec==="flac") args.push("-sample_fmt","s32");
  return args;
}
module.exports = { describeMerge, parseRepair, repairOptions, encoderArgs, layoutFor, videoDuration, matches, formatLabel };
