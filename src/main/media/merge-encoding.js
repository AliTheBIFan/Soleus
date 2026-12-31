"use strict";

// Shared settings for the actual exporter and the output-size estimator.
const VIDEO = Object.freeze({codec:"libx264",preset:"fast",crf:18});
const NORMAL_AUDIO = Object.freeze({codec:"aac",sampleRate:48000,channels:2});
const positive = value => Number.isFinite(Number(value)) && Number(value)>0;
const videoStream = source => source.streams.find(s=>s.codec_type==="video" && !s.disposition?.attached_pic);

function getTarget(first) {
  const video = videoStream(first);
  const rotation = Math.abs(Number(video.side_data_list?.find(s => s.rotation !== undefined)?.rotation || 0)) % 180;
  const sar = (video.sample_aspect_ratio || "1:1").split(":").map(Number);
  const displayWidth = video.width * (positive(sar[0]) && positive(sar[1]) ? sar[0] / sar[1] : 1);
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  const [w, h] = rotation === 90 ? [video.height, displayWidth] : [displayWidth, video.height];
  const [n, d] = (video.avg_frame_rate || "30/1").split("/").map(Number);
  const fps = n / d;
  return {width:even(w),height:even(h),fps:fps>=1 && fps<=60?n+"/"+d:"30"};
}

function audioBitrate(target) {
  const mono = target.channels===1;
  switch(target.codec){
    case "aac":return mono?96000:192000;
    case "mp3":return target.sampleRate<=24000?(mono?48000:64000):(mono?96000:192000);
    case "opus":return mono?64000:128000;
    case "ac3":return mono?192000:256000;
    default:return null; // FLAC has no fixed target bitrate.
  }
}
module.exports={VIDEO,NORMAL_AUDIO,getTarget,audioBitrate};
