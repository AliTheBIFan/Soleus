const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const { getMediaBinary } = require("./binaries");
const { describe, timeBase } = require("./merge-compatibility");
const { describeMerge, parseRepair, encoderArgs, layoutFor } = require("./merge-audio");
const { createHash } = require("node:crypto");

const jobs = new Map();
const MAX_CLIPS = 200;
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const videoStream = source => source.streams.find(s => s.codec_type === "video" && !s.disposition?.attached_pic);
const audioStream = source => source.streams.find(s => s.codec_type === "audio");
const sum = values => values.reduce((a, b) => a + b, 0);

function run(binary, args, job, onLine = () => {}, collect = false, onStderrLine = null) {
  return new Promise((resolve, reject) => {
    if (job?.canceled) return reject(new Error("Merge canceled."));
    const child = spawn(getMediaBinary(binary), args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    if (job) job.child = child;
    let buffer = "", stderrBuffer = "", stdout = "", stderr = "", settled = false;
    const timer = binary === "ffprobe" ? setTimeout(() => { child.kill(); finish(new Error("FFprobe timed out.")); }, 30000) : null;
    function finish(error) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (job?.child === child) job.child = null;
      error ? reject(error) : resolve(stdout);
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      if (collect) stdout += chunk;
      else {
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop();
        lines.forEach(onLine);
      }
    });
    child.stderr.on("data", chunk => {
      stderr = (stderr + chunk).slice(-14000);
      if (onStderrLine) {
        stderrBuffer += chunk;
        const lines = stderrBuffer.split(/\r?\n/);
        stderrBuffer = lines.pop();
        for (const line of lines) onStderrLine(line);
      }
    });
    child.on("error", error => finish(new Error("Could not start " + binary + ": " + error.message)));
    child.on("close", code => {
      if (settled) return;
      if (buffer && !collect) onLine(buffer);
      if (stderrBuffer && onStderrLine) onStderrLine(stderrBuffer);
      finish(job?.canceled ? new Error("Merge canceled.") : code === 0 ? null :
        new Error(stderr.trim() || binary + " exited with code " + code));
    });
  });
}

async function inspect(file, job) {
  const data = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-show_data_hash", "sha256", "-of", "json", file], job, undefined, true));
  const v = videoStream(data);
  if (!v || !positive(v.width) || !positive(v.height) || !positive(data.format?.duration)) {
    throw new Error(path.basename(file) + ": no usable video or duration.");
  }
  // Use the filesystem size if the demuxer did not supply it.
  if (!positive(data.format.size)) data.format.size = (await fs.stat(file)).size;
  return { ...data, file, duration: Number(data.format.duration) };
}

async function readSources(files, job, minimum = 2) {
  if (!Array.isArray(files) || files.length < minimum || files.length > MAX_CLIPS) throw new Error("Add between " + minimum + " and " + MAX_CLIPS + " clips.");
  const cache = new Map(), result = [];
  for (const file of files) {
    if (!cache.has(file)) cache.set(file, await inspect(file, job));
    result.push(cache.get(file));
  }
  return result;
}
let audioEncodersPromise;
async function getAudioEncoders() {
  if (!audioEncodersPromise) audioEncodersPromise = run("ffmpeg",["-hide_banner","-encoders"],null,undefined,true)
    .then(output => new Set([...output.matchAll(/^\s*A[.A-Z]{5}\s+(\S+)/gm)].map(m=>m[1])))
    .catch(()=>{ audioEncodersPromise=null; return new Set(); });
  return audioEncodersPromise;
}
async function inspectMerge(files,repair=null) {
  repair=parseRepair(repair);
  return describeMerge(await readSources(files,null,1),repair,await getAudioEncoders());
}

