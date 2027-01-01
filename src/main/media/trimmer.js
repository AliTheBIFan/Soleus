const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { getMediaBinary } = require("./binaries");
const { cropVideo, cancelCrop } = require("./cropper");
const { probeVideo } = require("./probe");
const { captureOutputSnapshot, publishOutput } = require("./output-file");
const ffmpegPath = getMediaBinary("ffmpeg");
const activeJobs = new Map();

function parseClock(value) {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value || "");
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function runFfmpeg(args, jobId, onProgress, progressStart, progressWeight, totalDuration) {
  return new Promise((resolve, reject) => {
    const job = activeJobs.get(jobId);
    if (job?.cancelRequested) return reject(new Error("Trim or Split canceled."));
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    if (job) job.child = child;
    let stdoutBuffer = "";
    let stderr = "";
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => {
      stdoutBuffer += chunk;
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const separator = line.indexOf("=");
        if (separator < 0 || line.slice(0, separator) !== "out_time") continue;
        const elapsed = parseClock(line.slice(separator + 1));
        if (elapsed !== null && totalDuration > 0) {
          const percent = ((progressStart + Math.min(progressWeight, elapsed)) / totalDuration) * 100;
          onProgress(Math.min(99, Math.max(0, Math.round(percent))));
        }
      }
    });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.on("error", error => {
      if (job?.child === child) job.child = null;
      finish(new Error("Could not start FFmpeg: " + error.message));
    });
    child.on("close", code => {
      if (job?.child === child) job.child = null;
      if (job?.cancelRequested) finish(new Error("Trim or Split canceled."));
      else if (code === 0) finish();
      else finish(new Error(stderr.trim() || "FFmpeg failed with exit code " + code + "."));
    });
  });
}

