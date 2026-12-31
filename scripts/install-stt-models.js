"use strict";
const {installModels}=require("../src/main/media/stt-models");
const controller=new AbortController();
process.once("SIGINT",()=>controller.abort());
installModels({signal:controller.signal,onProgress:(percent,file)=>console.log(percent+"% "+file)})
  .then(result=>console.log("Verified models installed at "+result.directory))
  .catch(error=>{console.error(error.message);process.exitCode=1;});