function concatLine(file) {
  if (/[\r\n\0]/.test(file)) throw new Error("A file path contains an unsupported line break.");
  const absolute = path.resolve(file);
  const local = process.platform === "win32" ? absolute.replace(/\\/g, "/") : absolute;
  return "file 'file:" + local.replace(/'/g, "'\\''") + "'";
}

function ffmpeg(args, job, duration, report, onStderrLine = null) {
  return run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", "-progress", "pipe:1", "-nostats", ...args], job, line => {
    if (line.startsWith("out_time_us=")) {
      const seconds = Number(line.slice(12)) / 1e6;
      if (Number.isFinite(seconds)) report(Math.max(0, Math.min(1, seconds / duration)));
    }
  }, false, onStderrLine);
}

function getTarget(first) {
  const video = videoStream(first);
  const rotation = Math.abs(Number(video.side_data_list?.find(s => s.rotation !== undefined)?.rotation || 0)) % 180;
  const sar = (video.sample_aspect_ratio || "1:1").split(":").map(Number);
  const displayWidth = video.width * (positive(sar[0]) && positive(sar[1]) ? sar[0] / sar[1] : 1);
  const even = n => Math.max(2, Math.round(n / 2) * 2);
  const [w, h] = rotation === 90 ? [video.height, displayWidth] : [displayWidth, video.height];
  const [n, d] = (video.avg_frame_rate || "30/1").split("/").map(Number);
  const fps = n / d;
  return { width: even(w), height: even(h), fps: fps >= 1 && fps <= 60 ? n + "/" + d : "30" };
}

async function normalize(source, target, output, job, report, useAudio, preserveAudio=false) {
  const v = videoStream(source), a = audioStream(source);
  const duration = source.duration;
  const { width, height, fps } = target;
  const args = ["-xerror", "-i", source.file];
  if (useAudio && !a && !preserveAudio) args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
  // First restore square pixels, then fit without stretching and letterbox.
  const vf = "scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=" + width + ":" + height +
    ":force_original_aspect_ratio=decrease:force_divisible_by=2,pad=" + width + ":" + height +
    ":(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=" + fps + ",format=yuv420p,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=" + duration;
  args.push("-map", "0:" + v.index, "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p");
  if (useAudio && preserveAudio) {
    if (!a) throw new Error("The repaired audio track is missing.");
    args.push("-map","0:"+a.index,"-c:a","copy");
  } else if (useAudio) args.push("-map", a ? "0:" + a.index : "1:a:0", "-af", "aresample=48000:async=1:first_pts=0,apad", "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k");
  else args.push("-an");
  args.push("-t", String(duration), "-map_metadata", "-1", "-map_chapters", "-1", "-n", output);
  await ffmpeg(args, job, duration, report);
}

const movExtensions = new Set([".mp4",".mov",".m4v",".3gp"]);
function inBandTag(codec) { return codec === "h264" ? "avc3" : codec === "hevc" ? "hev1" : null; }