function normalizeQuality(value){
 if(value==null||value==="stream-copy")return "stream-copy";
 if(value==="exact")return "exact";
 throw new Error("Unknown trim quality mode.");
}
function reencodeCodecArgs(inputPath,metadata){
 const ext=path.extname(inputPath).toLowerCase();
 let video={codec:"libx264",options:[["-preset","veryfast"],["-crf","18"],["-pix_fmt","yuv420p"]]};
 if(ext===".webm")video={codec:"libvpx-vp9",options:[["-crf","30"],["-b:v","0"]]};
 else if(ext===".avi")video={codec:"mpeg4",options:[["-q:v","3"]]};
 let audio={codec:"aac",options:[["-b:a","192k"]]};
 if(ext===".wav")audio={codec:"pcm_s24le",options:[]};
 else if(ext===".aiff"||ext===".aif")audio={codec:"pcm_s24be",options:[]};
 else if(ext===".flac")audio={codec:"flac",options:[]};
 else if(ext===".mp3"||ext===".avi")audio={codec:"libmp3lame",options:[["-q:a","2"]]};
 else if(ext===".ogg")audio={codec:"libvorbis",options:[["-q:a","5"]]};
 else if(ext===".opus"||ext===".webm")audio={codec:"libopus",options:[["-b:a","160k"]]};
 else if(ext===".wma")audio={codec:"wmav2",options:[["-b:a","192k"]]};
 const args=["-c","copy"];let vi=0,ai=0;
 const scoped=(option,type,index)=>option.includes(":")?option+":"+index:option+":"+type+":"+index;
 for(const stream of metadata.streams||[]){
  if(stream.codec_type==="video"){
   const i=vi++;
   if(stream.disposition?.attached_pic===1)args.push("-c:v:"+i,"copy");
   else{args.push("-c:v:"+i,video.codec);for(const [o,v] of video.options)args.push(scoped(o,"v",i),v);}
  }else if(stream.codec_type==="audio"){
   const i=ai++;args.push("-c:a:"+i,audio.codec);
   for(const [o,v] of audio.options)args.push(scoped(o,"a",i),v);
  }
 }
 return args;
}
function exactSegmentArgs(input,start,duration,output,codecs){
 return ["-hide_banner","-loglevel","error","-i",input,...(start>0?["-ss",String(start)]:[]),
  "-t",String(duration),"-map","0","-map_metadata","0","-map_chapters","0",...codecs,
  "-avoid_negative_ts","make_zero","-progress","pipe:1","-nostats","-n",output];
}
function trimVideo({
  jobId, inputPath, outputPath, start, end, duration,
  mode = "keep", quality = "stream-copy", crop = null,
  overwrite = false, expectedOutput = null, onProgress = () => {}
}) {
  return new Promise(async (resolve, reject) => {
    let tempDirectory = null;
    const cleanup = () => {
      if (tempDirectory) {
        try { fs.rmSync(tempDirectory, { recursive: true, force: true }); } catch {}
        tempDirectory = null;
      }
    };
    const fail = error => {
      activeJobs.delete(jobId);
      // Only temporary files are owned by this job. Never remove the old
      // destination when validation, FFmpeg, cancellation or publication fails.
      cleanup();
      reject(error);
    };

    try {
      if (!ffmpegPath) throw new Error("FFmpeg binary is unavailable for this platform.");
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error("The selected range is invalid.");
      if (!Number.isFinite(duration) || duration <= 0 || end > duration + 0.05) throw new Error("The video duration or selected range is invalid.");
      if (!["keep", "remove"].includes(mode)) throw new Error("Unknown edit mode.");
      const qualityMode = normalizeQuality(quality);
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) throw new Error("The source video could not be found.");

      const existingOutput = captureOutputSnapshot(outputPath);
      if (existingOutput && !overwrite) {
        throw new Error("The output file already exists. Confirm replacement in the Save dialog to overwrite it.");
      }

      const job = { child: null, outputPath, cancelRequested: false };
      activeJobs.set(jobId, job);
      const checkCanceled = () => { if (job.cancelRequested) throw new Error("Trim canceled."); };

      // Keep scratch data on the destination volume. The final rename can then
      // replace an accepted existing file without exposing a partial output.
      tempDirectory = fs.mkdtempSync(path.join(path.dirname(outputPath), ".soleus-trim-"));
      const workDirectory = path.join(tempDirectory, "work");
      fs.mkdirSync(workDirectory);
      const temporaryOutput = path.join(tempDirectory, "output" + path.extname(outputPath));

      let workingInputPath = inputPath;
      if (crop) {
        workingInputPath = path.join(workDirectory, "cropped" + path.extname(inputPath));
        await cropVideo({
          jobId: jobId + "-crop",
          inputPath,
          outputPath: workingInputPath,
          rect: crop,
          onProgress: percent => onProgress(Math.min(30, Math.round(percent * 0.3)))
        });
        checkCanceled();
      }

      const metadata = qualityMode === "exact" ? await probeVideo(workingInputPath, job) : null;
      checkCanceled();
      const codecs = metadata ? reencodeCodecArgs(workingInputPath, metadata) : null;
      if (mode === "keep") {
        const segmentDuration = end - start;
        const args = qualityMode === "exact"
          ? exactSegmentArgs(workingInputPath, start, segmentDuration, temporaryOutput, codecs)
          : ["-hide_banner", "-loglevel", "error", "-ss", String(start), "-i", workingInputPath,
            "-t", String(segmentDuration), "-map", "0", "-c", "copy", "-avoid_negative_ts", "make_zero",
            "-progress", "pipe:1", "-nostats", "-n", temporaryOutput];
        await runFfmpeg(args, jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p),
          0, segmentDuration, segmentDuration);
      } else {
        const firstDuration = start;
        const secondDuration = duration - end;
        const remainingDuration = firstDuration + secondDuration;
        if (remainingDuration <= 0.02) throw new Error("Removing this selection would leave no video to export.");

        const partsDirectory = path.join(workDirectory, "parts");
        fs.mkdirSync(partsDirectory);
        const parts = [];

        if (firstDuration > 0.02) {
          const first = path.join(partsDirectory, "part-1" + path.extname(outputPath));
          const args = qualityMode === "exact"
            ? exactSegmentArgs(workingInputPath, 0, firstDuration, first, codecs)
            : ["-hide_banner", "-loglevel", "error", "-i", workingInputPath, "-t", String(firstDuration),
              "-map", "0", "-c", "copy", "-avoid_negative_ts", "make_zero",
              "-progress", "pipe:1", "-nostats", "-n", first];
          await runFfmpeg(args, jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p),
            0, firstDuration, remainingDuration);
          parts.push(first);
        }

        if (secondDuration > 0.02) {
          const second = path.join(partsDirectory, "part-2" + path.extname(outputPath));
          const args = qualityMode === "exact"
            ? exactSegmentArgs(workingInputPath, end, secondDuration, second, codecs)
            : ["-hide_banner", "-loglevel", "error", "-ss", String(end), "-i", workingInputPath,
              "-map", "0", "-c", "copy", "-avoid_negative_ts", "make_zero",
              "-progress", "pipe:1", "-nostats", "-n", second];
          await runFfmpeg(args, jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p),
            firstDuration, secondDuration, remainingDuration);
          parts.push(second);
        }

        const concatList = path.join(partsDirectory, "concat.txt");
        const quote = value => value.replace(/\\/g, "/").replace(/'/g, "'\\''");
        fs.writeFileSync(concatList, parts.map(file => "file '" + quote(file) + "'").join("\n"), "utf8");

        await runFfmpeg(
          ["-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concatList,
            "-map", "0", "-c", "copy", "-progress", "pipe:1", "-nostats", "-n", temporaryOutput],
          jobId, p => onProgress(crop ? 30 + Math.round(p * 0.7) : p),
          0, remainingDuration, remainingDuration
        );
      }

      if (!fs.existsSync(temporaryOutput) || fs.statSync(temporaryOutput).size <= 0) {
        throw new Error("FFmpeg did not create a valid output file.");
      }
      const stats = fs.statSync(temporaryOutput);
      publishOutput(temporaryOutput, outputPath, { overwrite, expectedOutput });
      activeJobs.delete(jobId);
      cleanup();
      onProgress(100);
      resolve({ outputPath, size: stats.size });
    } catch (error) {
      fail(error);
    }
  });
}


