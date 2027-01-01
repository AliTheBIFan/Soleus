"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { getMediaBinary } = require("./binaries");
const { sameDecoderConfiguration } = require("./aac-config");

const MAX_AUDIO_CLIPS = 200;
const jobs = new Map();
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const sum = values => values.reduce((total, value) => total + value, 0);
const FORMATS = require("../../shared/audio-formats");
const formatFor = id => FORMATS.find(format => format.id === id);
// These containers carry the original audio codec, rather than the video
// container or a misleading extension.
const COPY_FORMATS = Object.freeze({
  aac: ".m4a", alac: ".m4a", mp3: ".mp3", flac: ".flac", opus: ".opus", vorbis: ".ogg",
  pcm_s16le: ".wav", pcm_s24le: ".wav", pcm_s32le: ".wav", pcm_f32le: ".wav", pcm_f64le: ".wav",
  pcm_u8: ".wav", ac3: ".mka", eac3: ".mka", dts: ".mka", truehd: ".mka",
  mp2: ".mka", aac_latm: ".mka", wma: ".mka", wmav1: ".mka", wmav2: ".mka",
  wmapro: ".mka", wavpack: ".mka", ape: ".mka", pcm_s16be: ".mka", pcm_s24be: ".mka"
});
const audioStreams = data => (data.streams || []).filter(stream => stream.codec_type === "audio");
function validateClips(clips) {
  if (!Array.isArray(clips) || clips.length < 1 || clips.length > MAX_AUDIO_CLIPS) {
    throw new Error("Add between 1 and " + MAX_AUDIO_CLIPS + " video clips.");
  }
  for (const clip of clips) {
    if (!clip || typeof clip.path !== "string" || !clip.path || !Number.isSafeInteger(clip.track) || clip.track < 0) {
      throw new Error("Invalid video or audio track selection.");
    }
  }
}
function parseSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Choose an audio output format.");
  if (input.format === "original") return { format: "original" };
  const format = formatFor(input.format);
  if (!format || !format.rates.includes(input.sampleRate) || ![1, 2].includes(input.channels)) {
    throw new Error("Unsupported audio format, sample rate or channel count.");
  }
  const result = { format: format.id, sampleRate: input.sampleRate, channels: input.channels, silence: input.silence === true };
  if (format.bitrates) {
    if (!format.bitrates.includes(input.bitrate)) throw new Error("Choose a supported audio bitrate.");
    result.bitrate = input.bitrate;
  } else {
    if (!format.depths.includes(input.bitDepth)) throw new Error("Choose a supported audio bit depth.");
    result.bitDepth = input.bitDepth;
  }
  return result;
}