function preparationExtension(sources,plan) {
  const canMov = sources.every(s=>["h264","hevc","mpeg4","av1","mjpeg"].includes(videoStream(s).codec_name));
  if (plan.audioRepair) {
    if (!movExtensions.has(plan.extension) || !canMov) return ".mkv";
    // MOV can carry floating-point PCM with exact audio timestamps. PCM is
    // encoded only once, in the final output, and never shipped to the user
    // as an intermediate file.
    return plan.audioRepair.kind==="convert" ? ".mov" : plan.extension===".mov"?".mov":".mp4";
  }
  return plan.extension === ".mov" ? ".mov" : movExtensions.has(plan.extension) ? ".mp4" : ".mkv";
}
async function prepareCopy(sources, plan, directory, job, report) {
  const unique = [...new Map(sources.map(s=>[s.file,s])).values()];
  const total = sum(unique.map(s=>s.duration));
  const prepared = new Map();
  const extension = preparationExtension(sources,plan);
  const isMov = movExtensions.has(extension), repair=plan.audioRepair;
  const referenceAudio=sources.map(audioStream).find(Boolean);
  let elapsed = 0;
  for (const source of unique) {
    const output = path.join(directory,"copy-" + prepared.size + extension);
    const v = videoStream(source), a = audioStream(source);
    const generate = repair && repair.kind!=="remove" && !a;
    const args = ["-xerror","-i",source.file];
    // AAC-LC is often stored with a two-byte AudioSpecificConfig instead
    // of the native encoder's five-byte config. ADTS carries the same LC
    // configuration and muxing it produces the two-byte form. No original
    // audio is transcoded. The actual resulting hash must still match.
    const adts=generate && repair.kind==="silence" && repair.codec==="aac" && Number(referenceAudio?.extradata_size)===2;
    if (adts) {
      const silent=path.join(directory,"silence-"+prepared.size+".aac");
      await ffmpeg(["-f","lavfi","-i","anullsrc=r="+repair.sampleRate+":cl="+layoutFor(repair.channels),
        "-t",String(source.duration),...encoderArgs(repair),"-f","adts","-n",silent],job,source.duration,()=>{});
      args.push("-i",silent);
    }
    // Limit the *input* silence, not the output. -shortest or output -t can
    // accidentally drop reordered video frames or cut a longer input track.
    if (generate && !adts) args.push("-f","lavfi","-t",String(source.duration),"-i",
      "anullsrc=r="+repair.sampleRate+":cl="+layoutFor(repair.channels));
    args.push("-map","0:" + v.index,"-c:v","copy","-map_chapters","-1");
    if (repair?.kind==="remove") args.push("-an");
    else if (repair?.kind==="convert") {
      args.push("-map",a?"0:"+a.index:"1:a:0","-c:a","pcm_f32le",
        "-af","aresample="+repair.sampleRate+":async=1:first_pts=0,apad,atrim=duration="+source.duration,
        "-ar",String(repair.sampleRate),"-ac",String(repair.channels));
    } else if (adts) args.push("-map","1:a:0","-c:a","copy","-bsf:a","aac_adtstoasc");
    else if (generate) args.push("-map","1:a:0",...encoderArgs(repair));
    else if (a) args.push("-map","0:"+a.index,"-c:a","copy");
    // Each clip must supply its own SPS/PPS(/VPS), not the first clip's
    // extradata. avc3/hev1 explicitly permit in-band parameter sets in MP4.
    if (plan.copy.headers && inBandTag(v.codec_name)) {
      args.push("-bsf:v",v.codec_name + "_mp4toannexb");
      if (isMov) args.push("-tag:v",inBandTag(v.codec_name));
    }
    if (isMov) args.push("-video_track_timescale","90000");
    args.push("-n",output);
    await ffmpeg(args,job,source.duration,p=>report((elapsed+p*source.duration)/total));
    const result=await inspect(output,job);
    if (repair) {
      const outputAudio=audioStream(result), expectedCodec=repair.kind==="convert"?"pcm_f32le":repair.codec;
      if (repair.kind==="remove" ? !!outputAudio : !outputAudio || outputAudio.codec_name!==expectedCodec ||
        Number(outputAudio.sample_rate)!==repair.sampleRate || Number(outputAudio.channels)!==repair.channels) {
        throw new Error("Audio repair did not produce the chosen track format. No output was saved.");
      }
    }
    prepared.set(source.file,result);
    elapsed += source.duration;
    report(elapsed/total);
  }
  return sources.map(source=>prepared.get(source.file));
}

function checkCopyInputs(sources) {
  const first = sources[0];
  for (const source of sources) {
    if (source.streams.length !== first.streams.length ||
        source.streams.some((stream,i)=>stream.codec_type !== first.streams[i].codec_type ||
          stream.codec_name !== first.streams[i].codec_name ||
          timeBase(stream) !== timeBase(first.streams[i]) || !timeBase(stream))) {
      throw new Error("Stream copy could not align track order, codecs or packet time bases. No output was saved.");
    }
  }
  // Audio codecs can have global decoder configuration (AAC ASC, Vorbis
  // codebooks, etc.). A different hash is not itself a preflight blocker.
  // After remuxing, however, we must not interpret packets using an unrelated
  // global audio header. If it is still different, fail safely, not silently.
  const audio = sources.map(audioStream).filter(Boolean);
  if (audio.length > 1 && new Set(audio.map(s=>s.extradata_hash ?? null)).size > 1) {
    throw new Error("Could not verify a common audio decoder configuration after stream-copy preparation. No output was saved. Choose Convert audio only in Edit tracks, or explicitly allow re-encode.");
  }
}

