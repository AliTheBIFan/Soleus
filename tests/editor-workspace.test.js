const {test}=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const root=path.join(__dirname,"../src/renderer");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const tick=()=>new Promise(resolve=>setImmediate(resolve));

// A small DOM/IPC fixture for exercising the actual renderer scripts in
// Node. It checks structure, wiring and state, not browser pixel layout.
function fixture(){
  const voidTags=new Set(["area","base","br","col","embed","hr","img","input","link","meta","param","source","track","wbr"]);
  const documentHandlers={};let windowRef;
  class Element{
    constructor(tag,attrs={}){
      this.tagName=tag.toUpperCase();this.attrs={...attrs};this.children=[];this.handlers={};this._text="";
      this.className=attrs.class||"";this.id=attrs.id||"";this.hidden="hidden" in attrs;this.disabled="disabled" in attrs;
      this.checked="checked" in attrs;this.value=attrs.value||"";this.maxLength=Number(attrs.maxlength||0);
      this.dataset={};for(const [k,v] of Object.entries(attrs))if(k.startsWith("data-"))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,ch)=>ch.toUpperCase())]=v;
      this.style={setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}};
      this.scrollTop=0;this.scrollLeft=0;this.clientWidth=500;this.offsetWidth=100;this.offsetLeft=0;this.currentTime=0;this.paused=true;this.readyState=1;this.videoWidth=1920;this.videoHeight=1080;this.duration=10;
      this.classList={
        contains:c=>this.className.split(/\s+/).includes(c),
        add:(...c)=>this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...c])].join(" "),
        remove:(...c)=>this.className=this.className.split(/\s+/).filter(v=>!c.includes(v)).join(" "),
        toggle:(c,on)=>{const active=on===undefined?!this.classList.contains(c):on;active?this.classList.add(c):this.classList.remove(c);return active;}
      };
    }
    detach(){if(this.parent){this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null;}}
    append(...children){for(const c of children){c.detach();c.parent=this;this.children.push(c);}}
    before(node){this.parent.insertBefore(node,this);}
    insertBefore(node,next){node.detach();const index=this.children.indexOf(next);assert.notEqual(index,-1);node.parent=this;this.children.splice(index,0,node);}
    replaceChildren(...children){this.children.forEach(c=>c.parent=null);this.children=[];this._text="";this.append(...children);}
    set textContent(v){this.replaceChildren();this._text=String(v);}
    get textContent(){return this._text+this.children.map(c=>c.textContent).join(" ");}
    set innerHTML(v){this.replaceChildren();parse(String(v),this);}
    get innerHTML(){return this.textContent;}
    insertAdjacentHTML(pos,v){const tmp=new Element("div");parse(v,tmp);if(pos==="afterbegin"){this._text=tmp._text+this._text;const c=[...tmp.children,...this.children];this.replaceChildren(...c);}else this.append(...tmp.children);}
    setAttribute(k,v){this.attrs[k]=String(v);}
    getAttribute(k){return this.attrs[k]??null;}
    removeAttribute(k){delete this.attrs[k];if(k==="src")delete this.src;}
    toggleAttribute(k,on){if(on===undefined)on=!(k in this.attrs);if(on)this.setAttribute(k,"");else this.removeAttribute(k);}
    addEventListener(type,fn,capture=false){const list=this.handlers[type]||=[];capture?list.unshift(fn):list.push(fn);}
    removeEventListener(type,fn){this.handlers[type]=(this.handlers[type]||[]).filter(v=>v!==fn);}
    fire(type,extra={}){const event={type,target:this,currentTarget:this,preventDefault(){},stopImmediatePropagation(){},...extra};for(const fn of this.handlers[type]||[])fn(event);}
    click(){if(!this.disabled)this.fire("click");}
    contains(node){for(let parent=node;parent;parent=parent.parent)if(parent===this)return true;return false;}
    focus(){}
    showModal(){this.open=true;this.setAttribute("open","");}
    close(){this.open=false;this.removeAttribute("open");this.fire("close");}
    pause(){this.paused=true;}
    async play(){this.paused=false;this.fire("play");}
    load(){if(this.id==="video-preview"&&this.src){const f=windowRef?.soleusMediaLibrary?.list("edited").concat(windowRef.soleusMediaLibrary.list("imported")).find(file=>file.fileUrl===this.src);if(f){this.videoWidth=f.streams[0].width;this.videoHeight=f.streams[0].height;}}}
    setPointerCapture(){}
    getBoundingClientRect(){const width=this.classList.contains("crop-overlay")?Number.parseFloat(this.style.width)||600:600;const height=this.classList.contains("crop-overlay")?Number.parseFloat(this.style.height)||360:360;return {left:0,top:0,width,height,right:width,bottom:height};}
    matches(selector){
      const attrs=[...selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
      selector=selector.replace(/\[[^\]]+\]/g,"");
      if(attrs.some(([,k,v])=>!(k in this.attrs)||(v!==undefined&&this.attrs[k]!==v)))return false;
      const id=/#([\w-]+)/.exec(selector)?.[1];if(id&&id!==this.id)return false;
      for(const [,cls] of selector.matchAll(/\.([\w-]+)/g))if(!this.classList.contains(cls))return false;
      const tag=/^[\w-]+/.exec(selector)?.[0];return !tag||tag.toUpperCase()===this.tagName;
    }
    closest(selector){for(let node=this;node;node=node.parent)if(node.matches(selector))return node;return null;}
    querySelectorAll(selector){
      const items=selector.split(/\s+/),last=items.pop(),found=[];
      const walk=node=>{for(const child of node.children){if(child.matches(last)){
        let ancestor=child.parent,ok=true;for(const part of [...items].reverse()){while(ancestor&&!ancestor.matches(part))ancestor=ancestor.parent;if(!ancestor){ok=false;break;}ancestor=ancestor.parent;}
        if(ok)found.push(child);
      }walk(child);}};walk(this);return found;
    }
    querySelector(selector){return this.querySelectorAll(selector)[0]||null;}
  }
  function parse(str,parent){
    const stack=[parent];
    for(const match of str.matchAll(/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+/g)){
      const token=match[0],current=stack.at(-1);
      if(token.startsWith("<!"))continue;
      if(token.startsWith("</")){const tag=token.slice(2,-1).trim().toUpperCase();for(let i=stack.length-1;i>0;i--)if(stack[i].tagName===tag){stack.length=i;break;}continue;}
      if(token.startsWith("<")){
        const m=/^<([\w-]+)\s*([\s\S]*?)\s*\/?>$/.exec(token),tag=m[1].toLowerCase(),attrs={};
        for(const a of m[2].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g))attrs[a[1]]=a[2]??a[3]??a[4]??"";
        const element=new Element(tag,attrs);current.append(element);if(!voidTags.has(tag)&&!token.endsWith("/>"))stack.push(element);
      }else current._text+=token;
    }
  }
  const tree=new Element("document");parse(html,tree);
  const document={
    createElement:tag=>{const element=new Element(tag);element.ownerDocument=document;return element;},
    getElementById:id=>tree.querySelector("#"+id),
    querySelector:s=>tree.querySelector(s),querySelectorAll:s=>tree.querySelectorAll(s),
    addEventListener(type,fn){(documentHandlers[type]||=[]).push(fn);},
    dispatchEvent(event){for(const fn of documentHandlers[event.type]||[])fn(event);},
    async exitFullscreen(){this.fullscreenElement=null;this.dispatchEvent({type:"fullscreenchange"});}
  };
  const el=id=>document.getElementById(id);
  for(const node of document.querySelectorAll("[id]"))node.ownerDocument=document;
  el("preview-card").requestFullscreen=async()=>{document.fullscreenElement=el("preview-card");document.dispatchEvent({type:"fullscreenchange"});};
  const files=["one","two"].map(name=>({name:name+".mp4",path:"/media/"+name+".mp4",fileUrl:"file:///media/"+name+".mp4",size:5000000,duration:10,streams:[{type:"video",codec:"h264",width:1920,height:1080,frameRate:"30/1"}]}));
  const requests={trim:[],split:[],crop:[],preview:[],export:[],merge:[],remove:[],cleanup:[],audioInspect:[],audioExport:[],audioCancel:[],sttTranscribe:[],sttExport:[],sttCancel:[]};
  let sourceIndex=0;
  const window={addEventListener(){},confirm:()=>true,soleusAudioFormats:require("../src/shared/audio-formats"),soleusSubtitles:require("../src/shared/subtitles"),soleusMergeSequence:require("../src/renderer/scripts/merge-sequence"),soleusMergeInspector:require("../src/renderer/scripts/merge-inspector"),soleusEditorThumbnails:file=>{
    const thumb=document.createElement("span");thumb.className="media-bin-thumb";thumb.setAttribute("data-url",file.fileUrl);return thumb;
  },soleus:{versions:{electron:"test",chrome:"test"},media:{
    importMergeVideos:async()=>({files:[files[sourceIndex++]].filter(Boolean),errors:[],canceled:false}),
    importMedia:async()=>({files:[files[sourceIndex++]||files[0]],errors:[],canceled:false}),
    removeMedia:async path=>{requests.remove.push(path);return {removed:true,temporary:path.startsWith("/tmp/")};},
    cleanupRemovedMedia:async path=>{requests.cleanup.push(path);return {cleaned:true};},
    sttStatus:async()=>({ready:true,worker:true,models:true,directory:"D:/Soleus/Shared/tinyasr"}),
    sttInstall:async()=>({ready:true,worker:true,models:true,directory:"D:/Soleus/Shared/tinyasr"}),
    sttTranscribe:async request=>{requests.sttTranscribe.push(request);return {results:request.items.map(item=>({id:item.id,path:item.path,cues:[{start:1000,end:3000,text:"سلام دنیا"},{start:4000,end:6000,text:"Test"}]})),canceled:false};},
    sttImportSubtitle:async()=>({canceled:false,cues:[{start:100,end:900,text:"Imported subtitle"}],name:"captions.srt"}),
    sttExport:async request=>{requests.sttExport.push(request);return {results:request.items.map(item=>({id:item.id,path:item.path,outputPath:item.path+".srt",size:10})),canceled:false};},
    sttCancel:job=>requests.sttCancel.push(job),
    onSttProgress:callback=>{requests.sttProgress=callback;return ()=>{requests.sttProgress=null;};},
    inspectCrop:async inputPath=>{const file=window.soleusMediaLibrary.get(inputPath);return {supported:true,codec:"h264",width:file.streams[0].width,height:file.streams[0].height};},
    createEditPreview:async request=>{
      requests.preview.push(request);const source=window.soleusMediaLibrary.get(request.inputPath),n=requests.preview.length;
      const name=source.name.replace(".mp4","")+"_"+request.kind+"_"+n+".mp4";
      const frameRotation=request.kind==="rotate" && request.scope==="frame";
      const wholeRotation=request.kind==="rotate" && request.scope==="whole";
      const swap = wholeRotation && ((request.degrees ?? 90) % 180 !== 0);
      return {...source,name,path:"/tmp/"+name,fileUrl:"file:///tmp/"+name,editKind:request.kind,sourcePath:source.path,
        rotationScope:request.scope,rotationDirection:request.direction,rotationReencoded:request.kind==="rotate",
        duration:request.kind==="trim"?request.end-request.start:source.duration,
        streams:source.streams.map(stream=>request.kind==="crop"?{...stream,width:request.rect.width,height:request.rect.height}:
          frameRotation?{...stream,width:request.rect.height,height:request.rect.width}:
          wholeRotation?{...stream,width:request.rect?.fill==="crop"?request.rect.width:swap?stream.height:stream.width,
            height:request.rect?.fill==="crop"?request.rect.height:swap?stream.width:stream.height}:stream)};
    },
    inspectMerge:async clips=>{requests.merge.push(clips);return {sources:[],issues:[],canCopy:true,copy:{},limitations:[]};},
    inspectAudio:async (clips,settings)=>{
      requests.audioInspect.push({clips,settings});
      const sources=clips.map(clip=>{const file=window.soleusMediaLibrary.get(clip.path),tracks=file.streams.filter(s=>s.type==="audio");return {tracks,track:clip.track,duration:tracks[clip.track]?.duration||file.duration};});
      const missing=sources.filter(s=>!s.tracks.length).length, conversion=settings.format!=="original";
      const ready=missing<sources.length&&(!missing||conversion&&settings.silence);
      return {sources,missing,ready,conversion,canCopy:!missing,error:ready?null:"A clip has no selected audio track.",duration:sources.reduce((n,s)=>n+(s.tracks.length||settings.silence?s.duration:0),0),estimatedBytes:ready?100000:0,extension:conversion?".mp3":".m4a",codec:conversion?"mp3":"aac",availableFormats:[]};
    },
    extractAudio:async request=>{requests.audioExport.push(request);return {canceled:false,outputPath:"/audio.mp3",duration:10,size:12345,reencoded:request.settings.format!=="original"};},
    onAudioProgress:callback=>{requests.audioProgress=callback;return ()=>{requests.audioProgress=null;};},
    cancelAudio:jobId=>{requests.audioCancel.push(jobId);},
    trimVideo:async request=>{requests.trim.push(request);return {canceled:false,outputPath:"/out.mp4",size:1234};},
    splitVideo:async request=>{requests.split.push(request);return {canceled:true};},
    cropVideo:async request=>{requests.crop.push(request);return {canceled:false,outputPath:"/crop.mp4",width:request.rect.width,height:request.rect.height,size:1234};},
    exportVideo:async request=>{requests.export.push(request);return {canceled:false,outputPath:"/exported.mp4",size:1234};},
    cancelEditPreview:jobId=>{requests.cancelEdit=jobId;},
    onTrimProgress:()=>()=>{}
  }}};
  windowRef=window;
  const context=vm.createContext({document,window,crypto,TextEncoder,CustomEvent:class{constructor(type,options={}){this.type=type;Object.assign(this,options);}},ResizeObserver:class{observe(){}},setTimeout,clearTimeout,setInterval,clearInterval});
  for(const script of ["media-library.js","renderer.js","media-batch.js","trim-distance.js","crop-layout.js","crop.js","merge.js","audio-extractor.js","stt.js","playback-speed.js"])vm.runInContext(fs.readFileSync(path.join(root,"scripts",script),"utf8"),context,{filename:script});
  return {el,document,window,context,requests,files};
}

