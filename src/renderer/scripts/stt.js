/* Speech to Text: independent per-video subtitle drafts, no automatic encoding. */
(()=>{
  "use strict";
  const el=id=>$("stt-"+id),workspace=el("workspace"),nav=$("nav-stt");
  const otherNav=["nav-trimmer","nav-crop","nav-merge","nav-audio"].map($);
  const api=window.soleus.media,subs=window.soleusSubtitles,player=el("video"),preview=el("preview");
  const setAudioPreviewHidden=hidden=>{const placeholder=el("audio-preview");if(placeholder)placeholder.hidden=hidden;};
  const MAX_FILES=50,PAGE_SIZE=100,sequence=window.soleusMergeSequence;
  let queue=[],selected=null,active=false,busy=false,jobId=null,installState=null,installToken=0,cancelRequested=false,page=0,search="",playerLoaded="";
  const current=()=>queue.find(item=>item.id===selected);
  const targets=()=>el("scope").value==="all"?queue:(current()?[current()]:[]);
  const hasVideo=file=>!!file?.streams?.some(stream=>stream.type==="video"&&!stream.attachedPic);
  const tracks=file=>(file?.streams||[]).filter(s=>s.type==="audio");
  const duration=item=>Math.round(Number(item.file.duration)*1000);
  const text=(id,value)=>{el(id).textContent=value;};
  const msg=(value,error=false)=>{text("message",value);el("message").hidden=!value;el("message").dataset.error=String(error);};
  function node(tag,cls,value){const item=document.createElement(tag);if(cls)item.className=cls;if(value!==undefined)item.textContent=value;return item;}
  function button(label,cls,title,action){const item=node("button",cls,label);item.type="button";item.title=title;item.setAttribute("aria-label",title);item.addEventListener("click",action);return item;}
  function options(select,entries,fallback){const before=select.value;select.replaceChildren(...entries.map(([value,label])=>{const opt=node("option","",label);opt.value=String(value);return opt;}));select.value=entries.some(([v])=>String(v)===before)?before:String(fallback);}
  function sourceFiles(){return mediaLibrary.list().filter(file=>Number(file.duration)>0&&file.streams.some(stream=>stream.type==="audio"||stream.type==="video"&&!stream.attachedPic));}
  function renderMedia(){
    syncMediaFilter("stt-media");const list=el("media-list"),files=sourceFiles();list.replaceChildren();text("media-count",files.length+(files.length===1?" file":" files"));
    if(!files.length)list.append(node("p","shared-media-empty",mediaEmptyMessage()));
    for(const file of files){
      const row=node("div","merge-media-row"),thumb=window.soleusEditorThumbnails(file),label=node("div","audio-media-label");
      thumb.classList.add("merge-thumb");label.append(node("strong","",file.name),node("small","",mediaRowDetails(file)),node("small","",tracks(file).length?tracks(file).length+" audio track(s)":"No audio · subtitles can be imported"));
      const exists=queue.some(item=>item.file.path===file.path),add=button(exists?"✓":"+","merge-add",exists?"Select "+file.name:"Add "+file.name,()=>addFile(file));add.disabled=busy;
      row.append(thumb,label,add,makeMediaDeleteButton(file,busy));row.addEventListener("dblclick",e=>{if(!e.target.closest(".merge-add,.media-delete-button"))addFile(file);});
      row.draggable=!busy;row.addEventListener("dragstart",event=>{if(!busy){event.dataTransfer.effectAllowed="copy";event.dataTransfer.setData("application/x-soleus-stt",file.path);}});
      list.append(row);
    }
    list.scrollTop=mediaLibrary.scrollPosition();
  }
  bindMediaFilter("stt-media");mediaLibrary.subscribe(()=>{if(active)renderMedia();});
  el("media-list").addEventListener("scroll",()=>{if(active)mediaLibrary.setScrollPosition(el("media-list").scrollTop);});
  function addFile(file){
    if(busy||!mediaLibrary.get(file.path))return;
    const existing=queue.find(item=>item.file.path===file.path);
    if(existing){select(existing.id);renderMedia();return;}
    if(queue.length>=MAX_FILES)return msg("Queue limit: "+MAX_FILES+" media items.",true);
    const item={id:crypto.randomUUID(),file,track:0,language:"fa",cues:[],state:"ready"};queue.push(item);
    select(item.id);renderMedia();
  }
  function select(id){if(busy||!queue.some(item=>item.id===id))return;selected=id;page=0;search="";el("search").value="";loadPlayer();render();}
  el("queue").addEventListener("dragover",e=>{if(!busy)e.preventDefault();});
  el("queue").addEventListener("drop",e=>{if(busy)return;e.preventDefault();const file=mediaLibrary.get(e.dataTransfer.getData("application/x-soleus-stt"));if(file)addFile(file);});
  function renderQueue(){
    const list=el("queue");list.replaceChildren();text("queue-count",queue.length+(queue.length===1?" item":" items"));
    if(!queue.length)list.append(node("div","stt-empty","Drop media here or use + in Media."));
    for(const item of queue){
      const card=button("","stt-queue-card"+(item.id===selected?" selected":""),"Select "+item.file.name,()=>select(item.id));
      card.dataset.id=item.id;card.disabled=busy;card.setAttribute("aria-pressed",String(item.id===selected));
      card.addEventListener("contextmenu",event=>{event.preventDefault();if(!busy){select(item.id);openQueueMenu(event.clientX,event.clientY);}});
      const thumb=window.soleusEditorThumbnails(item.file);thumb.classList.add("merge-thumb");
      const label=node("div");label.append(node("strong","",item.file.name),node("small","",subs.time(duration(item))+" · "+(item.language==="fa"?"FA":"EN")),node("small","",item.cues.length?item.cues.length+" cues":item.state==="no-speech"?"No speech found":item.state==="error"?"Needs attention":"No subtitles"));
      card.append(thumb,label);list.append(card);
    }
    text("duration",subs.time(queue.reduce((n,item)=>n+duration(item),0)));
  }
  const queueMenu=el("context-menu");
  function closeQueueMenu(){queueMenu.hidden=true;}
  function openQueueMenu(x,y){
    const index=queue.findIndex(item=>item.id===selected);if(index<0)return;
    queueMenu.querySelector('[data-action="left"]').disabled=index<=0;
    queueMenu.querySelector('[data-action="right"]').disabled=index>=queue.length-1;
    queueMenu.querySelector('[data-action="duplicate"]').disabled=queue.length>=MAX_FILES;
    queueMenu.querySelector('[data-action="remove"]').disabled=false;
    queueMenu.hidden=false;
    const bounds=queueMenu.getBoundingClientRect();
    queueMenu.style.left=Math.max(8,Math.min(x,window.innerWidth-bounds.width-8))+"px";
    queueMenu.style.top=Math.max(8,Math.min(y,window.innerHeight-bounds.height-8))+"px";
    queueMenu.querySelector('[data-action="duplicate"]').focus();
  }
  function moveQueue(id,to){if(busy||!sequence.move(queue,id,to))return;selected=id;loadPlayer();render();}
  function duplicateQueue(){
    if(busy||queue.length>=MAX_FILES)return;
    const source=current(),index=queue.findIndex(item=>item.id===selected);if(!source||index<0)return;
    const copy={...source,id:crypto.randomUUID(),cues:source.cues.map(cue=>({...cue}))};
    queue.splice(index+1,0,copy);selected=copy.id;loadPlayer();render();
  }
  queueMenu.querySelectorAll("[data-action]").forEach(action=>action.addEventListener("click",()=>{
    if(busy)return;const kind=action.dataset.action,index=queue.findIndex(item=>item.id===selected);
    closeQueueMenu();
    if(kind==="duplicate")duplicateQueue();
    else if(kind==="left")moveQueue(selected,index-1);
    else if(kind==="right")moveQueue(selected,index+1);
    else if(kind==="remove")removeSelected();
  }));
  document.addEventListener("pointerdown",event=>{if(!queueMenu.hidden&&!queueMenu.contains(event.target))closeQueueMenu();});
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape")closeQueueMenu();
    if(!active||busy||!current()||/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName||""))return;
    const index=queue.findIndex(item=>item.id===selected);
    if(event.ctrlKey&&event.key.toLowerCase()==="d"){event.preventDefault();duplicateQueue();}
    else if(event.altKey&&event.key==="ArrowLeft"){event.preventDefault();moveQueue(selected,index-1);}
    else if(event.altKey&&event.key==="ArrowRight"){event.preventDefault();moveQueue(selected,index+1);}
    else if(event.key==="Delete"){event.preventDefault();removeSelected();}
  });
  function refreshFiles(){
    for(const item of queue){
      const fresh=mediaLibrary.get(item.file.path);if(fresh&&fresh.revision!==item.file.revision){item.state="changed";item.track=0;msg("A re-imported source changed. Review its existing subtitle timing before export.");}
      if(fresh)item.file=fresh;
    }
  }
  function removeSelected(){
    if(busy||!current())return;const i=queue.findIndex(item=>item.id===selected);if(current().cues.length&&!window.confirm("Remove this media item and its unsaved subtitle draft?"))return;
    queue.splice(i,1);selected=queue[Math.min(i,queue.length-1)]?.id||null;page=0;search="";el("search").value="";closeQueueMenu();loadPlayer();renderMedia();render();
  }
  el("remove").addEventListener("click",removeSelected);
  el("clear").addEventListener("click",()=>{if(busy||!queue.length||!window.confirm("Clear the STT queue and its unsaved subtitle drafts?"))return;queue=[];selected=null;page=0;loadPlayer();renderMedia();render();});
  window.soleusSttUsage=path=>queue.filter(item=>item.file.path===path).length;
  document.addEventListener("soleus:media-removed",event=>{
    const path=event.detail.file.path,i=queue.findIndex(item=>item.file.path===path),wasSelected=current()?.file.path===path;
    if(i<0)return;queue=queue.filter(item=>item.file.path!==path);
    if(wasSelected){selected=queue[Math.min(i,queue.length-1)]?.id||null;page=0;search="";el("search").value="";if(active)loadPlayer();}
    if(active)render();
  });
  function loadPlayer(){
    player.pause();el("overlay").hidden=true;const item=current();
    if(!item){playerLoaded="";player.removeAttribute("src");player.load();el("player-empty").hidden=false;setAudioPreviewHidden(true);preview.classList.remove("audio-only-source");text("preview-name","Subtitle preview");updateTime();renderInspector();return;}
    const videoSource=hasVideo(item.file);
    preview.classList.toggle("audio-only-source",!videoSource);setAudioPreviewHidden(videoSource);
    text("preview-name",item.file.name);
    if(playerLoaded!==item.file.fileUrl){playerLoaded=item.file.fileUrl;el("player-empty").hidden=false;el("player-empty").querySelector("strong").textContent="Loading preview…";el("player-empty").querySelector("small").textContent=item.file.name;player.src=playerLoaded;player.load();}
    else if(player.readyState>=1){player.currentTime=0;el("player-empty").hidden=true;}
    updateOverlay();updateTime();renderInspector();
  }
  player.addEventListener("loadedmetadata",()=>{if(active&&current()){el("player-empty").hidden=true;setAudioPreviewHidden(hasVideo(current().file));updateOverlay();updateTime();}});
  player.addEventListener("error",()=>{if(active&&current()){el("player-empty").hidden=false;el("player-empty").querySelector("strong").textContent="Preview unavailable";el("player-empty").querySelector("small").textContent="FFmpeg may still process this media.";msg("Preview unavailable for this media codec. You can still edit and export subtitles.",true);}});
  function cueAt(cues,ms){
    let lo=0,hi=cues.length-1;while(lo<=hi){const i=(lo+hi)>>1,c=cues[i];if(ms<c.start)hi=i-1;else if(ms>=c.end)lo=i+1;else return i;}return -1;
  }
  function updateTime(){
    const item=current(),total=item?duration(item):0,ms=Math.min(total,Math.max(0,Math.round((Number(player.currentTime)||0)*1000)));
    text("time",subs.time(ms)+" / "+subs.time(total));el("seek").value=total?String(Math.round(1000*ms/total)):"0";
    const index=cueAt(item?.cues||[],ms),overlay=el("overlay");overlay.textContent=index<0?"":item.cues[index].text;overlay.hidden=index<0||!active||!el("player-empty").hidden;
    el("cues").querySelectorAll(".stt-cue").forEach(row=>row.classList.toggle("active-cue",Number(row.dataset.index)===index));
  }
  player.addEventListener("timeupdate",updateTime);player.addEventListener("seeked",updateTime);
  player.addEventListener("play",()=>{editorButtonLabel(el("play"),"pause");el("play").setAttribute("aria-label","Pause");});
  player.addEventListener("pause",()=>{editorButtonLabel(el("play"),"play");el("play").setAttribute("aria-label","Play");});
  function togglePlay(){if(!current()||busy)return;if(player.paused)player.play().catch(()=>msg("Could not play the source preview.",true));else player.pause();}
  for(const [id,delta] of [["prev",-1],["next",1]])el(id).addEventListener("click",()=>{
    if(busy)return;const index=queue.findIndex(item=>item.id===selected),next=queue[index+delta];if(next)select(next.id);
  });
  el("play").addEventListener("click",togglePlay);player.addEventListener("click",togglePlay);
  function seek(ms){if(current()&&player.readyState>=1){player.currentTime=Math.max(0,Math.min(duration(current()),ms))/1000;updateTime();}}
  el("seek").addEventListener("input",()=>{if(current())seek(Number(el("seek").value)*duration(current())/1000);});
  el("mute").addEventListener("click",()=>{player.muted=!player.muted;editorButtonLabel(el("mute"),player.muted?"mute":"volume");el("mute").title=player.muted?"Unmute":"Mute";el("mute").setAttribute("aria-label",el("mute").title);});
  function updateFullscreen(){const full=document.fullscreenElement===preview;editorButtonLabel(el("fullscreen"),full?"exitFullscreen":"fullscreen");el("fullscreen").setAttribute("aria-pressed",String(full));el("fullscreen").title=full?"Exit fullscreen":"Enter fullscreen";el("fullscreen").disabled=!current()&&!full;}
  el("fullscreen").addEventListener("click",async()=>{try{if(document.fullscreenElement===preview)await document.exitFullscreen();else if(!document.fullscreenElement&&current())await preview.requestFullscreen();}catch(error){msg("Fullscreen unavailable: "+error.message,true);}updateFullscreen();});
  document.addEventListener("fullscreenchange",updateFullscreen);
  function renderCues(){
    const item=current(),list=el("cues");list.replaceChildren();const all=item?.cues||[],indices=all.map((cue,i)=>i).filter(i=>!search||all[i].text.toLocaleLowerCase().includes(search));
    const pages=Math.ceil(indices.length/PAGE_SIZE);page=Math.max(0,Math.min(page,Math.max(0,pages-1)));text("page",pages?page+1+" / "+pages:"0 / 0");el("page-prev").disabled=busy||page===0;el("page-next").disabled=busy||page>=pages-1;
    text("transcript-count",item?item.file.name+" · "+all.length+" cues":"Select media");
    if(!indices.length)list.append(node("div","stt-empty",item?(search?"No matching subtitles.":item.state==="no-speech"?"No speech was detected. You can add or import subtitles.":"Transcribe, import an existing subtitle, or add a cue at the playhead."):"Add and select media to edit subtitles."));
    for(const i of indices.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE)){
      const cue=all[i],row=node("div","stt-cue");row.dataset.index=String(i);row.setAttribute("role","listitem");
      const start=node("input"),end=node("input"),body=node("textarea");start.value=subs.time(cue.start);end.value=subs.time(cue.end);body.value=cue.text;body.rows=2;body.maxLength=subs.MAX_TEXT;body.dir="auto";
      for(const [field,label] of [[start,"Start time"],[end,"End time"],[body,"Subtitle text"]]){field.setAttribute("aria-label",label+" for cue "+(i+1));field.disabled=busy;}
      function edit(){
        if(busy)return;
        const a=subs.parseTime(start.value),b=subs.parseTime(end.value);
        try{if(a===null||b===null)throw Error("Enter timestamps as HH:MM:SS.mmm.");
          const draft=item.cues.map((value,k)=>k===i?{start:a,end:b,text:body.value}:value);
          item.cues=subs.validate(draft,duration(item));msg("");renderQueue();renderInspector();updateTime();
        }catch(error){msg(error.message,true);start.value=subs.time(item.cues[i].start);end.value=subs.time(item.cues[i].end);body.value=item.cues[i].text;}
      }
      [start,end,body].forEach(field=>field.addEventListener("change",edit));
      const actions=node("div","stt-cue-actions"),go=button("▶","merge-tool","Seek to cue "+(i+1),()=>seek(item.cues[i].start)),del=button("×","merge-tool","Delete cue "+(i+1),()=>{if(!busy){item.cues.splice(i,1);render();}});
      go.disabled=busy;del.disabled=busy;actions.append(go,del);row.append(start,end,body,actions);list.append(row);
    }
    updateTime();
  }
  el("search").addEventListener("input",()=>{search=el("search").value.toLocaleLowerCase().trim();page=0;renderCues();});
  el("page-prev").addEventListener("click",()=>{page--;renderCues();});el("page-next").addEventListener("click",()=>{page++;renderCues();});
  el("add-cue").addEventListener("click",()=>{
    const item=current();if(busy||!item)return;
    let start=Math.max(0,Math.min(duration(item)-1,Math.round(player.currentTime*1000))),index=item.cues.findIndex(c=>c.start>=start);
    if(index<0)index=item.cues.length;
    if(index>0&&item.cues[index-1].end>start)return msg("The playhead is inside an existing cue. Seek to a gap.",true);
    const end=Math.min(duration(item),start+2000,item.cues[index]?.start??duration(item));
    if(end<=start)return msg("No space for a new cue at the playhead.",true);
    item.cues.splice(index,0,{start,end,text:"New subtitle"});search="";el("search").value="";page=Math.floor(index/PAGE_SIZE);render();const row=Array.from(el("cues").querySelectorAll(".stt-cue")).find(r=>Number(r.dataset.index)===index);row?.querySelector("textarea")?.focus();
  });
  el("shift").addEventListener("click",()=>{
    const item=current(),raw=el("offset").value,delta=Number(raw)*1000;if(busy||!item||!raw||!Number.isSafeInteger(Math.round(delta))||Math.abs(delta)>subs.MAX_MS)return msg("Enter a valid shift in seconds.",true);
    try{const shifted=subs.shift(item.cues,Math.round(delta),duration(item));if(shifted.length<item.cues.length&&!window.confirm("Some cues fall outside the video and will be removed. Continue?"))return;item.cues=shifted;el("offset").value="0";render();msg("Subtitle timings shifted; video unchanged.");}catch(error){msg(error.message,true);}
  });
  el("copy-cues").addEventListener("click",()=>{
    const source=current();if(busy||!source?.cues.length||queue.length<2)return;
    if(!window.confirm("Copy these subtitles to all other queued media items? Their drafts will be replaced and cues outside each duration will be clipped."))return;
    for(const item of queue){if(item===source)continue;item.cues=subs.shift(source.cues,0,duration(item));item.language=source.language;item.state="subtitles";}
    render();msg("Copied subtitle drafts. Review synchronization before export.");
  });
  function settings(){
    const mode=el("mode").value,format=el("format").value;
    return {mode,format,defaultTrack:el("default-track").checked,font:el("font").value,fontSize:Number(el("font-size").value),position:el("position").value,color:el("color").value,margin:Number(el("margin").value),padding:el("padding-enabled").checked,paddingPosition:el("padding-position").value,paddingSize:Number(el("padding-size").value),paddingColor:el("padding-color").value,crf:Number(el("crf").value)};
  }
  function updateFormat(){
    const audioOnlyTarget=targets().some(item=>!hasVideo(item.file));
    const soft=el("mode").querySelector('option[value="soft"]'),burn=el("mode").querySelector('option[value="burn"]');
    soft.disabled=burn.disabled=audioOnlyTarget;
    if(audioOnlyTarget&&el("mode").value!=="sidecar")el("mode").value="sidecar";
    const mode=el("mode").value;
    options(el("format"),mode==="sidecar"?[["srt","SRT · SubRip"],["vtt","VTT · WebVTT"],["txt","TXT · Plain text"],["json","JSON · Editable transcript"]]:[["mkv","MKV · Matroska"],["mp4","MP4"]],mode==="sidecar"?"srt":"mkv");
    el("burn-fields").hidden=mode!=="burn";el("default-row").hidden=mode!=="soft";el("padding-fields").hidden=mode!=="burn"||!el("padding-enabled").checked;
  }
  function updateOverlay(){
    const overlay=el("overlay"),stage=preview.querySelector(".stt-stage"),canvas=el("canvas"),w=player.videoWidth,h=player.videoHeight;
    if(!hasVideo(current()?.file)){overlay.hidden=true;setAudioPreviewHidden(!current());canvas.style.width="100%";canvas.style.height="100%";player.style.position="absolute";player.style.width="1px";player.style.height="1px";player.style.opacity="0";player.style.pointerEvents="none";return;}
    setAudioPreviewHidden(true);player.style.opacity="1";player.style.pointerEvents="auto";
    const padded=el("mode").value==="burn"&&el("padding-enabled").checked,place=padded?el("padding-position").value:"none",amount=padded?Number(el("padding-size").value):0;
    const padTop=place==="top"||place==="both"?amount:0,padBottom=place==="bottom"||place==="both"?amount:0,totalHeight=h+padTop+padBottom;
    const pos=el("position").value,margin=Math.max(0,Number(el("margin").value)||0);
    overlay.dataset.position=pos;overlay.dataset.color=el("color").value;overlay.dataset.size=el("font-size").value;
    overlay.style.fontFamily='"'+el("font").value+'",Tahoma,"Segoe UI",sans-serif';
    overlay.style.unicodeBidi="plaintext";
    const bounds=stage.getBoundingClientRect();
    if(w>0&&h>0&&totalHeight>0&&bounds.width>0&&bounds.height>0){
      const scale=Math.min(bounds.width/w,bounds.height/totalHeight),canvasWidth=w*scale,canvasHeight=totalHeight*scale;
      canvas.style.width=canvasWidth+"px";canvas.style.height=canvasHeight+"px";
      canvas.style.setProperty("--stt-video-top",(padTop/totalHeight*100)+"%");
      canvas.style.setProperty("--stt-video-height",(h/totalHeight*100)+"%");
      canvas.style.background=padded?el("padding-color").value:"#08070d";
      overlay.style.left="7%";overlay.style.right="7%";
      overlay.style.fontSize=Math.max(10,Number(el("font-size").value)*(h*scale)/288)+"px";
      const scaledMargin=margin*(totalHeight*scale)/288;
      overlay.style.top=pos==="top"?scaledMargin+"px":pos==="center"?(canvasHeight/2)+"px":"auto";
      overlay.style.bottom=pos==="bottom"?scaledMargin+"px":"auto";
      overlay.style.transform=pos==="center"?"translateY(-50%)":"none";
      player.style.position="absolute";player.style.left="0";player.style.top="var(--stt-video-top)";
      player.style.width="100%";player.style.height="var(--stt-video-height)";player.style.maxHeight="none";
    }else{
      canvas.style.width="100%";canvas.style.height="100%";canvas.style.background="#08070d";
      player.style.position="absolute";player.style.inset="0";player.style.width="100%";player.style.height="100%";player.style.maxHeight="none";
      overlay.style.left="7%";overlay.style.right="7%";overlay.style.top="auto";overlay.style.bottom="8%";overlay.style.transform="none";
    }
  }
  const stageObserver=new ResizeObserver(updateOverlay);stageObserver.observe(preview.querySelector(".stt-stage"));
  player.addEventListener("loadedmetadata",updateOverlay);
  player.addEventListener("loadeddata",updateOverlay);
  document.addEventListener("fullscreenchange",()=>{requestAnimationFrame(updateOverlay);});
  function renderInspector(){
    updateFormat();
    const item=current(),audio=tracks(item?.file),items=targets(),ready=!!installState?.ready;
    options(el("track"),audio.length?audio.map((stream,i)=>[i,"Track "+(i+1)+" · "+String(stream.codec||"audio").toUpperCase()+(stream.channels?" · "+stream.channels+" ch":"")]):[["","No audio track"]],audio.length?0:"");
    el("track").value=audio.length?String(item.track):"";el("language").value=item?.language||"fa";
    el("track").disabled=busy||!audio.length;el("language").disabled=busy||!item;
    const mode=el("mode").value,format=el("format").value;
    const modeCopy={sidecar:["Separate file · No re-encode","Save a standalone subtitle or transcript. The source media stays unchanged."],soft:["Soft subtitle · No re-encode","Adds a selectable subtitle track; copies all existing streams. Incompatible containers fail without encoding."],burn:["Burn-in · Video re-encode","Permanently draws text on the first video track in a new H.264 file. Other streams are copied."]}[mode];
    text("mode-title",modeCopy[0]);text("mode-note",modeCopy[1]);el("mode-card").dataset.state=mode==="burn"?"warning":"copy";text("count",item?.cues.length||0);
    let bytes=0;
    if(items.length&&items.every(x=>x.cues.length)&&mode==="sidecar")bytes=items.reduce((n,x)=>n+new TextEncoder().encode(subs.serialize(x.cues,format)).length,0);
    else if(items.length&&items.every(x=>x.cues.length)&&mode==="soft")bytes=items.reduce((n,x)=>n+Number(x.file.size||0)+new TextEncoder().encode(subs.serialize(x.cues,"srt")).length,0);
    text("size",bytes?(mode==="soft"?"~ ":"")+formatBytes(bytes):mode==="burn"?"Varies by content":"—");
    for(const id of ["beam","hotwords","scope","mode","format","default-track","font","font-size","position","color","margin","padding-enabled","padding-position","padding-size","padding-color","crf","offset","search"])el(id).disabled=busy;
    el("transcribe").disabled=busy||!ready||!items.length||items.some(x=>!tracks(x.file)[x.track]);
    el("export").disabled=busy||!items.length||items.some(x=>!x.cues.length||x.cues.at(-1).end>duration(x));
    for(const id of ["remove","load-subtitle","add-cue","play","seek"])el(id).disabled=busy||!item;
    const queueIndex=queue.findIndex(entry=>entry.id===selected);el("prev").disabled=busy||queueIndex<=0;el("next").disabled=busy||queueIndex<0||queueIndex>=queue.length-1;
    el("clear").disabled=busy||!queue.length;el("shift").disabled=busy||!item?.cues.length;el("copy-cues").disabled=busy||!item?.cues.length||queue.length<2;
    el("install").hidden=!!installState?.models;el("install").disabled=busy||!installState;el("refresh").disabled=busy;
    text("preview-note",audio.length>1?"Preview may play the default audio track; recognition uses the selected track.":"Subtitles are a non-destructive preview until Export.");
    updateOverlay();updateFullscreen();
  }
  function render(){renderQueue();renderInspector();renderCues();}
  el("track").addEventListener("change",()=>{const item=current();if(item&&!busy)item.track=Number(el("track").value);renderInspector();});
  el("language").addEventListener("change",()=>{if(current()&&!busy)current().language=el("language").value;renderQueue();renderInspector();});
  el("mode").addEventListener("change",()=>{updateFormat();renderInspector();});
  for(const id of ["scope","format","font","font-size","position","color","margin","padding-position","padding-size","padding-color"])el(id).addEventListener("change",renderInspector);
  for(const id of ["font-size","position","margin","padding-position","padding-size"])el(id).addEventListener("input",updateOverlay);
  el("padding-enabled").addEventListener("change",()=>{updateFormat();renderInspector();});
  function lock(value){
    busy=value;otherNav.forEach(x=>x.disabled=value);el("import").disabled=value;player.pause();renderMedia();render();
  }
  function renderEngine(){
    if(!installState){text("engine-title","Checking TinyASR…");text("engine-detail","Local offline speech recognition");el("engine-card").dataset.state="";return;}
    text("engine-title",installState.ready?"TinyASR ready · Offline":installState.worker?"Models required":"TinyASR worker required");
    text("engine-detail",installState.ready?"One Persian / English model. Speech data stays on this device.":(!installState.worker?"Install the matching worker using npm run stt:worker or the STT Actions artifact. ":"")+(!installState.models?"Download the two verified model files once. ":"")+installState.directory);
    el("engine-card").dataset.state=installState.ready?"ready":"";
  }
  async function refreshEngine(){
    const token=++installToken;try{const state=await api.sttStatus();if(token!==installToken||!active)return;installState=state;renderEngine();renderInspector();}
    catch(error){if(token===installToken&&active){text("engine-title","Installation check failed");text("engine-detail",error.message);}}
  }
  el("refresh").addEventListener("click",refreshEngine);
  async function job(kind,action){
    if(busy)return;lock(true);jobId=crypto.randomUUID();cancelRequested=false;el("progress-panel").hidden=false;el("progress-panel").dataset.state="running";el("progress").value=0;text("percent","0%");text("progress-text","Preparing…");el("cancel").hidden=false;el("cancel").disabled=false;status.textContent=kind;msg("");
    const unsub=api.onSttProgress(payload=>{if(payload.jobId!==jobId||cancelRequested)return;el("progress").value=payload.percent;text("percent",payload.percent+"%");text("progress-text",(payload.filename?payload.filename+" · ":"")+payload.stage);});
    try{const result=await action(jobId);el("progress-panel").dataset.state=result?.canceled?"canceled":result?.failed?"failed":"complete";text("progress-text",result?.canceled?"Canceled":result?.failed?"Completed with errors":"Complete");if(!result?.canceled&&!result?.failed){el("progress").value=100;text("percent","100%");}status.textContent=result?.canceled?"Ready":result?.failed?"Check results":"Complete";}
    catch(error){el("progress-panel").dataset.state="failed";text("progress-text","Failed");msg(error.message||"Operation failed.",true);status.textContent="Failed";}
    finally{unsub();jobId=null;el("cancel").hidden=true;lock(false);}
  }
  el("cancel").addEventListener("click",()=>{if(jobId&&!cancelRequested){cancelRequested=true;el("cancel").disabled=true;text("progress-text","Canceling…");api.sttCancel(jobId);}});
  el("install").addEventListener("click",()=>job("Installing models",async id=>{
    const result=await api.sttInstall(id);if(!result.canceled){installState=result;renderEngine();msg("Verified models installed. "+(result.worker?"Ready to transcribe.":"Install the matching worker next."));}else msg("Download canceled. Completed files are retained.");return result;
  }));
  el("import").addEventListener("click",async()=>{
    if(busy)return;lock(true);try{const result=await api.importMedia();if(!result.canceled){mediaLibrary.import(result.files);refreshFiles();msg(result.errors.length?result.errors.join(" · "):result.files.length+" media file(s) imported.",!!result.errors.length);}}catch(error){msg(error.message,true);}finally{lock(false);}
  });
  el("load-subtitle").addEventListener("click",async()=>{
    const item=current();if(busy||!item)return;if(item.cues.length&&!window.confirm("Replace the existing subtitle draft?"))return;lock(true);
    try{const result=await api.sttImportSubtitle();if(!result.canceled){const clipped=subs.shift(result.cues,0,duration(item));if((clipped.length!==result.cues.length||clipped.some((c,i)=>c.end!==result.cues[i].end))&&!window.confirm("Some imported cues exceed the video duration. Clip to the video?"))return;
      item.cues=clipped;item.state="subtitles";page=0;search="";el("search").value="";msg("Loaded "+result.name+". Review timing before export.");}}
    catch(error){msg(error.message,true);}finally{lock(false);}
  });
  el("transcribe").addEventListener("click",()=>{
    if(el("transcribe").disabled)return;const items=targets();
    if(items.some(x=>x.cues.length)&&!window.confirm("Replace the selected existing subtitle draft(s) with new transcription?"))return;
    const requests=items.map(item=>({id:item.id,path:item.file.path,settings:{track:item.track,language:item.language,beam:Number(el("beam").value),hotwords:el("hotwords").value}}));
    job("Transcribing locally",async id=>{
      const result=await api.sttTranscribe({jobId:id,items:requests}),errors=[];let completed=0;
      for(const entry of result.results||[]){const item=queue.find(x=>x.id===entry.id);if(!item)continue;if(entry.error){errors.push(item.file.name+": "+entry.error);if(!item.cues.length)item.state="error";}else{item.cues=subs.validate(entry.cues,duration(item));item.state=item.cues.length?"subtitles":"no-speech";completed++;}}
      msg(completed+" media item(s) transcribed. Review the subtitle text before export."+(result.canceled?" Canceled; completed drafts kept.":"")+(errors.length?" "+errors.join(" · "):""),!!errors.length);
      return {...result,failed:!!errors.length};
    });
  });
  el("export").addEventListener("click",()=>{
    if(el("export").disabled)return;const chosen=settings(),items=targets().map(item=>({id:item.id,path:item.file.path,language:item.language,cues:item.cues.map(c=>({...c}))}));
    if(chosen.mode==="burn"&&!window.confirm("Burn subtitles permanently into a new video? This re-encodes the first video track. Original videos stay unchanged."))return;
    job("Exporting subtitles",async id=>{
      const result=await api.sttExport({jobId:id,items,settings:chosen}),errors=[],saved=[];
      for(const entry of result.results||[]){if(entry.error)errors.push((queue.find(x=>x.id===entry.id)?.file.name||entry.path)+": "+entry.error);else saved.push(entry.outputPath);}
      msg((saved.length?saved.length+" file(s) saved: "+saved.join(" · "):"No new file saved.")+(result.canceled?" Export canceled.":"")+(errors.length?" "+errors.join(" · "):""),!!errors.length);
      return {...result,failed:!!errors.length};
    });
  });
  function enter(){
    if(active||isExporting||importButton.disabled)return;active=true;stopRangePreview();videoPreview.pause();editor.hidden=true;emptyState.hidden=true;$("message").hidden=true;workspace.hidden=false;
    otherNav.forEach(item=>{item.classList.remove("active");item.removeAttribute("aria-current");});nav.classList.add("active");nav.setAttribute("aria-current","page");status.textContent="Ready";refreshFiles();renderMedia();render();loadPlayer();refreshEngine();
  }
  function leave(event){
    if(!active)return;if(busy){event.stopImmediatePropagation();return;}active=false;++installToken;player.pause();playerLoaded="";player.removeAttribute("src");player.load();el("overlay").hidden=true;
    if(document.fullscreenElement===preview)document.exitFullscreen().catch(()=>{});
    workspace.hidden=true;$("message").hidden=false;nav.classList.remove("active");nav.removeAttribute("aria-current");
    if(event.currentTarget===$("nav-merge")||event.currentTarget===$("nav-audio")){status.textContent="Ready";return;}
    if(!currentFile){const first=mediaLibrary.list()[0]||mediaLibrary.list("imported")[0]||mediaLibrary.list("edited")[0];if(first)renderFile(first);}
    editor.hidden=!currentFile;emptyState.hidden=!!currentFile;renderMediaBin();event.currentTarget.classList.add("active");event.currentTarget.setAttribute("aria-current","page");status.textContent=currentFile?"Video loaded":"Ready";
  }
  el("guide-open").addEventListener("click",()=>el("guide-dialog").showModal());
  el("guide-close").addEventListener("click",()=>el("guide-dialog").close());
  el("guide-dialog").addEventListener("click",event=>{if(event.target===el("guide-dialog"))el("guide-dialog").close();});
  el("guide-content").querySelectorAll(".stt-guide-item").forEach(item=>item.addEventListener("toggle",()=>{
    if(item.open)el("guide-content").querySelectorAll(".stt-guide-item").forEach(other=>{if(other!==item)other.open=false;});
  }));
  // Browser defaults are explicit, including for the test fixture.
  for(const [id,value] of [["scope","selected"],["mode","sidecar"],["beam","4"],["font","Arial"],["font-size","22"],["position","bottom"],["color","white"],["margin","18"],["padding-position","bottom"],["padding-size","100"],["padding-color","black"],["crf","23"]])el(id).value=value;
  updateFormat();renderEngine();render();nav.addEventListener("click",enter);otherNav.forEach(item=>item.addEventListener("click",leave,true));
})();