function digestFrame(line) {
  // showinfo runs on the decoder's original planes, before any filtergraph
  // color conversion. A rawvideo/framemd5 muxer can silently convert the
  // second clip's color matrix when parameters change, yielding false errors.
  const match = /\bs:(\d+x\d+)\b.*?\bchecksum:([0-9A-Fa-f]+)\s+plane_checksum:\[([^\]]*)\]/.exec(line);
  return match ? match[1] + ":" + match[2] + ":" + match[3] + "\n" : null;
}
async function decodeVideo(source,job,report,onFrame) {
  await ffmpeg(["-loglevel","info","-xerror","-noautorotate","-i",source.file,
    "-map","0:" + videoStream(source).index,"-vf","showinfo","-fps_mode","passthrough",
    "-enc_time_base:v","1/1000000","-f","null","-"],job,source.duration,report,line=>{
      const frame = digestFrame(line);
      if (frame) onFrame(frame);
    });
}
async function countAudio(source,job,report) {
  const a = audioStream(source);
  if (!a) return 0;
  let count = 0, changed = false;
  await ffmpeg(["-loglevel","info","-xerror","-i",source.file,"-map","0:" + a.index,
    "-af","ashowinfo","-f","null","-"],job,source.duration,report,line=>{
    const match = /\bchannels:(\d+) .*?\brate:(\d+) nb_samples:(\d+)\b/.exec(line);
    if (!match) return;
    if ((positive(a.channels) && Number(match[1]) !== Number(a.channels)) ||
        (positive(a.sample_rate) && Number(match[2]) !== Number(a.sample_rate))) changed = true;
    count += Number(match[3]);
  });
  if (!count || changed) throw new Error("Audio verification failed: decoded channel count or sample rate changed, or no samples were decoded. No output was saved.");
  return count;
}
async function verifyCopy(sources,output,job,report,audioSources=sources) {
  // Compare per-clip hashes of decoded video planes and frame counts. Cache
  // only one digest per unique source, not all frames in memory. Repeated
  // timeline clips still get checked at every occurrence.
  const unique = [...new Map(sources.map(s=>[s.file,s])).values()];
  const useAudio = audioSources.some(audioStream);
  const audioByFile = new Map(sources.map((s,i)=>[s.file,audioSources[i]]));
  const work = sum(unique.map(s=>s.duration)) + output.duration +
    (useAudio ? sum(unique.map(s=>audioByFile.get(s.file).duration))+output.duration : 0);
  let elapsed = 0;
  const progress = (duration,p)=>report((elapsed + duration*p)/work);
  const expected = new Map();
  for (const source of unique) {
    let frames = 0;
    const hash = createHash("sha256");
    await decodeVideo(source,job,p=>progress(source.duration,p),frame=>{hash.update(frame);frames++;});
    if (!frames) throw new Error("Could not verify decoded video frames in " + path.basename(source.file) + ".");
    elapsed += source.duration;
    const record = {frames,digest:hash.digest("hex"),samples:0};
    if (useAudio) {
      const audioSource=audioByFile.get(source.file);
      record.samples = await countAudio(audioSource,job,p=>progress(audioSource.duration,p));
      elapsed += audioSource.duration;
    }
    expected.set(source.file,record);
  }
  let index = 0, count = 0, hash = createHash("sha256"), mismatch = null;
  await decodeVideo(output,job,p=>progress(output.duration,p),frame=>{
    if (mismatch !== null) return;
    if (index >= sources.length) { mismatch = "extra decoded frames"; return; }
    const record = expected.get(sources[index].file);
    hash.update(frame);count++;
    if (count === record.frames) {
      if (hash.digest("hex") !== record.digest) { mismatch = "decoded image data differs in timeline clip #" + (index+1); return; }
      index++; count = 0; hash = createHash("sha256");
    }
  });
  if (mismatch !== null || index !== sources.length || count !== 0) {
    throw new Error("Stream copy verification failed: " + (mismatch || "decoded frames are missing") + ". No output was saved.");
  }
  elapsed += output.duration;
  if (useAudio) {
    const actual = await countAudio(output,job,p=>progress(output.duration,p));
    const samples = sum(sources.map(s=>expected.get(s.file).samples));
    // Audio priming/padding at independent clip boundaries may legitimately
    // differ by several packets. Do not confuse that with lost audio tracks.
    const tolerance = sources.length * Math.max(2048, Number(audioStream(output).sample_rate || 48000) * 0.08);
    if (Math.abs(actual-samples)>tolerance) throw new Error("Stream copy verification failed: decoded audio sample count differs from the timeline. No output was saved.");
  }
  report(1);
}
function verifyTrackStructure(sources,output,audioTarget=null) {
  const first = sources[0];
  const signature = (source,target)=>source.streams.map(s=>s.codec_type+":"+(target&&s.codec_type==="audio"?target.codec:s.codec_name)).sort();
  if (JSON.stringify(signature(output)) !== JSON.stringify(signature(first,audioTarget))) throw new Error("Output track structure does not match the inputs. No output was saved.");
  const v = videoStream(first), o = videoStream(output);
  if (v.width !== o.width || v.height !== o.height) throw new Error("Output resolution does not match the inputs. No output was saved.");
  const a = audioStream(first), b = audioStream(output);
  if (a && (!b || (positive(a.sample_rate) && Number(a.sample_rate) !== Number(b.sample_rate)) ||
      (positive(a.channels) && Number(a.channels) !== Number(b.channels)))) {
    throw new Error("Output audio parameters do not match the inputs. No output was saved.");
  }
}