function splitVideo({jobId,inputPath,outputDirectory,segmentSeconds,duration,quality="stream-copy",onProgress}) {
  return new Promise(async (resolve, reject) => {
    let outputFiles = [];
    let outputDirectoryOwned = false;
    const cleanup = () => {
      for (const file of outputFiles) { try { fs.unlinkSync(file); } catch {} }
      if (outputDirectoryOwned) {
        try { if (outputDirectory && fs.existsSync(outputDirectory)) fs.rmSync(outputDirectory, { recursive: true, force: true }); } catch {}
      }
    };
    try {
      if (!Number.isFinite(segmentSeconds) || segmentSeconds <= 0) throw new Error("Segment duration must be greater than zero.");
      const qualityMode=normalizeQuality(quality);
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("The source video duration is invalid.");
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile()) throw new Error("The source video could not be found.");
      if (!outputDirectory || fs.existsSync(outputDirectory)) throw new Error("The output folder already exists or is invalid.");
      const job = { child: null, outputPath: outputDirectory, cancelRequested: false };
      activeJobs.set(jobId, job);
      fs.mkdirSync(outputDirectory, { recursive: false });
      outputDirectoryOwned = true;
      const extension = path.extname(inputPath);
      const pattern = path.join(outputDirectory, "segment-%03d" + extension);
      const args=["-hide_banner","-loglevel","error","-i",inputPath,"-map","0"];
      if(qualityMode==="exact"){
       const metadata=await probeVideo(inputPath, job);
       if (job.cancelRequested) throw new Error("Split canceled.");
       if(!(metadata.streams||[]).some(s=>s.codec_type==="video"&&s.disposition?.attached_pic!==1))throw new Error("Equal Split is available for video files only.");
       args.push(...reencodeCodecArgs(inputPath,metadata),"-force_key_frames","expr:gte(t,n_forced*"+segmentSeconds+")");
      }else args.push("-c","copy");
      args.push("-f","segment","-segment_time",String(segmentSeconds),"-reset_timestamps","1","-segment_start_number","1","-progress","pipe:1","-nostats","-n",pattern);
      await runFfmpeg(args,jobId,onProgress,0,duration,duration);
      if (job.cancelRequested) throw new Error("Split canceled.");
      outputFiles = fs.readdirSync(outputDirectory).filter(name => name.startsWith("segment-") && name.endsWith(extension)).sort().map(name => path.join(outputDirectory, name));
      if (!outputFiles.length || outputFiles.some(file => !fs.statSync(file).size)) throw new Error("FFmpeg did not create valid segment files.");
      const files = outputFiles.map(file => ({ path: file, name: path.basename(file), size: fs.statSync(file).size }));
      activeJobs.delete(jobId);
      onProgress(100);
      resolve({ outputDirectory, files });
    } catch (error) {
      activeJobs.delete(jobId);
      cleanup();
      reject(error);
    }
  });
}

function cancelTrim(jobId) {
  const job = activeJobs.get(jobId);
  const nestedCropCanceled = cancelCrop(jobId + "-crop");
  if (!job) return nestedCropCanceled;
  job.cancelRequested = true;
  if (job.child) job.child.kill();
  return true;
}

module.exports = { trimVideo, splitVideo, cancelTrim };