test("Crop mode applies the Media filter before rendering and Crop batch ignores audio-only sources",()=>{
  const crop=fs.readFileSync(path.join(root,"scripts/crop.js"),"utf8");
  const batch=fs.readFileSync(path.join(root,"scripts/media-batch.js"),"utf8");
  const modeStart=crop.indexOf('const active = next === "crop";');
  const filter=crop.indexOf('editor.classList.toggle("crop-mode", active);',modeStart);
  const render=crop.indexOf("renderMediaBin();",modeStart);
  assert.ok(modeStart>=0 && filter>modeStart && render>filter,"Media must render after the Crop/Trim filter changes");
  assert.match(crop,/Choose a local video or audio file to inspect it and set your trim points/);
  assert.match(batch,/\.filter\(file => file\.streams\?\.some\(stream => stream\.type === "video" && !stream\.attachedPic\)\)/);
});
test("Trim/Crop visual panels retain all existing controls and place export actions outside the Inspector scrolling body",()=>{
  const {el,document}=fixture();
  assert.equal(el("media-bin").closest(".editor-media-panel").tagName,"ASIDE");
  assert.ok(el("video-preview").closest(".editor-preview-panel"));
  assert.ok(el("inspector-details").closest(".editor-inspector-scroll"));
  for(const id of ["start-hours","end-hours","timeline-track","mark-in-button","stream-options-button","split-video-button","preview-range-button"])assert.ok(el(id).closest(".editor-timeline-panel"),id);
  for(const id of ["export-button","progress-card","crop-apply-to","crop-done","crop-export","crop-resolution"])assert.ok(el(id).closest(".editor-inspector-actions"),id);
  assert.ok(el("crop-controls").closest(".editor-inspector-scroll"));
  const cropActions=el("crop-apply-to").closest(".crop-actions");
  assert.ok(cropActions.children.indexOf(el("crop-apply-to")) < cropActions.children.indexOf(el("crop-resolution").parent));
  assert.equal(el("crop-apply-to").closest(".crop-actions").hidden,true);
  assert.ok(el("crop-done").closest(".crop-actions").hidden);
  assert.equal(el("crop-rect").closest(".preview-stage").className,"preview-stage");
  const ids=document.querySelectorAll("[id]").map(e=>e.id);
  assert.equal(ids.length,new Set(ids).size);
});

