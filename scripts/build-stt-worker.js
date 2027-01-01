"use strict";
const {spawnSync}=require("node:child_process");
const fs=require("node:fs");
const path=require("node:path");
const {locations,WORKER_VERSION}=require("../src/main/media/stt-models");
const packageDir=path.resolve(__dirname,"../native/stt-worker");
const target=path.join(packageDir,"target");
const result=spawnSync("cargo",["build","--release","--locked","--manifest-path",path.join(packageDir,"Cargo.toml"),"--target-dir",target],{stdio:"inherit",windowsHide:true});
if(result.error||result.status!==0){console.error("Build failed. Install a recent stable Rust toolchain or use the Windows worker artifact from STT GitHub Actions.");process.exit(1);}
const name="soleus-stt-worker"+(process.platform==="win32"?".exe":"");
const source=path.join(target,"release",name),loc=locations();
const version=spawnSync(source,["--version"],{encoding:"utf8",windowsHide:true});
if(version.status!==0||version.stdout.trim()!==WORKER_VERSION)throw Error("Unexpected worker build.");
fs.mkdirSync(loc.root,{recursive:true});fs.copyFileSync(source,loc.worker);
for(const file of ["TINYASR-LICENSE","NOTICE.md"])fs.copyFileSync(path.join(packageDir,file),path.join(loc.root,file));
console.log("Installed matching worker: "+loc.worker);
