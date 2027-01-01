/* Crop shares the media bin and player; trim range state is kept separate. */
(() => {
  const navCrop = $("nav-crop");
  const navTrim = $("nav-trimmer");
  const inspector = $("editor-inspector-scroll");
  const actionHost = $("editor-inspector-actions");
  const stage = previewCard.querySelector(".preview-stage");
  const panel = document.createElement("section");
  panel.className = "crop-panel";
  panel.hidden = true;
  panel.innerHTML = `
    
    <div id="crop-compatibility" class="crop-compatibility" role="alert" hidden></div>
    <fieldset id="crop-controls" aria-label="Crop dimensions and aspect presets" disabled>
      <div class="crop-label-row"><span>Frame coordinates</span><button id="crop-reset" class="text-button" type="button">${soleusIcon("reset")} Reset</button></div>
      <div class="crop-fields">
        <label>Left (X)<input id="crop-x" type="number" min="0" step="2" inputmode="numeric"></label>
        <label>Top (Y)<input id="crop-y" type="number" min="0" step="2" inputmode="numeric"></label>
        <label>Width<input id="crop-width" type="number" min="2" step="2" inputmode="numeric"></label>
        <label>Height<input id="crop-height" type="number" min="2" step="2" inputmode="numeric"></label>
      </div>
      <div class="crop-label-row"><span>Aspect presets</span><div class="crop-tool-buttons"><button id="crop-symmetry" class="crop-magnet" type="button" aria-label="Symmetric resize" aria-expanded="false" aria-pressed="false" title="Symmetric resize: off">${soleusIcon("symmetry")}</button><button id="crop-magnet" class="crop-magnet" type="button" aria-label="Snap to center" title="Snap to center (on)" aria-pressed="true">${soleusIcon("magnet")}</button>
        <div id="crop-symmetry-menu" class="crop-symmetry-menu" hidden><button type="button" data-symmetry="horizontal" aria-pressed="false">Horizontal</button><button type="button" data-symmetry="vertical" aria-pressed="false">Vertical</button><button type="button" data-symmetry="both" aria-pressed="false">Both</button><button type="button" data-symmetry="off" aria-pressed="true">Off</button></div>
      </div></div><div id="crop-presets" class="crop-presets">
        <button type="button" data-ratio="source">Original</button>
        <button type="button" data-ratio="free" class="selected" aria-pressed="true">Free</button>
        <button type="button" data-ratio="16:9">16:9</button>
        <button type="button" data-ratio="9:16">9:16</button>
        <button type="button" data-ratio="1:1">1:1</button>
        <button type="button" data-ratio="4:3">4:3</button>
        <button type="button" data-ratio="4:5">4:5</button>
        <button type="button" data-ratio="10:1">10:1</button>
        <button type="button" data-ratio="1:10">1:10</button>
        <button type="button" id="crop-custom-ratio" data-ratio="custom" hidden></button>
      </div>
    </fieldset>
    <fieldset id="crop-fill" class="crop-fill"><div class="crop-label-row"><span>Outside area</span></div><div class="crop-fill-options">
      <button type="button" data-fill="crop" class="crop-fill-option selected" aria-pressed="true">
        <svg class="crop-fill-preview crop-fill-preview-remove" viewBox="0 0 96 58" role="img" aria-label="Only the selected frame remains visible">
          <rect x="1" y="1" width="94" height="56" rx="7" fill="#171120" stroke="#58466e"/>
          <path d="M27 8h42v42H27z" fill="#302343" stroke="#b995ff" stroke-width="2"/>
          <circle cx="60" cy="19" r="5" fill="#cbb4ff"/>
          <path d="m31 44 12-14 8 8 6-7 8 13z" fill="#9670d8"/>
        </svg>
        <span class="crop-fill-name">Remove</span>
      </button>
      <button type="button" data-fill="black" class="crop-fill-option" aria-pressed="false">
        <svg class="crop-fill-preview crop-fill-preview-black" viewBox="0 0 96 58" role="img" aria-label="Black fills the area outside the selected frame">
          <rect x="1" y="1" width="94" height="56" rx="7" fill="#050507" stroke="#58466e"/>
          <rect x="27" y="8" width="42" height="42" fill="#302343" stroke="#b995ff" stroke-width="2"/>
          <circle cx="60" cy="19" r="5" fill="#cbb4ff"/>
          <path d="m31 44 12-14 8 8 6-7 8 13z" fill="#9670d8"/>
        </svg>
        <span class="crop-fill-name">Fill · Black</span><small>Re-encode video</small>
      </button>
      <button type="button" data-fill="white" class="crop-fill-option" aria-pressed="false">
        <svg class="crop-fill-preview crop-fill-preview-white" viewBox="0 0 96 58" role="img" aria-label="White fills the area outside the selected frame">
          <rect x="1" y="1" width="94" height="56" rx="7" fill="#f7f5fb" stroke="#b8afc5"/>
          <rect x="27" y="8" width="42" height="42" fill="#302343" stroke="#8c68ca" stroke-width="2"/>
          <circle cx="60" cy="19" r="5" fill="#cbb4ff"/>
          <path d="m31 44 12-14 8 8 6-7 8 13z" fill="#9670d8"/>
        </svg>
        <span class="crop-fill-name">Fill · White</span><small>Re-encode video</small>
      </button>
    </div><div id="crop-fill-position" class="crop-fill-position" hidden><span>Fill positioning</span><div class="crop-fill-position-options"><button type="button" data-fill-position="keep" class="selected" aria-pressed="true">Keep selection</button><button type="button" data-fill-position="center" aria-pressed="false">Center image</button></div><small>Center image distributes the filled area evenly around the frame.</small></div></fieldset>
    <p id="crop-hint" class="crop-hint" aria-live="polite"></p>
    <div class="crop-notice"><strong>No re-encode · Display crop</strong><p>Changes the visible frame in the encoded video. Hidden pixels remain in the file; some players may display them. Not suitable for redacting private content.</p></div>
    <section class="crop-rotate-tools" aria-label="Video rotation">
      <div class="crop-label-row"><span>Rotate</span><small>90° per click</small></div>
      <div class="crop-rotate-group"><strong>Entire video</strong><div>
        <button type="button" class="secondary-button" id="rotate-video-left" disabled>${soleusIcon("rotateLeft")} Left</button>
        <button type="button" class="secondary-button" id="rotate-video-right" disabled>${soleusIcon("rotateRight")} Right</button>
      </div></div>
      <div class="crop-rotate-group"><strong>Selected frame</strong><div>
        <button type="button" class="secondary-button" id="rotate-frame-left" disabled>${soleusIcon("rotateLeft")} Left</button>
        <button type="button" class="secondary-button" id="rotate-frame-right" disabled>${soleusIcon("rotateRight")} Right</button>
      </div></div>
      <p class="crop-rotate-note">Selected frame changes only the crop outline. Entire video turns the picture and selection. Nothing is processed until Done, Apply to… or Export.</p>
    </section>
  `;
  inspector.append(panel);
  // Like Merge's export area, these controls stay outside the scrolling
  // Inspector body. All existing handlers and IDs are kept.
  const cropActions = document.createElement("div");
  cropActions.className = "crop-actions";
  cropActions.hidden = true;
  cropActions.innerHTML = `<button id="crop-apply-to" class="secondary-button crop-apply-to" type="button" disabled>${soleusIcon("duplicate")} Apply to…</button><div class="crop-output"><span>Visible output</span><strong id="crop-resolution">—</strong><small id="crop-source-size">—</small><small id="crop-encoding-status" data-state="copy">No re-encode · Display crop</small></div><button id="crop-done" class="secondary-button" type="button" disabled>${soleusIcon("crop")} Done</button><button id="crop-export" class="primary-button crop-export" type="button" disabled>${soleusIcon("download")} Export video</button>`;
  actionHost.insertBefore(cropActions, progressCard);
  const overlay = document.createElement("div");
  overlay.className = "crop-overlay";
  overlay.hidden = true;
  overlay.innerHTML = '<div class="crop-rect" id="crop-rect" aria-hidden="true"><div class="crop-grid"></div><span class="crop-handle nw" data-handle="nw"></span><span class="crop-handle ne" data-handle="ne"></span><span class="crop-handle sw" data-handle="sw"></span><span class="crop-handle se" data-handle="se"></span><span class="crop-edge n" data-handle="n"></span><span class="crop-edge s" data-handle="s"></span><span class="crop-edge e" data-handle="e"></span><span class="crop-edge w" data-handle="w"></span></div><div class="crop-center-guide vertical" id="crop-center-x" aria-hidden="true" hidden></div><div class="crop-center-guide horizontal" id="crop-center-y" aria-hidden="true" hidden></div>';
  const shadeClip = document.createElement("div");
  shadeClip.className = "crop-shade-clip";
  shadeClip.hidden = true;
  shadeClip.innerHTML = '<div class="crop-shade" id="crop-shade" aria-hidden="true"></div>';
  stage.append(shadeClip, overlay);
  const shade = $("crop-shade");
  const box = $("crop-rect");
  const seek = document.createElement("div");
  seek.className = "crop-seek";
  seek.hidden = true;
  seek.innerHTML = '<input id="crop-playhead" type="range" min="0" max="1000" value="0" aria-label="Crop preview playback position"><span id="crop-playhead-time">00:00:00</span>';
  previewCard.append(seek);
  const fields = Object.fromEntries(["x", "y", "width", "height"].map(key => [key, $("crop-" + key)]));
  const controls = $("crop-controls");
  const cropExport = $("crop-export");
  const cropDone = $("crop-done");
  const rotateButtons = {
    whole: { left: $("rotate-video-left"), right: $("rotate-video-right") },
    frame: { left: $("rotate-frame-left"), right: $("rotate-frame-right") }
  };
  const magnet = $("crop-magnet");
  const batchButton = $("crop-apply-to");
  const guides = { x: $("crop-center-x"), y: $("crop-center-y") };
  const layout = window.soleusCropLayout;
  let snapEnabled = true;
  let symmetryMode = "off";
  const symmetryButton = $("crop-symmetry");
  const symmetryMenu = $("crop-symmetry-menu");
  function syncSymmetryMenu() {
    symmetryButton.dataset.mode = symmetryMode;
    symmetryButton.setAttribute("aria-pressed", String(symmetryMode !== "off"));
    symmetryButton.title = "Symmetric resize: " + symmetryMode;
    symmetryMenu.querySelectorAll("[data-symmetry]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.symmetry === symmetryMode));
      button.classList.toggle("selected", button.dataset.symmetry === symmetryMode);
    });
  }
  symmetryButton.addEventListener("click", () => {
    if (isExporting) return;
    symmetryMenu.hidden = !symmetryMenu.hidden;
    symmetryButton.setAttribute("aria-expanded", String(!symmetryMenu.hidden));
  });
  symmetryMenu.addEventListener("click", event => {
    const button = event.target.closest("[data-symmetry]");
    if (!button || isExporting) return;
    symmetryMode = button.dataset.symmetry;
    syncSymmetryMenu();
    symmetryMenu.hidden = true;
    symmetryButton.setAttribute("aria-expanded", "false");
  });
  document.addEventListener("pointerdown", event => {
    if (symmetryMenu.hidden || symmetryMenu.contains(event.target) || symmetryButton.contains(event.target)) return;
    symmetryMenu.hidden = true;
    symmetryButton.setAttribute("aria-expanded", "false");
  });
  syncSymmetryMenu();
  function clearGuides() {
    if (drag) drag.guides = {};
    guides.x.hidden = guides.y.hidden = true;
  }
  magnet.addEventListener("click", () => {
    if (isExporting) return;
    snapEnabled = !snapEnabled;
    magnet.setAttribute("aria-pressed", String(snapEnabled));
    magnet.title = "Snap to center (" + (snapEnabled ? "on" : "off") + ")";
    clearGuides();
  });
  let cropSaved = false;
  function markCropChanged() { cropSaved = false; editorButtonLabel(cropDone, "crop", "Done"); cropDone.classList.remove("crop-done-saved"); }
  const savedCrops = new Map();
  const compatibility = $("crop-compatibility");
  const hint = $("crop-hint");
  const presets = [...panel.querySelectorAll("[data-ratio]")];
  const cropResolution = $("crop-resolution");
  let fillMode = "crop";
  let fillPosition = "keep";
  const fillPositionPanel = $("crop-fill-position");
  const fillPositionButtons = [...panel.querySelectorAll("[data-fill-position]")];
  function outputRect() {
    if (!rect || fillPosition !== "center" || fillMode === "crop" || !info?.supported) return rect;
    return { ...rect, x: snap((info.width - rect.width) / 2), y: snap((info.height - rect.height) / 2) };
  }
  const fillButtons = [...panel.querySelectorAll("[data-fill]")];
  function editSpec() { return !rect || isFull(rect) ? null : { ...rect, fill: fillMode, center: fillMode !== "crop" && fillPosition === "center" }; }
  let mode = "trim", sourceInfo = null, info = null, rect = null, sourcePath = null, token = 0, drag = null, lockedRatio = null, rotation = 0;
  function selectPreset(name) { presets.forEach(button => { const selected = button.dataset.ratio === name; button.classList.toggle("selected", selected); button.setAttribute("aria-pressed", String(selected)); }); box.classList.toggle("ratio-locked", lockedRatio !== null); }
  function unlockRatio() { lockedRatio = null; selectPreset("free"); $("crop-custom-ratio").hidden = true; }
  function syncTurnedRatio() {
    if (!lockedRatio) return;
    const name = lockedRatio.join(":");
    const custom = $("crop-custom-ratio");
    const known = presets.some(button => button.dataset.ratio === name);
    custom.hidden = known;
    custom.textContent = name;
    selectPreset(known ? name : "custom");
  }
  function setGeometry() {
    info = layout.orientedFrame(sourceInfo, rotation);
    if (!info?.supported) return;
    $("crop-source-size").textContent = "Frame: " + info.width + " × " + info.height + " px";
    fields.x.max = info.width - 2;
    fields.y.max = info.height - 2;
    fields.width.max = info.width;
    fields.height.max = info.height;
  }
  function rotationSupported(file) { return !!file && /\.(mp4|mov|m4v|mkv)$/i.test(file.path); }
  function needsTransform() { return rotation !== 0 || !!info?.requiresReencode && !!editSpec(); }
  function validDraft() { return !info?.supported || valid(readFields()); }
  function clearVideoTransform() {
    videoPreview.classList.remove("rotation-draft");
    for (const key of ["width", "height", "transform"]) videoPreview.style.removeProperty(key);
  }
  function applyVideoTransform() {
    if (mode !== "crop" || !rotation || !currentFile || !videoPreview.videoWidth || !videoPreview.videoHeight) {
      clearVideoTransform();
      return null;
    }
    const fitted = layout.fitRotation(stage.getBoundingClientRect(), videoPreview.videoWidth, videoPreview.videoHeight, rotation);
    videoPreview.classList.add("rotation-draft");
    Object.assign(videoPreview.style, { width: fitted.videoWidth + "px", height: fitted.videoHeight + "px",
      transform: "translate(-50%, -50%) rotate(" + rotation + "deg)" });
    return fitted;
  }

  function setMode(next) {
    if (isExporting || importButton.disabled || next === mode) return;
    if (next === "crop" && currentFile && !currentFile.streams?.some(stream => stream.type === "video" && !stream.attachedPic)) {
      const videoFile = mediaLibrary.list().find(file => file.streams?.some(stream => stream.type === "video" && !stream.attachedPic));
      if (!videoFile) { setMessage("Crop and Rotate require a video source. Import a video or stay in Trim.", "error"); return; }
      renderFile(videoFile);
    }
    mode = next;
    const active = next === "crop";
    $("editor-guide-open").dataset.guide = active ? "crop" : "trim";
    editor.classList.toggle("crop-mode", active);
    renderMediaBin();
    navCrop.classList.toggle("active", active);
    navTrim.classList.toggle("active", !active);
    navCrop.toggleAttribute("aria-current", active);
    navTrim.toggleAttribute("aria-current", !active);
    (active ? navCrop : navTrim).setAttribute("aria-current", "page");
    panel.hidden = seek.hidden = cropActions.hidden = !active;
    progressCard.hidden = true;
    streamOptionsPanel.hidden = true;
    streamOptionsButton.setAttribute("aria-expanded", "false");
    stopRangePreview();
    drag = null; clearGuides();
    emptyState.querySelector("p").textContent = active
      ? "Choose an H.264 or HEVC video to check compatibility and crop its visible frame."
      : "Choose a local video or audio file to inspect it and set your trim points.";
    emptyState.querySelector(".supported").textContent = active
      ? "H.264 / HEVC · MP4 · MOV · M4V · MKV"
      : "MP4 · MKV · MOV · AVI · WEBM · and more";
    // Automatically carry a completed Crop into Trim (as a real media
    // file), without switching the shared Media filter. Returning to Crop
    // restores the source frame, so the original crop can be enlarged.
    if (!active && cropSaved && currentFile) {
      const saved = savedCrops.get(currentFile.path);
      if (saved) {
        automaticCropSource = { source: currentFile, editedPath: saved.file.path };
        renderFile(saved.file);
      }
    } else if (active && savedTrimForCurrentRange()) {
      const edited = savedTrimForCurrentRange();
      automaticCropSource = null;
      renderFile(edited);
    } else if (active && automaticCropSource && automaticCropSource.editedPath === currentFile?.path) {
      const { source } = automaticCropSource;
      automaticCropSource = null;
      renderFile(source);
    }
    if (active && currentFile && sourcePath !== currentFile.path) inspectSource();
    else if (active && currentFile) sync();
    else updateOverlay();
    setMessage(active ? "Crop uses bitstream display boundaries; the source stays unchanged." : "Your source file is never modified.");
  }

  function snap(value) { return Math.round(value / 2) * 2; }
  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
  function valid(r) {
    return info?.supported && r && [r.x, r.y, r.width, r.height].every(n => Number.isSafeInteger(n) && n >= 0 && n % 2 === 0)
      && r.width >= 2 && r.height >= 2 && r.x + r.width <= info.width && r.y + r.height <= info.height;
  }
  function isFull(r) { return r && r.x === 0 && r.y === 0 && r.width === info.width && r.height === info.height; }
  function readFields() {
    return Object.fromEntries(Object.entries(fields).map(([k, field]) => [k, field.value === "" ? NaN : Number(field.value)]));
  }
  function previewReady() {
    return !videoPreview.error && videoPreview.readyState >= 1 && videoPreview.videoWidth === sourceInfo?.width && videoPreview.videoHeight === sourceInfo?.height;
  }
  function updateOverlay() {
    const fitted = applyVideoTransform();
    overlay.hidden = mode !== "crop" || !valid(rect) || !valid(readFields()) || !previewReady();
    guides.x.hidden = overlay.hidden || !snapEnabled || !drag?.guides?.x;
    guides.y.hidden = overlay.hidden || !snapEnabled || !drag?.guides?.y;
    shadeClip.hidden = overlay.hidden;
    if (overlay.hidden) return;
    let imageStyle;
    if (fitted) {
      imageStyle = { left: fitted.left + "px", top: fitted.top + "px", width: fitted.width + "px", height: fitted.height + "px" };
    } else {
      const v = videoPreview.getBoundingClientRect(), s = stage.getBoundingClientRect();
      const scale = Math.min(v.width / info.width, v.height / info.height);
      if (!scale) { overlay.hidden = shadeClip.hidden = true; return; }
      const w = info.width * scale, h = info.height * scale;
      imageStyle = { left: (v.left - s.left + (v.width - w) / 2) + "px", top: (v.top - s.top + (v.height - h) / 2) + "px", width: w + "px", height: h + "px" };
    }
    Object.assign(overlay.style, imageStyle);
    Object.assign(shadeClip.style, imageStyle);
    shadeClip.hidden = false;
    const displayedRect = outputRect();
    Object.assign(box.style, { left: (displayedRect.x / info.width * 100) + "%", top: (displayedRect.y / info.height * 100) + "%", width: (displayedRect.width / info.width * 100) + "%", height: (displayedRect.height / info.height * 100) + "%" });
    Object.assign(shade.style, { left: (displayedRect.x / info.width * 100) + "%", top: (displayedRect.y / info.height * 100) + "%", width: (displayedRect.width / info.width * 100) + "%", height: (displayedRect.height / info.height * 100) + "%" });
    overlay.classList.toggle("locked", isExporting);
  }
  function sync() {
    fillPositionPanel.hidden = fillMode === "crop";
    fillPositionButtons.forEach(button => { button.classList.toggle("selected", button.dataset.fillPosition === fillPosition); button.setAttribute("aria-pressed", String(button.dataset.fillPosition === fillPosition)); button.disabled = !info?.supported || isExporting; });
    fillButtons.forEach(button => { button.classList.toggle("selected", button.dataset.fill === fillMode); button.setAttribute("aria-pressed", String(button.dataset.fill === fillMode)); button.disabled = !info?.supported || isExporting; });
    shade.style.setProperty("--crop-mask", fillMode === "crop" ? "rgba(8,4,16,.68)" : fillMode);
    box.style.removeProperty("--crop-mask");
    panel.querySelector(".crop-notice").innerHTML = fillMode === "crop" ? "<strong>No re-encode · Display crop</strong><p>Changes the visible frame. Hidden pixels remain in the file; some players may display them. Not suitable for redacting private content.</p>" : "<strong>Re-encode required · " + fillMode + " fill</strong><p>Keeps the original frame size and replaces everything outside the selected area with solid " + fillMode + ". Audio is copied.</p>";
    const encodingStatus = $("crop-encoding-status");
    encodingStatus.dataset.state = fillMode === "crop" ? "copy" : "warning";
    encodingStatus.textContent = fillMode === "crop" ? "No re-encode · Display crop" : "Video re-encode · "+fillMode+" fill";
    const rotationContainerSupported = rotationSupported(currentFile);
    const validFields = valid(readFields());
    const hasCrop = !!rect && !isFull(rect);
    const hasEdit = hasCrop || rotation !== 0;
    const transform = needsTransform();
    if (transform) {
      encodingStatus.dataset.state = "warning";
      encodingStatus.textContent = hasCrop ? "Video re-encode · Audio copied" : "Rotation · Stream copy if supported";
      panel.querySelector(".crop-notice").innerHTML = hasCrop
        ? "<strong>Video re-encode required</strong><p>Rotation with a crop or fill is rendered only when you confirm. Audio is copied.</p>"
        : "<strong>Rotation preview · No processing yet</strong><p>Tries metadata-only rotation when confirmed; re-encodes video only if needed.</p>";
    }
    for (const button of Object.values(rotateButtons.whole)) button.disabled = !rotationContainerSupported || !sourceInfo || isExporting || !validDraft();
    for (const button of Object.values(rotateButtons.frame)) button.disabled = !currentFile || !validFields || !valid(rect) || isExporting;
    controls.disabled = !info?.supported || isExporting;
    presets.forEach(button => {
      if (!info?.supported || ["source", "free", "custom"].includes(button.dataset.ratio)) return;
      const [a, b] = button.dataset.ratio.split(":").map(Number);
      button.disabled = info.width < a * 2 || info.height < b * 2;
    });
    cropExport.disabled = isExporting || !currentFile || !validDraft();
    editorButtonLabel(cropExport, "download", hasCrop ? "Export cropped video" : "Export video");
    cropDone.disabled = isExporting || !hasEdit || !validDraft();
    batchButton.disabled = cropDone.disabled;
    const sourceDisplay = layout.orientedFrame({ width: videoPreview.videoWidth, height: videoPreview.videoHeight }, rotation);
    cropResolution.textContent = info?.supported
      ? (hasCrop && validFields && fillMode === "crop" ? rect.width + " × " + rect.height : info.width + " × " + info.height)
      : rotation && sourceDisplay.width ? sourceDisplay.width + " × " + sourceDisplay.height : "—";
    cropResolution.title = validFields ? cropResolution.textContent + " pixels" : "";
    hint.textContent = !info?.supported ? "" : !validFields ? "Use even pixel values within the source frame (minimum 2 × 2)." :
      !previewReady() ? "Preview unavailable or loading. You can still enter exact coordinates." :
      isFull(rect) ? "Drag a corner inward, or choose an aspect preset." : fillMode === "crop" ? "Drag the area or resize from its corners. Values snap to 2 px." : "Everything outside the selected area will be filled with " + fillMode + ". The original frame size is preserved.";
    updateOverlay();
  }
  fillButtons.forEach(button => button.addEventListener("click", () => { if (!isExporting) { fillMode = button.dataset.fill; markCropChanged(); sync(); } }));
  fillPositionButtons.forEach(button => button.addEventListener("click", () => { if (!isExporting && fillMode !== "crop") { fillPosition = button.dataset.fillPosition; markCropChanged(); sync(); } }));
  function setRect(next) {
    if (!valid(next)) return;
    markCropChanged();
    rect = next;
    for (const [k, f] of Object.entries(fields)) f.value = String(rect[k]);
    sync();
  }
  function clearPreset() { unlockRatio(); }
  function reset(lockOriginal = false) {
    if (!info?.supported) return;
    const gcd = (a,b) => b ? gcd(b,a%b) : a;
    const divisor = gcd(info.width, info.height);
    lockedRatio = lockOriginal ? [info.width/divisor, info.height/divisor] : null;
    $("crop-custom-ratio").hidden = true;
    selectPreset(lockOriginal ? "source" : "free");
    setRect({ x: 0, y: 0, width: info.width, height: info.height });
  }
  async function inspectSource() {
    if (!currentFile || mode !== "crop") return;
    if (sourcePath === currentFile.path) { sync(); return; }
    const request = ++token;
    sourcePath = currentFile.path;
    sourceInfo = info = rect = null; rotation = 0; clearVideoTransform();
    clearPreset();
    markCropChanged();
    fillMode = "crop"; fillPosition = "keep";
    Object.values(fields).forEach(f => f.value = "");
    compatibility.dataset.state = "checking";
    compatibility.textContent = "Checking codec and frame geometry…";
    $("crop-source-size").textContent = "—";
    sync();
    try {
      const result = await window.soleus.media.inspectCrop(sourcePath);
      if (request !== token || sourcePath !== currentFile?.path) return;
      sourceInfo = result; setGeometry();
      compatibility.dataset.state = info.supported ? "ready" : "blocked";
      compatibility.textContent = info.supported ? "" : info.reason;
      compatibility.hidden = info.supported;
      if (info.supported) {
        const saved = savedCrops.get(sourcePath);
        if (saved && saved.revision === currentFile?.revision) {
          rotation = saved.rotation || 0; setGeometry();
        }
        if (saved && saved.revision === currentFile?.revision && (valid(saved.rect) || !saved.spec && saved.rotation)) {
          fillMode = saved.fill; fillPosition = saved.position;
          if (!saved.spec) reset(saved.preset === "source");
          else {
            lockedRatio = saved.ratio;
            if (saved.preset === "custom") syncTurnedRatio(); else selectPreset(saved.preset);
            setRect(saved.rect);
          }
          cropSaved = true;
          editorButtonLabel(cropDone, "check", "Done");
          cropDone.classList.add("crop-done-saved");
          sync();
        } else reset();
      } else {
        const saved = savedCrops.get(sourcePath);
        if (saved && saved.revision === currentFile?.revision && saved.rotation) {
          rotation = saved.rotation;
          showCropSaved();
        }
        sync();
      }
    } catch (error) {
      if (request !== token) return;
      compatibility.dataset.state = "blocked";
      compatibility.textContent = error.message || "Compatibility check failed.";
      sync();
    }
  }
  for (const field of Object.values(fields)) {
    field.addEventListener("input", () => {
      if (isExporting) return;
      const next = readFields();
      if (valid(next)) { markCropChanged(); rect = next; if ((field === fields.width || field === fields.height) && lockedRatio && next.width * lockedRatio[1] !== next.height * lockedRatio[0]) unlockRatio(); }
      sync();
    });
    field.addEventListener("change", () => {
      sync();
    });
  }
  presets.forEach(button => button.addEventListener("click", () => {
    if (!info?.supported || isExporting) return;
    if (button.dataset.ratio === "source") return reset(true);
    if (button.dataset.ratio === "free") { unlockRatio(); return; }
    if (button.dataset.ratio === "custom") return;
    const [a, b] = button.dataset.ratio.split(":").map(Number);
    // Exact preset ratio while respecting 4:2:0's even coordinates and dimensions.
    const multiplier = Math.floor(Math.min(info.width / (a * 2), info.height / (b * 2))) * 2;
    if (multiplier < 2) return;
    const width = a * multiplier, height = b * multiplier;
    lockedRatio = [a,b];
    $("crop-custom-ratio").hidden = true;
    selectPreset(button.dataset.ratio);
    setRect({ x: snap((info.width - width) / 2), y: snap((info.height - height) / 2), width, height });
  }));
  $("crop-reset").addEventListener("click", () => {
    if (isExporting) return;
    rotation = 0; setGeometry(); clearVideoTransform(); reset(); markCropChanged(); sync();
  });
  box.addEventListener("pointerdown", event => {
    if (isExporting || !valid(rect) || !valid(readFields()) || event.button !== 0 || drag) return;
    if (lockedRatio && event.target.classList.contains("crop-edge")) return;
    event.preventDefault();
    box.setPointerCapture(event.pointerId);
    drag = { start: { ...rect }, x: event.clientX, y: event.clientY, handle: event.target.dataset.handle || "move", pointerId: event.pointerId, guides: {} };
  });
  box.addEventListener("pointermove", event => {
    if (!drag || drag.pointerId !== event.pointerId || isExporting) return;
    const bounds = overlay.getBoundingClientRect(), r = drag.start, h = drag.handle;
    if (!bounds.width || !bounds.height) return;
    const dx = snap((event.clientX - drag.x) * info.width / bounds.width);
    const dy = snap((event.clientY - drag.y) * info.height / bounds.height);
    let { x, y, width, height } = r;
    if (h === "move") {
      const result = layout.centerDrag({
        x: r.x + (event.clientX - drag.x) * info.width / bounds.width,
        y: r.y + (event.clientY - drag.y) * info.height / bounds.height,
        width, height
      }, info, bounds, snapEnabled, drag.guides);
      drag.guides = result.guides;
      ({ x, y } = result.rect);
    } else if (symmetryMode !== "off") {
      // Keep the selected center fixed while resizing the enabled axis.
      // Crop coordinates and dimensions remain aligned to even pixels.
      const symmetricX = symmetryMode === "vertical" || symmetryMode === "both";
      const symmetricY = symmetryMode === "horizontal" || symmetryMode === "both";
      const centerX = r.x + r.width / 2;
      const centerY = r.y + r.height / 2;
      const resizeX = symmetricX && (h.includes("w") || h.includes("e") || symmetryMode === "both");
      const resizeY = symmetricY && (h.includes("n") || h.includes("s") || symmetryMode === "both");
      if (resizeX) {
        const direction = h.includes("w") ? -1 : 1;
        const maxWidth = 2 * Math.min(centerX, info.width - centerX);
        width = snap(clamp(r.width + direction * dx * 2, 2, maxWidth));
        x = snap(centerX - width / 2);
      }
      if (resizeY) {
        const direction = h.includes("n") ? -1 : 1;
        const maxHeight = 2 * Math.min(centerY, info.height - centerY);
        height = snap(clamp(r.height + direction * dy * 2, 2, maxHeight));
        y = snap(centerY - height / 2);
      }
      // An inactive axis keeps its original geometry.
    } else if (lockedRatio) {
      const [a,b] = lockedRatio;
      const west = h.includes("w"), north = h.includes("n");
      const anchorX = west ? r.x+r.width : r.x, anchorY = north ? r.y+r.height : r.y;
      const maxW = west ? anchorX : info.width-anchorX, maxH = north ? anchorY : info.height-anchorY;
      const step = a%2 || b%2 ? 2 : 1;
      const maxK = Math.floor(Math.min(maxW/a,maxH/b)/step)*step;
      const rawW = r.width + (west ? -dx : dx), rawH = r.height + (north ? -dy : dy);
      const desiredK = (rawW/a + rawH/b)/2;
      const k = clamp(Math.round(desiredK/step)*step,step,maxK);
      if (maxK < step) return;
      width=a*k; height=b*k; x=west?anchorX-width:anchorX; y=north?anchorY-height:anchorY;
    } else {
      if (h.includes("w")) { x = clamp(r.x + dx, 0, r.x + r.width - 2); width = r.x + r.width - x; }
      if (h.includes("e")) width = clamp(r.width + dx, 2, info.width - r.x);
      if (h.includes("n")) { y = clamp(r.y + dy, 0, r.y + r.height - 2); height = r.y + r.height - y; }
      if (h.includes("s")) height = clamp(r.height + dy, 2, info.height - r.y);
    }
    setRect({ x, y, width, height });
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) box.addEventListener(event, e => { if (!drag || drag.pointerId === e.pointerId) { drag = null; clearGuides(); } });
  function cropSettings() {
    return {
      spec: editSpec(), rect: rect ? { ...rect } : null, fill: fillMode, position: fillPosition, rotation, transform: needsTransform(),
      ratio: lockedRatio ? [...lockedRatio] : null,
      preset: presets.find(button => button.classList.contains("selected"))?.dataset.ratio || "free"
    };
  }
  function showCropSaved() {
    cropSaved = true;
    editorButtonLabel(cropDone, "check", "Done");
    cropDone.classList.add("crop-done-saved");
  }
  // Every result is still made by the existing verified single-file crop path.
  // Sharing this helper also avoids producing a redundant version on Done
  // immediately after a batch has saved the current source.
  async function saveCropVersion(source, settings) {
    const existing = savedCrops.get(source.path);
    if (existing && mediaLibrary.get(existing.file.path) && existing.revision === source.revision && existing.rotation === settings.rotation && JSON.stringify(existing.spec) === JSON.stringify(settings.spec)) {
      savedCrops.set(source.path, { ...settings, revision: source.revision, file: existing.file });
      return { file: existing.file, reused: true };
    }
    const request = settings.transform
      ? { kind: "rotate", scope: "whole", degrees: settings.rotation, rect: settings.spec, inputPath: source.path }
      : { kind: "crop", inputPath: source.path, rect: settings.spec };
    const file = mediaLibrary.addEdit(await window.soleus.media.createEditPreview(request));
    savedCrops.set(source.path, { ...settings, revision: source.revision, file });
    return { file, reused: false };
  }

  batchButton.addEventListener("click", () => {
    if (!currentFile || isExporting || batchButton.disabled || !validDraft()) return;
    const settings = cropSettings();
    const spec = settings.spec;
    const operation = settings.transform ? "Rotation " + settings.rotation + "°" + (spec ? " · Crop/fill · Video re-encode" : " · Stream copy if supported") :
      spec.fill === "crop" ? "Remove · No re-encode" : (spec.fill === "black" ? "Fill black" : "Fill white") + (spec.center ? " · Center image" : " · Keep selection") + " · Video re-encode";
    drag = null; clearGuides();
    window.soleusOpenMediaBatch({
      title: settings.transform ? "Apply edit to videos" : "Apply crop to videos",
      specLabel: (spec ? "X " + spec.x + " · Y " + spec.y + " · " + spec.width + " × " + spec.height + " px | " : "") + operation,
      opener: batchButton, runningLabel: "Applying edit…", sync,
      async check(file) {
        if (settings.transform && !rotationSupported(file)) return { issue: "Rotation requires MP4, MOV, M4V or MKV.", note: "" };
        if (!spec) return { issue: null, note: "Rotation · Ready" };
        const geometry = file.path === currentFile?.path ? info : layout.orientedFrame(await window.soleus.media.inspectCrop(file.path), settings.rotation);
        return { issue: layout.cropIssue(spec, geometry), note: geometry.width + " × " + geometry.height + " · Ready" };
      },
      async apply(file) {
        const target = file.path === currentFile?.path ? info : await window.soleus.media.inspectCrop(file.path);
        const result = await saveCropVersion(file, { ...settings, transform: settings.rotation !== 0 || !!target?.requiresReencode });
        if (currentFile?.path === file.path) showCropSaved();
        return result;
      }
    });
  });

  cropDone.addEventListener("click", async () => {
    if (!currentFile || !validDraft() || isExporting || cropDone.disabled) return;
    const source = currentFile;
    const settings = cropSettings();
    if (!settings.spec && !settings.rotation) return;
    if (cropSaved) { setMessage("Already saved in Edited Videos.", "success"); return; }
    lockEditorSave(true);
    sync();
    cropDone.setAttribute("aria-busy", "true");
    editorButtonLabel(cropDone, "crop", "Saving…");
    setMessage("Creating a temporary edited video…");
    try {
      const result = await saveCropVersion(source, settings);
      showCropSaved();
      setMessage((result.reused ? "Already in Edited Videos: " : "Saved to Edited Videos: ") + result.file.name + ". You can continue adjusting the crop here.", "success");
    } catch (error) {
      markCropChanged();
      setMessage(error.message || "Could not create the edited video.", "error");
    } finally {
      cropDone.setAttribute("aria-busy", "false");
      lockEditorSave(false);
      sync();
    }
  });
  navCrop.addEventListener("click", () => setMode("crop"));
  navTrim.addEventListener("click", () => setMode("trim"));
  document.addEventListener("soleus:source-changed", () => {
    token++;
    sourcePath = null;
    sourceInfo = info = rect = null; rotation = 0; clearVideoTransform();
    drag = null; clearGuides();
    if (mode === "crop" && currentFile) inspectSource();
    else if (mode === "crop") { markCropChanged(); sync(); }
  });
  document.addEventListener("soleus:media-removed", event => {
    const path = event.detail.file.path;
    for (const [source, saved] of savedCrops) {
      if (source !== path && saved.file.path !== path) continue;
      savedCrops.delete(source);
      if (currentFile?.path === source) { markCropChanged(); sync(); }
    }
  });
  new ResizeObserver(updateOverlay).observe(stage);
  videoPreview.addEventListener("loadedmetadata", sync);
  videoPreview.addEventListener("error", sync);
  videoPreview.addEventListener("emptied", updateOverlay);
  document.addEventListener("fullscreenchange", updateOverlay);
  videoPreview.addEventListener("timeupdate", () => {
    $("crop-playhead").value = String(durationSeconds ? Math.round(videoPreview.currentTime / durationSeconds * 1000) : 0);
    $("crop-playhead-time").textContent = formatTime(videoPreview.currentTime, false);
  });
  $("crop-playhead").addEventListener("input", event => seekTo(Number(event.target.value) / 1000 * durationSeconds));

  function runRotation(scope, direction) {
    if (!currentFile || isExporting || !validDraft()) return;
    drag = null; clearGuides();
    if (scope === "frame") {
      if (!valid(rect)) return;
      const next = layout.turnSelection(rect, info);
      if (!next) { setMessage("The reversed aspect cannot fit inside this video.", "error"); return; }
      if (lockedRatio) { lockedRatio = [lockedRatio[1], lockedRatio[0]]; syncTurnedRatio(); }
      setRect(next);
      setMessage("Selection turned. Adjust the frame, then choose Done, Apply to… or Export.");
      return;
    }
    if (!rotationSupported(currentFile) || !sourceInfo) return;
    const next = info?.supported && valid(rect) ? layout.turnWithVideo(rect, info, direction) : null;
    rotation = (rotation + (direction === "right" ? 90 : 270)) % 360;
    setGeometry();
    if (lockedRatio) {
      lockedRatio = [lockedRatio[1], lockedRatio[0]];
      if (!presets.find(button => button.dataset.ratio === "source")?.classList.contains("selected")) syncTurnedRatio();
    }
    if (next) setRect(next); else markCropChanged();
    sync();
    setMessage("Rotation preview: " + rotation + "°. No processing until you confirm.");
  }
  for (const [scope, directions] of Object.entries(rotateButtons)) {
    for (const direction of ["left", "right"]) {
      directions[direction].addEventListener("click", () => runRotation(scope, direction));
    }
  }
  cropExport.addEventListener("click", async () => {
    if (mode !== "crop" || !currentFile || isExporting || importButton.disabled) return;
    const hasCrop = !!rect && !isFull(rect);
    if (!validDraft()) return;
    const settings = cropSettings();
    activeJobId = crypto.randomUUID();
    lockEditorSave(true);
    sync();
    progressCard.hidden = false;
    progressCard.classList.remove("completed");
    progressPercent.hidden = false;
    progressFill.style.width = "0%";
    progressPercent.textContent = "0%";
    progressTitle.textContent = "Choose a save location…";
    cancelButton.hidden = true;
    status.textContent = "Exporting…";
    let cancelRequested = false;
    const onCancel = () => { cancelRequested = true; };
    cancelButton.addEventListener("click", onCancel);
    const unsubscribe = window.soleus.media.onTrimProgress(payload => {
      if (payload.jobId !== activeJobId || cancelRequested) return;
      progressFill.style.width = payload.percent + "%";
      progressPercent.textContent = payload.percent + "%";
      progressTitle.textContent = payload.percent >= 96 ? "Verifying output…" :
        settings.transform ? "Rendering confirmed edit…" : hasCrop ? (fillMode === "crop" ? "Copying cropped streams · No re-encode" : "Encoding cropped video · Copying audio") : "Preparing video for export…";
      cancelButton.hidden = payload.percent >= 96;
    });
    try {
      const result = settings.transform
        ? await window.soleus.media.exportVideo({ jobId: activeJobId, inputPath: currentFile.path, rotation: { degrees: settings.rotation, rect: settings.spec } })
        : hasCrop
        ? await window.soleus.media.cropVideo({ jobId: activeJobId, inputPath: currentFile.path, rect: editSpec() })
        : await window.soleus.media.exportVideo({ jobId: activeJobId, inputPath: currentFile.path });
      if (result.canceled) {
        status.textContent = "Ready";
        setMessage("Export canceled. The current edit remains available.", "success");
        progressCard.hidden = true;
        return;
      }
      progressCard.classList.add("completed");
      progressFill.style.width = "100%";
      progressPercent.hidden = true;
      progressTitle.textContent = "✓ Export complete";
      status.textContent = "Export complete";
      const detail = settings.transform
        ? " · " + result.width + " × " + result.height + " · " + formatBytes(result.size) + (result.reencoded ? " · Video re-encoded; audio copied." : " · Streams copied; no re-encoding.")
        : hasCrop
        ? " · " + result.width + " × " + result.height + " · " + formatBytes(result.size) + (fillMode === "crop" ? " · Streams copied; no re-encoding." : " · Video re-encoded; audio copied.")
        : " · " + formatBytes(result.size) + " · Current edited video copied without re-encoding.";
      setMessage("Saved " + result.outputPath + detail, "success");
    } catch (error) {
      status.textContent = cancelRequested ? "Export canceled" : "Export failed";
      progressTitle.textContent = status.textContent;
      setMessage(cancelRequested ? "Export canceled. Your current edit is unchanged." : error.message || "Export failed.", cancelRequested ? "" : "error");
    } finally {
      unsubscribe();
      cancelButton.removeEventListener("click", onCancel);
      cancelButton.disabled = false;
      cancelButton.hidden = true;
      activeJobId = null;
      lockEditorSave(false);
      sync();
    }
  });
})();