function checkCanceled(job) {
  if (job?.canceled) throw new Error("Audio extraction canceled.");
}
// Stream long-running FFmpeg output; only small probe/encoder metadata is
// collected. A job owns its current child so cancellation also stops probes
// and verification, not just the main encoder.
function run(binary, args, job, { collect = false, onLine, stderrLines = false, outputFd } = {}) {
  return new Promise((resolve, reject) => {
    try { checkCanceled(job); } catch (error) { reject(error); return; }
    const child = spawn(getMediaBinary(binary), args, { windowsHide: true, stdio: ["ignore", outputFd ?? "pipe", "pipe"] });
    if (job) job.child = child;
    let output = "", errors = "", pending = "", timeout = false, settled = false;
    const timer = binary === "ffprobe" && collect ? setTimeout(() => { timeout = true; child.kill(); }, 30000) : null;
    function finish(error) {
      if (settled) return;
      settled = true; if (timer) clearTimeout(timer);
      if (job?.child === child) job.child = null;
      error ? reject(error) : resolve(output);
    }
    function lines(chunk) {
      pending += chunk;
      const split = pending.split(/\r?\n/); pending = split.pop() || "";
      for (const line of split) onLine?.(line);
    }
    if (child.stdout) {
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", chunk => {
        if (collect) {
          output += chunk;
          if (output.length > 16 * 1024 * 1024) { child.kill(); finish(new Error("Media metadata is too large.")); }
        } else if (!stderrLines) lines(chunk);
      });
    }
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", chunk => {
      errors = (errors + chunk).slice(-8000);
      if (stderrLines) lines(chunk);
    });
    child.once("error", error => finish(new Error("Could not start " + binary + ": " + error.message)));
    child.once("close", code => {
      if (pending) onLine?.(pending);
      finish(job?.canceled ? new Error("Audio extraction canceled.") : timeout ? new Error("FFprobe timed out.") :
        code === 0 ? null : new Error(errors.trim() || binary + " exited with code " + code));
    });
  });
}
async function probe(file, job) {
  return JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-show_data",
    "-show_data_hash", "sha256", "-of", "json", file], job, { collect: true }));
}
let encoderPromise;
function getEncoders() {
  if (!encoderPromise) encoderPromise = run("ffmpeg", ["-hide_banner", "-encoders"], null, { collect: true })
    .then(output => new Set([...output.matchAll(/^\s*A[.A-Z]{5}\s+(\S+)/gm)].map(match => match[1])))
    .catch(error => { encoderPromise = null; throw error; });
  return encoderPromise;
}
function tag(stream, name) {
  const key = Object.keys(stream.tags || {}).find(key => key.toUpperCase() === name || key.toUpperCase().startsWith(name + "-"));
  return key ? stream.tags[key] : null;
}
function timeTag(value) {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(String(value || ""));
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : null;
}
function trackDuration(stream, data) {
  if (positive(stream.duration)) return { duration: Number(stream.duration), estimatedDuration: false };
  const base = /^(\d+)\/(\d+)$/.exec(stream.time_base || "");
  const fromTicks = base && Number(base[2]) ? Number(stream.duration_ts) * Number(base[1]) / Number(base[2]) : NaN;
  if (positive(fromTicks)) return { duration: fromTicks, estimatedDuration: false };
  const tagged = timeTag(tag(stream, "DURATION"));
  if (positive(tagged)) {
    const start = Number(stream.start_time);
    const duration = tagged - (Number.isFinite(start) && start > 0 ? start : 0);
    if (positive(duration)) return { duration, estimatedDuration: false };
  }
  return { duration: positive(data.format?.duration) ? Number(data.format.duration) : null, estimatedDuration: true };
}
function layout(stream) {
  return stream.channel_layout || (Number(stream.channels) === 1 ? "mono" : Number(stream.channels) === 2 ? "stereo" : "");
}
function bitDepth(stream) {
  return Number(stream.bits_per_raw_sample) || Number(stream.bits_per_sample) || 0;
}
function estimatedTrackBytes(stream, duration) {
  const tagged = Number(tag(stream, "NUMBER_OF_BYTES"));
  if (positive(tagged)) return tagged;
  const bitrate = Number(stream.bit_rate) || Number(tag(stream, "BPS"));
  if (positive(bitrate) && positive(duration)) return Math.ceil(bitrate * duration / 8);
  const depth = bitDepth(stream);
  if (stream.codec_name?.startsWith("pcm_") && depth && positive(duration)) {
    return Math.ceil(Number(stream.sample_rate) * Number(stream.channels) * duration * depth / 8);
  }
  return null;
}
function metadataTrack(stream, data, index) {
  const timing = trackDuration(stream, data);
  return {
    index, codec: stream.codec_name || "unknown", sampleRate: Number(stream.sample_rate) || null,
    channels: Number(stream.channels) || null, layout: layout(stream), bitrate: Number(stream.bit_rate) || Number(tag(stream, "BPS")) || null,
    language: tag(stream, "LANGUAGE") || null, title: tag(stream, "TITLE") || null,
    ...timing, estimatedBytes: estimatedTrackBytes(stream, timing.duration)
  };
}
function compatible(a, b) {
  if (!a || !b || a.codec_name !== b.codec_name || !positive(a.sample_rate) || !positive(a.channels) ||
      Number(a.sample_rate) !== Number(b.sample_rate) || Number(a.channels) !== Number(b.channels) ||
      layout(a) !== layout(b) || (a.profile || "") !== (b.profile || "")) return false;
  // FLAC STREAMINFO includes the original duration and MD5; these are not
  // decoder parameters. PCM has no global decoder header.
  if (a.codec_name === "flac" || a.codec_name.startsWith("pcm_")) {
    return bitDepth(a) === bitDepth(b) && a.sample_fmt === b.sample_fmt;
  }
  // AAC/Opus/ALAC/Vorbis require verified decoder config on multiple inputs.
  if (["aac","opus","alac","vorbis","aac_latm"].includes(a.codec_name) && (!a.extradata_hash || !b.extradata_hash)) return false;
  return sameDecoderConfiguration(a, b);
}
function copyPlan(sources) {
  if (sources.some(source => !source.stream)) return { canCopy: false, reason: "A clip has no selected audio track. Remove it or choose conversion with silence." };
  const first = sources[0].stream;
  // Native FLAC files carry clip-specific STREAMINFO and frame numbers.
  // Matroska supplies a reliable timeline for concatenated FLAC frames
  // without rewriting or re-encoding them; a single FLAC stays native.
  const extension = first.codec_name === "flac" && sources.length > 1 ? ".mka" :
    Object.hasOwn(COPY_FORMATS, first.codec_name) ? COPY_FORMATS[first.codec_name] : null;
  if (!extension || !positive(first.sample_rate) || !positive(first.channels)) {
    return { canCopy: false, reason: "An audio-only stream-copy container is not supported for " + first.codec_name + "." };
  }
  const mismatch = sources.findIndex(source => source.stream !== first && !compatible(first, source.stream));
  if (mismatch >= 0) {
    return { canCopy: false, reason: "Clip " + (mismatch + 1) + " has different audio codec, rate, channels or decoder settings. Choose a common output format to convert." };
  }
  return { canCopy: true, extension, codec: first.codec_name, sampleRate: Number(first.sample_rate), channels: Number(first.channels) };
}
// Preflight is metadata-only. Reuse probes across rapid format/bitrate
// changes and duplicates, but always freshly probe on actual export.
const inspectionCache = new Map();
async function inspectSource(file) {
  const stat = await fsp.stat(file, { bigint: true });
  const key = JSON.stringify([file, String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)]);
  if (inspectionCache.has(key)) {
    const value = inspectionCache.get(key);
    inspectionCache.delete(key); inspectionCache.set(key, value);
    return value;
  }
  const value = probe(file).catch(error => { inspectionCache.delete(key); throw error; });
  inspectionCache.set(key,value);
  while (inspectionCache.size > 32) inspectionCache.delete(inspectionCache.keys().next().value);
  return value;
}
async function readSources(clips, job, cached = false) {
  validateClips(clips);
  const cache = new Map(), sources = [];
  for (const clip of clips) {
    if (!cache.has(clip.path)) cache.set(clip.path, await (cached ? inspectSource(clip.path) : probe(clip.path, job)));
    const data = cache.get(clip.path);
    const hasVideo = (data.streams || []).some(stream => stream.codec_type === "video" && !stream.disposition?.attached_pic);
    const hasAudio = audioStreams(data).length > 0;
    if ((!hasVideo && !hasAudio) || !positive(data.format?.duration)) {
      throw new Error(path.basename(clip.path) + ": no usable audio or video stream or duration.");
    }
    const tracks = audioStreams(data);
    // The absence of audio is valid only for track zero. A stale selection
    // must never silently fall back to another language or commentary track.
    if (tracks.length ? clip.track >= tracks.length : clip.track !== 0) {
      throw new Error(path.basename(clip.path) + ": selected audio track is unavailable.");
    }
    const stream = tracks[clip.track] || null;
    const timing = stream ? trackDuration(stream, data) : { duration: Number(data.format.duration), estimatedDuration: false };
    sources.push({ file: clip.path, track: clip.track, stream, tracks: tracks.map((value, index) => metadataTrack(value, data, index)),
      ...timing, estimatedBytes: stream ? estimatedTrackBytes(stream, timing.duration) : 0 });
  }
  return sources;
}
function describePlan(sources, settings, encoders) {
  const copy = copyPlan(sources);
  const availableFormats = FORMATS.map(format => ({
    id: format.id, label: format.label, rates: format.rates, bitrates: format.bitrates, depths: format.depths,
    available: encoders.has("pcm_s32le") && (format.encoder ? encoders.has(format.encoder) : format.encoders.every(encoder => encoders.has(encoder)))
  }));
  const missing = sources.filter(source => !source.stream).length;
  const hasAudio = sources.length - missing;
  const duration = sum(sources.map(source => source.stream || settings.silence ? source.duration : 0));
  const conversion = settings.format !== "original";
  const target = formatFor(settings.format);
  let error = null, extension = copy.extension, codec = copy.codec, rate = copy.sampleRate, channels = copy.channels;
  let estimatedBytes = null, estimateNote = "";
  if (!conversion) {
    if (!copy.canCopy) error = copy.reason;
    else if (sources.every(source => source.estimatedBytes !== null)) {
      estimatedBytes = sum(sources.map(source => source.estimatedBytes));
      estimateNote = "Audio payload estimate; container overhead may vary.";
    } else estimateNote = "The source does not report an audio bitrate or size.";
  } else {
    extension = target.extension; codec = target.id === "wav" ? "pcm_s" + settings.bitDepth + "le" : target.codec;
    rate = settings.sampleRate; channels = settings.channels;
    if (!availableFormats.find(format => format.id === target.id).available) error = "The selected audio encoder is not available in this FFmpeg build.";
    else if (!hasAudio) error = "None of the selected videos contains audio.";
    else if (missing && !settings.silence) error = "A video has no audio. Remove it or explicitly include silence.";
    if (target.bitrates) {
      estimatedBytes = Math.ceil(duration * settings.bitrate * 1000 / 8);
      estimateNote = "Based on the selected bitrate; encoder and container overhead may vary.";
    } else {
      estimatedBytes = Math.ceil(duration * rate * channels * settings.bitDepth / 8);
      estimateNote = target.id === "flac" ? "Uncompressed size reference; actual FLAC size depends on content." : "Based on PCM sample rate, channels and bit depth.";
    }
  }
  if (!positive(duration)) error ||= "No audio duration could be established.";
  return {
    ...copy, error, ready: !error, conversion, extension, codec, sampleRate: rate, channels,
    duration, estimatedDuration: sources.some(source => source.estimatedDuration), estimatedBytes, estimateNote,
    missing, hasAudio, availableFormats,
    sources: sources.map(source => ({ tracks: source.tracks, track: source.track, duration: source.duration, estimatedDuration: source.estimatedDuration }))
  };
}
async function inspectAudio(clips, settings) {
  settings = parseSettings(settings);
  return describePlan(await readSources(clips, null, true), settings, await getEncoders());
}
function reportProgress(onProgress, start, end, duration) {
  return line => {
    if (!line.startsWith("out_time_us=")) return;
    const time = Number(line.slice(12)) / 1e6;
    if (Number.isFinite(time) && positive(duration)) onProgress(start + (end - start) * Math.max(0, Math.min(1, time / duration)));
  };
}
const baseArgs = ["-hide_banner", "-nostdin", "-loglevel", "error", "-xerror", "-progress", "pipe:2", "-nostats"];
const strip = ["-vn", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1"];
function muxOptions(extension) {
  return extension === ".m4a" ? ["-movflags", "+faststart"] : extension === ".wav" ? ["-rf64", "auto"] : [];
}
function audioOutputArgs(settings) {
  const target = formatFor(settings.format);
  const encoder = target.id === "wav" ? "pcm_s" + settings.bitDepth + "le" : target.encoder;
  const args = ["-c:a", encoder, "-ar", String(settings.sampleRate), "-ac", String(settings.channels)];
  if (target.bitrates) args.push("-b:a", settings.bitrate + "k");
  if (target.id === "aac") args.push("-profile:a", "aac_low");
  if (target.id === "opus") args.push("-vbr", "off");
  if (target.id === "flac") args.push("-sample_fmt", settings.bitDepth === 16 ? "s16" : "s32", "-bits_per_raw_sample", String(settings.bitDepth));
  return args;
}
async function inspectOutput(file, job, codec, rate, channels) {
  const data = await probe(file, job);
  const tracks = audioStreams(data);
  if (data.streams.length !== 1 || tracks.length !== 1 || tracks[0].codec_name !== codec ||
      Number(tracks[0].sample_rate) !== rate || Number(tracks[0].channels) !== channels) {
    throw new Error("Output verification failed: audio track parameters differ. No file was saved.");
  }
  const timing = trackDuration(tracks[0], data);
  if (!positive(timing.duration)) throw new Error("Output verification failed: no playable audio duration.");
  return { stream: tracks[0], duration: timing.duration };
}
async function packetDigest(file, streamIndex, job, aggregate) {
  let count = 0;
  await run("ffprobe", ["-v","error","-select_streams", String(streamIndex),"-show_packets","-show_data_hash","sha256",
    "-show_entries","packet=data_hash","-of","csv=p=0",file],job,{onLine:line=>{
      for (const match of line.matchAll(/SHA256:[0-9a-f]{64}/ig)) { aggregate.update(match[0].toLowerCase() + "\n"); count++; }
    }});
  if (!count) throw new Error("No audio packets were found during verification.");
  return count;
}
async function decodeSamples(file, streamIndex, job, rate, channels) {
  let samples = 0, changed = false;
  await run("ffmpeg", ["-hide_banner","-nostdin","-loglevel","info","-xerror","-i",file,"-map","0:"+streamIndex,
    "-af","ashowinfo","-f","null","-"],job,{stderrLines:true,onLine:line=>{
      const match = /\bchannels:(\d+) .*?\brate:(\d+) nb_samples:(\d+)\b/.exec(line);
      if (!match) return;
      if (Number(match[1]) !== channels || Number(match[2]) !== rate) changed = true;
      samples += Number(match[3]);
    }});
  if (!samples || changed) throw new Error("Audio verification failed: decoder parameters changed or no samples were decoded.");
  return samples;
}
async function packetTimelineDuration(file, streamIndex, job, timeBase) {
  const match = /^(\d+)\/(\d+)$/.exec(timeBase || "");
  if (!match || !Number(match[2])) throw new Error("Audio packet timeline has an invalid time base.");
  const data = JSON.parse(await run("ffprobe", ["-v","error","-select_streams",String(streamIndex),
    "-show_packets","-show_entries","packet=dts,duration","-of","json",file],job,{collect:true}));
  const packets = data.packets || [];
  if (!packets.length) throw new Error("No audio packets were found while measuring the segment timeline.");
  const first = Number(packets[0].dts);
  let end = -Infinity;
  for (const packet of packets) {
    const dts = Number(packet.dts), duration = Number(packet.duration);
    if (!Number.isFinite(dts) || !Number.isFinite(duration) || duration <= 0) {
      throw new Error("Audio packet timeline is incomplete; choose conversion.");
    }
    end = Math.max(end, dts + duration);
  }
  const seconds = (end - first) * Number(match[1]) / Number(match[2]);
  if (!positive(seconds)) throw new Error("Audio packet timeline duration is invalid.");
  return seconds;
}
async function copyAudio(sources, plan, directory, result, job, report) {
  const parts = [], unique = new Map(), extension = plan.extension;
  const work = sum(sources.map(source => source.duration));
  let elapsed = 0;
  for (const source of sources) {
    const key = JSON.stringify([source.file, source.track]);
    if (!unique.has(key)) {
      const name = "part-" + unique.size + extension;
      const file = path.join(directory, name);
      await run("ffmpeg", [...baseArgs,"-i",source.file,"-map","0:"+source.stream.index,...strip,"-c:a","copy",
        ...(sources.length > 1 ? ["-avoid_negative_ts","make_zero"] : []),...muxOptions(extension),"-n",file],job,{stderrLines:true,onLine:reportProgress(report, 5+45*elapsed/work, 5+45*(elapsed+source.duration)/work, source.duration)});
      const verified = await inspectOutput(file,job,plan.codec,plan.sampleRate,plan.channels);
      const originalSamples = await decodeSamples(source.file,source.stream.index,job,plan.sampleRate,plan.channels);
      const stagedSamples = await decodeSamples(file,verified.stream.index,job,plan.sampleRate,plan.channels);
      // Different muxers may express encoder priming/end padding differently;
      // never silently discard a significant section of the selected audio.
      const tolerance = plan.codec.startsWith("pcm_") || plan.codec === "flac" ? 0 : Math.max(2048, plan.sampleRate*.08);
      if (Math.abs(stagedSamples-originalSamples) > tolerance) throw new Error("Stream copy lost audio samples while extracting a clip. Choose conversion.");
      unique.set(key,{ name,file, ...verified,samples:stagedSamples });
    }
    parts.push(unique.get(key));
    elapsed += source.duration;
    report(5+45*elapsed/work);
  }
  if (parts.length === 1) await fsp.rename(parts[0].file,result);
  else {
    if (parts.some(part => !compatible(parts[0].stream,part.stream) || part.stream.time_base !== parts[0].stream.time_base)) {
      throw new Error("The extracted tracks do not share a verified decoder configuration and time base. Choose conversion.");
    }
    const list = path.join(directory,"audio.ffconcat");
    // Container/sample duration can differ from the final packet boundary for
    // compressed formats. The concat demuxer needs the packet timeline span so
    // the next file starts after the previous file's final DTS + packet duration.
    const durations = [];
    for (const part of parts) durations.push(await packetTimelineDuration(part.file,part.stream.index,job,part.stream.time_base));
    await fsp.writeFile(list,"ffconcat version 1.0\n"+parts.map((part,index)=>"file '"+part.name+"'\nduration "+durations[index].toFixed(9)).join("\n")+"\n");
    await run("ffmpeg",[...baseArgs,"-f","concat","-safe","1","-i",list,"-map","0:a:0",...strip,"-c:a","copy",
      ...muxOptions(extension),"-n",result],job,{stderrLines:true,onLine:reportProgress(report,50,75,sum(parts.map(part=>part.duration)))});
  }
  report(78);
  const verified = await inspectOutput(result,job,plan.codec,plan.sampleRate,plan.channels);
  if (!compatible(parts[0].stream,verified.stream)) throw new Error("Output decoder configuration differs from the extracted track.");
  const samples = await decodeSamples(result,verified.stream.index,job,plan.sampleRate,plan.channels);
  const tolerance = plan.codec.startsWith("pcm_") || plan.codec === "flac" ? 0 : parts.length*Math.max(2048,plan.sampleRate*.08);
  if (Math.abs(samples-sum(parts.map(part=>part.samples))) > tolerance) throw new Error("Output audio sample count differs from the timeline. No file was saved.");
  if (Math.abs(verified.duration-samples/plan.sampleRate)>Math.max(.12,parts.length*.08)) {
    throw new Error("The output audio duration is inconsistent with its decoded samples. Choose conversion.");
  }
  // For compressed tracks the final mux must preserve packet payloads in
  // timeline order. PCM can be repacketized by the muxer, so its sample
  // count/format are checked above instead.
  if (parts.length > 1 && !plan.codec.startsWith("pcm_")) {
    const expected = createHash("sha256"), actual = createHash("sha256");
    let count = 0;
    for (const part of parts) count += await packetDigest(part.file,part.stream.index,job,expected);
    const outputCount = await packetDigest(result,verified.stream.index,job,actual);
    if (count !== outputCount || expected.digest("hex") !== actual.digest("hex")) {
      throw new Error("The output did not preserve audio packets in timeline order. No file was saved; choose conversion.");
    }
  }
  return verified;
}
async function convertAudio(sources, settings, plan, directory, result, job, report) {
  // One PCM spool, one final lossy encoder invocation. Write decoded/
  // resampled PCM directly to a shared descriptor; this avoids re-encoding
  // every clip to MP3 and avoids Windows command-line limits.
  const raw = path.join(directory,"audio.pcm");
  const fd = await fsp.open(raw,"wx");
  let elapsed = 0, previousBytes = 0;
  try {
    for (const source of sources) {
      checkCanceled(job);
      const input = source.stream ? ["-i",source.file,"-map","0:"+source.stream.index] :
        ["-f","lavfi","-i","anullsrc=r="+settings.sampleRate+":cl="+(settings.channels===1?"mono":"stereo"),"-t",String(source.duration),"-map","0:a:0"];
      await run("ffmpeg",[...baseArgs,...input,...strip,"-ar",String(settings.sampleRate),"-ac",String(settings.channels),
        "-c:a","pcm_s32le","-f","s32le","pipe:1"],job,{outputFd:fd.fd,stderrLines:true,
          onLine:reportProgress(report,5+55*elapsed/plan.duration,5+55*(elapsed+source.duration)/plan.duration,source.duration)});
      const currentBytes = (await fd.stat()).size;
      if (currentBytes <= previousBytes || (currentBytes-previousBytes) % (settings.channels*4)) throw new Error("A selected clip produced no valid decoded audio.");
      previousBytes = currentBytes;
      elapsed += source.duration; report(5+55*elapsed/plan.duration);
    }
  } finally { await fd.close(); }
  const { size } = await fsp.stat(raw);
  const frameBytes = settings.channels * 4;
  if (size <= 0 || size % frameBytes) throw new Error("No valid decoded audio was produced.");
  const samples = size/frameBytes, duration = samples/settings.sampleRate;
  await run("ffmpeg",[...baseArgs,"-f","s32le","-ar",String(settings.sampleRate),"-ac",String(settings.channels),
    "-i",raw,"-map","0:a:0",...strip,...audioOutputArgs(settings),...muxOptions(plan.extension),"-n",result],job,
    {stderrLines:true,onLine:reportProgress(report,60,88,duration)});
  const verified = await inspectOutput(result,job,plan.codec,plan.sampleRate,plan.channels);
  if (settings.bitDepth && bitDepth(verified.stream) !== settings.bitDepth) throw new Error("Output bit depth did not match the selected setting.");
  const actual = await decodeSamples(result,verified.stream.index,job,plan.sampleRate,plan.channels);
  const tolerance = settings.bitDepth ? 0 : Math.max(2048,settings.sampleRate*.08);
  if (Math.abs(actual-samples) > tolerance) throw new Error("Converted audio sample count differs from the decoded timeline. No file was saved.");
  return verified;
}
async function extractAudio({ jobId, clips, settings, outputPath, onProgress = () => {} }) {
  if (typeof jobId !== "string" || !jobId || jobs.has(jobId)) throw new Error("Invalid or duplicate audio extraction job.");
  settings = parseSettings(settings);
  const job = { canceled:false, child:null };
  jobs.set(jobId,job);
  let directory, last = 0;
  const report = value => {
    const next = Math.min(99,Math.max(last,Math.round(value)));
    if (next !== last) { last=next; onProgress(next); }
  };
  try {
    onProgress(0);
    const sources = await readSources(clips,job);
    const plan = describePlan(sources,settings,await getEncoders());
    checkCanceled(job);
    if (!plan.ready) throw new Error(plan.error);
    if (typeof outputPath !== "string" || path.extname(outputPath).toLowerCase() !== plan.extension) throw new Error("Keep the selected audio file extension ("+plan.extension+").");
    if (sources.some(source=>path.resolve(source.file)===path.resolve(outputPath))) throw new Error("Choose a new output path; source files cannot be overwritten.");
    if (fs.existsSync(outputPath)) throw new Error("Choose a new output file. Existing files are never overwritten.");
    directory = await fsp.mkdtemp(path.join(path.dirname(outputPath),".soleus-audio-"));
    const result = path.join(directory,"output"+plan.extension);
    report(5);
    const verified = plan.conversion ? await convertAudio(sources,settings,plan,directory,result,job,report) :
      await copyAudio(sources,plan,directory,result,job,report);
    report(98); checkCanceled(job);
    const {size} = await fsp.stat(result);
    if (!size) throw new Error("The output audio file is empty.");
    checkCanceled(job);
    // Link is atomic and exclusive on the same filesystem; fallback remains
    // exclusive on filesystems which cannot create hardlinks.
    try { await fsp.link(result, outputPath); }
    catch (error) {
      if (!["EPERM","ENOTSUP","EOPNOTSUPP","EXDEV","ENOSYS"].includes(error.code)) throw error;
      await fsp.copyFile(result,outputPath,fs.constants.COPYFILE_EXCL);
    }
    onProgress(100);
    return { outputPath, size, duration:verified.duration, codec:plan.codec, sampleRate:plan.sampleRate,
      channels:plan.channels, reencoded:plan.conversion };
  } finally {
    jobs.delete(jobId);
    if (directory) await fsp.rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});
  }
}
function cancelAudio(jobId) {
  const job=jobs.get(jobId);
  if (!job) return false;
  job.canceled=true; job.child?.kill(); return true;
}
module.exports = { inspectAudio, extractAudio, cancelAudio, MAX_AUDIO_CLIPS, parseSettings, compatible, FORMATS };
