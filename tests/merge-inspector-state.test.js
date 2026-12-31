const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const sequence = require("../src/renderer/scripts/merge-sequence");
const inspector = require("../src/renderer/scripts/merge-inspector");
const {describeMerge} = require("../src/main/media/merge-audio");

function fixture(benignDifferences=false,trackFix=false) {
  // Run the real renderer with just the DOM operations and Electron bridge it
  // needs. Deferred probe replies let the test reproduce out-of-order IPC.
  let doc;
  const docHandlers={};
  class Element {
    constructor(tag="div") {
      this.tagName=tag.toUpperCase(); this.ownerDocument=doc; this.children=[]; this.dataset={}; this.style={}; this.handlers={};
      this.className=""; this.hidden=false; this.disabled=false; this.checked=false; this._text=""; this.attributes={};
      this.currentTime=0; this.readyState=1; this.paused=true; this.clientWidth=500;this.scrollTop=0;this.scrollLeft=0;this.offsetLeft=0;this.offsetWidth=120;
      this.classList={
        contains: c=>this.className.split(/\s+/).includes(c),
        add:(...classes)=>{this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...classes])].join(" ");},
        remove:(...classes)=>{this.className=this.className.split(/\s+/).filter(c=>!classes.includes(c)).join(" ");},
        toggle:(c,state)=>{const on=state===undefined?!this.classList.contains(c):state;on?this.classList.add(c):this.classList.remove(c);return on;}
      };
    }
    set textContent(text){this._text=String(text);this.children=[];}
    get textContent(){return this._text+this.children.map(c=>c.textContent).join(" ");}
    append(...children){for(const child of children){if(child.parent)child.parent.children=child.parent.children.filter(c=>c!==child);child.parent=this;if(this===el("track")){child.offsetWidth=Number.parseFloat(child.style.width)||120;child.offsetLeft=this.children.reduce((n,c)=>n+c.offsetWidth+4,0);}this.children.push(child);}}
    replaceChildren(...children){
      for(const child of this.children)child.parent=null;this.children=[];this._text="";
      if(this===el("track"))el("scroll").scrollLeft=0; // browser clamps while track width collapses
      this.append(...children);
    }
    addEventListener(type,fn){(this.handlers[type] ||= []).push(fn);}
    fire(type,props={}){for(const fn of this.handlers[type]||[]) fn({target:this,currentTarget:this,preventDefault(){},stopImmediatePropagation(){},...props});}
    setAttribute(k,v){this.attributes[k]=v;}
    getAttribute(k){return k==="src"?this.src:this.attributes[k];}
    removeAttribute(k){delete this.attributes[k];if(k==="src")delete this.src;}
    matches(sel){return sel[0]==="."?sel.slice(1).split(".").every(c=>this.classList.contains(c)):this.tagName===sel.toUpperCase();}
    closest(sel){let e=this;while(e){if(e.matches(sel))return e;e=e.parent;}return null;}
    querySelectorAll(selectors){
      const out=[];const walk=e=>{for(const child of e.children){if(selectors.split(",").some(s=>child.matches(s.trim())))out.push(child);walk(child);}};
      walk(this);return out;
    }
    querySelector(s){return this.querySelectorAll(s)[0] || new Element();}
    insertAdjacentHTML(){}
    pause(){this.paused=true;}
    load(){}
    focus(){}
    getBoundingClientRect(){return {top:0,left:0,width:100,right:100};}
  }
  const elements=new Map(), staticQueries=new Map();
  const html=fs.readFileSync(path.join(__dirname,"../src/renderer/index.html"),"utf8");
  doc={
    createElement:tag=>new Element(tag),
    getElementById:id=>elements.get(id)||null,
    querySelector:s=>{if(!staticQueries.has(s))staticQueries.set(s,new Element());return staticQueries.get(s);},
    querySelectorAll:()=>[],addEventListener(type,fn){(docHandlers[type] ||= []).push(fn);},
    async exitFullscreen(){doc.fullscreenElement=null;for(const fn of docHandlers.fullscreenchange||[])fn();}
  };
  for(const id of html.matchAll(/\bid="([^"]+)"/g)) elements.set(id[1],new Element());
  const el=id=>doc.getElementById("merge-"+id);
  // Initial HTML attributes used by the Merge view.
  el("preview").requestFullscreen=async()=>{doc.fullscreenElement=el("preview");for(const fn of docHandlers.fullscreenchange||[])fn();};
  el("workspace").hidden=true;el("issues").hidden=true;el("report-jump").hidden=true;
  const importedFiles=(trackFix?["a","b","c"]:["a","b"]).map((name,index)=>({name:name+".mp4",path:"/media/"+name+".mp4",fileUrl:"file:///media/"+name+".mp4",duration:10,size:1000,streams:[{type:"video",codec:"h264",width:index===0||benignDifferences||trackFix?1920:1280,height:index===0||benignDifferences||trackFix?1080:720}]}));
  const mediaSources=importedFiles.map((file,index)=>({file:file.path,duration:10,format:{format_name:"mov,mp4",size:"2048"},streams:[
    {codec_type:"video",codec_name:"h264",width:file.streams[0].width,height:file.streams[0].height,r_frame_rate:benignDifferences&&index===1?"30/1":"25/1",extradata_hash:benignDifferences&&index===1?"other":"same",color_space:benignDifferences&&index===1?"smpte170m":"bt709",time_base:benignDifferences&&index===1?"1/90000":"1/12800",duration:"10"}
  ]}));
  if(trackFix) for(const [index,codec,sampleRate,channels] of [[0,"aac",48000,2],[2,"mp3",44100,1]]) {
    importedFiles[index].streams.push({type:"audio",codec,sampleRate,channels});
    mediaSources[index].streams.push({codec_type:"audio",codec_name:codec,profile:codec==="aac"?"LC":null,channels,
      channel_layout:channels===1?"mono":"stereo",sample_rate:String(sampleRate),time_base:"1/"+sampleRate,extradata_hash:codec==="aac"?"asc":null,extradata_size:codec==="aac"?5:0,extradata:codec==="aac"?"\n00000000: 1190 56e5 00                             ..V..\n":undefined,duration:"10"});
  }
  const mediaLibrary=require("../src/renderer/scripts/media-library")();mediaLibrary.import(importedFiles);
  const requests=[],exports=[],timers=new Map();let timerId=0,exportResult={canceled:true};
  const window={soleusEditorThumbnails:()=>new Element("span"),soleusMergeSequence:sequence,soleusMergeInspector:inspector,addEventListener(){},
    soleus:{media:{inspectMerge:(clips,repair)=>new Promise((resolve,reject)=>requests.push({clips,repair,resolve,reject})),onMergeProgress:()=>()=>{},mergeVideos:async request=>{exports.push(request);return exportResult;}}}};
  const context={
    window,document:doc,$:id=>doc.getElementById(id),importedFiles,mediaLibrary,crypto,
    makeMediaDeleteButton(){return new Element("button");},syncMediaFilter(){},bindMediaFilter(){},mediaEmptyMessage(){return "Empty";},mediaRowDetails:file=>file.name,
    editor:new Element(),emptyState:new Element(),status:new Element(),videoPreview:new Element("video"),
    isExporting:false,importButton:new Element("button"),currentFile:importedFiles[0],
    stopRangePreview(){},renderFile(){},renderMediaBin(){},soleusIcon:()=>"",formatTime:t=>String(t),formatBytes:b=>b+" B",
    setTimeout:(callback,delay)=>{const id=++timerId;timers.set(id,{callback,delay});return id;},
    clearTimeout:id=>timers.delete(id)
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../src/renderer/scripts/merge.js"),"utf8"),context);
  return {el,doc,requests,exports,setExportResult(value){exportResult=value;},flush(){
    for(const [id,timer] of timers) if(timer.delay===180){timers.delete(id);timer.callback();}
  },finish(index){
    const request=requests[index];
    request.resolve(describeMerge(request.clips.map(clip=>mediaSources.find(s=>s.file===clip.path)),request.repair));
  }};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("real Merge renderer keeps the selected Inspector and report in sync with delayed probes and timeline edits",async()=>{
  const {el,doc,requests,flush,finish}=fixture();
  doc.getElementById("nav-merge").fire("click");
  const [a,b]=el("media-list").children;
  b.fire("click");
  assert.equal(requests[0].clips.length,1);
  finish(0);await tick();
  assert.match(el("clip-details").textContent,/b\.mp4/);
  assert.match(el("clip-details").textContent,/1280 × 720/);
  assert.match(el("clip-details").textContent,/2048 B/);
  a.querySelector(".merge-add").fire("click");flush();
  assert.equal(requests[1].clips.length,1);
  b.querySelector(".merge-add").fire("click");flush();
  assert.equal(requests[2].clips.length,2);
  finish(2);await tick();
  assert.equal(el("mode-title").textContent,"Re-encode required");
  assert.equal(el("issues").hidden,false);
  assert.match(el("issues-list").textContent,/#1 · a\.mp4/);
  assert.match(el("issues-list").textContent,/#2 · b\.mp4/);
  assert.equal(el("export").disabled,true);
  finish(1);await tick(); // stale single-clip reply must not overwrite the report
  assert.equal(el("mode-title").textContent,"Re-encode required");
  assert.match(el("clip-details").textContent,/Timeline clip #2/);
  el("normalize").checked=true;el("normalize").fire("change");
  assert.equal(el("export").disabled,false);
  el("left").fire("click");
  assert.equal(el("issues").hidden,true);
  assert.equal(el("export").disabled,true);
  assert.equal(el("normalize").checked,false);
  flush();finish(3);await tick();
  assert.match(el("issues-list").textContent,/#1 · b\.mp4/);
  assert.match(el("issues-list").textContent,/#2 · a\.mp4/);
  el("duplicate").fire("click");flush();finish(4);await tick();
  assert.match(el("issues-list").textContent,/#1–#2 · b\.mp4/);
  el("remove").fire("click");flush();finish(5);await tick();
  // Removing another clip leaves one; never enable export for one clip.
  el("remove").fire("click");flush();finish(6);await tick();
  assert.equal(el("issues").hidden,true);
  assert.equal(el("export").disabled,true);
  assert.equal(el("mode-title").textContent,"Add at least 2 clips");
  el("duplicate").fire("click");flush();finish(7);await tick();
  assert.equal(el("issues").hidden,true);
  assert.equal(el("mode-title").textContent,"No re-encode needed");
  assert.equal(el("export").disabled,false);
});

test("failed probes never keep old compatibility results or overwrite a newer Media selection",async()=>{
  const {el,doc,requests,flush,finish}=fixture();
  doc.getElementById("nav-merge").fire("click");
  const [a,b]=el("media-list").children;
  a.fire("click");
  b.fire("click");
  finish(1);await tick();
  assert.match(el("clip-details").textContent,/b\.mp4/);
  requests[0].reject(new Error("old failure"));await tick();
  assert.match(el("clip-details").textContent,/b\.mp4/);
  assert.doesNotMatch(el("clip-details").textContent,/probe failed/);
  a.querySelector(".merge-add").fire("click");
  b.querySelector(".merge-add").fire("click");flush();
  finish(2);await tick();
  assert.equal(el("issues").hidden,false);
  el("left").fire("click");flush();
  requests[3].reject(new Error("Missing file"));await tick();
  assert.equal(el("mode-title").textContent,"Could not check compatibility");
  assert.match(el("mode-note").textContent,/Missing file/);
  assert.equal(el("issues").hidden,true);
  assert.equal(el("normalize-row").hidden,true);
  assert.equal(el("export").disabled,true);
  assert.match(el("clip-details").textContent,/probe failed/);
});

test("nonblocking differences keep the issue panel hidden and stream-copy export enabled",async()=>{
  const {el,doc,flush,finish}=fixture(true);
  doc.getElementById("nav-merge").fire("click");
  for(const media of el("media-list").children) media.querySelector(".merge-add").fire("click");
  flush();finish(0);await tick();
  assert.equal(el("issues").hidden,true);
  assert.equal(el("mode-title").textContent,"Stream copy available");
  assert.equal(el("export").disabled,false);
  assert.equal(el("normalize").checked,false);
});

test("track repair UI opens in the issue, applies only on export, preserves across reorder and supports undo",async()=>{
  const {el,doc,requests,exports,flush,finish}=fixture(false,true);
  doc.getElementById("nav-merge").fire("click");
  const [a,b,c]=el("media-list").children;
  a.querySelector(".merge-add").fire("click");b.querySelector(".merge-add").fire("click");
  flush();finish(0);await tick();
  assert.equal(el("mode-title").textContent,"Track repair available");
  const issue=el("issues-list").children[0], fix=issue.querySelector(".merge-issue-repair");
  fix.fire("click");
  assert.equal(el("repair-editor").parent,issue);
  assert.equal(el("repair-silence").getAttribute("aria-pressed"),"true");
  el("repair-remove").fire("click");
  assert.match(el("repair-effect").textContent,/No video or audio re-encode/);
  el("repair-cancel").fire("click");assert.equal(el("repair-editor").hidden,true);
  assert.equal(el("export").disabled,true);
  fix.fire("click");el("repair-apply").fire("click");
  assert.equal(el("export").disabled,true);flush();
  assert.equal(requests[1].repair.kind,"silence");
  assert.equal(requests[1].repair.codec,"aac");
  finish(1);await tick();
  assert.equal(el("issues").hidden,true);
  assert.equal(el("export").disabled,false);
  assert.equal(el("repair-summary").hidden,false);
  assert.match(el("clip-details").textContent,/Silent audio added/);
  assert.match(el("clip-details").textContent,/no audio/);
  el("left").fire("click");flush();
  assert.equal(requests[2].repair.codec,"aac");
  finish(2);await tick();
  assert.equal(el("export").disabled,false);
  // A new mismatching audio clip must not silently change the pinned policy.
  el("media-list").children[2].querySelector(".merge-add").fire("click");
  flush();finish(3);await tick();
  assert.equal(el("mode-title").textContent,"Audio repair needs attention");
  assert.equal(el("export").disabled,true);
  assert.equal(el("normalize-row").hidden,true);
  el("repair-edit").fire("click");
  assert.equal(el("repair-silence").disabled,true);
  el("repair-convert").fire("click");
  el("repair-codec").value="mp3";el("repair-codec").fire("change");
  el("repair-rate").value="44100";el("repair-rate").fire("change");
  el("repair-channels").value="1";el("repair-channels").fire("change");
  el("repair-apply").fire("click");flush();
  assert.deepEqual(JSON.parse(JSON.stringify(requests[4].repair)),{kind:"convert",codec:"mp3",sampleRate:44100,channels:1});
  finish(4);await tick();
  assert.equal(el("mode-title").textContent,"Audio re-encode only");
  assert.equal(el("export").disabled,false);
  assert.equal(el("normalize").checked,false);
  el("export").fire("click");await tick();
  assert.equal(exports[0].mode,"copy");
  assert.equal(exports[0].audioRepair.kind,"convert");
  el("repair-reset").fire("click");flush();
  assert.equal(requests[5].repair,null);
  finish(5);await tick();
  assert.equal(el("repair-summary").hidden,true);
  assert.equal(el("issues").hidden,false);
  assert.equal(el("export").disabled,true);
});

test("removing the last visible timeline clip keeps the viewport near the remaining last clip",async()=>{
  const {el,doc,flush,finish}=fixture(true);
  doc.getElementById("nav-merge").fire("click");
  const media=el("media-list").children[0];
  for(let i=0;i<12;i++)media.querySelector(".merge-add").fire("click");
  flush();finish(0);await tick();
  const previous=el("scroll").scrollLeft;
  assert.ok(previous>500);
  el("remove").fire("click");
  assert.equal(el("track").children.length,11);
  assert.ok(el("track").children.at(-1).classList.contains("selected"));
  assert.ok(el("scroll").scrollLeft>500);
  assert.ok(el("scroll").scrollLeft<=previous);
  assert.match(el("preview-label").textContent,/a\.mp4/);
});

test("merge estimate follows copy/normalize, repairs and probe lifecycle; fullscreen and completed state respond",async()=>{
  const {el,doc,flush,finish,setExportResult}=fixture(false,true);
  doc.getElementById("nav-merge").fire("click");
  assert.equal(el("estimated-size").textContent,"0 MB");
  assert.equal(el("fullscreen").disabled,true);
  const [a,b]=el("media-list").children;
  a.querySelector(".merge-add").fire("click");b.querySelector(".merge-add").fire("click");
  assert.equal(el("estimated-size").textContent,"Calculating…");
  flush();finish(0);await tick();
  assert.equal(el("estimated-size").textContent,"—");
  el("normalize").checked=true;el("normalize").fire("change");
  assert.match(el("estimated-size").textContent,/^~.* MB$/);
  el("normalize").checked=false;el("normalize").fire("change");
  assert.equal(el("estimated-size").textContent,"—");
  const issue=el("issues-list").children[0];
  issue.querySelector(".merge-issue-repair").fire("click");
  el("repair-remove").fire("click");el("repair-apply").fire("click");
  assert.equal(el("estimated-size").textContent,"Calculating…");
  flush();finish(1);await tick();
  assert.match(el("estimated-size").textContent,/^~.* MB$/);
  el("fullscreen").fire("click");await tick();
  assert.equal(doc.fullscreenElement,el("preview"));
  assert.equal(el("fullscreen").getAttribute("aria-pressed"),"true");
  el("fullscreen").fire("click");await tick();
  assert.equal(doc.fullscreenElement,null);
  assert.equal(el("fullscreen").getAttribute("aria-pressed"),"false");
  setExportResult({outputPath:"/output.mp4",size:12345,mode:"copy",audioRepair:"remove",audioReencoded:false});
  el("export").fire("click");await tick();
  assert.equal(el("export-progress").dataset.state,"complete");
  assert.equal(el("progress-text").textContent,"✓ Export completed");
  setExportResult({canceled:true});
  el("export").fire("click");await tick();
  assert.notEqual(el("export-progress").dataset.state,"complete");
  el("repair-reset").fire("click");flush();finish(2);await tick();
  assert.equal(el("estimated-size").textContent,"—");
});
