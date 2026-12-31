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
  const documentHandlers={};
  class Element{
    constructor(tag,attrs={}){
      this.tagName=tag.toUpperCase();this.attrs={...attrs};this.children=[];this.handlers={};this._text="";
      this.className=attrs.class||"";this.id=attrs.id||"";this.hidden="hidden" in attrs;this.disabled="disabled" in attrs;
      this.checked="checked" in attrs;this.value=attrs.value||"";this.maxLength=Number(attrs.maxlength||0);
      this.dataset={};for(const [k,v] of Object.entries(attrs))if(k.startsWith("data-"))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,ch)=>ch.toUpperCase())]=v;
      this.style={setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}};
      this.currentTime=0;this.paused=true;this.readyState=1;this.videoWidth=1920;this.videoHeight=1080;this.duration=10;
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
    removeAttribute(k){delete this.attrs[k];}
    toggleAttribute(k,on){if(on===undefined)on=!(k in this.attrs);if(on)this.setAttribute(k,"");else this.removeAttribute(k);}
    addEventListener(type,fn){(this.handlers[type]||=[]).push(fn);}
    removeEventListener(type,fn){this.handlers[type]=(this.handlers[type]||[]).filter(v=>v!==fn);}
    fire(type,extra={}){const event={type,target:this,currentTarget:this,preventDefault(){},stopImmediatePropagation(){},...extra};for(const fn of this.handlers[type]||[])fn(event);}
    click(){if(!this.disabled)this.fire("click");}
    pause(){this.paused=true;}
    async play(){this.paused=false;this.fire("play");}
    load(){}
    setPointerCapture(){}
    getBoundingClientRect(){return {left:0,top:0,width:600,height:360,right:600,bottom:360};}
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
    createElement:tag=>new Element(tag),
    getElementById:id=>tree.querySelector("#"+id),
    querySelector:s=>tree.querySelector(s),querySelectorAll:s=>tree.querySelectorAll(s),
    addEventListener(type,fn){(documentHandlers[type]||=[]).push(fn);},
    dispatchEvent(event){for(const fn of documentHandlers[event.type]||[])fn(event);},
    async exitFullscreen(){this.fullscreenElement=null;this.dispatchEvent({type:"fullscreenchange"});}
  };
  const el=id=>document.getElementById(id);
  el("preview-card").requestFullscreen=async()=>{document.fullscreenElement=el("preview-card");document.dispatchEvent({type:"fullscreenchange"});};
  const files=["one","two"].map(name=>({name:name+".mp4",path:"/media/"+name+".mp4",fileUrl:"file:///media/"+name+".mp4",size:5000000,duration:10,streams:[{type:"video",codec:"h264",width:1920,height:1080,frameRate:"30/1"}]}));
  const requests={trim:[],split:[],crop:[],preview:[]};
  let sourceIndex=0;
  const window={soleusEditorThumbnails:file=>{
    const thumb=document.createElement("span");thumb.className="media-bin-thumb";thumb.setAttribute("data-url",file.fileUrl);return thumb;
  },soleus:{versions:{electron:"test",chrome:"test"},media:{
    selectAndProbeVideo:async()=>({file:files[sourceIndex++],canceled:false}),
    inspectCrop:async()=>({supported:true,codec:"h264",width:1920,height:1080}),
    createCropPreview:async request=>{requests.preview.push(request);return {fileUrl:"file:///tmp/cropped.mp4",width:request.rect.width,height:request.rect.height};},
    trimVideo:async request=>{requests.trim.push(request);return {canceled:false,outputPath:"/out.mp4",size:1234};},
    splitVideo:async request=>{requests.split.push(request);return {canceled:true};},
    cropVideo:async request=>{requests.crop.push(request);return {canceled:false,outputPath:"/crop.mp4",width:request.rect.width,height:request.rect.height,size:1234};},
    onTrimProgress:()=>()=>{}
  }}};
  const context=vm.createContext({document,window,crypto,CustomEvent:class{constructor(type,options={}){this.type=type;Object.assign(this,options);}},ResizeObserver:class{observe(){}},setTimeout,clearTimeout,setInterval,clearInterval});
  for(const script of ["renderer.js","crop.js"])vm.runInContext(fs.readFileSync(path.join(root,"scripts",script),"utf8"),context,{filename:script});
  return {el,document,window,context,requests};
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
  assert.equal(window.soleusEditDraft.crop.width,1080);
  assert.equal(el("video-preview").src,"file:///tmp/cropped.mp4");
  el("fullscreen-button").click();await tick();assert.equal(document.fullscreenElement,el("preview-card"));
  el("fullscreen-button").click();await tick();assert.equal(document.fullscreenElement,null);
});
