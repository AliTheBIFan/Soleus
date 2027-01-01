"use strict";
const path=require("node:path");
const fs=require("node:fs/promises");
const {TextDecoder}=require("node:util");
const {randomUUID}=require("node:crypto");
const speech=require("./stt");
const models=require("./stt-models");
const subs=require("../../shared/subtitles");

function registerSttHandlers({ipcMain,BrowserWindow,dialog,session,destination}){
  const active=new Map();
  function requestItems(event,request,kind){
    if(!request||typeof request.jobId!=="string"||!request.jobId||!Array.isArray(request.items)||!request.items.length||request.items.length>speech.MAX_FILES)throw Error("Select between 1 and "+speech.MAX_FILES+" media files.");
    return request.items.map(item=>{
      const file=session(event).get(item?.path);
      const id=typeof item.id==="string"&&item.id.length<=100?item.id:null;
      if(kind==="transcribe")return {id,file,settings:speech.transcriptionSettings(item.settings)};
      const settings=speech.exportSettings({...request.settings,language:item.language||"und"});
      const cues=subs.validate(item.cues,Math.round(file.duration*1000));
      if(!cues.length)throw Error(file.name+": add subtitle cues first.");
      if(settings.mode!=="sidecar"&&!file.streams.some(stream=>stream.type==="video"&&!stream.attachedPic))throw Error(file.name+": embedded subtitles and burn-in require a video source.");
      return {id,file,settings,cues};
    });
  }
  function send(event,jobId,payload){
    if(!event.sender.isDestroyed())event.sender.send("media:stt-progress",{jobId,...payload});
  }
  async function run(event,jobId,action){
    if(typeof jobId!=="string"||!jobId||jobId.length>150)throw Error("Invalid STT job.");
    const sender=event.sender,id=sender.id;
    if(active.has(id))throw Error("A speech/subtitle job is already running.");
    const state={jobId,canceled:false,current:null,controller:new AbortController()};
    const stop=()=>{state.canceled=true;state.controller.abort();if(state.current)speech.cancel(state.current);};
    state.stop=stop;active.set(id,state);sender.once("destroyed",stop);
    try{return await action(state);}finally{active.delete(id);if(!sender.isDestroyed())sender.removeListener("destroyed",stop);}
  }
  ipcMain.handle("media:stt-status",()=>models.status());
  ipcMain.handle("media:stt-install",async(event,jobId)=>run(event,jobId,async state=>{
    try{return {canceled:false,...await models.installModels({signal:state.controller.signal,onProgress:(percent,file)=>send(event,jobId,{percent,stage:"Downloading "+file})})};}
    catch(error){if(state.canceled)return {canceled:true};throw error;}
  }));
  ipcMain.on("media:stt-cancel",(event,jobId)=>{const state=active.get(event.sender.id);if(state?.jobId===jobId)state.stop();});
  ipcMain.handle("media:stt-transcribe",async(event,request)=>{
    const items=requestItems(event,request,"transcribe");
    return run(event,request.jobId,async state=>{
      const results=[],total=items.reduce((n,item)=>n+item.file.duration,0);let elapsed=0;
      for(const [index,item] of items.entries()){
        if(state.canceled||event.sender.isDestroyed())break;
        state.current=event.sender.id+":stt:"+randomUUID();
        try{
          session(event).get(item.file.path);
          const result=await speech.transcribe({jobId:state.current,inputPath:item.file.path,settings:item.settings,onProgress:(p,stage)=>send(event,request.jobId,{percent:Math.round(100*elapsed/total+p*item.file.duration/total),stage,filename:item.file.name,index,count:items.length})});
          results.push({id:item.id,path:item.file.path,...result});
        }catch(error){if(!state.canceled)results.push({id:item.id,path:item.file.path,error:error.message});}
        finally{state.current=null;elapsed+=item.file.duration;}
      }
      return {results,canceled:state.canceled};
    });
  });
  ipcMain.handle("media:stt-import-subtitle",async event=>{
    const result=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:"Import subtitles",properties:["openFile"],filters:[{name:"Subtitle or Soleus transcript",extensions:["srt","vtt","json"]}]});
    if(result.canceled||!result.filePaths[0])return {canceled:true};
    const file=result.filePaths[0],format=path.extname(file).slice(1).toLowerCase(),stat=await fs.stat(file);
    if(!stat.isFile()||stat.size>20*1024*1024)throw Error("Subtitle file is too large.");
    const bytes=await fs.readFile(file);
    const encoding=bytes[0]===255&&bytes[1]===254?"utf-16le":bytes[0]===254&&bytes[1]===255?"utf-16be":"utf-8";
    const text=new TextDecoder(encoding,{fatal:true}).decode(bytes);
    return {canceled:false,cues:subs.parse(text,format),name:path.basename(file)};
  });
  ipcMain.handle("media:stt-export",async(event,request)=>{
    const items=requestItems(event,request,"export");
    return run(event,request.jobId,async state=>{
      const extension=items[0].settings.extension,owner=BrowserWindow.fromWebContents(event.sender),first=items[0].file;
      const stem=file=>path.basename(destination(file),path.extname(destination(file)));
      const suffix=items[0].settings.mode==="sidecar"?"":"_subtitled";
      let outputs=[];
      if(items.length===1){
        const selected=await dialog.showSaveDialog(owner,{title:"Save subtitles",defaultPath:path.join(path.dirname(destination(first)),stem(first)+suffix+extension),filters:[{name:extension.slice(1).toUpperCase(),extensions:[extension.slice(1)]}]});
        if(selected.canceled||!selected.filePath)return {canceled:true,results:[]};
        outputs=[selected.filePath];
      }else{
        const selected=await dialog.showOpenDialog(owner,{title:"Choose output folder for all selected videos",properties:["openDirectory","createDirectory"]});
        if(selected.canceled||!selected.filePaths[0])return {canceled:true,results:[]};
        const used=new Set();
        for(const item of items){
          const base=stem(item.file)+suffix;let name=base+extension,i=2;
          while(used.has(name.toLowerCase()))name=base+"_"+i+++extension;
          used.add(name.toLowerCase());outputs.push(path.join(selected.filePaths[0],name));
        }
      }
      const results=[];
      for(const [i,item] of items.entries()){
        if(state.canceled||event.sender.isDestroyed())break;
        state.current=event.sender.id+":subtitle:"+randomUUID();
        try{
          session(event).get(item.file.path);
          const result=await speech.exportSubtitle({jobId:state.current,inputPath:item.file.path,outputPath:outputs[i],cues:item.cues,settings:item.settings,onProgress:(percent,stage)=>send(event,request.jobId,{percent:Math.round((i*100+percent)/items.length),stage,filename:item.file.name,index:i,count:items.length})});
          results.push({id:item.id,path:item.file.path,...result});
        }catch(error){if(!state.canceled)results.push({id:item.id,path:item.file.path,error:error.message});}
        finally{state.current=null;}
      }
      return {results,canceled:state.canceled};
    });
  });
}
module.exports={registerSttHandlers};
