"use strict";
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {execFileSync}=require("node:child_process");
const assert=require("node:assert/strict");
const {unpackModels,locations,WORKER_VERSION}=require("../src/main/media/stt-models");
async function main(){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"soleus-worker-smoke-"));
  try{
    const worker=locations().worker;assert.equal(execFileSync(worker,["--version"],{encoding:"utf8"}).trim(),WORKER_VERSION);
    const unpacked=await unpackModels(dir);
    const pcm=path.join(dir,"silence.pcm"),hot=path.join(dir,"hotwords.txt");await fs.writeFile(pcm,Buffer.alloc(16000*2*2));await fs.writeFile(hot,"");
    const execute=(file,language)=>execFileSync(worker,[unpacked.model,unpacked.vad,file,language,"4","2",hot],{encoding:"utf8",timeout:180000}).trim().split(/\r?\n/).map(JSON.parse);
    for(const language of ["fa","en"]){const lines=execute(pcm,language);assert.equal(lines.at(-1).type,"done");assert.equal(lines.filter(x=>x.type==="word").length,0);}
    // A generated speech fixture can be supplied by CI to check actual decoding.
    if(process.argv[2]){
      const lines=execute(path.resolve(process.argv[2]),"en"),words=lines.filter(x=>x.type==="word");
      assert.equal(lines.at(-1).type,"done");assert.ok(words.length>0,"Speech fixture produced no words");
      assert.ok(words.every(w=>w.start>=0&&w.end>=w.start&&typeof w.text==="string"));
      console.log("Recognized:",words.map(w=>w.text).join(" "));
    }
    console.log("TinyASR worker/model protocol smoke passed.");
  }finally{await fs.rm(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