async function mergeVideo({ jobId, files, outputPath, mode, audioRepair=null, onProgress = () => {} }) {
  if (jobs.has(jobId)) throw new Error("A merge is already running.");
  if (!["copy", "normalize"].includes(mode)) throw new Error("Choose a merge mode.");
  const job = { canceled: false, child: null };
  jobs.set(jobId, job);
  let directory;
  const report = p => onProgress(Math.max(0, Math.min(99, Math.round(p))));
  try {
    const sources = await readSources(files, job);
    const repair=parseRepair(audioRepair);
    const plan = describeMerge(sources,repair,repair?await getAudioEncoders():undefined);
    if (plan.repairError) throw new Error(plan.repairError);
    if (mode === "copy" && !plan.canCopy) throw new Error(plan.reason + " Choose Re-encode to merge these files.");
    const extension = mode === "copy" ? plan.extension : plan.normalizeExtension;
    if (path.extname(outputPath).toLowerCase() !== extension) throw new Error("Save the result with the " + extension + " extension.");
    // Do not overwrite even if the save dialog allowed an existing filename.
    try { await fs.lstat(outputPath); throw new Error("Output already exists. Choose a new filename."); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    directory = await fs.mkdtemp(path.join(path.dirname(path.resolve(outputPath)), ".soleus-merge-"));
    const resultPath = path.join(directory, "result" + extension);
    let inputs = files, copyInputs = sources, videoVerificationSources = sources;
    let copyStart = 0, copyEnd = 99;
    if ((mode === "copy" && plan.copy.prepare) || repair) {
      copyStart = 28;
      copyInputs = await prepareCopy(sources,plan,directory,job,p=>report(copyStart*p));
      inputs = copyInputs.map(source=>source.file);
    }
    if (mode === "copy") {
      const actual=describe(copyInputs);
      if (!actual.canCopy) throw new Error("Prepared tracks are not compatible: "+actual.reason+" No output was saved.");
      checkCopyInputs(copyInputs);
      if (plan.copy.verify) copyEnd = 55;
    }
    if (mode === "normalize") {
      const target = getTarget(sources[0]), useAudio = copyInputs.some(audioStream);
      const cache = new Map();
      const unique = [...new Map(copyInputs.map(s => [s.file, s])).values()];
      let elapsed = 0;
      const total = sum(unique.map(s => s.duration));
      // Matroska intermediates avoid MP4 edit lists hiding a terminal
      // frame during per-clip normalization and revealing it during concat.
      const tempExtension=repair?".mkv":".mp4";
      const normalizeEnd=repair?55:90;
      for (const source of unique) {
        const output = path.join(directory, "clip-" + cache.size + tempExtension);
        await normalize(source, target, output, job, p => report(copyStart+(normalizeEnd-copyStart)*(elapsed+p*source.duration)/total), useAudio,!!repair);
        cache.set(source.file, repair?await inspect(output,job):output);
        elapsed += source.duration;
      }
      if (repair) {
        copyInputs=copyInputs.map(s=>cache.get(s.file));
        checkCopyInputs(copyInputs);
        videoVerificationSources=copyInputs;
        inputs=copyInputs.map(s=>s.file);
        copyStart=normalizeEnd; copyEnd=75;
      } else inputs=files.map(file=>cache.get(file));
    }
    const list = path.join(directory, "concat.ffconcat");
    await fs.writeFile(list, "ffconcat version 1.0\n" + inputs.map(concatLine).join("\n") + "\n", "utf8");
    const args = ["-f", "concat", "-safe", "0", "-i", list, "-map", "0", "-c:v", "copy", "-c:a","copy", "-map_chapters", "-1"];
    if (repair?.kind==="convert") args.push(...encoderArgs(repair),"-af","aresample="+repair.sampleRate+":async=1:first_pts=0");
    if (movExtensions.has(extension)) {
      if (mode === "copy" && plan.copy.headers && inBandTag(videoStream(sources[0]).codec_name)) args.push("-tag:v",inBandTag(videoStream(sources[0]).codec_name));
      if (mode==="normalize" && repair) args.push("-tag:v","avc3");
      args.push("-movflags", "+faststart");
    }
    args.push("-n", resultPath);
    // FFmpeg may adjust small AAC priming DTS overlaps at clip boundaries.
    // Video is always stream copied here. Only an explicitly selected audio
    // conversion encodes the prepared PCM track. Verify before publishing.
    const expectedDuration=repair?sum(copyInputs.map(s=>s.duration)):plan.duration;
    await ffmpeg(args, job, expectedDuration, p => report(mode === "copy" || repair ? copyStart + p*(copyEnd-copyStart) : 90 + p*9));
    const verified = await inspect(resultPath, job);
    const stats = await fs.stat(resultPath);
    if (!stats.size || Math.abs(verified.duration - expectedDuration) > Math.max(1, sources.length * 0.25)) {
      throw new Error("Output duration did not match the timeline. No file was saved.");
    }
    if (mode === "copy" || repair) {
      verifyTrackStructure(copyInputs,verified,repair?.kind==="convert"?repair:null);
      if (plan.copy.verify || repair) await verifyCopy(videoVerificationSources,verified,job,p=>report(copyEnd + p*(99-copyEnd)),copyInputs);
    }
    if (job.canceled) throw new Error("Merge canceled.");
    // Exclusive publication protects sources and any concurrently created output.
    await fs.copyFile(resultPath, outputPath, require("node:fs").constants.COPYFILE_EXCL);
    onProgress(100);
    return { outputPath, size: stats.size, mode, audioRepair:repair?.kind||null, audioReencoded:repair?.kind==="convert" };
  } finally {
    jobs.delete(jobId);
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
function cancelMerge(jobId) {
  const job = jobs.get(jobId);
  if (!job) return false;
  job.canceled = true;
  job.child?.kill();
  return true;
}
module.exports = { inspectMerge, mergeVideo, cancelMerge, MAX_CLIPS };
