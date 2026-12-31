"use strict";
const fs=require("node:fs");
const fsp=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {createHash}=require("node:crypto");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const exec=promisify(execFile);
const {Readable,Transform}=require("node:stream");
const {pipeline}=require("node:stream/promises");
const {createGunzip}=require("node:zlib");

const REV="444b8ff30da9237f4b0e9532bf483d158dde40cb";
const WORKER_VERSION="soleus-stt-worker/1 tinyasr/388ffb2eb7d3ba39d9c6b39272f2d6a47b1dc454";
const MODEL_FILES=Object.freeze([
  {name:"en-fa.tzf.gz",output:"en-fa.tzf",hash:"026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411",max:50*1024*1024,expanded:64*1024*1024},
  {name:"silero_vad.onnx.gz",output:"silero_vad.onnx",hash:"4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",max:5*1024*1024,expanded:8*1024*1024}
]);
function locations(){
  const root=path.resolve(process.env.SOLEUS_STT_DIR||(process.platform==="win32"?"D:\\Soleus\\Shared\\tinyasr":path.join(os.homedir(),".local","share","soleus","tinyasr")));
  return {root,models:path.join(root,"models"),worker:path.join(root,"soleus-stt-worker"+(process.platform==="win32"?".exe":""))};
}
async function regular(file){try{const info=await fsp.stat(file);return info.isFile()&&info.size>0;}catch{return false;}}
async function digest(file){const h=createHash("sha256");for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest("hex");}
async function verified(file,spec){try{const info=await fsp.stat(file);return info.isFile()&&info.size>0&&info.size<=spec.max&&await digest(file)===spec.hash;}catch{return false;}}
async function status(){
  const loc=locations(),workerPresent=await regular(loc.worker);
  let worker=false;
  if(workerPresent){try{const result=await exec(loc.worker,["--version"],{encoding:"utf8",windowsHide:true,timeout:5000,maxBuffer:8192});worker=result.stdout.trim()===WORKER_VERSION;}catch{}}
  const files=await Promise.all(MODEL_FILES.map(async spec=>({name:spec.name,ready:await verified(path.join(loc.models,spec.name),spec)})));
  return {directory:loc.root,worker,workerPresent,models:files.every(f=>f.ready),files,ready:worker&&files.every(f=>f.ready)};
}
function limiter(max,onBytes=()=>{}){
  let count=0;return new Transform({transform(chunk,encoding,callback){count+=chunk.length;if(count>max)return callback(Error("Model exceeds the allowed size."));onBytes(count);callback(null,chunk);}});
}
let installing=false;
async function installModels({signal,onProgress=()=>{}}={}){
  if(installing)throw Error("Model installation is already running.");
  installing=true;let temp;
  try{
    const loc=locations();await fsp.mkdir(loc.models,{recursive:true});temp=await fsp.mkdtemp(path.join(loc.models,".install-"));
    for(let i=0;i<MODEL_FILES.length;i++){
      if(signal?.aborted)throw Error("Model download canceled.");
      const spec=MODEL_FILES[i],target=path.join(loc.models,spec.name),download=path.join(temp,spec.name);
      if(await verified(target,spec)){onProgress(Math.round(100*(i+1)/MODEL_FILES.length),spec.name);continue;}
      const response=await fetch("https://huggingface.co/TelegramMessenger/TinyASR/resolve/"+REV+"/models/"+spec.name,{signal,redirect:"follow"});
      if(!response.ok||!response.body)throw Error("Could not download "+spec.name+" (HTTP "+response.status+").");
      const size=Number(response.headers.get("content-length"));
      await pipeline(Readable.fromWeb(response.body),limiter(spec.max,n=>onProgress(Math.min(99,Math.round(100*(i+(size>0?Math.min(.99,n/size):0))/MODEL_FILES.length)),spec.name)),fs.createWriteStream(download,{flags:"wx"}),{signal});
      if(!(await verified(download,spec)))throw Error("SHA-256 verification failed for "+spec.name+".");
      if(signal?.aborted)throw Error("Model download canceled.");
      await fsp.rename(download,target);onProgress(Math.round(100*(i+1)/MODEL_FILES.length),spec.name);
    }
    return status();
  }finally{installing=false;if(temp)await fsp.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
}
async function unpackModels(directory,signal){
  const loc=locations();
  for(const spec of MODEL_FILES){
    const compressed=path.join(loc.models,spec.name);
    if(!(await verified(compressed,spec)))throw Error("Missing or damaged "+spec.name+". Install verified models first.");
    await pipeline(fs.createReadStream(compressed),createGunzip(),limiter(spec.expanded),fs.createWriteStream(path.join(directory,spec.output),{flags:"wx"}),{signal});
  }
  return {model:path.join(directory,MODEL_FILES[0].output),vad:path.join(directory,MODEL_FILES[1].output),worker:loc.worker};
}
module.exports={MODEL_FILES,WORKER_VERSION,locations,status,installModels,unpackModels,verified};
