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
  const requests={trim:[],split:[],crop:[],preview:[],merge:[]};
  let sourceIndex=0;
  const window={addEventListener(){},soleusMergeSequence:require("../src/renderer/scripts/merge-sequence"),soleusMergeInspector:require("../src/renderer/scripts/merge-inspector"),soleusEditorThumbnails:file=>{
    const thumb=document.createElement("span");thumb.className="media-bin-thumb";thumb.setAttribute("data-url",file.fileUrl);return thumb;
  },soleus:{versions:{electron:"test",chrome:"test"},media:{
    importMergeVideos:async()=>({files:[files[sourceIndex++]].filter(Boolean),errors:[],canceled:false}),
    inspectCrop:async inputPath=>{const file=window.soleusMediaLibrary.get(inputPath);return {supported:true,codec:"h264",width:file.streams[0].width,height:file.streams[0].height};},
    createEditPreview:async request=>{
      requests.preview.push(request);const source=window.soleusMediaLibrary.get(request.inputPath),n=requests.preview.length;
      const name=source.name.replace(".mp4","")+"_"+request.kind+"_"+n+".mp4";
      return {...source,name,path:"/tmp/"+name,fileUrl:"file:///tmp/"+name,editKind:request.kind,sourcePath:source.path,
        duration:request.kind==="trim"?request.end-request.start:source.duration,
        streams:source.streams.map(stream=>request.kind==="crop"?{...stream,width:request.rect.width,height:request.rect.height}:stream)};
    },
    inspectMerge:async clips=>{requests.merge.push(clips);return {sources:[],issues:[],canCopy:true,copy:{},limitations:[]};},
    trimVideo:async request=>{requests.trim.push(request);return {canceled:false,outputPath:"/out.mp4",size:1234};},
    splitVideo:async request=>{requests.split.push(request);return {canceled:true};},
    cropVideo:async request=>{requests.crop.push(request);return {canceled:false,outputPath:"/crop.mp4",width:request.rect.width,height:request.rect.height,size:1234};},
    onTrimProgress:()=>()=>{}
  }}};
  windowRef=window;
  const context=vm.createContext({document,window,crypto,CustomEvent:class{constructor(type,options={}){this.type=type;Object.assign(this,options);}},ResizeObserver:class{observe(){}},setTimeout,clearTimeout,setInterval,clearInterval});
  for(const script of ["media-library.js","renderer.js","crop-layout.js","crop.js","merge.js"])vm.runInContext(fs.readFileSync(path.join(root,"scripts",script),"utf8"),context,{filename:script});
  return {el,document,window,context,requests,files};
}

test("Trim/Crop visual panels retain all existing controls and place export actions outside the Inspector scrolling body",()=>{
  const {el,document}=fixture();
  assert.equal(el("media-bin").closest(".editor-media-panel").tagName,"ASIDE");
  assert.ok(el("video-preview").closest(".editor-preview-panel"));
  assert.ok(el("inspector-details").closest(".editor-inspector-scroll"));
  for(const id of ["start-hours","end-hours","timeline-track","mark-in-button","stream-options-button","split-video-button","preview-range-button"])assert.ok(el(id).closest(".editor-timeline-panel"),id);
  for(const id of ["export-button","progress-card","crop-done","crop-export","crop-resolution"])assert.ok(el(id).closest(".editor-inspector-actions"),id);
  assert.ok(el("crop-controls").closest(".editor-inspector-scroll"));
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
  assert.match(el("media-bin-list").textContent,/No edited videos/);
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
