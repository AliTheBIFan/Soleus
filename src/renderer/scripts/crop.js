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
    <div class="crop-title"><span class="crop-title-icon">${soleusIcon("crop")}</span><div><h3>Crop area</h3><span>Adjust the visible frame</span></div></div>
    <div id="crop-compatibility" class="crop-compatibility" role="status">Checking source…</div>
    <fieldset id="crop-controls" aria-label="Crop dimensions and aspect presets" disabled>
      <div class="crop-label-row"><span>Frame coordinates</span><button id="crop-reset" class="text-button" type="button">${soleusIcon("reset")} Reset</button></div>
      <div class="crop-fields">
        <label>Left (X)<input id="crop-x" type="number" min="0" step="2" inputmode="numeric"></label>
        <label>Top (Y)<input id="crop-y" type="number" min="0" step="2" inputmode="numeric"></label>
        <label>Width<input id="crop-width" type="number" min="2" step="2" inputmode="numeric"></label>
        <label>Height<input id="crop-height" type="number" min="2" step="2" inputmode="numeric"></label>
      </div>
      <div class="crop-label-row"><span>Aspect presets</span><button id="crop-magnet" class="crop-magnet" type="button" aria-label="Snap to center" title="Snap to center (on)" aria-pressed="true">${soleusIcon("magnet")}</button></div>
      <div id="crop-presets" class="crop-presets">
        <button type="button" data-ratio="source">Original</button>
        <button type="button" data-ratio="free" class="selected" aria-pressed="true">Free</button>
        <button type="button" data-ratio="16:9">16:9</button>
        <button type="button" data-ratio="9:16">9:16</button>
        <button type="button" data-ratio="1:1">1:1</button>
        <button type="button" data-ratio="4:3">4:3</button>
        <button type="button" data-ratio="4:5">4:5</button>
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
    <button id="crop-apply-to" class="secondary-button crop-apply-to" type="button" disabled>${soleusIcon("duplicate")} Apply to…</button>
    <p id="crop-hint" class="crop-hint" aria-live="polite"></p>
    <div class="crop-notice"><strong>No re-encode · Display crop</strong><p>Changes the visible frame in the encoded video. Hidden pixels remain in the file; some players may display them. Not suitable for redacting private content.</p></div>
  `;
  inspector.append(panel);
  // Like Merge's export area, these controls stay outside the scrolling
  // Inspector body. All existing handlers and IDs are kept.
  const cropActions = document.createElement("div");
  cropActions.className = "crop-actions";
  cropActions.hidden = true;
  cropActions.innerHTML = `<div class="crop-output"><span>Visible output</span><strong id="crop-resolution">—</strong><small id="crop-source-size">—</small><small id="crop-encoding-status" data-state="copy">No re-encode · Display crop</small></div><button id="crop-done" class="secondary-button" type="button" disabled>${soleusIcon("crop")} Done</button><button id="crop-export" class="primary-button crop-export" type="button" disabled>${soleusIcon("download")} Export cropped video</button>`;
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
  const magnet = $("crop-magnet");
  const batchButton = $("crop-apply-to");
  const guides = { x: $("crop-center-x"), y: $("crop-center-y") };
  const layout = window.soleusCropLayout;
  let snapEnabled = true;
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
  function editSpec() { return isFull(rect) ? null : { ...rect, fill: fillMode, center: fillMode !== "crop" && fillPosition === "center" }; }
  let mode = "trim", info = null, rect = null, sourcePath = null, token = 0, drag = null, lockedRatio = null;
  function selectPreset(name) { presets.forEach(button => { const selected = button.dataset.ratio === name; button.classList.toggle("selected", selected); button.setAttribute("aria-pressed", String(selected)); }); box.classList.toggle("ratio-locked", lockedRatio !== null); }
  function unlockRatio() { lockedRatio = null; selectPreset("free"); }

  function setMode(next) {
    if (isExporting || importButton.disabled || next === mode) return;
    mode = next;
    const active = next === "crop";
    editor.classList.toggle("crop-mode", active);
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
      : "Choose a local video to inspect it and set your trim points.";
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
    } else if (active && automaticCropSource?.editedPath === currentFile?.path) {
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
    return !videoPreview.error && videoPreview.readyState >= 1 && videoPreview.videoWidth === info?.width && videoPreview.videoHeight === info?.height;
  }
  function updateOverlay() {
    overlay.hidden = mode !== "crop" || !valid(rect) || !valid(readFields()) || !previewReady();
    guides.x.hidden = overlay.hidden || !snapEnabled || !drag?.guides?.x;
    guides.y.hidden = overlay.hidden || !snapEnabled || !drag?.guides?.y;
    shadeClip.hidden = overlay.hidden;
    if (overlay.hidden) return;
    const v = videoPreview.getBoundingClientRect(), s = stage.getBoundingClientRect();
    const scale = Math.min(v.width / info.width, v.height / info.height);
    if (!scale) { overlay.hidden = true; return; }
    const w = info.width * scale, h = info.height * scale;
    const imageLeft = (v.left - s.left + (v.width - w) / 2);
    const imageTop = (v.top - s.top + (v.height - h) / 2);
    const imageStyle = { left: imageLeft + "px", top: imageTop + "px", width: w + "px", height: h + "px" };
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
    controls.disabled = !info?.supported || isExporting;
    presets.forEach(button => {
      if (!info?.supported || button.dataset.ratio === "source" || button.dataset.ratio === "free") return;
      const [a, b] = button.dataset.ratio.split(":").map(Number);
      button.disabled = info.width < a * 2 || info.height < b * 2;
    });
    const validFields = valid(readFields());
    cropExport.disabled = isExporting || !validFields || isFull(rect);
    cropDone.disabled = isExporting || !validFields || isFull(rect);
    batchButton.disabled = cropDone.disabled;
    cropResolution.textContent = validFields ? (fillMode === "crop" ? rect.width + " × " + rect.height : info.width + " × " + info.height) : "—";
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
    selectPreset(lockOriginal ? "source" : "free");
    setRect({ x: 0, y: 0, width: info.width, height: info.height });
  }
  async function inspectSource() {
    if (!currentFile || mode !== "crop") return;
    if (sourcePath === currentFile.path) { sync(); return; }
    const request = ++token;
    sourcePath = currentFile.path;
    info = rect = null;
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
      info = result;
      compatibility.dataset.state = info.supported ? "ready" : "blocked";
      compatibility.textContent = info.supported ? (info.codec === "hevc" ? "HEVC / H.265" : "AVC / H.264") + " · Compatible" : info.reason;
      if (info.supported) {
        $("crop-source-size").textContent = "Source: " + info.width + " × " + info.height + " px";
        fields.x.max = info.width - 2;
        fields.y.max = info.height - 2;
        fields.width.max = info.width;
        fields.height.max = info.height;
        const saved = savedCrops.get(sourcePath);
        if (saved && saved.revision === currentFile?.revision && valid(saved.rect)) {
          fillMode = saved.fill; fillPosition = saved.position;
          lockedRatio = saved.ratio;
          selectPreset(saved.preset);
          setRect(saved.rect);
          cropSaved = true;
          editorButtonLabel(cropDone, "check", "Done");
          cropDone.classList.add("crop-done-saved");
          sync();
        } else reset();
      } else sync();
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
    const [a, b] = button.dataset.ratio.split(":").map(Number);
    // Exact preset ratio while respecting 4:2:0's even coordinates and dimensions.
    const multiplier = Math.floor(Math.min(info.width / (a * 2), info.height / (b * 2))) * 2;
    if (multiplier < 2) return;
    const width = a * multiplier, height = b * multiplier;
    lockedRatio = [a,b];
    selectPreset(button.dataset.ratio);
    setRect({ x: snap((info.width - width) / 2), y: snap((info.height - height) / 2), width, height });
  }));
  $("crop-reset").addEventListener("click", () => reset());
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
      spec: editSpec(), rect: { ...rect }, fill: fillMode, position: fillPosition,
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
    if (existing && existing.revision === source.revision && JSON.stringify(existing.spec) === JSON.stringify(settings.spec)) {
      savedCrops.set(source.path, { ...settings, revision: source.revision, file: existing.file });
      return { file: existing.file, reused: true };
    }
    const file = mediaLibrary.addEdit(await window.soleus.media.createEditPreview({
      kind: "crop", inputPath: source.path, rect: settings.spec
    }));
    savedCrops.set(source.path, { ...settings, revision: source.revision, file });
    return { file, reused: false };
  }

  const batchDialog = $("crop-batch-dialog");
  const batchList = $("crop-batch-list");
  const batchApply = $("crop-batch-apply");
  const batchCancel = $("crop-batch-cancel");
  const batchClose = $("crop-batch-close");
  const batchSelectAll = $("crop-batch-select-all");
  const batchStatus = $("crop-batch-status");
  const categories = ["imported", "edited"];
  let batch = null;
  const probeSlots = [Promise.resolve(), Promise.resolve()];

  function batchEntries(state) { return state.entries.filter(entry => entry.category === state.category); }
  function updateBatch(state) {
    if (batch !== state) return;
    const choosing = state.phase === "select";
    const running = state.phase === "running";
    const available = batchEntries(state).filter(entry => entry.status === "ready");
    for (const [entry, row] of state.rows) {
      row.checkbox.checked = state.selected.has(entry.file.path);
      row.checkbox.disabled = !choosing || entry.status !== "ready";
      row.label.classList.toggle("selected", row.checkbox.checked);
      row.label.dataset.state = entry.status;
      row.note.textContent = entry.note;
      row.note.title = entry.note;
    }
    for (const category of categories) {
      const button = $("crop-batch-" + category);
      const entries = state.entries.filter(entry => entry.category === category);
      const selected = entries.filter(entry => state.selected.has(entry.file.path)).length;
      button.setAttribute("aria-pressed", String(state.category === category));
      button.querySelector("small").textContent = selected + " / " + entries.length;
    }
    const allSelected = available.length > 0 && available.every(entry => state.selected.has(entry.file.path));
    batchSelectAll.textContent = allSelected ? "Clear selection in tab" : batchEntries(state).some(entry => entry.status === "checking") ? "Select ready" : "Select compatible";
    batchSelectAll.disabled = !choosing || available.length === 0;
    $("crop-batch-count").textContent = state.selected.size + " selected across both tabs";
    batchApply.disabled = !choosing || state.selected.size === 0;
    batchApply.hidden = state.phase === "complete";
    batchApply.textContent = running ? "Applying…" : "Apply to " + state.selected.size + " video" + (state.selected.size === 1 ? "" : "s");
    batchCancel.textContent = running ? "Stop after current" : choosing ? "Cancel" : "Close";
    batchCancel.disabled = running && state.stop;
    batchClose.disabled = running;
  }
  function renderBatch(state) {
    batchList.replaceChildren();
    state.rows.clear();
    const entries = batchEntries(state);
    if (!entries.length) {
      const empty = document.createElement("p"); empty.className = "shared-media-empty";
      empty.textContent = "No videos in this category."; batchList.append(empty);
    }
    for (const entry of entries) {
      const file = entry.file;
      const label = document.createElement("label"); label.className = "crop-batch-row"; label.title = file.name;
      const checkbox = document.createElement("input"); checkbox.type = "checkbox";
      checkbox.setAttribute("aria-label", "Select " + file.name);
      const info = document.createElement("span"); info.className = "crop-batch-info";
      const name = document.createElement("strong"); name.textContent = file.name;
      const details = document.createElement("small"); details.textContent = mediaRowDetails(file);
      const note = document.createElement("small"); note.className = "crop-batch-row-note";
      info.append(name, details, note);
      label.append(window.soleusEditorThumbnails(file), info, checkbox);
      checkbox.addEventListener("change", () => {
        if (batch !== state || state.phase !== "select" || entry.status !== "ready") return;
        if (checkbox.checked) state.selected.add(file.path);
        else state.selected.delete(file.path);
        updateBatch(state);
      });
      batchList.append(label);
      state.rows.set(entry, { label, checkbox, note });
    }
    updateBatch(state);
  }
  // Two probes at a time; never launch one process per video all at once.
  // Closing/reopening or starting Apply invalidates pending results.
  async function checkBatch(state) {
    let index = 0;
    async function worker() {
      while (batch === state && state.phase === "select" && index < state.entries.length) {
        const entry = state.entries[index++];
        try {
          const geometry = entry.file.path === currentFile?.path ? info : await window.soleus.media.inspectCrop(entry.file.path);
          if (batch !== state || state.phase !== "select") return;
          const issue = layout.cropIssue(state.settings.spec, geometry);
          entry.status = issue ? "blocked" : "ready";
          entry.note = issue || (geometry.width + " × " + geometry.height + " · Ready");
        } catch (error) {
          if (batch !== state || state.phase !== "select") return;
          entry.status = "blocked"; entry.note = error.message || "Could not inspect this video.";
        }
        updateBatch(state);
      }
    }
    const tasks = probeSlots.map((previous, slot) => {
      const task = previous.then(worker);
      probeSlots[slot] = task.catch(() => {});
      return task;
    });
    await Promise.all(tasks);
    if (batch === state && state.phase === "select") {
      batchStatus.textContent = "Select compatible videos. Results will be saved to Edited Videos; sources stay unchanged.";
    }
  }
  function openBatch() {
    if (!currentFile || isExporting || batchButton.disabled || batchDialog.open || !valid(readFields()) || !editSpec()) return;
    const settings = cropSettings();
    const state = {
      settings, category: mediaLibrary.filter, selected: new Set(), rows: new Map(),
      phase: "select", stop: false,
      entries: categories.flatMap(category => mediaLibrary.list(category).map(file => ({
        category, file, status: "checking", note: "Checking crop compatibility…"
      })))
    };
    batch = state;
    const { x, y, width, height, fill, center } = settings.spec;
    const operation = fill === "crop" ? "Remove · No re-encode" : (fill === "black" ? "Fill black" : "Fill white") + (center ? " · Center image" : " · Keep selection") + " · Video re-encode";
    $("crop-batch-spec").textContent = "X " + x + " · Y " + y + " · " + width + " × " + height + " px | " + operation;
    batchStatus.textContent = "Checking compatibility. Select videos from either tab.";
    drag = null; clearGuides();
    renderBatch(state);
    batchDialog.showModal();
    void checkBatch(state);
  }
  function closeBatch() {
    if (!batch || batch.phase === "running") return;
    batch = null;
    batchDialog.close();
    batchButton.focus();
  }
  batchButton.addEventListener("click", openBatch);
  batchClose.addEventListener("click", closeBatch);
  batchDialog.addEventListener("cancel", event => { event.preventDefault(); closeBatch(); });
  batchDialog.addEventListener("close", () => { if (batch?.phase !== "running" && !batchDialog.open) batch = null; });
  for (const category of categories) $("crop-batch-" + category).addEventListener("click", () => {
    if (!batch || batch.category === category) return;
    batch.category = category; renderBatch(batch);
    batchList.scrollTop = 0;
  });
  batchSelectAll.addEventListener("click", () => {
    if (!batch || batch.phase !== "select") return;
    const entries = batchEntries(batch).filter(entry => entry.status === "ready");
    const clear = entries.every(entry => batch.selected.has(entry.file.path));
    for (const entry of entries) {
      if (clear) batch.selected.delete(entry.file.path); else batch.selected.add(entry.file.path);
    }
    updateBatch(batch);
  });
  batchCancel.addEventListener("click", () => {
    if (batch?.phase !== "running") return closeBatch();
    batch.stop = true;
    batchStatus.textContent = "Stopping after the current video finishes…";
    updateBatch(batch);
  });
  batchApply.addEventListener("click", async () => {
    const state = batch;
    if (!state || state.phase !== "select" || isExporting || !state.selected.size) return;
    const selected = state.entries.filter(entry => state.selected.has(entry.file.path) && entry.status === "ready");
    if (!selected.length) return;
    state.phase = "running";
    for (const entry of state.entries) if (entry.status === "checking") { entry.status = "skipped"; entry.note = "Not checked"; }
    for (const entry of selected) { entry.status = "queued"; entry.note = "Waiting…"; }
    lockEditorSave(true);
    sync();
    updateBatch(state);
    let saved = 0, reused = 0, failed = 0, stopped = 0;
    try {
      for (const [index, entry] of selected.entries()) {
        if (state.stop) {
          entry.status = "skipped"; entry.note = "Not processed"; stopped++;
          updateBatch(state);
          continue;
        }
        entry.status = "running"; entry.note = "Applying crop…";
        batchStatus.textContent = "Processing " + (index + 1) + " / " + selected.length + ": " + entry.file.name;
        updateBatch(state);
        try {
          const result = await saveCropVersion(entry.file, state.settings);
          entry.status = "saved";
          entry.note = result.reused ? "Already in Edited Videos" : "Saved to Edited Videos";
          if (result.reused) reused++; else saved++;
          if (currentFile?.path === entry.file.path) showCropSaved();
        } catch (error) {
          failed++;
          entry.status = "blocked"; entry.note = error.message || "Crop failed.";
        }
        updateBatch(state);
      }
    } finally {
      state.phase = "complete";
      lockEditorSave(false);
      sync();
      const summary = saved + " saved · " + reused + " already saved · " + failed + " failed" + (stopped ? " · " + stopped + " not processed" : "");
      batchStatus.textContent = summary;
      setMessage(summary + ". Results are in Edited Videos.", failed ? "error" : "success");
      updateBatch(state);
    }
  });

  cropDone.addEventListener("click", async () => {
    if (!currentFile || !valid(readFields()) || isExporting || cropDone.disabled) return;
    const source = currentFile;
    const settings = cropSettings();
    if (!settings.spec) return;
    if (cropSaved) { setMessage("Already saved in Edited Videos.", "success"); return; }
    lockEditorSave(true);
    sync();
    cropDone.setAttribute("aria-busy", "true");
    editorButtonLabel(cropDone, "crop", "Saving…");
    setMessage("Creating a temporary cropped video…");
    try {
      const result = await saveCropVersion(source, settings);
      showCropSaved();
      setMessage((result.reused ? "Already in Edited Videos: " : "Saved to Edited Videos: ") + result.file.name + ". You can continue adjusting the crop here.", "success");
    } catch (error) {
      markCropChanged();
      setMessage(error.message || "Could not create the cropped video.", "error");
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
    info = rect = null;
    drag = null; clearGuides();
    if (mode === "crop") inspectSource();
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

  cropExport.addEventListener("click", async () => {
    if (mode !== "crop" || isExporting || importButton.disabled || !valid(readFields()) || isFull(rect)) return;
    isExporting = true;
    activeJobId = crypto.randomUUID();
    importButton.disabled = changeVideoButton.disabled = navCrop.disabled = navTrim.disabled = true;
    sync();
    progressCard.hidden = false;
    progressCard.classList.remove("completed");
    progressPercent.hidden = false;
    progressFill.style.width = "0%";
    progressPercent.textContent = "0%";
    progressTitle.textContent = "Choose a save location…";
    cancelButton.hidden = true;
    status.textContent = "Cropping…";
    let cancelRequested = false;
    const onCancel = () => { cancelRequested = true; };
    cancelButton.addEventListener("click", onCancel);
    const unsubscribe = window.soleus.media.onTrimProgress(payload => {
      if (payload.jobId !== activeJobId || cancelRequested) return;
      progressFill.style.width = payload.percent + "%";
      progressPercent.textContent = payload.percent + "%";
      progressTitle.textContent = payload.percent >= 96 ? "Verifying output…" : fillMode === "crop" ? "Copying streams · No re-encode" : "Encoding video · Copying audio";
      cancelButton.hidden = payload.percent >= 96;
    });
    try {
      const result = await window.soleus.media.cropVideo({ jobId: activeJobId, inputPath: currentFile.path, rect: editSpec() });
      if (result.canceled) {
        status.textContent = "Ready";
        setMessage("Crop canceled before export.");
        progressCard.hidden = true;
        return;
      }
      progressCard.classList.add("completed");
      progressFill.style.width = "100%";
      progressPercent.hidden = true;
      progressTitle.textContent = "✓ Crop complete";
      status.textContent = "Crop complete";
      setMessage("Saved " + result.outputPath + " · " + result.width + " × " + result.height + " · " + formatBytes(result.size) + (fillMode === "crop" ? ". Streams copied; no re-encoding." : ". Video re-encoded; audio copied."), "success");
    } catch (error) {
      status.textContent = cancelRequested ? "Crop canceled" : "Crop failed";
      progressTitle.textContent = status.textContent;
      setMessage(cancelRequested ? "Crop canceled. No incomplete output was published." : error.message, cancelRequested ? "" : "error");
    } finally {
      unsubscribe();
      cancelButton.removeEventListener("click", onCancel);
      cancelButton.disabled = false;
      cancelButton.hidden = true;
      isExporting = false;
      activeJobId = null;
      importButton.disabled = changeVideoButton.disabled = navCrop.disabled = navTrim.disabled = false;
      sync();
    }
  });
})();
