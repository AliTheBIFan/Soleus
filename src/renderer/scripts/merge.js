(() => {
  "use strict";
  const el = id => document.getElementById("merge-" + id);
  const workspace = el("workspace"), nav = $("nav-merge"), navTrim = $("nav-trimmer"), navCrop = $("nav-crop");
  const player = el("video"), preview = el("preview"), track = el("track"), scroll = el("scroll"), menu = el("context-menu");
  const cropVersions = new Map(), thumbnails = new Map(), thumbQueue = [];
  let thumbsRunning = 0, clips = [], selected = null, playingId = null, active = false;
  let busy = false, importing = false, plan = null, checkToken = 0, dragging = null;
  let jobId = null, pendingSeek = 0, shouldPlay = false, playbackGeneration = 0;
  let cancelRequested = false, inspectTimer = null;
  const MAX_CLIPS = 200;
  const sequence = window.soleusMergeSequence;
  const inspector = window.soleusMergeInspector;
  let probeState = "", mediaInspection = null, lastInspectorView = null;
  let audioRepair = null, repairDraft = null, repairOpener = null;
  const duration = () => clips.reduce((total, clip) => total + Number(clip.file.duration), 0);
  const indexOf = id => clips.findIndex(clip => clip.id === id);
  const offset = index => clips.slice(0, Math.max(0, index)).reduce((total, clip) => total + Number(clip.file.duration), 0);
  const clock = value => formatTime(Math.max(0, value || 0), false);
  const text = (id, value) => { el(id).textContent = value; };
  const message = (value, error = false) => { text("message", value); el("message").dataset.error = String(error); };
  const node = (tag, cls, value) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (value !== undefined) element.textContent = value;
    return element;
  };
  const validMedia = file => Number.isFinite(Number(file.duration)) && Number(file.duration) > 0 && file.streams.some(s => s.type === "video");
  function snapshot(file) {
    const version = cropVersions.get(file.path);
    if (!version?.crop || !version.previewFileUrl) return { file, url: file.fileUrl, previewFileUrl: null };
    return { file, url: version.previewFileUrl, previewFileUrl: version.previewFileUrl, crop: version };
  }
  const requestClip = clip => ({ path: clip.file.path, previewFileUrl: clip.previewFileUrl });
  const requestClips = () => clips.map(requestClip);
  document.addEventListener("soleus:crop-applied", event => {
    cropVersions.set(event.detail.path, event.detail);
    if (active) renderMedia();
  });

  // Generate genuine thumbnails from the user's video, not placeholder stock images.
  function makeThumb(url) {
    return new Promise(resolve => {
      const video = document.createElement("video");
      video.muted = true; video.preload = "auto";
      let finished = false;
      const done = data => {
        if (finished) return;
        finished = true; clearTimeout(timer);
        video.removeAttribute("src"); video.load(); resolve(data);
      };
      const timer = setTimeout(() => done(null), 7000);
      video.addEventListener("error", () => done(null), { once: true });
      video.addEventListener("loadeddata", () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 160; canvas.height = 90;
          const ctx = canvas.getContext("2d");
          const w = video.videoWidth, h = video.videoHeight;
          if (!w || !h) return done(null);
          const scale = Math.max(160 / w, 90 / h);
          ctx.drawImage(video, (160 - w * scale) / 2, (90 - h * scale) / 2, w * scale, h * scale);
          done(canvas.toDataURL("image/jpeg", .74));
        } catch { done(null); }
      }, { once: true });
      video.src = url;
    });
  }
  function pumpThumbs() {
    while (thumbsRunning < 2 && thumbQueue.length) {
      const url = thumbQueue.shift();
      thumbsRunning++;
      makeThumb(url).then(value => {
        thumbnails.set(url, value);
        document.querySelectorAll(".merge-thumb").forEach(thumb => {
          if (thumb.dataset.url === url && value) {
            const image = node("img"); image.src = value; image.alt = ""; image.draggable = false;
            thumb.replaceChildren(image);
          }
        });
      }).finally(() => { thumbsRunning--; pumpThumbs(); });
    }
  }
  function thumbnail(url) {
    const thumb = node("div", "merge-thumb", "▶");
    thumb.dataset.url = url;
    const cached = thumbnails.get(url);
    if (typeof cached === "string") {
      const image = node("img"); image.src = cached; image.alt = ""; image.draggable = false; thumb.replaceChildren(image);
    } else if (!thumbnails.has(url)) {
      thumbnails.set(url, undefined); thumbQueue.push(url); pumpThumbs();
    }
    return thumb;
  }
  function renderMedia() {
    const files = importedFiles.filter(validMedia);
    text("media-count", files.length + (files.length === 1 ? " file" : " files"));
    el("media-list").replaceChildren();
    if (!files.length) {
      el("media-list").append(node("p", "merge-empty-media", "Import videos, then drag them onto the timeline."));
      return;
    }
    for (const file of files) {
      const version = snapshot(file);
      const row = node("div", "merge-media-row");
      row.draggable = !busy; row.title = file.path;
      row.dataset.mediaUrl = version.url;
      row.classList.toggle("inspected", mediaInspection?.clip.url === version.url);
      const label = node("button", "merge-media-info");
      label.type = "button";
      label.setAttribute("aria-label", "Inspect " + file.name);
      label.disabled = busy;
      label.append(node("strong", "", file.name), node("small", "", clock(file.duration) + (version.crop ? " · Cropped" : "")));
      const add = node("button", "merge-add", "+");
      add.type = "button"; add.title = "Add " + file.name + " to timeline"; add.setAttribute("aria-label", add.title); add.disabled = busy;
      add.addEventListener("click", () => addClip(file));
      row.addEventListener("click", event => { if (!event.target.closest(".merge-add")) inspectMedia(file); });
      row.addEventListener("dblclick", event => { if (!event.target.closest(".merge-add")) addClip(file); });
      row.addEventListener("dragstart", event => startDrag(event, { kind: "media", path: file.path }));
      row.addEventListener("dragend", clearDrag);
      row.append(thumbnail(version.url), label, add); el("media-list").append(row);
    }
  }
  function startDrag(event, item) {
    if (busy) { event.preventDefault(); return; }
    dragging = item;
    event.dataTransfer.effectAllowed = item.kind === "media" ? "copy" : "move";
    event.dataTransfer.setData("text/plain", item.kind === "media" ? "Add clip" : "Move clip");
    closeMenu();
  }
  function clearDrop() { track.classList.remove("drag-over"); track.querySelectorAll(".drop-before,.drop-after").forEach(item => item.classList.remove("drop-before","drop-after")); }
  function clearDrag() { dragging = null; clearDrop(); }
  function insertion(event) {
    const target = event.target.closest(".merge-clip");
    if (!target) return clips.length;
    const index = indexOf(target.dataset.id), rect = target.getBoundingClientRect();
    return index + (event.clientX >= rect.left + rect.width / 2 ? 1 : 0);
  }
  track.addEventListener("dragover", event => {
    if (!dragging || busy) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = dragging.kind === "media" ? "copy" : "move";
    clearDrop(); track.classList.add("drag-over");
    const cards = track.querySelectorAll(".merge-clip"), index = insertion(event);
    if (index < cards.length) cards[index].classList.add("drop-before");
    else if (cards.length) cards[cards.length - 1].classList.add("drop-after");
    const bounds = scroll.getBoundingClientRect();
    if (event.clientX > bounds.right - 35) scroll.scrollLeft += 15;
    if (event.clientX < bounds.left + 35) scroll.scrollLeft -= 15;
  });
  track.addEventListener("dragleave", event => { if (!track.contains(event.relatedTarget)) clearDrop(); });
  track.addEventListener("drop", event => {
    if (!dragging || busy) return;
    event.preventDefault();
    const destination = insertion(event), item = dragging;
    clearDrag();
    if (item.kind === "media") {
      const file = importedFiles.find(file => file.path === item.path);
      if (file) addClip(file, destination);
    } else {
      moveClip(item.id, sequence.dropDestination(clips, item.id, destination));
    }
  });
  function addClip(file, at = clips.length) {
    if (busy || !validMedia(file)) return;
    if (clips.length >= MAX_CLIPS) return message("Timeline limit: " + MAX_CLIPS + " clips.", true);
    const clip = { id: crypto.randomUUID(), ...snapshot(file) };
    clips.splice(at, 0, clip); selected = clip.id;
    changed(); reveal(clip.id);
  }
  function moveClip(id, to) {
    if (busy || !sequence.move(clips, id, to)) return;
    selected = id;
    changed(); reveal(id);
  }
  function duplicate() {
    const index = indexOf(selected);
    if (busy || index < 0) return;
    if (clips.length >= MAX_CLIPS) return message("Timeline limit: " + MAX_CLIPS + " clips.", true);
    const copy = sequence.duplicate(clips, selected, crypto.randomUUID(), MAX_CLIPS);
    if (copy) { selected = copy.id; changed(); reveal(copy.id); }
  }
  function remove() {
    const index = indexOf(selected);
    if (busy || index < 0) return;
    clips.splice(index, 1); selected = clips[Math.min(index, clips.length - 1)]?.id || null;
    changed();
    if (selected) reveal(selected);
  }
  function reveal(id) {
    const card = Array.from(track.children).find(item => item.dataset.id === id);
    if (!card) return;
    const left = card.offsetLeft, right = left + card.offsetWidth;
    if (left < scroll.scrollLeft) scroll.scrollLeft = left;
    else if (right > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = right - scroll.clientWidth + 15;
  }
  function renderTrack() {
    // Rebuilding the track temporarily collapses its width. Preserve the
    // viewport through that layout change, clamped to the remaining clips.
    const previousScroll = scroll.scrollLeft;
    track.replaceChildren();
    if (!clips.length) {
      const blank = node("div", "merge-track-empty");
      blank.append(node("strong", "", "Drop videos here"), node("span", "", "Drag from Media or use the + button"));
      track.append(blank);
    }
    // Relative durations, with a readable minimum for short clips and horizontal scrolling.
    const scale = Math.min(45, Math.max(4, (scroll.clientWidth - 20) / Math.max(duration(), 1)));
    let running = 0;
    clips.forEach((clip, index) => {
      const card = node("div", "merge-clip" + (selected === clip.id ? " selected" : ""));
      card.dataset.id = clip.id;
      card.draggable = !busy; card.tabIndex = 0; card.setAttribute("role", "listitem");
      card.setAttribute("aria-label", "Clip " + (index + 1) + ": " + clip.file.name + ", " + clock(clip.file.duration));
      card.style.width = Math.max(120, Math.min(640, Number(clip.file.duration) * scale)) + "px";
      card.title = clip.file.name + " · " + clock(clip.file.duration) + (clip.crop ? " · Cropped" : "");
      const top = node("div", "merge-clip-time");
      top.append(node("span", "", clock(running)), node("span", "", String(index + 1).padStart(2,"0")));
      card.append(top, thumbnail(clip.url), node("strong", "", clip.file.name), node("small", "", clock(clip.file.duration) + (clip.crop ? " · Cropped" : "")));
      card.addEventListener("click", () => selectClip(clip.id));
      card.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); selectClip(clip.id); } });
      card.addEventListener("contextmenu", event => { event.preventDefault(); if (!busy) { selectClip(clip.id); openMenu(event.clientX, event.clientY); } });
      card.addEventListener("dragstart", event => startDrag(event, { kind: "clip", id: clip.id }));
      card.addEventListener("dragend", clearDrag);
      track.append(card); running += Number(clip.file.duration);
    });
    scroll.scrollLeft = previousScroll;
    text("timeline-count", clips.length + (clips.length === 1 ? " clip" : " clips"));
    text("count", clips.length); text("duration", clock(duration()));
    updateSelection(); updateTime();
  }
  function updateSelection() {
    const index = indexOf(selected), clip = clips[index];
    track.querySelectorAll(".merge-clip").forEach(card => {
      card.classList.toggle("selected", card.dataset.id === selected);
      card.classList.toggle("playing", card.dataset.id === playingId);
    });
    renderInspector();
    el("left").disabled = busy || index <= 0;
    el("right").disabled = busy || index < 0 || index === clips.length - 1;
    el("remove").disabled = busy || !clip;
    el("duplicate").disabled = busy || !clip || clips.length >= MAX_CLIPS;
    el("clear").disabled = busy || !clips.length;
    ["play","prev","next","seek"].forEach(id => { el(id).disabled = !clips.length || busy; });
    el("prev").disabled ||= indexOf(playingId) <= 0;
    el("next").disabled ||= indexOf(playingId) >= clips.length - 1;
    el("fullscreen").disabled = (busy || !clips.length) && document.fullscreenElement !== preview;
  }
  function changed() {
    if (!clips.length) audioRepair=null;
    closeMenu(); clearMediaInspection(); checkCompatibility(); renderTrack();
    if (selected) loadClip(selected, 0, false); else resetPlayer();
    message(clips.length ? "Timeline updated. Drag clips to change their order." : "Drag from Media or click + to add a clip.");
  }
  function selectClip(id) {
    if (busy || indexOf(id) < 0) return;
    selected = id; loadClip(id, 0, false); updateSelection();
    el("inspector-scroll").scrollTop = 0;
  }

  function resetPlayer() {
    playbackGeneration++; shouldPlay = false; playingId = null;
    player.pause(); player.removeAttribute("src"); player.load();
    text("preview-label", "Sequence preview");
    el("player-empty").hidden = false;
    el("player-empty").querySelector("strong").textContent = "Sequence preview";
    el("player-empty").querySelector("small").textContent = "Add clips to start playback";
    updateTime(); updateSelection();
  }
  function tryPlay(generation) {
    if (generation !== playbackGeneration || !active || !shouldPlay) return;
    player.play().catch(() => {
      if (generation !== playbackGeneration) return;
      shouldPlay = false; message("Preview playback unavailable for this codec. Export can still work.", true);
    });
  }
  function loadClip(id, time, play) {
    clearMediaInspection();
    const clip = clips[indexOf(id)];
    if (!clip) return resetPlayer();
    const generation = ++playbackGeneration;
    player.pause(); playingId = id; shouldPlay = play; pendingSeek = time;
    text("preview-label", clip.file.name);
    if (player.getAttribute("src") !== clip.url || player.error) {
      el("player-empty").hidden = false;
      el("player-empty").querySelector("strong").textContent = "Loading preview…";
      el("player-empty").querySelector("small").textContent = clip.file.name;
      player.src = clip.url; player.load();
    } else if (player.readyState >= 1) {
      player.currentTime = Math.min(time, Number.isFinite(player.duration) ? player.duration : time);
      if (play) tryPlay(generation);
    }
    updateTime(time); updateSelection();
  }
  player.addEventListener("loadedmetadata", () => {
    if (!active || !playingId) return;
    el("player-empty").hidden = true;
    player.currentTime = Math.min(pendingSeek, Number.isFinite(player.duration) ? player.duration : pendingSeek);
    if (shouldPlay) tryPlay(playbackGeneration);
    updateTime();
  });
  player.addEventListener("error", () => {
    if (!playingId || !active) return;
    shouldPlay = false;
    el("player-empty").hidden = false;
    el("player-empty").querySelector("strong").textContent = "Preview unavailable";
    el("player-empty").querySelector("small").textContent = "The video format may still be merged with FFmpeg.";
    updateTime();
  });
  player.addEventListener("timeupdate", () => updateTime());
  player.addEventListener("play", () => { el("play").innerHTML = soleusIcon("pause"); el("play").setAttribute("aria-label","Pause sequence"); });
  player.addEventListener("pause", () => { el("play").innerHTML = soleusIcon("play"); el("play").setAttribute("aria-label","Play sequence"); });
  player.addEventListener("ended", () => {
    if (!active || !playingId || !shouldPlay) return;
    const next = clips[indexOf(playingId) + 1];
    if (next) { selected = next.id; loadClip(next.id, 0, true); reveal(next.id); }
    else { shouldPlay = false; updateTime(); }
  });
  function updateTime(explicit) {
    const total = duration(), index = indexOf(playingId);
    const curr = index < 0 ? 0 : Math.min(total, offset(index) + Math.min(Number(clips[index].file.duration), explicit ?? (player.readyState ? player.currentTime : pendingSeek)));
    text("time", clock(curr) + " / " + clock(total));
    el("seek").value = total ? String(Math.round(curr / total * 1000)) : "0";
  }
  function togglePlay() {
    if (busy || !clips.length) return;
    if (!player.paused || shouldPlay && player.readyState < 1) { shouldPlay = false; player.pause(); return; }
    const index = indexOf(playingId);
    if (index < 0 || player.ended && index === clips.length - 1) { selected = clips[0].id; loadClip(selected, 0, true); }
    else if (player.ended) { selected = clips[index + 1].id; loadClip(selected, 0, true); }
    else { shouldPlay = true; if (player.readyState >= 1) tryPlay(playbackGeneration); }
  }
  el("seek").addEventListener("input", () => {
    const value = Number(el("seek").value) / 1000 * duration();
    const position = sequence.position(clips, value);
    if (position) { selected = position.clip.id; loadClip(selected, position.time, shouldPlay && !player.paused); reveal(selected); }
  });
  el("play").addEventListener("click", togglePlay);
  player.addEventListener("click", togglePlay);
  el("prev").addEventListener("click", () => { const clip = clips[indexOf(playingId) - 1]; if (clip) { selectClip(clip.id); reveal(clip.id); } });
  el("next").addEventListener("click", () => { const clip = clips[indexOf(playingId) + 1]; if (clip) { selectClip(clip.id); reveal(clip.id); } });
  el("mute").addEventListener("click", () => { player.muted = !player.muted; el("mute").innerHTML = soleusIcon(player.muted?"mute":"volume"); el("mute").setAttribute("aria-label", player.muted ? "Unmute" : "Mute"); el("mute").title=player.muted?"Unmute":"Mute"; });

  function updateFullscreen() {
    const full = document.fullscreenElement === preview;
    const label = full ? "Exit fullscreen" : "Enter fullscreen";
    el("fullscreen").innerHTML = soleusIcon(full?"exitFullscreen":"fullscreen");
    el("fullscreen").setAttribute("aria-label",label);
    el("fullscreen").setAttribute("aria-pressed",String(full));
    el("fullscreen").title = full ? label+" (Esc)" : label;
    el("fullscreen").disabled = (busy || !clips.length) && !full;
  }
  el("fullscreen").addEventListener("click",async()=>{
    try {
      if(document.fullscreenElement===preview)await document.exitFullscreen();
      else if(!document.fullscreenElement && clips.length && !busy)await preview.requestFullscreen();
    } catch(error) {message("Fullscreen unavailable: "+(error.message||"Could not enter fullscreen."),true);}
    updateFullscreen();
  });
  document.addEventListener("fullscreenchange",updateFullscreen);

  function closeMenu() { menu.hidden = true; }
  function openMenu(x, y) {
    const i = indexOf(selected);
    menu.querySelector('[data-action="left"]').disabled = i <= 0;
    menu.querySelector('[data-action="right"]').disabled = i >= clips.length - 1;
    menu.querySelector('[data-action="duplicate"]').disabled = clips.length >= MAX_CLIPS;
    menu.hidden = false;
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8)) + "px";
    menu.querySelector("button:not(:disabled)")?.focus({preventScroll:true});
  }
  const actions = { duplicate, remove, left: () => moveClip(selected, indexOf(selected) - 1), right: () => moveClip(selected, indexOf(selected) + 1) };
  Object.keys(actions).forEach(action => el(action).addEventListener("click", actions[action]));
  menu.addEventListener("click", event => { const button = event.target.closest("button"); if (button && !button.disabled) { closeMenu(); actions[button.dataset.action]?.(); } });
  document.addEventListener("pointerdown", event => { if (!menu.contains(event.target)) closeMenu(); });
  window.addEventListener("resize", closeMenu);
  el("clear").addEventListener("click", () => { if (!busy && clips.length && window.confirm("Remove all clips from the merge timeline? Imported files will remain.")) { clips = []; selected = null; changed(); } });
  document.addEventListener("keydown", event => {
    if (!active || busy || ["INPUT","TEXTAREA","SELECT"].includes(event.target.tagName) || event.target.closest?.("#merge-repair-editor")) return;
    if (event.key === "Escape") closeMenu();
    if (event.key === "Delete") { event.preventDefault(); remove(); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") { event.preventDefault(); duplicate(); }
    if (event.code === "Space" && event.target.tagName !== "BUTTON") { event.preventDefault(); togglePlay(); }
    if (event.altKey && ["ArrowLeft","ArrowRight"].includes(event.key)) { event.preventDefault(); actions[event.key === "ArrowLeft" ? "left" : "right"](); }
  });
  function renderInspector() {
    const index = indexOf(selected);
    const media = !!mediaInspection;
    const clip = media ? mediaInspection.clip : clips[index];
    const source = media ? mediaInspection.source : plan?.sources?.[index];
    const state = media ? mediaInspection.state : probeState;
    const audioAction = !media && !plan?.repairError ? plan?.audioRepair?.actions?.[index] : null;
    const identity = media ? "media:" + clip.url : clip?.id || null;
    const previous = lastInspectorView;
    // Playback and selection updates may happen repeatedly; don't reset expanded
    // technical details or scroll position unless the displayed data changes.
    if (previous && previous.identity === identity && previous.index === index &&
        previous.source === source && previous.state === state && previous.audioAction === audioAction) return;
    lastInspectorView = {identity,index,source,state,audioAction};
    inspector.renderClip(el("clip-details"),clip,{source,index,media,state,formatTime,formatBytes,audioAction});
    if (!previous || previous.identity !== identity) el("inspector-scroll").scrollTop = 0;
  }
  function clearMediaInspection() {
    if (!mediaInspection) return;
    mediaInspection = null;
    el("media-list").querySelectorAll(".merge-media-row.inspected").forEach(row => row.classList.remove("inspected"));
  }
  async function inspectMedia(file) {
    if (!active || busy) return;
    const clip = snapshot(file);
    if (mediaInspection?.clip.url === clip.url && mediaInspection.state !== "error") {
      el("inspector-scroll").scrollTop = 0; return;
    }
    shouldPlay = false; player.pause();
    const index = clips.findIndex(item => item.url === clip.url);
    const source = index >= 0 ? plan?.sources?.[index] : null;
    const inspection = {clip,source,state:source ? "ready" : "loading"};
    mediaInspection = inspection;
    el("media-list").querySelectorAll(".merge-media-row").forEach(row => row.classList.toggle("inspected",row.dataset.mediaUrl === clip.url));
    renderInspector(); el("inspector-scroll").scrollTop = 0;
    if (source) return;
    try {
      const result = await window.soleus.media.inspectMerge([requestClip(clip)]);
      if (!active || mediaInspection !== inspection) return;
      inspection.source = result.sources[0]; inspection.state = "ready";
    } catch {
      if (!active || mediaInspection !== inspection) return;
      inspection.state = "error";
    }
    renderInspector();
  }
  const audioIssue = issue => issue.code==="track-layout" || issue.code.startsWith("audio:");
  const repairAvailable = options => !!(options?.eligible && (options.canRemove || options.match || options.formats.length));
  const repairLabel = target => target.kind==="remove"?"Remove all audio":
    (target.kind==="silence"?"Add silent audio":"Convert audio only")+" · "+target.codec.toUpperCase()+" · "+(target.sampleRate/1000)+" kHz · "+(target.channels===1?"Mono":"Stereo");
  const countClips = n => n+" clip"+(n===1?"":"s");
  function closeRepairEditor(refocus=false) {
    const editor=el("repair-editor");
    editor.hidden=true;
    el("repair-host").append(editor);
    repairDraft=null;
    repairOpener?.setAttribute("aria-expanded","false");
    if (refocus && repairOpener?.isConnected!==false) repairOpener?.focus({preventScroll:true});
    repairOpener=null;
  }
  function replaceOptions(select,items,selectedValue) {
    select.replaceChildren();
    for(const [value,label] of items) {
      const option=node("option","",label); option.value=String(value); select.append(option);
    }
    const selected=items.some(([value])=>String(value)===String(selectedValue))?String(selectedValue):String(items[0]?.[0]??"");
    select.value=selected;
  }
  function renderRepairDraft(preferred=null) {
    if (!repairDraft || !plan) return;
    const options=plan.repairOptions, kind=repairDraft.kind;
    for (const type of ["silence","remove","convert"]) el("repair-"+type).setAttribute("aria-pressed",String(kind===type));
    el("repair-fields").hidden=kind!=="convert";
    if (kind==="convert") {
      const codecSelect=el("repair-codec"), rateSelect=el("repair-rate"), channelsSelect=el("repair-channels");
      const config=preferred || repairDraft;
      replaceOptions(codecSelect,options.formats.map(f=>[f.codec,f.label]),config.codec);
      const format=options.formats.find(f=>f.codec===codecSelect.value);
      if (format) replaceOptions(rateSelect,format.rates.map(rate=>[rate,(rate/1000)+" kHz"]),
        format.rates.includes(Number(config.sampleRate))?config.sampleRate:(format.rates.includes(48000)?48000:format.rates[0]));
      channelsSelect.value=String(config.channels===1?1:2);
      repairDraft={kind,codec:codecSelect.value,sampleRate:Number(rateSelect.value),channels:Number(channelsSelect.value)};
    }
    let note="";
    if (kind==="silence") {
      repairDraft={kind,codec:options.match.codec,sampleRate:options.match.sampleRate,channels:options.match.channels};
      note=countClips(options.missing)+" receive a newly encoded silent track ("+options.match.label+"). Existing video and audio are copied. Decoder compatibility is verified before saving.";
    } else if (kind==="remove") {
      repairDraft={kind};
      note="Remove sound from "+countClips(options.hasAudio)+". No video or audio re-encode. Video frames are preserved.";
    } else if (kind==="convert") {
      const format=options.formats.find(f=>f.codec===repairDraft.codec);
      note=countClips(options.hasAudio)+" with existing audio will be audio-encoded; "+countClips(options.missing)+" receive silence. Video stays stream copied unless video re-encode is separately enabled. ";
      note+=format?.mp4?"Output MP4/MOV for compatible video; otherwise MKV.":"Output MKV.";
      if (options.extra) note+=" Only the first audio track of each clip is retained; "+options.extra+" additional audio track"+(options.extra===1?" is":"s are")+" removed.";
    }
    text("repair-effect",note);
    el("repair-apply").disabled=busy || !kind;
  }
  function openRepairEditor(parent=el("repair-host"),opener=null) {
    if (busy || importing || !repairAvailable(plan?.repairOptions)) return;
    if (repairDraft && repairOpener===opener) {closeRepairEditor(true);return;}
    closeRepairEditor();
    const options=plan.repairOptions, editor=el("repair-editor");
    repairOpener=opener; repairOpener?.setAttribute("aria-expanded","true");
    el("repair-silence").hidden=!options.missing && audioRepair?.kind!=="silence";
    el("repair-silence").disabled=!options.match;
    el("repair-remove").hidden=!options.canRemove && audioRepair?.kind!=="remove";
    el("repair-convert").hidden=!options.formats.length;
    text("repair-scope",countClips(clips.length)+" · "+options.hasAudio+" with audio · "+options.missing+" without audio");
    text("repair-silence-note",options.match?"Match "+options.match.label+". Generate silence only for missing audio.":options.matchReason||"Existing audio does not share one supported configuration. Convert audio only or remove it.");
    const candidate=audioRepair?.kind;
    const validCandidate=candidate && !el("repair-"+candidate).hidden && !el("repair-"+candidate).disabled;
    const kind=validCandidate?candidate:!el("repair-silence").hidden&&!el("repair-silence").disabled?"silence":!el("repair-convert").hidden?"convert":"remove";
    repairDraft={kind,...(kind==="convert"?(validCandidate?audioRepair:options.preferred):{})};
    parent.append(editor); editor.hidden=false;
    renderRepairDraft(); el("repair-title").focus({preventScroll:true});
    // Keep the editor within the Inspector's own scroll area.
    const container=el("inspector-scroll");
    container.scrollTop+=Math.max(0,editor.getBoundingClientRect().top-container.getBoundingClientRect().top-6);
  }
  for (const kind of ["silence","remove","convert"]) el("repair-"+kind).addEventListener("click",()=>{
    if (!repairDraft || busy || el("repair-"+kind).hidden || el("repair-"+kind).disabled) return;
    repairDraft={kind,...(kind==="convert"?(audioRepair?.kind==="convert"?audioRepair:plan.repairOptions.preferred):{})};
    renderRepairDraft();
  });
  el("repair-codec").addEventListener("change",()=>{
    if (!repairDraft || repairDraft.kind!=="convert") return;
    renderRepairDraft({...repairDraft,codec:el("repair-codec").value});
  });
  for (const id of ["rate","channels"]) el("repair-"+id).addEventListener("change",()=>{
    if (!repairDraft || repairDraft.kind!=="convert") return;
    renderRepairDraft({...repairDraft,sampleRate:Number(el("repair-rate").value),channels:Number(el("repair-channels").value)});
  });
  el("repair-close").addEventListener("click",()=>closeRepairEditor(true));
  el("repair-cancel").addEventListener("click",()=>closeRepairEditor(true));
  el("repair-editor").addEventListener("keydown",event=>{
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation?.();closeRepairEditor(true);}
  });
  el("repair-apply").addEventListener("click",()=>{
    if (!repairDraft || busy || !plan || importing) return;
    audioRepair={...repairDraft};
    closeRepairEditor(); checkCompatibility();
    message("Audio repair scheduled for export. Source files are unchanged.");
  });
  el("edit-tracks").addEventListener("click",()=>openRepairEditor(el("repair-host"),el("edit-tracks")));
  el("repair-edit").addEventListener("click",()=>openRepairEditor(el("repair-host"),el("repair-edit")));
  el("repair-reset").addEventListener("click",()=>{
    if (busy || importing || !audioRepair) return;
    audioRepair=null; closeRepairEditor(); checkCompatibility();
    message("Audio repair removed. Original track settings restored.");
  });
  function renderRepairSummary() {
    const activeRepair=!!audioRepair, options=plan?.repairOptions;
    const issues=plan?.issues||[];
    el("repair-summary").hidden=!activeRepair;
    el("edit-tracks").hidden=activeRepair || clips.length<2 || !repairAvailable(options) ||
      !options.hasAudio || issues.some(audioIssue);
    el("repair-edit").disabled=busy||importing||!repairAvailable(options);
    el("repair-reset").disabled=busy||importing;
    el("edit-tracks").disabled=busy||importing;
    if (!activeRepair) return;
    text("repair-summary-title",repairLabel(audioRepair));
    const current=plan?.audioRepair;
    text("repair-summary-note",plan?.repairError || (!plan?"Checking the current timeline…":
      current?.kind==="remove"?"Video only · no re-encode. Original files unchanged.":
      current?.kind==="silence"?countClips(current.missing)+" receive silence · existing audio and video copied.":
      "Existing audio converted once; video copied unless separately enabled. "+(current?.extra?"Only first audio track retained. ":"")+"Output "+plan.extension.toUpperCase().slice(1)+" in copy mode."));
  }
  function renderReport() {
    closeRepairEditor();
    const issues = clips.length >= 2 && plan && !plan.canCopy ? plan.issues : [];
    const options=plan?.repairOptions;
    inspector.renderIssues(el("issues"),el("issues-count"),el("issues-list"),el("report-jump"),issues || [],clips,
      options?{available:repairAvailable(options),disabled:busy||importing,reason:options.unavailable,open:openRepairEditor}:null);
    renderRepairSummary();
  }
  function showCompatibilityReport(focus = false) {
    if (el("issues").hidden) return;
    const container = el("inspector-scroll");
    // Scroll only the Inspector, not the player, timeline or outer window.
    container.scrollTop += el("mode-card").getBoundingClientRect().top - container.getBoundingClientRect().top - 5;
    if (focus) el("issues-title").focus({preventScroll:true});
  }
  el("report-jump").addEventListener("click", () => showCompatibilityReport(true));
  function setPlan(state, title, note) {
    el("mode-card").dataset.state = state; text("mode-title", title); text("mode-note", note);
    el("normalize-row").hidden = clips.length < 2 || !plan || plan.canCopy || !!plan.repairError;
    text("normalize-title",audioRepair?"Allow video re-encode":"Allow re-encode");
    text("normalize-note",audioRepair?"H.264 · fit to first clip. Applied audio repair and selected audio format are kept.":"H.264 / MP4 · fit to first clip; first audio track only, AAC stereo. Other tracks are not included.");
    el("normalize").checked = false;
    renderReport(); renderInspector(); refreshExport();
  }
  function refreshEstimate() {
    const label=el("estimated-size");
    const mode=el("normalize").checked?"normalize":"copy";
    const bytes=plan?.estimatedBytes?.[mode];
    if (!clips.length) label.textContent="0 MB";
    else if (probeState==="loading") label.textContent="Calculating…";
    else if (!Number.isFinite(bytes) || bytes<0) label.textContent="—";
    else label.textContent=bytes>0 && bytes<10000?"~<0.01 MB":"~"+(bytes/1000000).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" MB";
    label.title=mode==="normalize"?"Approximate H.264 quality-based estimate, including the selected audio policy. Actual size depends on video complexity.":
      "Estimated final size in decimal MB (1 MB = 1,000,000 bytes), including applied audio repair. Container overhead and variable bitrate can change the final size.";
    if(clips.length && !plan?.canCopy && !el("normalize").checked && probeState==="ready")label.title="Resolve compatibility issues or enable re-encode to estimate the output.";
  }
  function refreshExport() {
    refreshEstimate();
    el("export").disabled = busy || importing || clips.length < 2 || !plan || !!plan.repairError || (!plan.canCopy && !el("normalize").checked);
    el("normalize").disabled = busy;
    renderRepairSummary();
    el("issues-list").querySelectorAll(".merge-issue-repair").forEach(button=>{button.disabled=busy||importing;});
  }
  el("normalize").addEventListener("change", refreshExport);
  function checkCompatibility() {
    const token = ++checkToken; clearTimeout(inspectTimer);
    plan = null;
    const count = clips.length;
    probeState = count ? "loading" : "";
    if (count < 2) setPlan("", "Add at least 2 clips", "Stream copy is preferred.");
    else setPlan("", "Checking stream compatibility…", "Inspecting actual codec and track parameters.");
    if (!count) return;
    const requests = requestClips(), repair=audioRepair;
    const selectionAtCheck = selected;
    inspectTimer = setTimeout(async () => {
      try {
        const result = await window.soleus.media.inspectMerge(requests,repair);
        if (!active || token !== checkToken) return;
        plan = result; probeState = "ready";
        if (count < 2) setPlan("", "Add at least 2 clips", "Stream copy is preferred.");
        else if (result.repairError) {
          setPlan("warning","Audio repair needs attention",result.repairError);
        } else if (result.canCopy) {
          const copy = result.copy || {};
          if (result.audioRepair) {
            const r=result.audioRepair;
            const format=result.extension.toUpperCase().slice(1);
            const title=r.kind==="convert"?"Audio re-encode only":r.kind==="silence"?"Ready · no existing stream re-encode":"No re-encode needed";
            const note=r.kind==="convert"?"Video stream copy · "+r.label+" · "+format:
              r.kind==="silence"?"Generate new silent audio; copy original video and audio · "+format:
              "Video stream copy; remove all audio · "+format;
            setPlan("copy",title,note+(copy.metadataMayDiffer?" Some display metadata may follow the first clip.":"")+(copy.timingMayGap?" Different track end times may leave gaps.":""));
            return;
          }
          const notes = [copy.prepare ? "Remux and verify before saving (no re-encode)." :
            copy.verify ? "Verify the copied streams before saving (no re-encode)." :
            "Compatible streams · original quality and " + result.extension.toUpperCase().slice(1) + " format."];
          if (copy.metadataMayDiffer) notes.push("Some display or container metadata may follow the first clip.");
          if (copy.timingMayGap) notes.push("Different track end times may leave gaps.");
          setPlan("copy", copy.verify ? "Stream copy available" : "No re-encode needed", notes.join(" "));
        } else if (result.issues.length) {
          const count = result.issues.length;
          const limits = result.limitations?.length ? " " + result.limitations.join(" ") : "";
          const fixable=repairAvailable(result.repairOptions) && result.issues.every(audioIssue);
          setPlan("warning",fixable?"Track repair available":result.audioRepair?"Video re-encode required":"Re-encode required",
            count+(count===1?" compatibility issue.":" compatibility issues.")+(fixable?" Edit tracks to resolve without re-encoding video.":" See the comparison below.")+limits);
          // Reveal the report after a timeline edit, unless the user is already
          // inspecting another media item/clip while the probe is running.
          if (!mediaInspection && selected === selectionAtCheck) showCompatibilityReport();
        } else {
          // A restriction of this copy implementation is not proof that
          // the source codecs or other characteristics require re-encoding.
          setPlan("warning", "Stream copy unavailable", result.reason || "This track layout is not supported by Soleus copy mode.");
        }
      } catch (error) {
        if (!active || token !== checkToken) return;
        probeState = "error"; plan = null;
        if (count < 2) setPlan("", "Add at least 2 clips", "Could not verify this clip's streams.");
        else setPlan("warning", "Could not check compatibility", error.message || "Re-import the source videos.");
      }
    }, 180);
  }
  el("import").addEventListener("click", async () => {
    if (busy || importing) return;
    importing = true; el("import").disabled = true; navTrim.disabled = navCrop.disabled = true; refreshExport();
    message("Reading video files…");
    try {
      const result = await window.soleus.media.importMergeVideos();
      if (result.canceled) { message("Import canceled."); return; }
      for (const file of result.files) {
        const index = importedFiles.findIndex(item => item.path === file.path);
        if (index < 0) importedFiles.push(file); else importedFiles[index] = file;
      }
      // Re-imported files may have changed on disk. Recheck any affected clips.
      if (result.files.some(file => clips.some(clip => clip.file.path === file.path))) checkCompatibility();
      clearMediaInspection(); renderMedia(); renderMediaBin(); renderInspector();
      message(result.errors.length ? result.errors.join(" · ") : result.files.length + " video(s) imported. Add them to the timeline.", !!result.errors.length);
    } catch (error) { message(error.message || "Could not import videos.", true); }
    finally { importing = false; el("import").disabled = false; navTrim.disabled = navCrop.disabled = false; refreshExport(); }
  });
  function lock(value) {
    busy = value; navTrim.disabled = navCrop.disabled = value; el("import").disabled = value;
    renderMedia(); renderTrack(); refreshExport();
  }
  el("export").addEventListener("click", async () => {
    if (busy || importing || clips.length < 2 || !plan || plan.repairError || !plan.canCopy && !el("normalize").checked) return;
    const mode = el("normalize").checked ? "normalize" : "copy";
    shouldPlay = false; player.pause(); closeMenu(); closeRepairEditor();
    lock(true); cancelRequested = false; jobId = crypto.randomUUID();
    el("export-progress").hidden = false; el("export-progress").dataset.state = "running"; el("progress").value = 0;
    text("percent", "0%"); text("progress-text", "Choose save location…"); el("cancel").disabled = true; el("cancel").hidden = false;
    status.textContent = "Merging…";
    const unsubscribe = window.soleus.media.onMergeProgress(payload => {
      if (payload.jobId !== jobId) return;
      el("cancel").disabled = cancelRequested || payload.percent >= 100;
      el("progress").value = payload.percent; text("percent", payload.percent + "%");
      text("progress-text", mode === "copy" ? (audioRepair?.kind==="convert"?"Copying video, converting audio…":audioRepair?"Repairing tracks and verifying…":plan.copy?.verify?"Copying and verifying streams…":"Copying streams…") : "Encoding video and merging…");
    });
    try {
      const result = await window.soleus.media.mergeVideos({ jobId, clips: requestClips(), mode, audioRepair });
      if (result.canceled) { el("export-progress").hidden = true; message("Export canceled."); status.textContent = "Ready"; }
      else {
        el("progress").value = 100; el("export-progress").dataset.state="complete"; text("percent","100%"); text("progress-text","✓ Export completed");
        message("Saved " + result.outputPath + " · " + formatBytes(result.size) + (result.mode==="copy"?(result.audioReencoded?" · Audio re-encoded; video copied.":result.audioRepair==="silence"?" · Silent audio added; original streams copied.":" · No re-encode."):" · Video re-encoded."));
        status.textContent = "Export complete";
      }
    } catch (error) {
      el("export-progress").dataset.state=cancelRequested?"canceled":"failed";
      text("progress-text", cancelRequested ? "Export canceled" : "Export failed");
      message(cancelRequested ? "Merge canceled. Source files are unchanged." : error.message || "Merge failed.", !cancelRequested);
      status.textContent = cancelRequested ? "Ready" : "Export failed";
      if (mode === "copy" && !cancelRequested) {
        el("normalize-row").hidden = false;
        el("mode-card").dataset.state = "warning";
        text("mode-title", "Stream copy failed");
        text("mode-note", (error.message || "Export failed.") + " Try Edit tracks for audio errors, or explicitly allow video re-encode.");
      }
    } finally { unsubscribe(); jobId = null; el("cancel").hidden = true; lock(false); }
  });
  el("cancel").addEventListener("click", () => {
    if (!jobId) return; cancelRequested = true;
    el("cancel").disabled = true; text("progress-text","Canceling…");
    window.soleus.media.cancelMerge(jobId);
  });

  function enter() {
    if (active || isExporting || importButton.disabled) return;
    if (window.soleusCropApplying) { setMessage("Wait until the crop preview is ready."); return; }
    if (window.soleusEditDraft?.path && window.soleusEditDraft.previewFileUrl && !cropVersions.has(window.soleusEditDraft.path)) cropVersions.set(window.soleusEditDraft.path, window.soleusEditDraft);
    active = true; stopRangePreview(); videoPreview.pause();
    editor.hidden = true; emptyState.hidden = true; $("message").hidden = true; workspace.hidden = false;
    for (const button of [navTrim,navCrop]) { button.classList.remove("active"); button.removeAttribute("aria-current"); }
    nav.classList.add("active"); nav.setAttribute("aria-current", "page");
    document.querySelector(".page-heading h2").textContent = "Video Merge";
    document.querySelector(".page-heading .eyebrow").textContent = "SEQUENCE EDITOR";
    document.querySelector(".page-heading .subheading").textContent = "Arrange clips in any order and export a single video.";
    status.textContent = "Ready"; checkCompatibility(); renderMedia(); renderTrack();
    if (selected) loadClip(selected, 0, false);
  }
  function leave(event) {
    if (!active) return;
    if (busy || importing) { event.stopImmediatePropagation(); return; }
    if(document.fullscreenElement===preview)document.exitFullscreen().catch(()=>{});
    active = false; ++checkToken; clearTimeout(inspectTimer); clearMediaInspection(); closeRepairEditor();
    shouldPlay = false; player.pause(); player.removeAttribute("src"); player.load(); closeMenu(); clearDrag();
    workspace.hidden = true; $("message").hidden = false;
    nav.classList.remove("active"); nav.removeAttribute("aria-current");
    // The crop module owns Trim/Crop transitions. Restore the previous editor,
    // including an existing crop draft, before handing control back to it.
    if (!currentFile && importedFiles.length) renderFile(importedFiles[0]);
    editor.hidden = !currentFile; emptyState.hidden = !!currentFile;
    const crop = event.currentTarget === navCrop;
    event.currentTarget.classList.add("active"); event.currentTarget.setAttribute("aria-current","page");
    document.querySelector(".page-heading h2").textContent = crop ? "Video Crop" : "Video Trimmer";
    document.querySelector(".page-heading .eyebrow").textContent = "EDIT WITHOUT RE-ENCODING";
    document.querySelector(".page-heading .subheading").textContent = crop ? "Adjust the visible frame while preserving the original encoded streams." : "Cut a section from your video while keeping its original streams.";
    status.textContent = currentFile ? "Video loaded" : "Ready";
  }
  nav.addEventListener("click", enter);
  navTrim.addEventListener("click", leave, true); navCrop.addEventListener("click", leave, true);
  for (const [id,icon] of [["repair-silence","mute"],["repair-remove","trash"],["repair-convert","waveform"]]) {
    el(id).querySelector("strong").insertAdjacentHTML("afterbegin",soleusIcon(icon));
  }
  for (const [id,icon] of [["duplicate","duplicate"],["remove","trash"]]) {
    el(id).insertAdjacentHTML("afterbegin",soleusIcon(icon));
    menu.querySelector('[data-action="'+id+'"] .merge-menu-action').insertAdjacentHTML("afterbegin",soleusIcon(icon));
  }
  el("mute").innerHTML=soleusIcon("volume");
  updateFullscreen();
  for (const [selector, icon] of [[".merge-media .panel-heading span:first-child","media"],[".merge-preview .panel-heading span:first-child","player"],[".merge-inspector .panel-heading span:first-child","inspector"],["#merge-timeline-title","timeline"]]) {
    const heading = workspace.querySelector(selector); heading.insertAdjacentHTML("afterbegin", soleusIcon(icon) + " ");
  }
})();
