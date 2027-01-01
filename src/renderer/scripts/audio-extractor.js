/* Audio Extractor owns a separate, non-destructive, ordered export draft. */
(() => {
  "use strict";
  const el = id => $("audio-" + id), workspace = el("workspace"), nav = $("nav-audio");
  const setAudioPreviewHidden = hidden => { const placeholder = el("audio-preview"); if (placeholder) placeholder.hidden = hidden; };
  const otherNav = [$("nav-trimmer"), $("nav-crop"), $("nav-merge"), $("nav-stt")];
  const player = el("video"), preview = el("preview"), track = el("track"), scroll = el("scroll");
  const formats = window.soleusAudioFormats, sequence = window.soleusMergeSequence;
  const MAX_CLIPS = 200;
  let clips = [], selected = null, playing = null, active = false, busy = false, importing = false;
  let plan = null, checkToken = 0, timer, checking = false, inspectError = "", dragging = null;
  let jobId = null, cancelRequested = false, shouldPlay = false, pendingSeek = 0, generation = 0, loadedUrl = "";
  const indexOf = id => clips.findIndex(clip => clip.id === id);
  const sourceTracks = file => (file.streams || []).filter(stream => stream.type === "audio");
  const valid = file => Number(file.duration) > 0 && Number.isFinite(Number(file.duration)) && file.streams.some(stream => stream.type === "audio" || stream.type === "video" && !stream.attachedPic);
  const sum = values => values.reduce((total, value) => total + value, 0);
  const videoDuration = () => sum(clips.map(clip => Number(clip.file.duration)));
  const offset = index => sum(clips.slice(0, Math.max(0, index)).map(clip => Number(clip.file.duration)));
  const text = (id, value) => { el(id).textContent = value; };
  const msg = (value, error = false) => { text("message", value); el("message").hidden = !value; el("message").dataset.error = String(error); };
  function node(tag, cls, value) {
    const result = document.createElement(tag);
    if (cls) result.className = cls;
    if (value !== undefined) result.textContent = value;
    return result;
  }
  function thumb(file) {
    const result = window.soleusEditorThumbnails(file); result.classList.add("merge-thumb"); return result;
  }
  function option(value, label) {
    const item = node("option", "", label); item.value = String(value); return item;
  }
  function fill(select, values, fallback) {
    const before = select.value;
    select.replaceChildren(...values.map(([value,label]) => option(value,label)));
    select.value = values.some(([value]) => String(value) === before) ? before : String(fallback);
  }
  el("format").append(...formats.map(format => option(format.id, format.label)));
  el("format").value = "original";
  el("channels").value = "2";
  function updateFormatFields() {
    const format = formats.find(item => item.id === el("format").value);
    el("convert-fields").hidden = !format;
    if (format) {
      fill(el("rate"), format.rates.map(rate => [rate, (rate / 1000) + " kHz"]), format.rates.includes(48000) ? 48000 : format.rates[0]);
      el("bitrate-row").hidden = !format.bitrates; el("depth-row").hidden = !format.depths;
      if (format.bitrates) fill(el("bitrate"), format.bitrates.map(rate => [rate, rate + " kbps"]), format.bitrates.includes(192) ? 192 : format.bitrates[0]);
      if (format.depths) fill(el("depth"), format.depths.map(depth => [depth, depth + "-bit"]), 16);
    }
    el("silence-row").hidden = !format || !clips.some(clip => !sourceTracks(clip.file).length) && !plan?.missing;
  }
  function settings() {
    const format = formats.find(item => item.id === el("format").value);
    if (!format) return {format:"original"};
    return {format:format.id, sampleRate:Number(el("rate").value), channels:Number(el("channels").value),
      ...(format.bitrates ? {bitrate:Number(el("bitrate").value)} : {bitDepth:Number(el("depth").value)}), silence:el("silence").checked};
  }
  const requestClips = () => clips.map(clip => ({path:clip.file.path, track:clip.track}));
  function audioTiming(clip, index, choice) {
    const source = plan?.sources?.[index];
    const stream = source ? source.tracks[clip.track] : sourceTracks(clip.file)[clip.track];
    const silence = !stream && choice.format !== "original" && choice.silence && !(source ? source.tracks.length : sourceTracks(clip.file).length);
    return { hasAudio:!!stream, silence, duration:stream || silence ? Number(source?.duration || stream?.duration || clip.file.duration) : 0 };
  }
  function renderMedia() {
    syncMediaFilter("audio-media");
    const list = el("media-list"), files = mediaLibrary.list().filter(valid);
    text("media-count", files.length + (files.length === 1 ? " file" : " files"));
    list.replaceChildren();
    if (!files.length) list.append(node("p", "shared-media-empty", mediaEmptyMessage()));
    for (const file of files) {
      const row = node("div", "merge-media-row"); row.draggable = !busy && !importing; row.title = file.name;
      const label = node("div", "audio-media-label"), count = sourceTracks(file).length;
      label.append(node("strong", "", file.name), node("small", "", mediaRowDetails(file)), node("small", "", count ? count + (count === 1 ? " audio track" : " audio tracks") : "No audio"));
      const add = node("button", "merge-add", "+"); add.type = "button"; add.title = "Add " + file.name + " to audio timeline"; add.setAttribute("aria-label",add.title); add.disabled = busy || importing;
      add.addEventListener("click",()=>addClip(file));
      row.addEventListener("dblclick",event=>{if (!event.target.closest(".merge-add,.media-delete-button")) addClip(file);});
      row.addEventListener("dragstart",event=>startDrag(event,{kind:"media",path:file.path}));
      row.addEventListener("dragend",clearDrag);
      row.append(thumb(file),label,add,makeMediaDeleteButton(file,busy || importing));list.append(row);
    }
    list.scrollTop=mediaLibrary.scrollPosition();
  }
  bindMediaFilter("audio-media");
  mediaLibrary.subscribe(()=>{if(active)renderMedia();});
  el("media-list").addEventListener("scroll",()=>{if(active)mediaLibrary.setScrollPosition(el("media-list").scrollTop);});
  function startDrag(event,item) {
    if (busy || importing) return event.preventDefault();
    dragging=item;event.dataTransfer.effectAllowed=item.kind==="media"?"copy":"move";event.dataTransfer.setData("text/plain",item.kind==="media"?"Add audio clip":"Move audio clip");
  }
  function clearDrop() { track.classList.remove("drag-over");track.querySelectorAll(".merge-clip").forEach(card=>card.classList.remove("drop-before","drop-after")); }
  function clearDrag() { dragging=null;clearDrop(); }
  function insertion(event) {
    const card=event.target.closest(".merge-clip");if(!card)return clips.length;
    const rect=card.getBoundingClientRect();return indexOf(card.dataset.id)+(event.clientX>=rect.left+rect.width/2?1:0);
  }
  track.addEventListener("dragover",event=>{
    if(!dragging||busy||importing)return;event.preventDefault();event.dataTransfer.dropEffect=dragging.kind==="media"?"copy":"move";
    clearDrop();track.classList.add("drag-over");
    const cards=track.querySelectorAll(".merge-clip"), i=insertion(event);
    if(cards[i])cards[i].classList.add("drop-before");else if(cards.length)cards[cards.length-1].classList.add("drop-after");
    const rect=scroll.getBoundingClientRect();if(event.clientX>rect.right-35)scroll.scrollLeft+=15;else if(event.clientX<rect.left+35)scroll.scrollLeft-=15;
  });
  track.addEventListener("dragleave",event=>{if(!track.contains(event.relatedTarget))clearDrop();});
  track.addEventListener("drop",event=>{
    if(!dragging||busy||importing)return;event.preventDefault();const item=dragging, boundary=insertion(event);clearDrag();
    if(item.kind==="media"){const file=mediaLibrary.get(item.path);if(file)addClip(file,boundary);}
    else move(item.id,sequence.dropDestination(clips,item.id,boundary));
  });
  function reveal(id) {
    const card=Array.from(track.children).find(item=>item.dataset.id===id);
    if(!card)return;
    if(card.offsetLeft<scroll.scrollLeft)scroll.scrollLeft=card.offsetLeft;
    else if(card.offsetLeft+card.offsetWidth>scroll.scrollLeft+scroll.clientWidth)scroll.scrollLeft=card.offsetLeft+card.offsetWidth-scroll.clientWidth+10;
  }
  function addClip(file,at=clips.length) {
    if(busy||importing||!mediaLibrary.get(file.path)||!valid(file))return;
    if(clips.length>=MAX_CLIPS)return msg("Timeline limit: "+MAX_CLIPS+" clips.",true);
    const clip={id:crypto.randomUUID(),file,track:0};clips.splice(at,0,clip);selected=clip.id;changed();reveal(selected);
  }
  function move(id,to) {
    if(busy||importing||!sequence.move(clips,id,to))return;selected=id;changed();reveal(id);
  }
  function remove() {
    const i=indexOf(selected);if(busy||importing||i<0)return;
    clips.splice(i,1);selected=clips[Math.min(i,clips.length-1)]?.id||null;changed();
  }
  el("left").addEventListener("click",()=>move(selected,indexOf(selected)-1));
  el("right").addEventListener("click",()=>move(selected,indexOf(selected)+1));
  el("duplicate").addEventListener("click",()=>{
    if(busy||importing)return;const copy=sequence.duplicate(clips,selected,crypto.randomUUID(),MAX_CLIPS);
    if(copy){selected=copy.id;changed();reveal(selected);}
  });
  el("remove").addEventListener("click",remove);
  el("clear").addEventListener("click",()=>{if(!busy&&!importing&&clips.length&&window.confirm("Clear the audio timeline? Source videos will remain in Media.")){clips=[];selected=null;changed();}});
  function renderTrack() {
    const old=scroll.scrollLeft;track.replaceChildren();let running=0;
    if(!clips.length){const blank=node("div","merge-track-empty");blank.append(node("strong","","Drop media here"),node("span","","Drag from Media or click +"));track.append(blank);}
    const choice=settings(), timings=clips.map((clip,i)=>audioTiming(clip,i,choice));
    const scale=Math.min(45,Math.max(4,(scroll.clientWidth-20)/Math.max(sum(timings.map(timing=>timing.duration)),1)));
    clips.forEach((clip,i)=>{
      const card=node("div","merge-clip");card.dataset.id=clip.id;card.tabIndex=0;card.draggable=!busy&&!importing;card.setAttribute("role","listitem");
      const audio=plan?.sources?.[i], {hasAudio,silence,duration}=timings[i];
      card.style.width=Math.max(140,Math.min(600,duration*scale))+"px";
      const top=node("div","merge-clip-time");top.append(node("span","",formatTime(running,false)),node("span","",String(i+1)));
      const detail=hasAudio?formatTime(duration)+" · "+(audio?.tracks.length>1||sourceTracks(clip.file).length>1?"Track "+(clip.track+1):"Audio"):silence?formatTime(duration)+" · Silence":"No audio";
      card.setAttribute("aria-label", "Clip "+(i+1)+": "+clip.file.name+", "+detail);
      card.title=clip.file.name+" · "+detail;card.append(top,thumb(clip.file),node("strong","",clip.file.name),node("small",hasAudio?"":"audio-no-track",detail));
      card.addEventListener("click",()=>selectClip(clip.id));
      card.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();selectClip(clip.id);}else if(event.altKey&&["ArrowLeft","ArrowRight"].includes(event.key)){event.preventDefault();move(clip.id,indexOf(clip.id)+(event.key==="ArrowLeft"?-1:1));}else if(event.key==="Delete"){event.preventDefault();selected=clip.id;remove();}});
      card.addEventListener("dragstart",event=>startDrag(event,{kind:"clip",id:clip.id}));card.addEventListener("dragend",clearDrag);
      track.append(card);running+=duration;
    });
    scroll.scrollLeft=old;text("timeline-count",clips.length+(clips.length===1?" clip":" clips"));updateSelection();updateTime();
  }
  function changed() {
    el("export-progress").hidden=true;msg("");check();renderTrack();
    if(selected)loadClip(selected,0,false);else resetPlayer();
  }
  function selectClip(id) {
    if(busy||importing||indexOf(id)<0)return;selected=id;loadClip(id,0,false);updateSelection();
  }
  function updateSelection() {
    const i=indexOf(selected), p=indexOf(playing), locked=busy||importing;
    track.querySelectorAll(".merge-clip").forEach(card=>{card.classList.toggle("selected",card.dataset.id===selected);card.classList.toggle("playing",card.dataset.id===playing);});
    el("left").disabled=locked||i<=0;el("right").disabled=locked||i<0||i===clips.length-1;
    el("remove").disabled=locked||i<0;el("duplicate").disabled=locked||i<0||clips.length>=MAX_CLIPS;el("clear").disabled=locked||!clips.length;
    el("play").disabled=locked||!clips.length;el("seek").disabled=locked||!clips.length;el("prev").disabled=locked||p<=0;el("next").disabled=locked||p<0||p>=clips.length-1;
    updateFullscreen();renderInspector();
  }
  function renderInspector() {
    updateFormatFields();
    const clip=clips[indexOf(selected)], source=plan?.sources?.[indexOf(selected)];
    text("clip-name",clip?.file.name||"No clip selected");
    const tracks=source?.tracks|| (clip?sourceTracks(clip.file):[]);
    const selectedTrack=clip&&tracks[clip.track];
    const select=el("track-select");
    select.replaceChildren();
    if(!tracks.length){select.append(option("0",clip?"No audio track":"No clip selected"));select.value="0";}
    else {
      if(!selectedTrack)select.append(option("","Choose an available track"));
      tracks.forEach((stream,i)=>select.append(option(i,"Track "+(i+1)+" · "+String(stream.codec||"unknown").toUpperCase()+(stream.language?" · "+stream.language:"")+(stream.title?" · "+stream.title:""))));
      select.value=selectedTrack?String(clip.track):"";
    }
    select.disabled=busy||importing||!tracks.length;
    text("track-detail",selectedTrack?[selectedTrack.sampleRate?Number(selectedTrack.sampleRate)/1000+" kHz":null,selectedTrack.channels?selectedTrack.channels+" ch":null,selectedTrack.bitrate?Math.round(selectedTrack.bitrate/1000)+" kbps":null,selectedTrack.duration?formatTime(Number(selectedTrack.duration)):null].filter(Boolean).join(" · ")||"Audio track selected":clip?"This video has no available selected audio.":"Select a timeline clip to choose its audio track.");
    const choice=settings();
    const fallback=sum(clips.map(item=>{const stream=sourceTracks(item.file)[item.track];return stream?Number(stream.duration)||Number(item.file.duration):choice.silence?Number(item.file.duration):0;}));
    text("duration",(plan?.estimatedDuration||(!plan&&clips.length)?"~ ":"")+formatTime(plan?.duration??fallback));
    text("estimated-size",checking?"Calculating…":plan?.estimatedBytes!=null?"~ "+formatBytes(plan.estimatedBytes):"—");
    text("output",plan?.extension?plan.extension.slice(1).toUpperCase()+" · "+String(plan.codec||"").toUpperCase():"—");
    text("estimate-note",plan?.estimateNote||"Audio track durations, not video durations.");
    let state="",title="Add videos",note="Original audio quality is preferred.";
    if(checking){title="Checking audio tracks…";note="Reading source metadata; no encoding.";}
    else if(inspectError||plan?.error){state="warning";title="Output unavailable";note=inspectError||plan.error;}
    else if(plan?.ready){state=plan.conversion?"convert":"copy";title=plan.conversion?"Audio conversion":"Stream copy · No re-encode";
      note=plan.conversion?"Only selected audio is converted; original videos are unchanged.":(plan.extension===".mka"?"Audio-only Matroska preserves the original codec. ":"")+"Audio packets are copied. Encoder padding may remain at clip joins.";}
    el("mode-card").dataset.state=state;text("mode-title",title);text("mode-note",note);
    for(const item of Array.from(el("format").children)){const entry=plan?.availableFormats?.find(format=>format.id===item.value);item.disabled=!!entry&&!entry.available&&item.value!==choice.format;}
    for(const id of ["format","rate","channels","bitrate","depth","silence"])el(id).disabled=busy||importing;
    el("export").disabled=busy||importing||checking||!plan?.ready;
  }
  function check() {
    const token=++checkToken;clearTimeout(timer);plan=null;inspectError="";checking=!!clips.length;
    renderInspector();if(!clips.length)return;
    const requested=requestClips(), chosen=settings();
    timer=setTimeout(async()=>{
      try{
        const result=await window.soleus.media.inspectAudio(requested,chosen);
        if(token!==checkToken||!active)return;plan=result;
      }catch(error){if(token!==checkToken||!active)return;inspectError=error.message||"Could not read audio tracks.";}
      if(token===checkToken&&active){checking=false;if(dragging)renderInspector();else renderTrack();}
    },120);
  }
  el("track-select").addEventListener("change",()=>{
    const clip=clips[indexOf(selected)], value=el("track-select").value;
    if(busy||importing||!clip||value==="")return;clip.track=Number(value);el("export-progress").hidden=true;msg("");check();renderTrack();updateTime();
  });
  for(const id of ["format","rate","channels","bitrate","depth","silence"])el(id).addEventListener("change",()=>{if(!busy&&!importing){el("export-progress").hidden=true;msg("");check();renderTrack();}});
  function playerEmpty(title,detail) {
    el("player-empty").hidden=false;el("player-empty").querySelector("strong").textContent=title;el("player-empty").querySelector("small").textContent=detail;
  }
  function resetPlayer() {
    generation++;shouldPlay=false;playing=null;loadedUrl="";player.pause();player.removeAttribute("src");player.load();
    preview.classList.remove("audio-only-source");setAudioPreviewHidden(true);
    playerEmpty("Source preview","Add media to the audio timeline");text("preview-label","Source preview");updateTime();updateSelection();
  }
  function tryPlay(token) {
    if(token!==generation||!active||!shouldPlay)return;
    player.play().catch(()=>{if(token===generation){shouldPlay=false;msg("Preview playback unavailable for this codec. Audio export may still work.",true);}});
  }
  function loadClip(id,time,play) {
    const clip=clips[indexOf(id)];if(!clip)return resetPlayer();
    const token=++generation;player.pause();playing=id;shouldPlay=play;pendingSeek=time;
    text("preview-label",clip.file.name);
    const hasVideo=clip.file.streams.some(stream=>stream.type==="video"&&!stream.attachedPic);
    preview.classList.toggle("audio-only-source",!hasVideo);setAudioPreviewHidden(hasVideo);
    if(loadedUrl!==clip.file.fileUrl||player.error){loadedUrl=clip.file.fileUrl;playerEmpty("Loading preview…",clip.file.name);player.src=loadedUrl;player.load();}
    else if(player.readyState>=1){player.currentTime=Math.min(time,Number.isFinite(player.duration)?player.duration:time);if(play)tryPlay(token);}
    updateTime(time);updateSelection();
  }
  player.addEventListener("loadedmetadata",()=>{
    if(!active||!playing)return;
    const clip=clips[indexOf(playing)],hasVideo=clip?.file.streams.some(stream=>stream.type==="video"&&!stream.attachedPic);
    preview.classList.toggle("audio-only-source",!hasVideo);setAudioPreviewHidden(!!hasVideo);
    el("player-empty").hidden=true;player.currentTime=Math.min(pendingSeek,Number.isFinite(player.duration)?player.duration:pendingSeek);
    if(shouldPlay)tryPlay(generation);updateTime();
  });
  player.addEventListener("error",()=>{if(active&&playing){shouldPlay=false;playerEmpty("Preview unavailable","FFmpeg can still extract supported audio.");}});
  function updateTime(explicit) {
    const total=videoDuration(),i=indexOf(playing), current=i<0?0:Math.min(total,offset(i)+Math.min(Number(clips[i].file.duration),explicit??(player.readyState?player.currentTime:pendingSeek)));
    text("time",formatTime(current,false)+" / "+formatTime(total,false));el("seek").value=total?String(Math.round(current/total*1000)):"0";
    const clip=clips[i],hasVideo=clip?.file.streams.some(stream=>stream.type==="video"&&!stream.attachedPic);text("preview-note",clip&&!hasVideo?"Audio-only source preview · Playback speed does not affect the audio output.":clip&&sourceTracks(clip.file).length>1?"Source preview may play the default audio track; export uses the selected track.":"Source video preview · Playback speed does not affect the audio output.");
  }
  player.addEventListener("timeupdate",()=>updateTime());
  player.addEventListener("play",()=>{editorButtonLabel(el("play"),"pause");el("play").setAttribute("aria-label","Pause sequence");el("play").title="Pause sequence";});
  player.addEventListener("pause",()=>{editorButtonLabel(el("play"),"play");el("play").setAttribute("aria-label","Play sequence");el("play").title="Play sequence";});
  player.addEventListener("ended",()=>{
    if(!active||busy||!shouldPlay)return;
    const next=clips[indexOf(playing)+1];if(next){selected=next.id;loadClip(next.id,0,true);reveal(selected);}else{shouldPlay=false;updateTime();}
  });
  function togglePlay() {
    if(busy||importing||!clips.length)return;
    if(!player.paused||shouldPlay&&player.readyState<1){shouldPlay=false;player.pause();return;}
    const i=indexOf(playing);
    if(i<0||player.ended){selected=clips[(i+1)%clips.length].id;loadClip(selected,0,true);}
    else {shouldPlay=true;if(player.readyState>=1)tryPlay(generation);}
  }
  el("play").addEventListener("click",togglePlay);player.addEventListener("click",togglePlay);
  el("seek").addEventListener("input",()=>{
    if(busy||importing)return;
    const position=sequence.position(clips,Number(el("seek").value)/1000*videoDuration());
    if(position){const play=shouldPlay;selected=position.clip.id;loadClip(selected,position.time,play);reveal(selected);}
  });
  for(const [id,delta] of [["prev",-1],["next",1]])el(id).addEventListener("click",()=>{const clip=clips[indexOf(playing)+delta];if(clip){selectClip(clip.id);reveal(clip.id);}});
  el("mute").addEventListener("click",()=>{player.muted=!player.muted;editorButtonLabel(el("mute"),player.muted?"mute":"volume");el("mute").title=player.muted?"Unmute":"Mute";el("mute").setAttribute("aria-label",el("mute").title);});
  function updateFullscreen() {
    const full=document.fullscreenElement===preview, label=full?"Exit fullscreen":"Enter fullscreen";
    editorButtonLabel(el("fullscreen"),full?"exitFullscreen":"fullscreen");el("fullscreen").setAttribute("aria-label",label);el("fullscreen").setAttribute("aria-pressed",String(full));el("fullscreen").title=label;el("fullscreen").disabled=(busy||!clips.length)&&!full;
  }
  el("fullscreen").addEventListener("click",async()=>{
    try{if(document.fullscreenElement===preview)await document.exitFullscreen();else if(!document.fullscreenElement&&clips.length&&!busy)await preview.requestFullscreen();}
    catch(error){msg("Fullscreen unavailable: "+error.message,true);}updateFullscreen();
  });
  document.addEventListener("fullscreenchange",updateFullscreen);
  function lock() {
    const locked=busy||importing;otherNav.forEach(item=>{item.disabled=locked;});el("import").disabled=locked;renderMedia();renderTrack();
  }
  el("import").addEventListener("click",async()=>{
    if(busy||importing)return;importing=true;lock();msg("Reading media files…");
    try{
      const result=await window.soleus.media.importMedia();
      if(result.canceled){msg("Import canceled.");return;}
      mediaLibrary.import(result.files);
      if(result.files.some(file=>clips.some(clip=>clip.file.path===file.path))){clips.forEach(clip=>{clip.file=mediaLibrary.get(clip.file.path)||clip.file;});changed();}
      msg(result.errors.length?result.errors.join(" · "):result.files.length+" media file(s) imported. Add them to the timeline.",!!result.errors.length);
    }catch(error){msg(error.message||"Could not import media.",true);}finally{importing=false;lock();}
  });
  el("export").addEventListener("click",async()=>{
    if(busy||importing||checking||!plan?.ready)return;
    const chosen=settings(), requested=requestClips(), conversion=plan.conversion;
    busy=true;shouldPlay=false;player.pause();lock();cancelRequested=false;jobId=crypto.randomUUID();
    el("export-progress").hidden=false;el("export-progress").dataset.state="running";el("progress").value=0;text("percent","0%");text("progress-text","Choose save location…");el("cancel").disabled=true;el("cancel").hidden=false;status.textContent="Extracting audio…";msg("");
    const unsubscribe=window.soleus.media.onAudioProgress(payload=>{
      if(payload.jobId!==jobId)return;
      el("progress").value=payload.percent;text("percent",payload.percent+"%");
      el("cancel").disabled=cancelRequested||payload.percent>=98;
      if(!cancelRequested)text("progress-text",conversion?"Converting selected audio…":"Copying and verifying audio…");
    });
    try {
      const result=await window.soleus.media.extractAudio({jobId,clips:requested,settings:chosen});
      if(result.canceled){el("export-progress").hidden=true;msg("Export canceled.");status.textContent="Ready";}
      else {el("progress").value=100;text("percent","100%");text("progress-text","✓ Export completed");el("export-progress").dataset.state="complete";msg("Saved "+result.outputPath+" · "+formatBytes(result.size)+" · "+formatTime(result.duration)+(result.reencoded?" · Audio converted.":" · No re-encode."));status.textContent="Export complete";}
    } catch(error) {
      el("export-progress").dataset.state=cancelRequested?"canceled":"failed";text("progress-text",cancelRequested?"Export canceled":"Export failed");
      msg(cancelRequested?"Export canceled. Source videos are unchanged.":error.message||"Audio extraction failed.",!cancelRequested);status.textContent=cancelRequested?"Ready":"Export failed";
    } finally {unsubscribe();jobId=null;el("cancel").hidden=true;busy=false;lock();}
  });
  el("cancel").addEventListener("click",()=>{if(jobId&&!cancelRequested){cancelRequested=true;el("cancel").disabled=true;text("progress-text","Canceling…");window.soleus.media.cancelAudio(jobId);}});
  window.soleusAudioUsage=path=>clips.filter(clip=>clip.file.path===path).length;
  document.addEventListener("soleus:media-removed",event=>{
    const path=event.detail.file.path, i=indexOf(selected), before=clips.length;clips=clips.filter(clip=>clip.file.path!==path);
    if(before===clips.length)return;
    if(indexOf(selected)<0)selected=clips[Math.min(Math.max(0,i),clips.length-1)]?.id||null;
    if(active)changed();else{++checkToken;clearTimeout(timer);plan=null;checking=false;}
  });
  function enter() {
    if(active||isExporting||importButton.disabled)return;
    active=true;stopRangePreview();videoPreview.pause();editor.hidden=true;emptyState.hidden=true;$("message").hidden=true;workspace.hidden=false;
    otherNav.forEach(item=>{item.classList.remove("active");item.removeAttribute("aria-current");});nav.classList.add("active");nav.setAttribute("aria-current","page");status.textContent="Ready";
    clips.forEach(clip=>{clip.file=mediaLibrary.get(clip.file.path)||clip.file;});renderMedia();check();renderTrack();if(selected)loadClip(selected,0,false);
  }
  function leave(event) {
    if(!active)return;if(busy||importing){event.stopImmediatePropagation();return;}
    if(document.fullscreenElement===preview)document.exitFullscreen().catch(()=>{});
    active=false;++checkToken;clearTimeout(timer);checking=false;clearDrag();resetPlayer();workspace.hidden=true;$("message").hidden=false;nav.classList.remove("active");nav.removeAttribute("aria-current");
    if(event.currentTarget===$("nav-merge")||event.currentTarget===$("nav-stt")){status.textContent="Ready";return;}
    if(!currentFile){const first=mediaLibrary.list()[0]||mediaLibrary.list("imported")[0]||mediaLibrary.list("edited")[0];if(first)renderFile(first);}
    editor.hidden=!currentFile;emptyState.hidden=!!currentFile;renderMediaBin();event.currentTarget.classList.add("active");event.currentTarget.setAttribute("aria-current","page");status.textContent=currentFile?"Video loaded":"Ready";
  }
  nav.addEventListener("click",enter);otherNav.forEach(item=>item.addEventListener("click",leave,true));
  renderTrack();
})();