test("Media, Trim export payload and Crop Done/Export keep their existing behavior",async()=>{
  const {el,document,context,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  assert.equal(el("editor").hidden,false);
  assert.equal(el("editor-preview-label").textContent,"one.mp4");
  assert.equal(el("media-bin-list").children.length,1);
  assert.equal(el("media-bin-list").children[0].querySelector(".media-bin-thumb").getAttribute("data-url"),"file:///media/one.mp4");
  el("import-button").click();await tick();
  assert.equal(el("media-bin-list").children.length,2);
  el("media-bin-list").children[1].click();
  assert.equal(el("file-name").textContent,"two.mp4");
  el("inspector-details-button").click();assert.equal(el("inspector-details").hidden,false);
  vm.runInContext("setRange(2,7)",context);
  assert.equal(el("selected-range-preview"),null);
  assert.equal(el("timeline-track").closest(".editor-timeline-panel").querySelector("video"),null);
  el("preview-range-button").click();
  assert.equal(el("selection-preview-overlay").hidden,false);
  el("close-selection-preview").click();
  el("export-button").click();await tick();
  assert.equal(requests.trim.length,1);
  assert.equal(requests.trim[0].inputPath,"/media/two.mp4");
  assert.equal(requests.trim[0].start,2);assert.equal(requests.trim[0].end,7);
  assert.equal(requests.trim[0].mode,"keep");
  assert.ok(el("progress-card").classList.contains("completed"));
  el("stream-options-button").click();el("open-split-tool").click();
  assert.equal(el("split-config-panel").hidden,false);
  el("split-minutes").value="0";el("split-seconds").value="3";
  el("split-video-button").click();await tick();
  assert.equal(requests.split[0].segmentSeconds,3);assert.equal(requests.split[0].inputPath,"/media/two.mp4");
  el("split-back-button").click();assert.equal(el("split-config-panel").hidden,true);
  el("nav-crop").click();await tick();
  assert.ok(el("editor").classList.contains("crop-mode"));
  assert.equal(el("crop-done").closest(".crop-actions").hidden,false);
  assert.equal(el("crop-playhead").closest(".crop-seek").hidden,false);
  const preset=document.querySelector('[data-ratio="1:1"]');preset.click();
  assert.equal(el("crop-width").value,"1080");assert.equal(el("crop-height").value,"1080");
  document.querySelector('[data-fill="black"]').click();
  assert.match(el("crop-encoding-status").textContent,/Video re-encode/);
  document.querySelector('[data-fill="crop"]').click();
  assert.match(el("crop-encoding-status").textContent,/No re-encode/);
  assert.equal(el("crop-rect").closest(".crop-overlay").hidden,false);
  el("crop-done").click();await tick();
  assert.equal(requests.preview.length,1);
  assert.equal(requests.preview[0].rect.width,1080);
  assert.ok(el("crop-done").classList.contains("crop-done-saved"));
  assert.ok(el("editor").classList.contains("crop-mode"));
  el("crop-export").click();await tick();
  assert.equal(requests.crop[0].rect.width,1080);
  assert.equal(requests.crop[0].rect.fill,"crop");
  el("nav-trimmer").click();await tick();
  assert.equal(el("crop-done").closest(".crop-actions").hidden,true);
  assert.equal(el("editor").classList.contains("crop-mode"),false);
  assert.equal(window.soleusMediaLibrary.list("edited")[0].streams[0].width,1080);
  assert.equal(el("video-preview").src,"file:///tmp/two_crop_1.mp4");
  el("fullscreen-button").click();await tick();assert.equal(document.fullscreenElement,el("preview-card"));
  el("fullscreen-button").click();await tick();assert.equal(document.fullscreenElement,null);
});

test("Shared filters, Done versions, original and edited timeline clips remain independent across all modes",async()=>{
  const {el,document,context,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  el("import-button").click();await tick();
  el("editor-media-edited").click();
  assert.match(el("media-bin-list").textContent,/No edited media/);
  el("nav-merge").click();await tick();
  assert.equal(el("merge-media-edited").getAttribute("aria-pressed"),"true");
  el("merge-media-imported").click();
  assert.equal(el("merge-media-list").children.length,2);
  el("merge-media-list").children[0].querySelector(".merge-add").click();
  el("nav-crop").click();await tick();
  assert.equal(el("editor-media-imported").getAttribute("aria-pressed"),"true");
  document.querySelector('[data-ratio="1:1"]').click();
  el("crop-done").click();await tick();
  assert.equal(el("editor-media-edited").querySelector("small").textContent,"1");
  assert.equal(el("media-bin-list").children.length,2);
  assert.equal(window.soleusMediaLibrary.list("imported")[0].streams[0].width,1920);
  assert.equal(window.soleusMediaLibrary.list("edited")[0].streams[0].width,1080);
  // Saving another crop versions the result without mutating the earlier one.
  document.querySelector('[data-ratio="9:16"]').click();
  el("crop-done").click();await tick();
  assert.equal(window.soleusMediaLibrary.list("edited").length,2);
  el("editor-media-edited").click();
  el("nav-trimmer").click();await tick();
  assert.match(el("file-name").textContent,/_crop_2.mp4/);
  vm.runInContext("setRange(2,7)",context);
  el("trim-done").click();await tick();
  assert.equal(window.soleusMediaLibrary.list("edited").length,3);
  assert.equal(requests.preview[2].inputPath,"/tmp/one_crop_2.mp4");
  assert.equal(el("editor-media-edited").getAttribute("aria-pressed"),"true");
  el("nav-merge").click();await tick();
  assert.equal(el("merge-media-list").children.length,3);
  const row=el("merge-media-list").children[2];
  const dataTransfer={setData(){}};
  row.fire("dragstart",{dataTransfer});
  el("merge-track").fire("drop",{dataTransfer});
  assert.equal(el("merge-track").children.length,2);
  assert.match(el("merge-track").children[0].textContent,/one.mp4/);
  assert.match(el("merge-track").children[1].textContent,/_trim_3.mp4/);
  el("merge-media-imported").click();
  el("merge-media-list").children[0].querySelector(".merge-add").click();
  assert.equal(el("merge-track").children.length,3);
  assert.equal(el("merge-track").children[0].querySelector(".merge-thumb").getAttribute("data-url"),"file:///media/one.mp4");
  assert.equal(el("merge-track").children[1].querySelector(".merge-thumb").getAttribute("data-url"),"file:///tmp/one_crop_2_trim_3.mp4");
  el("nav-crop").click();await tick();
  assert.equal(el("editor-media-imported").getAttribute("aria-pressed"),"true");
  assert.match(el("file-name").textContent,/_trim_3.mp4/);
  assert.equal(el("crop-width").value,String(window.soleusMediaLibrary.list("edited")[1].streams[0].width));
  el("media-bin-list").children[0].click();await tick();
  assert.equal(el("file-name").textContent,"one.mp4");
  assert.equal(el("crop-width").value,String(window.soleusMediaLibrary.list("edited")[1].streams[0].width));
  document.querySelector('[data-ratio="free"]').click();
  assert.equal(el("crop-rect").closest(".crop-overlay").hidden,false);
});

test("Import from Merge is shared; failed Done leaves library unchanged and unlocks retry",async()=>{
  const {el,document,window}=fixture();
  el("nav-merge").click();
  el("merge-import").click();await tick();
  assert.equal(el("merge-media-list").children.length,1);
  el("nav-trimmer").click();await tick();
  assert.equal(el("media-bin-list").children.length,1);
  assert.equal(el("file-name").textContent,"one.mp4");
  el("nav-crop").click();await tick();
  document.querySelector('[data-ratio="1:1"]').click();
  const create=window.soleus.media.createEditPreview;
  window.soleus.media.createEditPreview=async()=>{throw Error("Fixture: temporary disk unavailable");};
  el("crop-done").click();await tick();
  assert.equal(window.soleusMediaLibrary.list("edited").length,0);
  assert.equal(el("crop-done").disabled,false);
  assert.equal(el("nav-merge").disabled,false);
  assert.match(el("message").textContent,/temporary disk unavailable/);
  window.soleus.media.createEditPreview=create;
  el("crop-done").click();await tick();
  assert.equal(window.soleusMediaLibrary.list("edited").length,1);
  el("crop-done").click();await tick();
  assert.equal(window.soleusMediaLibrary.list("edited").length,1);
});

test("Legacy Rotate IPC is a temporary edit path and never opens an export dialog", async () => {
  const source=fs.readFileSync(path.join(__dirname,"../src/main/index.js"),"utf8");
  const start=source.indexOf('ipcMain.handle("media:rotate"');
  const end=source.indexOf('ipcMain.on("media:cancel-rotate"',start);
  assert.ok(start>=0 && end>start,"legacy rotation IPC handler must exist");
  const handler=source.slice(start,end);
  assert.match(handler,/createEdit\(\{ \.\.\.request, kind: "rotate" \}/);
  assert.doesNotMatch(handler,/showSaveDialog/);
});
test("Selected-frame rotation only reverses the crop aspect and keeps source playback editable",async()=>{
  const {el,document,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  el("nav-crop").click();await tick();
  document.querySelector('[data-ratio="16:9"]').click();
  assert.equal(el("rotate-frame-right").disabled,false);
  el("rotate-frame-right").click();
  assert.equal(document.querySelector('[data-ratio="9:16"]').getAttribute("aria-pressed"),"true");
  assert.equal(Number(el("crop-width").value)*16,Number(el("crop-height").value)*9);
  assert.equal(requests.preview.length,0);
  document.querySelector('[data-ratio="10:1"]').click();
  assert.equal(el("crop-width").value,"1920");
  assert.equal(el("crop-height").value,"192");
  const player=el("video-preview");
  player.currentTime=3;
  el("rotate-frame-right").click();
  assert.equal(el("crop-width").value,"108");
  assert.equal(el("crop-height").value,"1080");
  assert.equal(document.querySelector('[data-ratio="1:10"]').getAttribute("aria-pressed"),"true");
  assert.equal(player.style.transform,undefined);
  assert.equal(player.currentTime,3);
  assert.equal(player.src,"file:///media/one.mp4");
  assert.equal(el("file-name").textContent,"one.mp4");
  assert.equal(el("progress-card").hidden,true);
  assert.equal(window.soleusMediaLibrary.list("edited").length,0);
  assert.deepEqual([requests.preview.length,requests.crop.length,requests.export.length],[0,0,0]);
  // Unlock the ratio to resize and move the outline without changing media.
  document.querySelector('[data-ratio="free"]').click();
  el("crop-height").value="600";el("crop-height").fire("input");
  const box=el("crop-rect"), overlay=box.closest(".crop-overlay");
  const start=Number(el("crop-x").value);
  const bounds=overlay.getBoundingClientRect();
  box.fire("pointerdown",{pointerId:1,button:0,clientX:0,clientY:0});
  box.fire("pointermove",{pointerId:1,clientX:100*bounds.width/1920,clientY:0});
  box.fire("pointerup",{pointerId:1});
  assert.notEqual(Number(el("crop-x").value),start);
  assert.equal(requests.preview.length,0);
  el("crop-done").click();await tick();
  assert.equal(requests.preview.length,1);
  assert.equal(requests.preview[0].kind,"crop");
  assert.equal(requests.preview[0].rect.width,108);
  assert.equal(requests.preview[0].rect.height,600);
  assert.equal(window.soleusMediaLibrary.list("edited").length,1);
  assert.equal(requests.export.length,0);
});
test("Whole-video rotation is immediate, keeps playback and carries the crop selection until Done",async()=>{
  const {el,document,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  el("nav-crop").click();await tick();
  const player=el("video-preview");
  player.currentTime=4;
  document.querySelector('[data-ratio="16:9"]').click();
  // Set a smaller exact rectangle and keep it off-center to test coordinate mapping.
  document.querySelector('[data-ratio="free"]').click();
  for(const [id,value] of [["crop-width","960"],["crop-height","540"],["crop-x","100"],["crop-y","200"]]) {
    el(id).value=value;el(id).fire("input");
  }
  el("rotate-video-right").click();
  assert.equal(player.style.transform,"translate(-50%, -50%) rotate(90deg)");
  assert.deepEqual(["crop-x","crop-y","crop-width","crop-height"].map(id=>el(id).value),["340","100","540","960"]);
  assert.equal(el("crop-rect").closest(".crop-overlay").hidden,false);
  assert.equal(player.currentTime,4);
  assert.equal(player.src,"file:///media/one.mp4");
  assert.equal(window.soleusMediaLibrary.list("edited").length,0);
  assert.equal(requests.preview.length,0);
  assert.equal(el("progress-card").hidden,true);
  el("rotate-video-left").click();
  assert.equal(player.style.transform,undefined);
  assert.deepEqual(["crop-x","crop-y","crop-width","crop-height"].map(id=>el(id).value),["100","200","960","540"]);
  el("rotate-video-right").click();
  el("crop-height").value="800";el("crop-height").fire("input");
  assert.equal(requests.preview.length,0);
  el("crop-done").click();await tick();
  assert.equal(requests.preview.length,1);
  assert.deepEqual([requests.preview[0].kind,requests.preview[0].scope,requests.preview[0].degrees],["rotate","whole",90]);
  assert.deepEqual(JSON.parse(JSON.stringify(requests.preview[0].rect)),{x:340,y:100,width:540,height:800,fill:"crop",center:false});
  assert.equal(window.soleusMediaLibrary.list("edited").length,1);
  assert.equal(player.src,"file:///media/one.mp4");
  assert.equal(requests.export.length,0);
  el("crop-done").click();await tick();assert.equal(requests.preview.length,1);
});
test("Rotate-only export is explicit and cancellation or source changes do not publish an edit",async()=>{
  const {el,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  el("nav-crop").click();await tick();
  for(let i=0;i<4;i++)el("rotate-video-right").click();
  assert.equal(el("video-preview").style.transform,undefined);
  assert.equal(el("crop-done").disabled,true);
  el("rotate-video-right").click();el("rotate-video-right").click();
  assert.equal(el("crop-done").disabled,false);
  const originalExport=window.soleus.media.exportVideo;
  window.soleus.media.exportVideo=async request=>{requests.export.push(request);return {canceled:true};};
  el("crop-export").click();await tick();
  assert.equal(requests.export.length,1);
  assert.equal(requests.export[0].rotation.degrees,180);
  assert.equal(requests.export[0].rotation.rect,null);
  assert.equal(window.soleusMediaLibrary.list("edited").length,0);
  assert.equal(el("video-preview").style.transform,"translate(-50%, -50%) rotate(180deg)");
  window.soleus.media.exportVideo=originalExport;
  el("crop-export").click();await tick();
  assert.equal(requests.export.length,2);
  assert.equal(requests.preview.length,0);
  el("import-button").click();await tick();
  el("media-bin-list").children[1].click();await tick();
  assert.equal(el("video-preview").style.transform,undefined);
  assert.equal(el("crop-done").disabled,true);
});
test("Rotation-only Done publishes once, and reopening the source restores its editable draft",async()=>{
  const {el,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  el("nav-crop").click();await tick();
  el("rotate-video-right").click();
  assert.equal(requests.preview.length,0);
  el("crop-done").click();await tick();
  assert.deepEqual([requests.preview.length,requests.preview[0].degrees,requests.preview[0].rect],[1,90,null]);
  assert.equal(window.soleusMediaLibrary.list("edited").length,1);
  assert.equal(el("video-preview").src,"file:///media/one.mp4");
  el("crop-done").click();await tick();assert.equal(requests.preview.length,1);
  el("nav-trimmer").click();await tick();
  assert.equal(el("video-preview").style.transform,undefined);
  el("nav-crop").click();await tick();
  assert.equal(el("video-preview").src,"file:///media/one.mp4");
  assert.equal(el("video-preview").style.transform,"translate(-50%, -50%) rotate(90deg)");
  assert.equal(el("crop-done").classList.contains("crop-done-saved"),true);
});
test("The header, favicon and window use the supplied PNG rather than the old SVG",()=>{
  const {document}=fixture();
  const img=document.querySelector(".brand-mark img");
  assert.equal(img.getAttribute("src"),"../../resources/soleus-icon.png");
  assert.equal(document.querySelector('link[rel="icon"]').getAttribute("href"),"../../resources/soleus-icon.png");
  const icon=fs.readFileSync(path.join(__dirname,"../resources/soleus-icon.png"));
  assert.equal(require("node:crypto").createHash("sha256").update(icon).digest("hex"),"1aeacb77b6676b0da3dca46263de81acd31abb63bddd79a97df64782a20da997");
  assert.match(fs.readFileSync(path.join(__dirname,"../src/main/index.js"),"utf8"),/icon: path.join\(__dirname, "..\/..\/resources\/soleus-icon.png"\)/);
});
test("Rotation Apply to waits for batch confirmation and preserves the original",async()=>{
  const {el,window,requests}=fixture();
  el("empty-import-button").click();await tick();
  el("import-button").click();await tick();
  el("nav-crop").click();await tick();
  el("rotate-video-left").click();
  el("crop-apply-to").click();await tick();
  assert.equal(requests.preview.length,0);
  assert.equal(window.soleusMediaLibrary.list("edited").length,0);
  el("crop-batch-select-all").click();
  el("crop-batch-apply").click();await tick();
  assert.equal(requests.preview.length,2);
  assert.ok(requests.preview.every(r=>r.kind==="rotate"&&r.degrees===270&&r.rect===null));
  assert.equal(window.soleusMediaLibrary.list("edited").length,2);
  assert.equal(requests.export.length,0);
});
test("Media category icons are consistent, page headings are removed and Crop defaults to Free", async () => {
  const { el, document } = fixture();
  assert.equal(document.querySelector(".page-heading"), null);
  for (const prefix of ["editor-media", "merge-media", "crop-batch"]) {
    for (const category of ["imported", "edited"]) {
      const button = el(prefix + "-" + category);
      assert.ok(button.querySelector(".media-tab-icon").querySelector("svg"), prefix + category);
    }
  }
  el("empty-import-button").click(); await tick();
  el("nav-crop").click(); await tick();
  const free = document.querySelector('[data-ratio="free"]');
  assert.equal(free.getAttribute("aria-pressed"), "true");
  assert.equal(el("crop-rect").classList.contains("ratio-locked"), false);
  document.querySelector('[data-ratio="source"]').click();
  assert.equal(el("crop-rect").classList.contains("ratio-locked"), true);
  el("crop-reset").click();
  assert.equal(free.getAttribute("aria-pressed"), "true");
  el("nav-merge").click(); el("nav-trimmer").click();
  assert.equal(document.querySelector(".page-heading"), null);
});

test("Trim quality choices and navigation actions show consistent icons with improved contrast styling",()=>{
  const {el,document}=fixture();
  for(const id of ["trim-quality-copy","distance-quality-copy","split-quality-copy",
                   "trim-quality-exact","distance-quality-exact","split-quality-exact",
                   "distance-back-button","split-back-button","change-video-button","cancel-button"]){
    assert.ok(el(id).querySelector(".soleus-icon"),id+" should have an SVG icon");
  }
  for(const id of ["trim-quality-copy","distance-quality-copy","split-quality-copy"]){
    assert.ok(el(id).closest("label").querySelector(".soleus-icon"),id+" icon should be inside its option");
  }
  for(const id of ["trim-quality-exact","distance-quality-exact","split-quality-exact"]){
    assert.ok(el(id).closest("label").querySelector(".soleus-icon"),id+" icon should be inside its option");
  }
  const css=fs.readFileSync(path.join(__dirname,"../src/renderer/styles/main.css"),"utf8");
  assert.match(css,/background[^;]*#07060c/i);
  assert.match(css,/editor-panel[^\{]*\{[^}]*#59456e/s);
  assert.match(css,/trim-quality-option-icon/);
});

test("Moving a crop shows independent center guides, snaps, releases, and respects the magnet toggle", async () => {
  const { el, document } = fixture();
  el("empty-import-button").click(); await tick();
  el("nav-crop").click(); await tick();
  const set = (id, value) => { el(id).value = String(value); el(id).fire("input"); };
  set("crop-width", 960); set("crop-height", 540);
  const box = el("crop-rect");
  const overlay = box.closest(".crop-overlay");
  const size = overlay.getBoundingClientRect();
  const move = (x, y) => box.fire("pointermove", {pointerId:1,clientX:x * size.width / 1920,clientY:y * size.height / 1080});
  box.fire("pointerdown",{button:0,pointerId:1,clientX:0,clientY:0});
  move(470,100);
  assert.equal(el("crop-x").value,"480");
  assert.equal(el("crop-center-x").hidden,false);
  assert.equal(el("crop-center-y").hidden,true);
  move(470,264);
  assert.equal(el("crop-y").value,"270");
  assert.equal(el("crop-center-y").hidden,false);
  move(650,450);
  assert.equal(el("crop-center-x").hidden,true);
  assert.equal(el("crop-center-y").hidden,true);
  move(470,264);
  box.fire("pointerup",{pointerId:1});
  assert.equal(el("crop-center-x").hidden,true);
  assert.equal(el("crop-center-y").hidden,true);
  el("crop-magnet").click();
  assert.equal(el("crop-magnet").getAttribute("aria-pressed"),"false");
  set("crop-x",0);set("crop-y",0);
  box.fire("pointerdown",{button:0,pointerId:1,clientX:0,clientY:0});
  move(470,264);
  assert.equal(el("crop-x").value,"470");
  assert.equal(el("crop-y").value,"264");
  assert.equal(el("crop-center-x").hidden,true);
  assert.equal(el("crop-center-y").hidden,true);
  box.fire("pointercancel",{pointerId:1});
});

test("Symmetric resize opens beside its control, shows the active mode and resizes around the fixed center", async () => {
  const {el,document}=fixture();
  el("empty-import-button").click();await tick();
  el("nav-crop").click();await tick();
  const set=(id,value)=>{el(id).value=String(value);el(id).fire("input");};
  set("crop-x",480);set("crop-y",270);set("crop-width",960);set("crop-height",540);
  el("crop-symmetry").click();
  assert.equal(el("crop-symmetry-menu").hidden,false);
  const both=document.querySelector('[data-symmetry="both"]');
  el("crop-symmetry-menu").fire("click",{target:both});
  assert.equal(el("crop-symmetry").getAttribute("aria-pressed"),"true");
  assert.equal(both.getAttribute("aria-pressed"),"true");
  assert.equal(both.classList.contains("selected"),true);
  assert.equal(el("crop-symmetry-menu").hidden,true);
  const css=fs.readFileSync(path.join(root,"styles/editor.css"),"utf8");
  assert.match(css,/\.crop-symmetry-menu\{[^}]*right:calc\(100% \+ 7px\)[^}]*top:50%/);
  assert.match(css,/#editor \.crop-symmetry-menu button\[aria-pressed="true"\][^}]*background:#49336b/);
  const box=el("crop-rect"),overlay=box.closest(".crop-overlay"),bounds=overlay.getBoundingClientRect();
  const handle=document.querySelector('[data-handle="se"]');
  box.fire("pointerdown",{button:0,pointerId:1,clientX:0,clientY:0,target:handle});
  box.fire("pointermove",{pointerId:1,clientX:50*bounds.width/1920,clientY:50*bounds.height/1080});
  assert.equal(el("crop-x").value,"430");
  assert.equal(el("crop-y").value,"220");
  assert.equal(el("crop-width").value,"1060");
  assert.equal(el("crop-height").value,"640");
  box.fire("pointerup",{pointerId:1});
});
test("Apply to selects across both categories, blocks incompatible targets, copies exact crop settings and reports partial failures", async () => {
  const {el,document,window,files,requests}=fixture();
  el("empty-import-button").click(); await tick(); el("import-button").click(); await tick();
  const bad={...files[1],path:"/media/small.mp4",fileUrl:"file:///media/small.mp4",name:"small.mp4",streams:[{...files[1].streams[0],width:320,height:240}]};
  window.soleusMediaLibrary.import([bad]);
  const trimmed={...files[0],path:"/tmp/one_trimmed_1.mp4",fileUrl:"file:///tmp/one_trimmed_1.mp4",name:"one_trimmed_1.mp4",editKind:"trim",editVersion:1};
  window.soleusMediaLibrary.addEdit(trimmed);
  el("nav-crop").click(); await tick();
  document.querySelector('[data-ratio="1:1"]').click();
  document.querySelector('[data-fill="black"]').click();
  document.querySelector('[data-fill-position="center"]').click();
  el("crop-apply-to").click(); await tick();
  assert.equal(el("crop-batch-dialog").open,true);
  const rows=()=>el("crop-batch-list").children;
  assert.equal(rows().length,3);
  const small=rows()[2].querySelector("input");
  assert.equal(small.disabled,true);
  assert.match(rows()[2].textContent,/does not fit/);
  el("crop-batch-select-all").click();
  assert.equal(rows()[0].querySelector("input").checked,true);
  assert.equal(rows()[1].querySelector("input").checked,true);
  assert.equal(small.checked,false);
  el("crop-batch-edited").click();
  const editedInput=rows()[0].querySelector("input");
  editedInput.checked=true;editedInput.fire("change");
  assert.match(el("crop-batch-count").textContent,/3 selected/);
  el("crop-batch-imported").click();
  assert.equal(rows()[0].querySelector("input").checked,true);
  assert.equal(window.soleusMediaLibrary.filter,"imported");
  const create=window.soleus.media.createEditPreview;
  window.soleus.media.createEditPreview=async request=>{
    if(request.inputPath===files[1].path){requests.preview.push(request);throw Error("Fixture input failed");}
    return create(request);
  };
  el("crop-batch-apply").click();await tick();await tick();
  assert.equal(requests.preview.length,3);
  assert.deepEqual(requests.preview.map(r=>r.inputPath),[files[0].path,files[1].path,trimmed.path]);
  for(const request of requests.preview){
    assert.equal(request.rect.x,420);assert.equal(request.rect.y,0);
    assert.equal(request.rect.width,1080);assert.equal(request.rect.height,1080);
    assert.equal(request.rect.fill,"black");assert.equal(request.rect.center,true);
  }
  assert.match(el("crop-batch-status").textContent,/2 saved.*1 failed/);
  assert.match(rows()[1].textContent,/Fixture input failed/);
  assert.equal(window.soleusMediaLibrary.list("edited").length,3);
  assert.equal(el("crop-done").classList.contains("crop-done-saved"),true);
  el("crop-batch-cancel").click();
  assert.equal(el("crop-batch-dialog").open,false);
  assert.equal(el("nav-merge").disabled,false);
  el("crop-done").click(); await tick();
  assert.equal(requests.preview.length,3); // no duplicate from Done after batch
  el("nav-merge").click();el("merge-media-edited").click();
  assert.equal(el("merge-media-list").children.length,3);
});

test("Apply to can stop after the active video and preserves completed results without touching unprocessed clips",async()=>{
  const {el,document,window,requests}=fixture();
  el("empty-import-button").click();await tick();el("import-button").click();await tick();
  el("nav-crop").click();await tick();
  document.querySelector('[data-ratio="1:1"]').click();
  el("crop-apply-to").click();await tick();
  el("crop-batch-select-all").click();
  const create=window.soleus.media.createEditPreview;
  let finish;
  window.soleus.media.createEditPreview=request=>new Promise(resolve=>{finish=()=>resolve(create(request));});
  el("crop-batch-apply").click();await tick();
  assert.equal(el("crop-batch-close").disabled,true);
  assert.equal(el("nav-merge").disabled,true);
  el("crop-batch-dialog").fire("cancel");
  assert.equal(el("crop-batch-dialog").open,true);
  el("crop-batch-cancel").click();
  assert.match(el("crop-batch-status").textContent,/Stopping after/);
  finish();await tick();await tick();
  assert.equal(requests.preview.length,1);
  assert.equal(window.soleusMediaLibrary.list("edited").length,1);
  assert.match(el("crop-batch-status").textContent,/1 saved.*1 not processed/);
  el("crop-batch-close").click();
  assert.equal(el("crop-batch-dialog").open,false);
  assert.equal(el("nav-merge").disabled,false);
});

test("Media deletion confirms, keeps sources and edits independent, removes duplicated timeline instances and restores selection",async()=>{
  const {el,document,window,files,requests}=fixture();
  const library=window.soleusMediaLibrary;
  el("empty-import-button").click();await tick();
  el("import-button").click();await tick();
  const firstDelete=()=>el("media-bin-list").children[0].querySelector(".media-delete-button");
  assert.equal(firstDelete().disabled,false);
  firstDelete().click();
  assert.equal(el("media-delete-dialog").open,true);
  assert.match(el("media-delete-impact").textContent,/original file on disk will not be deleted/);
  el("media-delete-no").click();
  assert.equal(requests.remove.length,0);
  assert.equal(library.list("imported").length,2);
  el("nav-crop").click();await tick();
  document.querySelector('[data-ratio="1:1"]').click();
  el("crop-done").click();await tick();
  const edited=library.list("edited")[0];
  el("nav-merge").click();
  const first=el("merge-media-list").children[0];
  first.querySelector(".merge-add").click();first.querySelector(".merge-add").click();
  el("merge-media-list").children[1].querySelector(".merge-add").click();
  assert.equal(el("merge-track").children.length,3);
  first.querySelector(".media-delete-button").click();
  assert.match(el("media-delete-impact").textContent,/removes 2 clips/);
  el("media-delete-yes").click();await tick();
  assert.deepEqual(requests.remove,[files[0].path]);
  assert.equal(requests.cleanup.length,0);
  assert.equal(library.list("imported").length,1);
  assert.equal(library.list("edited")[0],edited);
  assert.equal(el("merge-track").children.length,1);
  assert.equal(el("merge-media-list").children.length,1);
  el("nav-trimmer").click();await tick();
  assert.equal(el("video-preview").src,files[1].fileUrl);
  el("editor-media-edited").click();
  el("media-bin-list").children[0].click();
  firstDelete().click();el("media-delete-yes").click();await tick();
  assert.deepEqual(requests.cleanup,[edited.path]);
  assert.equal(library.list("edited").length,0);
  assert.equal(el("video-preview").src,files[1].fileUrl);
  el("editor-media-imported").click();firstDelete().click();el("media-delete-yes").click();await tick();
  assert.equal(library.list("imported").length,0);
  assert.equal(el("editor").hidden,true);
  assert.equal(el("empty-state").hidden,false);
  assert.equal(el("video-preview").src,undefined);
  el("nav-crop").click();assert.equal(el("empty-state").hidden,false);
  el("nav-trimmer").click();assert.equal(el("empty-state").hidden,false);
  el("nav-merge").click();assert.equal(el("merge-track").querySelectorAll(".merge-clip").length,0);
});

test("a failed deletion leaves the selection and catalogue unchanged and can be cancelled",async()=>{
  const {el,window,files}=fixture();
  el("empty-import-button").click();await tick();
  window.soleus.media.removeMedia=async()=>{throw Error("Cannot remove this file");};
  el("media-bin-list").children[0].querySelector(".media-delete-button").click();
  el("media-delete-yes").click();await tick();
  assert.equal(el("media-delete-dialog").open,true);
  assert.equal(el("media-delete-error").hidden,false);
  assert.match(el("media-delete-error").textContent,/Cannot remove/);
  assert.equal(window.soleusMediaLibrary.list("imported").length,1);
  assert.equal(el("video-preview").src,files[0].fileUrl);
  el("media-delete-no").click();assert.equal(el("media-delete-dialog").open,false);
});

test("Trim quality is synchronized across Inspector, Equal Split and By Distance and reaches each media operation",async()=>{
 const {el,requests}=fixture();el("empty-import-button").click();await tick();
 el("trim-quality-exact").checked=true;el("trim-quality-exact").fire("change");
 for(const p of ["trim","distance","split"]){assert.equal(el(p+"-quality-exact").checked,true);assert.equal(el(p+"-quality-copy").checked,false);}
 assert.match(el("trim-quality-note").textContent,/re-encodes/i);
 el("export-button").click();await tick();assert.equal(requests.trim[0].quality,"exact");
 el("stream-options-button").click();el("open-split-tool").click();assert.equal(el("split-quality-exact").checked,true);
 el("split-seconds").value="3";el("split-video-button").click();await tick();assert.equal(requests.split[0].quality,"exact");
 el("split-back-button").click();el("open-distance-tool").click();
 el("distance-start").value="1";el("distance-start").fire("input");
 el("distance-end").value="1";el("distance-end").fire("input");
 assert.equal(el("distance-quality-exact").checked,true);
 el("distance-apply-to").click();await tick();assert.equal(el("crop-batch-dialog").open,true);
 el("crop-batch-select-all").click();el("crop-batch-apply").click();await tick();await tick();
 assert.equal(requests.preview.length,1);assert.equal(requests.preview[0].quality,"exact");el("crop-batch-close").click();
});

test("distance trim sets current keep range, batch computes separately and allows selection across categories",async()=>{
  const {el,window,files,requests}=fixture();
  files[1].duration=15;
  el("empty-import-button").click();await tick();
  el("import-button").click();await tick();
  const short={...files[0],path:"/media/short.mp4",fileUrl:"file:///media/short.mp4",name:"short.mp4",duration:7};
  window.soleusMediaLibrary.import([short]);
  const edited={...files[0],path:"/tmp/long.mp4",fileUrl:"file:///tmp/long.mp4",name:"long.mp4",editKind:"crop",duration:20};
  window.soleusMediaLibrary.addEdit(edited);
  el("stream-options-button").click();el("open-distance-tool").click();
  assert.equal(el("distance-config-panel").hidden,false);
  assert.equal(el("split-config-panel").hidden,true);
  const set=(id,v)=>{el(id).value=String(v);el(id).fire("input");};
  assert.equal(el("distance-set-range").disabled,true);
  set("distance-start",5);set("distance-end",3);
  assert.match(el("distance-durations").textContent,/8 s \/ 2 s/);
  el("distance-set-range").click();
  assert.equal(el("start-seconds").value,"5");assert.equal(el("end-seconds").value,"7");
  assert.equal(el("stream-options-panel").hidden,true);
  assert.equal(requests.preview.length,0);
  el("stream-options-button").click();el("open-distance-tool").click();
  el("distance-apply-to").click();await tick();
  assert.equal(el("crop-batch-dialog").open,true);
  assert.match(el("crop-batch-title").textContent,/Apply trim/);
  const rows=()=>el("crop-batch-list").children;
  assert.equal(rows()[2].querySelector("input").disabled,true);
  assert.match(rows()[2].textContent,/no usable video/);
  el("crop-batch-select-all").click();el("crop-batch-edited").click();
  el("crop-batch-select-all").click();
  assert.match(el("crop-batch-count").textContent,/3 selected/);
  el("crop-batch-apply").click();await tick();await tick();
  assert.deepEqual(requests.preview.map(r=>[r.inputPath,r.start,r.end,r.mode]),[
    [files[0].path,5,7,"keep"],[files[1].path,5,12,"keep"],[edited.path,5,17,"keep"]
  ]);
  assert.match(el("crop-batch-status").textContent,/3 saved.*0 failed/);
  el("crop-batch-close").click();
  assert.equal(el("trim-done").classList.contains("crop-done-saved"),true);
  el("trim-done").click();await tick();assert.equal(requests.preview.length,3);
  el("editor-media-edited").click();
  const result=el("media-bin-list").children[1].querySelector(".media-delete-button");
  assert.equal(result.disabled,false);
  result.click();el("media-delete-yes").click();await tick();
  assert.equal(el("trim-done").classList.contains("crop-done-saved"),false);
  el("trim-done").click();await tick();assert.equal(requests.preview.length,4);
  set("distance-start",-1);assert.equal(el("distance-apply-to").disabled,true);
  set("distance-start",12);assert.equal(el("distance-set-range").disabled,true);
  assert.equal(el("distance-apply-to").disabled,false);
});

const audioTick=()=>new Promise(resolve=>setTimeout(resolve,160));
test("Trim duration includes milliseconds and all preview speed controls share playback-only state",async()=>{
  const {el,context,requests}=fixture();
  el("empty-import-button").click();await tick();
  vm.runInContext("setRange(2.123,7.456)",context);
  assert.equal(el("clip-duration").textContent,"00:00:05.333");
  const ids=["video-preview","selection-preview-video","merge-video","audio-video"];
  el("video-preview-speed").click();assert.equal(el("video-preview-speed-menu").hidden,false);
  const two=el("video-preview-speed-menu").querySelectorAll("button").find(button=>button.dataset.speedRate==="2");
  two.click();
  assert.equal(el("video-preview-speed-menu").hidden,true);
  for(const id of ids){
    assert.equal(el(id+"-speed").textContent,"2×");assert.equal(el(id).playbackRate,2);assert.equal(el(id).defaultPlaybackRate,2);
    el(id).playbackRate=1;el(id).fire("loadedmetadata");assert.equal(el(id).playbackRate,2);
  }
  el("nav-audio").click();el("audio-video-speed").click();assert.equal(el("audio-video-speed-menu").hidden,false);
  el("nav-merge").click();assert.equal(el("audio-video-speed-menu").hidden,true);
  assert.equal(requests.audioExport.length,0);assert.equal(requests.preview.length,0);
});

test("Audio draft uses shared Media, preserves ordering and track selections, and exports only on demand",async()=>{
  const {el,files,requests,window}=fixture();
  for(const file of files)file.streams.push({type:"audio",codec:"aac",sampleRate:48000,channels:2,duration:9.25});
  files[1].streams.push({type:"audio",codec:"aac",sampleRate:48000,channels:2,duration:8.5,language:"eng"});
  el("empty-import-button").click();await tick();el("import-button").click();await tick();
  el("nav-merge").click();el("merge-media-list").children[0].querySelector(".merge-add").click();
  el("nav-audio").click();assert.equal(el("merge-workspace").hidden,true);assert.equal(el("audio-workspace").hidden,false);
  for(const row of el("audio-media-list").children)row.querySelector(".merge-add").click();
  assert.equal(el("audio-export").disabled,true);await audioTick();
  assert.equal(el("audio-duration").textContent,"00:00:18.500");assert.equal(el("audio-export").disabled,false);
  el("audio-track-select").value="1";el("audio-track-select").fire("change");await audioTick();
  assert.equal(el("audio-duration").textContent,"00:00:17.750");
  el("audio-left").click();el("audio-duplicate").click();await audioTick();
  const ordered=requests.audioInspect.at(-1).clips.map(clip=>[clip.path,clip.track]);
  assert.deepEqual(JSON.parse(JSON.stringify(ordered)),[["/media/two.mp4",1],["/media/two.mp4",1],["/media/one.mp4",0]]);
  assert.equal(requests.audioExport.length,0);
  el("audio-format").value="mp3";el("audio-format").fire("change");await audioTick();
  assert.equal(el("audio-convert-fields").hidden,false);assert.equal(el("audio-bitrate").value,"192");
  el("audio-bitrate").value="320";el("audio-bitrate").fire("change");await audioTick();
  el("nav-trimmer").click();assert.equal(el("audio-workspace").hidden,true);assert.equal(el("editor").hidden,false);
  el("nav-audio").click();await audioTick();assert.equal(el("audio-track").querySelectorAll(".merge-clip").length,3);
  assert.equal(el("audio-bitrate").value,"320");assert.equal(requests.audioExport.length,0);
  el("audio-export").click();await tick();
  assert.equal(requests.audioExport.length,1);assert.equal(requests.audioExport[0].settings.bitrate,320);
  assert.equal(requests.audioExport[0].settings.format,"mp3");
  assert.deepEqual(JSON.parse(JSON.stringify(requests.audioExport[0].clips.map(clip=>[clip.path,clip.track]))),JSON.parse(JSON.stringify(ordered)));
  assert.match(el("audio-message").textContent,/Audio converted/);
  assert.equal(window.soleusAudioUsage(files[1].path),2);
  el("audio-media-list").children[1].querySelector(".media-delete-button").click();
  assert.match(el("media-delete-impact").textContent,/2 clips from the Audio timeline/);
  el("media-delete-yes").click();await tick();assert.equal(el("audio-track").querySelectorAll(".merge-clip").length,1);
  el("nav-merge").click();assert.equal(el("audio-workspace").hidden,true);assert.equal(el("merge-track").querySelectorAll(".merge-clip").length,1);
});

test("Audio preflight rejects silent clips until explicitly included and ignores superseded checks",async()=>{
  const {el,files,window,requests}=fixture();
  files[0].streams.push({type:"audio",codec:"aac",duration:9});
  el("nav-audio").click();el("audio-import").click();await tick();el("audio-import").click();await tick();
  const inspect=window.soleus.media.inspectAudio;let resolveOld;
  window.soleus.media.inspectAudio=()=>new Promise(resolve=>{resolveOld=resolve;});
  el("audio-media-list").children[0].querySelector(".merge-add").click();await audioTick();
  window.soleus.media.inspectAudio=inspect;
  el("audio-media-list").children[1].querySelector(".merge-add").click();await audioTick();
  assert.equal(el("audio-export").disabled,true);resolveOld({ready:true,extension:".mp3",duration:99});await tick();
  assert.equal(el("audio-export").disabled,true);
  el("audio-format").value="mp3";el("audio-format").fire("change");await audioTick();
  assert.equal(el("audio-silence-row").hidden,false);assert.equal(el("audio-export").disabled,true);
  el("audio-silence").checked=true;el("audio-silence").fire("change");await audioTick();
  assert.equal(el("audio-export").disabled,false);
  let finish;window.soleus.media.extractAudio=request=>{requests.audioExport.push(request);return new Promise(resolve=>{finish=resolve;});};
  el("audio-export").click();assert.equal(el("nav-merge").disabled,true);assert.equal(el("audio-clear").disabled,true);
  requests.audioProgress({jobId:requests.audioExport[0].jobId,percent:30});assert.equal(el("audio-cancel").disabled,false);
  el("audio-cancel").click();assert.equal(requests.audioCancel.length,1);finish({canceled:true});await tick();
  assert.equal(el("nav-merge").disabled,false);assert.equal(el("audio-export").disabled,false);
});

test("Speech to Text keeps independent subtitle drafts and only transcribes/exports on explicit actions",async()=>{
  const {el,files,window,requests}=fixture();
  for(const file of files)file.streams.push({type:"audio",codec:"aac",sampleRate:48000,channels:2});
  el("nav-stt").click();await tick();
  assert.equal(el("stt-workspace").hidden,false);assert.equal(el("empty-state").hidden,true);
  el("stt-import").click();await tick();el("stt-import").click();await tick();
  for(const row of el("stt-media-list").children)row.querySelector(".merge-add").click();
  assert.equal(el("stt-queue").children.length,2);
  assert.equal(requests.sttTranscribe.length,0);assert.equal(requests.sttExport.length,0);
  el("stt-language").value="en";el("stt-language").fire("change");
  el("stt-scope").value="all";el("stt-scope").fire("change");
  el("stt-transcribe").click();await tick();
  assert.equal(requests.sttTranscribe.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(requests.sttTranscribe[0].items.map(x=>x.settings.language))),["fa","en"]);
  assert.equal(el("stt-cues").querySelectorAll(".stt-cue").length,2);
  el("stt-video").fire("loadedmetadata");el("stt-video").currentTime=1.5;el("stt-video").fire("timeupdate");
  assert.equal(el("stt-overlay").hidden,false);assert.equal(el("stt-overlay").textContent,"سلام دنیا");
  let row=el("stt-cues").querySelector(".stt-cue");const txt=row.querySelector("textarea");txt.value="Edited text";txt.fire("change");
  el("stt-offset").value="0.5";el("stt-shift").click();
  assert.equal(el("stt-cues").querySelector(".stt-cue").querySelector("input").value,"00:00:01.500");
  el("stt-copy-cues").click();
  el("stt-queue").children[0].click();
  assert.equal(el("stt-cues").querySelector(".stt-cue").querySelector("textarea").value,"Edited text");
  assert.equal(requests.sttExport.length,0);
  el("nav-audio").click();assert.equal(el("stt-workspace").hidden,true);assert.equal(el("audio-workspace").hidden,false);
  el("nav-stt").click();await tick();assert.equal(el("audio-workspace").hidden,true);
  assert.equal(el("stt-cues").querySelector(".stt-cue").querySelector("textarea").value,"Edited text");
  el("stt-video-speed").click();el("stt-video-speed-menu").querySelectorAll("button").find(b=>b.dataset.speedRate==="2").click();
  assert.equal(el("video-preview").playbackRate,2);
  el("stt-mode").value="soft";el("stt-mode").fire("change");assert.equal(el("stt-format").value,"mkv");
  assert.match(el("stt-mode-title").textContent,/No re-encode/);el("stt-export").click();await tick();
  assert.equal(requests.sttExport.length,1);assert.equal(requests.sttExport[0].settings.mode,"soft");assert.equal(requests.sttExport[0].items.length,2);
  assert.equal(requests.sttExport[0].items[0].cues[0].start,1500);
  el("stt-mode").value="burn";el("stt-mode").fire("change");assert.equal(el("stt-burn-fields").hidden,false);
  assert.match(el("stt-mode-title").textContent,/Video re-encode/i);assert.equal(requests.sttExport.length,1);
  el("stt-media-list").children[0].querySelector(".media-delete-button").click();
  assert.match(el("media-delete-impact").textContent,/Speech to Text draft/);el("media-delete-yes").click();await tick();
  assert.equal(window.soleusSttUsage(files[0].path),0);assert.equal(el("stt-queue").children.length,1);
  el("nav-merge").click();assert.equal(el("stt-workspace").hidden,true);assert.equal(el("merge-workspace").hidden,false);
});

test("Import and export subtitles without TinyASR; canceled batches preserve completed drafts",async()=>{
  const {el,window,requests,files}=fixture();files[0].streams.push({type:"audio",codec:"aac"});
  window.soleus.media.sttStatus=async()=>({ready:false,worker:false,models:false,directory:"D:/Soleus/Shared/tinyasr"});
  el("nav-stt").click();await tick();el("stt-import").click();await tick();el("stt-media-list").children[0].querySelector(".merge-add").click();
  assert.equal(el("stt-transcribe").disabled,true);
  el("stt-load-subtitle").click();await tick();
  assert.equal(el("stt-export").disabled,false);el("stt-export").click();await tick();
  assert.equal(requests.sttExport.length,1);assert.equal(requests.sttExport[0].items[0].cues[0].text,"Imported subtitle");
  window.soleus.media.sttStatus=async()=>({ready:true,worker:true,models:true,directory:"D:/Soleus/Shared/tinyasr"});
  el("stt-refresh").click();await tick();
  let finish;window.soleus.media.sttTranscribe=request=>{requests.sttTranscribe.push(request);return new Promise(resolve=>{finish=resolve;});};
  el("stt-transcribe").click();assert.equal(el("nav-audio").disabled,true);
  el("stt-cancel").click();assert.equal(requests.sttCancel.length,1);
  finish({results:[],canceled:true});await tick();
  assert.equal(el("nav-audio").disabled,false);assert.equal(el("stt-cues").querySelector(".stt-cue").querySelector("textarea").value,"Imported subtitle");
});
