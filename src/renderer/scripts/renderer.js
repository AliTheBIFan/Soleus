const soleusIcons = {"scissors":"<circle cx=\"6\" cy=\"6\" r=\"3\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><path d=\"m8.2 8.2 12.8 12.8M8.2 15.8 21 3\"/>","crop":"<path d=\"M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14\"/>","merge":"<path d=\"M4 5h4l4 5 4-5h4m-3-3 3 3-3 3M4 19h4l8-10h4m-3 7 3 3-3 3\"/>","media":"<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"m3 15 5-5 5 5 2-2 6 6\"/><circle cx=\"15\" cy=\"8\" r=\"2\"/>","player":"<rect x=\"2\" y=\"4\" width=\"20\" height=\"16\" rx=\"3\"/><path d=\"m10 8 6 4-6 4z\"/>","inspector":"<path d=\"M4 7h16M4 12h16M4 17h16\"/><circle cx=\"8\" cy=\"7\" r=\"2\" fill=\"#171222\"/><circle cx=\"15\" cy=\"12\" r=\"2\" fill=\"#171222\"/><circle cx=\"9\" cy=\"17\" r=\"2\" fill=\"#171222\"/>","timeline":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M8 4v16m5-12h5m-5 4h3m-5 4h7\"/>","details":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v5m0-8v.01\"/>","play":"<path d=\"m8 5 11 7-11 7z\" fill=\"currentColor\" stroke=\"none\"/>","pause":"<path d=\"M8 5v14M16 5v14\" stroke-width=\"3\"/>"};
Object.assign(soleusIcons, {
  volume:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>',
  mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>',
  trash:'<path d="M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6"/>',
  captions:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M5 12h5m4 0h5M5 16h8m3 0h3"/>',
  waveform:'<path d="M3 10v4M7 5v14M12 8v8M17 4v16M21 10v4"/>',
  duplicate:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>',
  fullscreen:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  exitFullscreen:'<path d="M3 8h5V3m8 0v5h5M8 21v-5H3m13 5v-5h5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  film:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4m-4 8h4M17 8h4m-4 8h4"/>',
  stepBack:'<path d="M5 5v14m14-14-11 7 11 7z"/>',
  stepForward:'<path d="M19 5v14M5 5l11 7-11 7z"/>',
  markIn:'<path d="M7 4H4v16h3m3-8h10m-4-4 4 4-4 4"/>',
  markOut:'<path d="M17 4h3v16h-3m-13-8h10m-4-4 4 4-4 4"/>',
  reset:'<path d="M3 11a9 9 0 1 1 2 6M3 5v6h6"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  folderOpen:'<path d="M3 19V5a2 2 0 0 1 2-2h4l2 3h7a2 2 0 0 1 2 2v2M3 19l3-9h15a1 1 0 0 1 1 1l-3 8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  fileVideo:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 12l6 3-6 3z"/>',
  magnet:'<path d="M6 9V4h4v9a2 2 0 0 0 4 0V4h4v9a6 6 0 0 1-12 0V9zm0 0h4m4 0h4"/>',
  symmetry:'<path d="M12 3v18M4 7l4 5-4 5m16-10-4 5 4 5"/>',
  rotateLeft:'<path d="M3 10a9 9 0 1 1 2.6 6.4M3 4v6h6"/>',
  rotateRight:'<path d="M21 10a9 9 0 1 0-2.6 6.4M21 4v6h-6"/>',
  range:'<path d="M4 6v12m16-12v12M4 12h16"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  moveLeft:'<path d="M19 12H5m7-7-7 7 7 7"/>',
  moveRight:'<path d="M5 12h14m-7-7 7 7-7 7"/>',
  clearTimeline:'<path d="M4 6h16M7 6V4h10v2m-11 0 1 14h10l1-14M10 10v6m4-6v6"/>'
});
function soleusIcon(name) { return '<svg class="soleus-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + soleusIcons[name] + '</svg>'; }
const $ = id => document.getElementById(id);
for (const element of document.querySelectorAll("[data-media-icon]")) element.innerHTML = soleusIcon(element.dataset.mediaIcon);

const status = $("app-status");
const importButton = $("import-button");
const emptyImportButton = $("empty-import-button");
const changeVideoButton = $("change-video-button");
const mediaBin = $("media-bin");
const mediaBinList = $("media-bin-list");
const mediaCount = $("media-count");
const emptyState = $("empty-state");
const editor = $("editor");
const message = $("message");
const timeFields = ["hours", "minutes", "seconds", "milliseconds"];
const timeValidation = $("time-validation");
function timeInput(prefix, unit) { return $(`${prefix}-${unit}`); }
const startRange = $("start-range");
const endRange = $("end-range");
const rangeSelected = $("range-selected");
const clipDuration = $("clip-duration");
const totalDuration = $("total-duration");
const outputEstimate = $("output-estimate");
const exportButton = $("export-button");
const progressCard = $("progress-card");
const progressFill = $("progress-fill");
const progressPercent = $("progress-percent");
const progressTitle = $("progress-title");
const cancelButton = $("cancel-button");
const videoPreview = $("video-preview");
const previewPlaceholder = $("preview-placeholder");
const playbackTime = $("playback-time");
const playheadRange = $("playhead-range");
const timelineTrack = $("timeline-track");
const streamOptionsButton = $("stream-options-button");
const streamOptionsPanel = $("stream-options-panel");
const splitVideoButton = $("split-video-button");
const openSplitToolButton = $("open-split-tool");
const splitConfigPanel = $("split-config-panel");
const splitBackButton = $("split-back-button");

const playheadIndicator = $("playhead-indicator");
const playPauseButton = $("play-pause-button");
const stepBackButton = $("step-back-button");
const stepForwardButton = $("step-forward-button");
const muteButton = $("mute-button");
const playerStatus = $("player-status");
const previewCard = $("preview-card");
const fullscreenButton = $("fullscreen-button");
const markInButton = $("mark-in-button");
const markOutButton = $("mark-out-button");
const previewRangeButton = $("preview-range-button");
const selectionPreviewOverlay = $("selection-preview-overlay");
const selectionPreviewVideo = $("selection-preview-video");
const selectionPreviewPlay = $("selection-preview-play");
const selectionPreviewSeek = $("selection-preview-seek");
const selectionPreviewTime = $("selection-preview-time");
const selectionPreviewRangeLabel = $("selection-preview-range-label");
const editModeInputs = [...document.querySelectorAll('input[name="edit-mode"]')];
let trimQualityMode="stream-copy";
const trimQualityInputs=[...document.querySelectorAll("[data-trim-quality-input]")];
const trimQualityNotes=[...document.querySelectorAll("[data-trim-quality-note]")];
function setTrimQualityMode(value){
 if(!["stream-copy","exact"].includes(value))return;
 trimQualityMode=value;
 trimQualityInputs.forEach(input=>{input.checked=input.value===value;});
 const note=value==="stream-copy"
  ?"Fast, no re-encode. Cuts can only start on keyframes, so the boundary may move by a few frames or, with long GOPs, around a second."
  :"Exact timing: FFmpeg decodes to the requested timestamps and re-encodes the selected audio/video streams. Export takes longer; the original file stays unchanged.";
 trimQualityNotes.forEach(element=>{element.textContent=note;});
 const pill=$("trim-quality-pill");
 if(pill)pill.textContent=value==="stream-copy"?"Stream Copy · no re-encode":"Exact Cut · re-encode";
 document.dispatchEvent(new CustomEvent("soleus:trim-quality-changed"));
 updateRangeDisplay();
}
trimQualityInputs.forEach(input=>input.addEventListener("change",()=>{if(input.checked)setTrimQualityMode(input.value);}));

// Static panel structure is shared with the visual system used in Merge.
const detailsButton = $("inspector-details-button");
const detailsPanel = $("inspector-details");
detailsButton.addEventListener("click", () => {
  detailsPanel.hidden = !detailsPanel.hidden;
  detailsButton.setAttribute("aria-expanded", String(!detailsPanel.hidden));
});
function editorButtonLabel(button, icon, label = "") {
  button.innerHTML = soleusIcon(icon) + (label ? " " + label : "");
}
document.querySelectorAll("[data-editor-icon]").forEach(element => {
  element.insertAdjacentHTML("afterbegin", soleusIcon(element.dataset.editorIcon) + " ");
});
document.querySelectorAll(".nav-icon").forEach((node, i) => { node.innerHTML = soleusIcon(["scissors", "crop", "merge", "waveform", "captions"][i]); });
editorButtonLabel(importButton, "plus", "Import media");
editorButtonLabel(emptyImportButton, "plus", "Choose video");
editor.querySelector(".source-icon").innerHTML = soleusIcon("film");
editorButtonLabel(detailsButton, "details", "Details");
editorButtonLabel(stepBackButton, "stepBack");
editorButtonLabel(stepForwardButton, "stepForward");
editorButtonLabel(muteButton, "volume");
editorButtonLabel(fullscreenButton, "fullscreen");
editorButtonLabel(streamOptionsButton, "more");
editorButtonLabel($("reset-range"), "reset", "Reset range");
editorButtonLabel(previewRangeButton, "play", "Preview Selection");
markInButton.querySelector("span").innerHTML = soleusIcon("markIn");
markOutButton.querySelector("span").innerHTML = soleusIcon("markOut");
openSplitToolButton.querySelector(".stream-tool-icon").innerHTML = soleusIcon("scissors");
editorButtonLabel(splitVideoButton, "scissors", "Equal Split Video");
editorButtonLabel($("distance-back-button"), "moveLeft", "All tools");
editorButtonLabel(splitBackButton, "moveLeft", "All tools");
editorButtonLabel(changeVideoButton, "film", "Change");
editorButtonLabel(cancelButton, "close", "Cancel export");
for (const input of editModeInputs) {
  input.closest("label").querySelector("strong").insertAdjacentHTML("afterbegin", soleusIcon(input.value === "keep" ? "range" : "trash") + " ");
}
editor.querySelector(".mode-pill").insertAdjacentHTML("afterbegin",soleusIcon("check")+" ");

let editMode = "keep";
let isRangePreviewing = false;
let previewStopTimer = null;
let selectionPreviewStart = 0;
let selectionPreviewEnd = 0;
const FRAME_STEP = 1 / 30;

let currentFile = null;
const mediaLibrary = window.soleusMediaLibrary;
const trimDoneButton = document.createElement("button");
trimDoneButton.id = "trim-done";
trimDoneButton.type = "button"; trimDoneButton.className = "secondary-button";
editorButtonLabel(trimDoneButton, "check", "Done");
exportButton.before(trimDoneButton);
const savedTrim = new Map();
const trimSettingsByPath = new Map();
const trimKey = (file, range, mode, quality = trimQualityMode) => JSON.stringify([file?.path, file?.revision, Math.round(range.start * 1000), Math.round(range.end * 1000), mode, quality]);
let automaticCropSource = null;
function savedTrimForCurrentRange() { const range = readRange(); const file = range && currentFile ? savedTrim.get(trimKey(currentFile, range, editMode)) : null; return file && mediaLibrary.get(file.path) ? file : null; }
async function saveTrimVersion(source,range,mode,quality=trimQualityMode){
 const key=trimKey(source,range,mode,quality),existing=savedTrim.get(key);
 if(existing&&mediaLibrary.get(existing.path))return {file:existing,reused:true};
 const file=mediaLibrary.addEdit(await window.soleus.media.createEditPreview({kind:"trim",inputPath:source.path,start:range.start,end:range.end,mode,quality}));
 savedTrim.set(key,file);return {file,reused:false};
}
function selectEditorMedia(file) {
  if (editor.classList.contains("crop-mode") && !file.streams?.some(stream => stream.type === "video" && !stream.attachedPic)) {
    setMessage("Crop and Rotate require a video source. Audio files can be trimmed in the Trim panel.", "error");
    return;
  }
  automaticCropSource = null;
  if (currentFile !== file) renderFile(file);
  setMessage("Previewing " + file.name + ".", "success");
}
function lockEditorSave(value) {
  isExporting = value;
  importButton.disabled = emptyImportButton.disabled = changeVideoButton.disabled = value;
  for (const id of ["nav-trimmer", "nav-crop", "nav-merge", "nav-audio", "nav-stt"]) $(id).disabled = value;
  updateRangeDisplay();
  renderMediaBin();
}
trimDoneButton.addEventListener("click", async () => {
  const range = readRange();
  if (!range || !currentFile || isExporting || trimDoneButton.disabled) return;
  const source = currentFile;
  const mode = editMode;
  const quality = trimQualityMode;
  const existing = savedTrimForCurrentRange();
  if (existing) { setMessage("Already saved in Edited Videos: " + existing.name, "success"); return; }
  lockEditorSave(true);
  trimDoneButton.setAttribute("aria-busy", "true");
  editorButtonLabel(trimDoneButton, "check", "Saving…");
  setMessage("Creating a temporary trimmed video…");
  try {
    const {file}=await saveTrimVersion(source,range,mode,quality);
    setMessage("Saved to Edited Media: "+file.name+(quality==="exact"?" · exact cut re-encoded.":" · original streams copied without re-encoding."),"success");
  } catch (error) { setMessage(error.message || "Could not save the trim edit.", "error"); }
  finally { trimDoneButton.setAttribute("aria-busy", "false"); lockEditorSave(false); }
});
let durationSeconds = 0;
let activeJobId = null;
let isExporting = false;
let removeProgressListener = null;

function formatTime(seconds, milliseconds = true) {
  const totalMs = Number.isFinite(seconds) ? Math.floor(Math.max(0, seconds) * 1000 + 1e-6) : 0;
  const safe = Math.floor(totalMs / 1000);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = totalMs % 1000;
  const base = [hours, minutes, secs].map(value => String(value).padStart(2, "0")).join(":");
  return milliseconds ? `${base}.${String(ms).padStart(3, "0")}` : base;
}

function readTime(prefix) {
  const values = {};
  for (const unit of timeFields) {
    const raw = timeInput(prefix, unit).value.trim();
    if (raw !== "" && !/^\d+$/.test(raw)) return { valid: false, error: `${prefix === "start" ? "Start" : "End"} time: enter digits only in the ${unit} field.` };
    values[unit] = raw === "" ? 0 : Number(raw);
  }
  if (values.hours > 999) return { valid: false, error: "Hours must be between 0 and 999." };
  if (values.minutes > 59) return { valid: false, error: "Minutes must be between 0 and 59." };
  if (values.seconds > 59) return { valid: false, error: "Seconds must be between 0 and 59." };
  if (values.milliseconds > 999) return { valid: false, error: "Milliseconds must be between 0 and 999." };
  return { valid: true, seconds: values.hours * 3600 + values.minutes * 60 + values.seconds + values.milliseconds / 1000 };
}

function writeTime(prefix, seconds) {
  const totalMs = Number.isFinite(seconds) ? Math.floor(Math.max(0, seconds) * 1000 + 1e-6) : 0;
  const safe = Math.floor(totalMs / 1000);
  const values = {
    hours: Math.floor(safe / 3600),
    minutes: Math.floor((safe % 3600) / 60),
    seconds: Math.floor(safe % 60),
    milliseconds: totalMs % 1000
  };
  for (const unit of timeFields) timeInput(prefix, unit).value = String(values[unit]);
}

function validateRange() {
  const start = readTime("start");
  const end = readTime("end");
  if (!start.valid) return { valid: false, error: start.error };
  if (!end.valid) return { valid: false, error: end.error };
  if (start.seconds > durationSeconds + 0.001) return { valid: false, error: `Start time (${formatTime(start.seconds)}) exceeds the video duration (${formatTime(durationSeconds)}).` };
  if (end.seconds > durationSeconds + 0.001) return { valid: false, error: `End time (${formatTime(end.seconds)}) exceeds the video duration (${formatTime(durationSeconds)}).` };
  if (end.seconds <= start.seconds) return { valid: false, error: "End time must be later than start time. Increase the end time or reduce the start time." };
  return { valid: true, range: { start: start.seconds, end: Math.min(end.seconds, durationSeconds) } };
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "Unknown size";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(unit ? 2 : 0)} ${units[unit]}`;
}

function setMessage(text, kind = "") {
  message.textContent = text;
  message.className = `message ${kind}`.trim();
}

function syncRangeControls(start, end) {
  if (!durationSeconds || !Number.isFinite(durationSeconds)) return;
  const safeStart = Math.max(0, Math.min(start, durationSeconds));
  const safeEnd = Math.max(0, Math.min(end, durationSeconds));
  startRange.value = String(Math.round((safeStart / durationSeconds) * 1000));
  endRange.value = String(Math.round((safeEnd / durationSeconds) * 1000));
  rangeSelected.style.left = `${(safeStart / durationSeconds) * 100}%`;
  rangeSelected.style.width = `${Math.max(0, (safeEnd - safeStart) / durationSeconds) * 100}%`;
}

function setRange(start, end) {
  const safeStart = Math.max(0, Math.min(start, durationSeconds));
  const safeEnd = Math.max(0, Math.min(end, durationSeconds));
  if (safeEnd <= safeStart) return;
  writeTime("start", safeStart);
  writeTime("end", safeEnd);
  syncRangeControls(safeStart, safeEnd);
  updateRangeDisplay();
}
function readRange() {
  const result = validateRange();
  return result.valid ? result.range : null;
}

function updateRangeDisplay() {
  updateEditorMediaDeleteButtons();
  const range = readRange();
  trimDoneButton.disabled = isExporting || !range;
  if (!range) {
    const validation = validateRange();
    clipDuration.textContent = "Invalid range";
    outputEstimate.textContent = "Fix time values";
    timeValidation.textContent = validation.error || "Check the selected start and end times.";
    timeValidation.classList.add("visible");
    exportButton.disabled = true;
    syncRangeControls(Number(startRange.value) / 1000 * durationSeconds, Number(endRange.value) / 1000 * durationSeconds);
    return;
  }
  timeValidation.textContent = "";
  timeValidation.classList.remove("visible");
  const length = range.end - range.start;
  clipDuration.textContent = formatTime(length);
  syncRangeControls(range.start, range.end);
  const outputDuration = editMode === "keep" ? length : Math.max(0, durationSeconds - length);
  outputEstimate.textContent = currentFile?.size && outputDuration > 0
    ? `~${formatBytes(currentFile.size * outputDuration / durationSeconds)}`
    : "No output remains";
  editorButtonLabel(exportButton, "download", editMode === "keep" ? "Export kept section" : "Export with selection removed");
  exportButton.disabled = isExporting || outputDuration <= 0;
  trimDoneButton.disabled = isExporting || outputDuration <= .02 || (editMode === "keep" && range.start === 0 && durationSeconds - range.end < .002);
  const saved = savedTrim.has(trimKey(currentFile, range, editMode));
  editorButtonLabel(trimDoneButton, "check", saved ? "Done · Saved" : "Done");
  trimDoneButton.classList.toggle("crop-done-saved", saved);
}

function syncMediaFilter(prefix) {
  for (const kind of ["imported", "edited"]) {
    const button = $(prefix + "-" + kind);
    button.setAttribute("aria-pressed", String(mediaLibrary.filter === kind));
    button.querySelector("small").textContent = String(mediaLibrary.list(kind).length);
  }
}
function bindMediaFilter(prefix) {
  for (const kind of ["imported", "edited"]) $(prefix + "-" + kind).addEventListener("click", () => mediaLibrary.setFilter(kind));
}
function mediaRowDetails(file) {
  const labels = { crop: "Crop", trim: "Trim", rotate: "Rotate" };
  const version = file.editVersion ? (labels[file.editKind] || "Edit") + " " + file.editVersion + " · " : "";
  return version + formatTime(Number(file.duration), false) + " · " + formatBytes(file.size);
}
function mediaEmptyMessage() {
  return mediaLibrary.filter === "edited" ? "No edited media yet. Use Done in Trim or Crop & Rotate to create a temporary edited version." : "Import media to start editing.";
}
const deleteDialog = $("media-delete-dialog");
let pendingDelete = null;
function updateEditorMediaDeleteButtons() {
  mediaBinList.querySelectorAll(".media-delete-button").forEach(button => { button.disabled = isExporting || importButton.disabled; });
}
function makeMediaDeleteButton(file, disabled = false) {
  const button = document.createElement("button");
  button.type = "button"; button.className = "media-delete-button";
  button.title = "Delete " + file.name; button.setAttribute("aria-label", button.title);
  button.innerHTML = soleusIcon("trash"); button.disabled = disabled;
  button.addEventListener("click", event => {
    event.stopPropagation?.();
    if (isExporting || importButton.disabled || (!$("merge-workspace").hidden && $("merge-import").disabled) || (!$("audio-workspace").hidden && $("audio-import").disabled) || (!$("stt-workspace").hidden && $("stt-import").disabled) || pendingDelete || !mediaLibrary.get(file.path)) return;
    const count = window.soleusMergeUsage?.(file.path) || 0;
    const audioCount = window.soleusAudioUsage?.(file.path) || 0;
    const sttCount = window.soleusSttUsage?.(file.path) || 0;
    pendingDelete = {file, opener: button, count, busy: false};
    $("media-delete-name").textContent = file.name;
    $("media-delete-impact").textContent = (file.editKind ? "Only this temporary edited media file will be deleted. Other versions stay unchanged." : "Only the media library entry will be removed. The original file on disk will not be deleted.") +
      (count ? " This also removes " + count + " clip" + (count === 1 ? "" : "s") + " from the Merge timeline." : "") +
      (audioCount ? " This also removes " + audioCount + " clip" + (audioCount === 1 ? "" : "s") + " from the Audio timeline." : "") + (sttCount ? " Its Speech to Text draft will also be removed." : "");
    $("media-delete-error").hidden = true;
    deleteDialog.showModal();
    $("media-delete-no").focus();
  });
  return button;
}
function closeDeleteDialog() {
  if (!pendingDelete || pendingDelete.busy) return;
  const opener = pendingDelete.opener; pendingDelete = null;
  deleteDialog.close(); opener?.focus();
}
$("media-delete-no").addEventListener("click", closeDeleteDialog);
deleteDialog.addEventListener("cancel", event => { event.preventDefault(); closeDeleteDialog(); });
$("media-delete-yes").addEventListener("click", async () => {
  if (!pendingDelete || pendingDelete.busy) return;
  const state = pendingDelete, file = state.file;
  state.busy = true;
  $("media-delete-yes").disabled = $("media-delete-no").disabled = true;
  $("media-delete-error").hidden = true;
  try {
    const result = await window.soleus.media.removeMedia(file.path);
    if (!result?.removed) throw new Error("The video could not be removed.");
    window.soleusEditorThumbnails.evict?.(file);
    mediaLibrary.remove(file.path);
    document.dispatchEvent(new CustomEvent("soleus:media-removed", {detail:{file}}));
    let cleaned = true;
    if (result.temporary) {
      try { cleaned = (await window.soleus.media.cleanupRemovedMedia(file.path)).cleaned; }
      catch { cleaned = false; }
    }
    const detail = "Removed " + file.name + " from Media." + (cleaned ? "" : " Temporary disk cleanup will retry when the app closes.");
    if (!$("stt-workspace").hidden) { $("stt-message").hidden=false; $("stt-message").dataset.error="false"; $("stt-message").textContent=detail; }
    else if (!$("audio-workspace").hidden) { $("audio-message").hidden = false; $("audio-message").dataset.error = "false"; $("audio-message").textContent = detail; }
    else if ($("merge-workspace").hidden) setMessage(detail, "success");
    else $("merge-message").textContent = detail;
    pendingDelete = null;
    deleteDialog.close();
  } catch (error) {
    $("media-delete-error").textContent = error.message || "Could not remove this video.";
    $("media-delete-error").hidden = false;
    state.busy = false;
  } finally {
    $("media-delete-yes").disabled = $("media-delete-no").disabled = false;
  }
});
document.addEventListener("soleus:media-removed", event => {
  const {file} = event.detail;
  for (const [key, saved] of savedTrim) if (JSON.parse(key)[0] === file.path || saved.path === file.path) savedTrim.delete(key);
  trimSettingsByPath.delete(file.path);
  if (automaticCropSource?.source.path === file.path || automaticCropSource?.editedPath === file.path) automaticCropSource = null;
  if (selectionPreviewVideo.src === file.fileUrl) { stopRangePreview(); selectionPreviewVideo.removeAttribute("src"); selectionPreviewVideo.load(); }
  if (currentFile?.path === file.path) {
    const wasMerge = !$("merge-workspace").hidden || !$("audio-workspace").hidden || !$("stt-workspace").hidden;
    currentFile = null;
    stopRangePreview();
    videoPreview.pause(); videoPreview.removeAttribute("src"); videoPreview.load();
    const next = mediaLibrary.list()[0] || mediaLibrary.list("imported")[0] || mediaLibrary.list("edited")[0];
    if (next) renderFile(next);
    else {
      durationSeconds = 0; writeTime("start",0); writeTime("end",0);
      progressCard.hidden = true; streamOptionsPanel.hidden = true; streamOptionsButton.setAttribute("aria-expanded","false");
      editor.hidden = true; emptyState.hidden = false;
      document.dispatchEvent(new CustomEvent("soleus:source-changed"));
    }
    if (wasMerge) { editor.hidden = true; emptyState.hidden = true; }
    status.textContent = currentFile || wasMerge ? "Media loaded" : "Ready";
  }
  updateRangeDisplay();
  renderMediaBin();
});
function renderMediaBin() {
  const oldScroll = mediaLibrary.scrollPosition();
  mediaBinList.replaceChildren();
  syncMediaFilter("editor-media");
  const files = mediaLibrary.list().filter(file => !editor.classList.contains("crop-mode") || file.streams?.some(stream => stream.type === "video" && !stream.attachedPic));
  mediaCount.textContent = files.length + (files.length === 1 ? " file" : " files");
  mediaBin.hidden = false;
  if (!files.length) {
    const empty = document.createElement("p"); empty.className = "shared-media-empty";
    empty.textContent = mediaEmptyMessage(); mediaBinList.append(empty);
  }
  files.forEach(file => {
    const item = document.createElement("div");
    item.className = "media-bin-item" + (currentFile?.path === file.path ? " active" : "");
    item.title = file.name + (file.editKind ? " · Temporary " + file.editKind + " edit" : "\n" + file.path);
    const select = document.createElement("button"); select.type = "button"; select.className = "media-bin-select";
    select.setAttribute("aria-pressed", String(currentFile?.path === file.path));
    select.setAttribute("aria-label", "Preview " + file.name);
    const name = document.createElement("strong"); name.textContent = file.name;
    const details = document.createElement("small"); details.textContent = mediaRowDetails(file);
    const info = document.createElement("span"); info.className = "media-bin-info";
    info.append(name, details);
    select.append(window.soleusEditorThumbnails(file), info);
    item.append(select, makeMediaDeleteButton(file, isExporting || importButton.disabled));
    item.addEventListener("click", event => { if (!event.target.closest(".media-delete-button") && !isExporting && !importButton.disabled) selectEditorMedia(file); });
    mediaBinList.append(item);
  });
  mediaBinList.scrollTop = oldScroll;
}
mediaBinList.addEventListener("scroll", () => { if (!editor.hidden) mediaLibrary.setScrollPosition(mediaBinList.scrollTop); });
bindMediaFilter("editor-media");
mediaLibrary.subscribe(renderMediaBin);

function renderInspectorDetails(file) {
  const panel = $("inspector-details");
  if (!panel) return;
  const video = file.streams?.find(stream => stream.type === "video");
  const audio = file.streams?.find(stream => stream.type === "audio");
  const rate = value => {
    if (!value) return "—";
    const [n, d] = String(value).split("/").map(Number);
    return Number.isFinite(n / (d || 1)) && n > 0 ? String(Math.round((n / (d || 1)) * 100) / 100) + " fps" : "—";
  };
  const bitrate = value => value ? (value / 1000).toLocaleString(undefined, { maximumFractionDigits: 0 }) + " kbps" : "—";
  const rows = [
    ["Resolution", video?.width && video?.height ? video.width + " × " + video.height : "—"],
    ["Duration", Number.isFinite(Number(file.duration)) ? formatTime(Number(file.duration)) : "—"],
    ["Frame rate", rate(video?.frameRate)],
    ["Video codec", video?.codec || "—"],
    ["Audio codec", audio?.codec || "No audio"],
    ["Bitrate", bitrate(file.bitrate || video?.bitrate)],
    ["Format", file.format || "—"],
    ["File size", formatBytes(file.size)],
    ["File path", file.path || "—"]
  ];
  panel.replaceChildren();
  rows.forEach(([label, value]) => {
    const row = document.createElement("div");
    row.className = "inspector-detail-row";
    const key = document.createElement("span");
    key.textContent = label;
    const data = document.createElement("span");
    data.textContent = value;
    data.title = value;
    row.append(key, data);
    panel.append(row);
  });
}

function renderFile(file) {
  if (currentFile) {
    trimSettingsByPath.set(currentFile.path, {
      revision: currentFile.revision, mode: editMode,
      times: Object.fromEntries(["start", "end"].flatMap(prefix => timeFields.map(unit => [prefix + "-" + unit, timeInput(prefix, unit).value])))
    });
  }
  currentFile = file;
  editMode = "keep";
  editModeInputs.forEach(input => { input.checked = input.value === "keep"; });
  timelineTrack.classList.remove("remove-mode");
  renderInspectorDetails(file);
  durationSeconds = Number(file.duration);
  stopRangePreview();
  videoPreview.pause();
  videoPreview.src = file.fileUrl;
  videoPreview.load();
  playbackTime.textContent = `00:00:00.000 / ${formatTime(durationSeconds)}`;
  playheadRange.value = "0";
  playheadIndicator.style.left = "0%";
  playPauseButton.innerHTML = soleusIcon("play");
  $("file-name").textContent = file.name;
  $("editor-preview-label").textContent = file.name;
  $("editor-preview-label").title = file.name;
  const video = file.streams.find(stream => stream.type === "video" && !stream.attachedPic);
  const audioOnly = !video;
  const stage = videoPreview.closest(".preview-stage");
  stage?.classList.toggle("audio-only-source", audioOnly);
  $("audio-preview-placeholder").hidden = !audioOnly;
  previewPlaceholder.hidden = audioOnly;
  if (audioOnly) {
    $("audio-preview-placeholder").querySelector("strong").textContent = file.name;
    $("audio-preview-placeholder").querySelector("small").textContent = "Audio-only source · " + (file.streams.find(stream => stream.type === "audio")?.codec || "Audio");
    playerStatus.textContent = "Audio preview";
  } else {
    previewPlaceholder.innerHTML = '<span class="preview-empty-icon">'+soleusIcon("player")+'</span><strong>Loading preview…</strong><small>Preparing the selected video.</small>';
    playerStatus.textContent = "Loading preview…";
  }
  stepBackButton.disabled = stepForwardButton.disabled = audioOnly;
  splitVideoButton.disabled = audioOnly;
  const resolution = video?.width && video?.height ? `${video.width} × ${video.height}` : (audioOnly ? "Audio-only" : "Unknown resolution");
  $("file-summary").textContent = `${formatBytes(file.size)} · ${formatTime(durationSeconds, false)} · ${resolution}`;
  totalDuration.textContent = formatTime(durationSeconds, false);
  $("start-hint").textContent = "00:00:00";
  $("end-hint").textContent = formatTime(durationSeconds, false);
  startRange.max = "1000";
  endRange.max = "1000";
  startRange.value = "0";
  endRange.value = "1000";
  writeTime("start", 0);
  writeTime("end", durationSeconds);
  const previous = trimSettingsByPath.get(file.path);
  if (previous && previous.revision === file.revision) {
    editMode = previous.mode;
    editModeInputs.forEach(input => { input.checked = input.value === editMode; });
    timelineTrack.classList.toggle("remove-mode", editMode === "remove");
    Object.entries(previous.times).forEach(([id, value]) => { $(id).value = value; });
  }
  emptyState.hidden = true;
  editor.hidden = false;
  updateRangeDisplay();
  renderMediaBin();
  document.dispatchEvent(new CustomEvent("soleus:source-changed"));
}

function seekTo(seconds) {
  if (!Number.isFinite(seconds) || !durationSeconds) return;
  const target = Math.max(0, Math.min(durationSeconds, seconds));
  videoPreview.currentTime = target;
  playheadRange.value = String(Math.round(target / durationSeconds * 1000));
  updatePlaybackDisplay();
}
function updatePlaybackDisplay() {
  const current = Number.isFinite(videoPreview.currentTime) ? videoPreview.currentTime : 0;
  playbackTime.textContent = `${formatTime(current)} / ${formatTime(durationSeconds)}`;
  if (durationSeconds) { const position = Math.round(current / durationSeconds * 1000); playheadRange.value = String(position); playheadIndicator.style.left = `${position / 10}%`; }
}
function markPoint(which) {
  const position = Number.isFinite(videoPreview.currentTime) ? videoPreview.currentTime : 0;
  const range = readRange();
  if (which === "in") {
    const end = range?.end ?? durationSeconds;
    if (position >= end) { setMessage("Start point must be before the end point.", "error"); return; }
    setRange(position, end); setMessage(`Start marked at ${formatTime(position)}.`, "success");
  } else {
    const start = range?.start ?? 0;
    if (position <= start) { setMessage("End point must be after the start point.", "error"); return; }
    setRange(start, position); setMessage(`End marked at ${formatTime(position)}.`, "success");
  }
}
function togglePlayback() {
  if (!videoPreview.src) return;
  if (videoPreview.paused) { if (videoPreview.currentTime >= durationSeconds) seekTo(0); videoPreview.play().catch(error => { playerStatus.textContent = "Preview playback unavailable"; setMessage(error.message || "Could not play this video in the preview.", "error"); }); }
  else videoPreview.pause();
}
async function chooseVideo() {
  if (isExporting || importButton.disabled) return;
  importButton.disabled = true;
  emptyImportButton.disabled = true;
  changeVideoButton.disabled = true;
  status.textContent = "Inspecting…";
  setMessage("Choose a video or audio file. FFprobe is reading its streams…");
  try {
    const result = await window.soleus.media.importMedia();
    if (result.canceled) {
      setMessage("No file selected.");
      status.textContent = currentFile ? "Media loaded" : "Ready";
      return;
    }
    mediaLibrary.import(result.files);
    if (!currentFile && result.files.length) renderFile(result.files[0]);
    status.textContent = currentFile ? "Video loaded" : "Ready";
    setMessage(result.errors.length ? result.errors.join(" · ") : result.files.length + " media file(s) available in Imported Media.", result.errors.length ? "error" : "success");
  } catch (error) {
    status.textContent = "Error";
    setMessage(error.message || "Could not inspect this media file.", "error");
  } finally {
    importButton.disabled = false;
    emptyImportButton.disabled = false;
    changeVideoButton.disabled = false;
    renderMediaBin();
  }
}

function handleStartRange() {
  const start = Number(startRange.value) / 1000 * durationSeconds;
  const currentEnd = readTime("end");
  if (currentEnd.valid && start >= currentEnd.seconds) startRange.value = String(Math.max(0, Math.round(((currentEnd.seconds - 0.05) / durationSeconds) * 1000)));
  writeTime("start", Number(startRange.value) / 1000 * durationSeconds);
  updateRangeDisplay();
}

function handleEndRange() {
  const end = Number(endRange.value) / 1000 * durationSeconds;
  const currentStart = readTime("start");
  if (currentStart.valid && end <= currentStart.seconds) endRange.value = String(Math.min(1000, Math.round(((currentStart.seconds + 0.05) / durationSeconds) * 1000)));
  writeTime("end", Number(endRange.value) / 1000 * durationSeconds);
  updateRangeDisplay();
}

function handleTimeInput(event) {
  const input = event.target;
  input.value = input.value.replace(/\\D/g, "").slice(0, Number(input.maxLength) || 3);
  const range = readRange();
  if (range) {
    startRange.value = String(Math.round(range.start / durationSeconds * 1000));
    endRange.value = String(Math.round(range.end / durationSeconds * 1000));
  }
  updateRangeDisplay();
}

async function exportTrim() {
  if (!currentFile || isExporting) return;
  const range = readRange();
  if (!range) {
    const validation = validateRange();
    setMessage(validation.error || "Check the start and end times.", "error");
    updateRangeDisplay();
    return;
  }

  const quality = trimQualityMode;
  isExporting = true;
  activeJobId = crypto.randomUUID();
  exportButton.disabled = true;
  importButton.disabled = true;
  changeVideoButton.disabled = true;
  progressCard.hidden = false;
  progressCard.classList.remove("completed");
  progressPercent.hidden = false;
  progressFill.style.width = "0%";
  progressPercent.textContent = "0%";
  progressTitle.textContent = "Waiting for save location…";
  status.textContent = "Exporting…";
  setMessage(quality==="stream-copy"
    ?"Stream Copy is active: no re-encoding. Cut points depend on keyframes and may shift. The source file will not be changed."
    :"Exact Cut is active: audio/video will be re-encoded to honor the selected timestamps. The source file will not be changed.");

  removeProgressListener = window.soleus.media.onTrimProgress(payload => {
    if (payload.jobId !== activeJobId) return;
    progressFill.style.width = `${payload.percent}%`;
    progressPercent.textContent = `${payload.percent}%`;
    progressTitle.textContent=quality==="stream-copy"?"Copying original streams…":"Re-encoding for exact timing…";
  });

  try {
    const result = await window.soleus.media.trimVideo({
      jobId: activeJobId,
      inputPath: currentFile.path,
      start: range.start,
      end: range.end,
      duration: durationSeconds,
      mode: editMode,
      quality
    });
    if (result.canceled) {
      status.textContent = "Ready";
      setMessage("Export cancelled before it started.");
      progressCard.hidden = true;
      return;
    }
    progressFill.style.width = "100%";
    progressPercent.textContent = "100%";
    progressCard.classList.add("completed");
    progressTitle.textContent = "✓ Export Complete";
    progressPercent.hidden = true;
    status.textContent = "Export complete";
    setMessage(quality==="stream-copy"
      ?`Saved ${result.outputPath} · ${formatBytes(result.size)}. Original streams were copied; cut points are keyframe-dependent.`
      :`Saved ${result.outputPath} · ${formatBytes(result.size)}. Exact cut completed with re-encoding.`,"success");
    cancelButton.hidden = true;
  } catch (error) {
    progressCard.classList.remove("completed");
    progressPercent.hidden = false;
    status.textContent = "Export failed";
    progressTitle.textContent = "Export failed";
    setMessage(error.message || "The trim operation failed.", "error");
  } finally {
    isExporting = false;
    activeJobId = null;
    if (removeProgressListener) removeProgressListener();
    removeProgressListener = null;
    exportButton.disabled = false;
    importButton.disabled = false;
    changeVideoButton.disabled = false;
    cancelButton.hidden = true;
    cancelButton.disabled = false;
    updateRangeDisplay();
  }
}


async function splitCurrentVideo() {
  if (!currentFile || isExporting) return;
  if (!currentFile.streams?.some(stream => stream.type === "video" && !stream.attachedPic)) { setMessage("Equal Split is available for video files only.", "error"); return; }
  const segmentTime = readTime("split");
  if (!segmentTime.valid || segmentTime.seconds <= 0) {
    setMessage(segmentTime.valid ? "Segment duration must be greater than zero." : segmentTime.error, "error");
    return;
  }
  if (!window.soleus?.media?.splitVideo) {
    setMessage("Equal Split Video is unavailable in this app build.", "error");
    return;
  }
  const quality = trimQualityMode;
  isExporting = true;
  activeJobId = crypto.randomUUID();
  splitVideoButton.disabled = true;
  exportButton.disabled = true;
  importButton.disabled = true;
  changeVideoButton.disabled = true;
  progressCard.hidden = false;
  progressCard.classList.remove("completed");
  progressPercent.hidden = false;
  progressFill.style.width = "0%";
  progressPercent.textContent = "0%";
  progressTitle.textContent = "Choose an output folder…";
  status.textContent = "Splitting…";
  cancelButton.hidden = false;
  setMessage(quality==="stream-copy"
    ?"Splitting with Stream Copy. Segment boundaries depend on keyframes and may shift."
    :"Splitting with Exact Cut. Video/audio will be re-encoded and keyframes will be forced at each segment boundary.");
  removeProgressListener = window.soleus.media.onTrimProgress(payload => {
    if (payload.jobId !== activeJobId) return;
    progressFill.style.width = `${payload.percent}%`;
    progressPercent.textContent = `${payload.percent}%`;
    progressTitle.textContent = "Creating video segments…";
  });
  try {
    const result = await window.soleus.media.splitVideo({
      jobId: activeJobId,
      inputPath: currentFile.path,
      duration: durationSeconds,
      segmentSeconds: segmentTime.seconds,
      quality
    });
    if (result.canceled) {
      status.textContent = "Ready";
      setMessage("Split cancelled before it started.");
      progressCard.hidden = true;
      return;
    }
    progressFill.style.width = "100%";
    progressPercent.textContent = "100%";
    progressCard.classList.add("completed");
    progressTitle.textContent = "✓ Split Complete";
    progressPercent.hidden = true;
    status.textContent = "Split complete";
    setMessage(quality==="stream-copy"
      ?`Created ${result.files.length} segments in ${result.outputDirectory}. Original streams were copied without re-encoding.`
      :`Created ${result.files.length} precisely timed segments in ${result.outputDirectory}. Media was re-encoded.`,"success");
    cancelButton.hidden = true;
  } catch (error) {
    progressCard.classList.remove("completed");
    progressPercent.hidden = false;
    status.textContent = "Split failed";
    progressTitle.textContent = "Split failed";
    setMessage(error.message || "The split operation failed.", "error");
  } finally {
    isExporting = false;
    activeJobId = null;
    if (removeProgressListener) removeProgressListener();
    removeProgressListener = null;
    splitVideoButton.disabled = false;
    exportButton.disabled = false;
    importButton.disabled = false;
    changeVideoButton.disabled = false;
    cancelButton.hidden = true;
    cancelButton.disabled = false;
    updateRangeDisplay();
  }
}

function cancelExport() {
  if (!activeJobId) return;
  if (editor.classList.contains("crop-mode")) window.soleus.media.cancelCrop(activeJobId);
  else window.soleus.media.cancelTrim(activeJobId);
  cancelButton.disabled = true;
  progressTitle.textContent = "Cancelling…";
  setMessage("Stopping FFmpeg and cleaning up the incomplete output…");
}

function showStreamTool(tool = "menu") {
  splitConfigPanel.hidden = tool !== "split";
  $("distance-config-panel").hidden = tool !== "distance";
  openSplitToolButton.hidden = $("open-distance-tool").hidden = tool !== "menu";
}
document.addEventListener("pointerdown", event => {
  if (streamOptionsPanel.hidden) return;
  if (!streamOptionsPanel.contains(event.target) && !streamOptionsButton.contains(event.target)) {
    streamOptionsPanel.hidden = true;
    streamOptionsButton.setAttribute("aria-expanded", "false");
    showStreamTool();
  }
});
streamOptionsButton.addEventListener("click", () => {
  const open = streamOptionsPanel.hidden;
  streamOptionsPanel.hidden = !open;
  showStreamTool();
  streamOptionsButton.setAttribute("aria-expanded", String(open));
});
openSplitToolButton.addEventListener("click", () => showStreamTool("split"));
splitBackButton.addEventListener("click", () => showStreamTool());

splitVideoButton.addEventListener("click", splitCurrentVideo);
importButton.addEventListener("click", chooseVideo);
emptyImportButton.addEventListener("click", chooseVideo);
changeVideoButton.addEventListener("click", chooseVideo);
videoPreview.addEventListener("loadedmetadata", () => { previewPlaceholder.hidden = true; playerStatus.textContent = "Preview ready"; updatePlaybackDisplay(); });
videoPreview.addEventListener("timeupdate", () => {
  updatePlaybackDisplay();
});
videoPreview.addEventListener("play", () => { playPauseButton.innerHTML = soleusIcon("pause"); playPauseButton.setAttribute("aria-label", "Pause"); playerStatus.textContent = "Playing"; });
videoPreview.addEventListener("pause", () => { playPauseButton.innerHTML = soleusIcon("play"); playPauseButton.setAttribute("aria-label", "Play"); playerStatus.textContent = "Paused"; });
videoPreview.addEventListener("error", () => { const audioOnly = !currentFile?.streams?.some(stream => stream.type === "video" && !stream.attachedPic); previewPlaceholder.hidden = audioOnly; if (audioOnly) { $("audio-preview-placeholder").hidden = false; playerStatus.textContent = "Audio preview unavailable"; } else { previewPlaceholder.hidden = false; previewPlaceholder.innerHTML = '<span class="preview-empty-icon">'+soleusIcon("player")+'</span><strong>Preview unavailable</strong><small>This format may not be supported by the built-in player. Trimming may still work.</small>'; playerStatus.textContent = "Preview unavailable"; } });
function stopRangePreview() {
  isRangePreviewing = false;
  if (previewStopTimer) clearInterval(previewStopTimer);
  previewStopTimer = null;
  if (selectionPreviewVideo) selectionPreviewVideo.pause();
  if (selectionPreviewOverlay) selectionPreviewOverlay.hidden = true;
  if (previewRangeButton) editorButtonLabel(previewRangeButton, "play", "Preview Selection");
}
function updateSelectionPreviewDisplay() {
  const elapsed = Math.max(0, Math.min(selectionPreviewEnd - selectionPreviewStart, selectionPreviewVideo.currentTime - selectionPreviewStart));
  const span = Math.max(0, selectionPreviewEnd - selectionPreviewStart);
  selectionPreviewTime.textContent = `${formatTime(elapsed)} / ${formatTime(span)}`;
  selectionPreviewSeek.value = String(span ? Math.round(elapsed / span * 1000) : 0);
}
function openSelectionPreview() {
  const range = readRange();
  if (!currentFile || !range || !videoPreview.src) {
    setMessage("Load a video and set a valid start/end range first.", "error");
    return;
  }
  stopRangePreview();
  selectionPreviewStart = range.start;
  selectionPreviewEnd = range.end;
  selectionPreviewVideo.pause();
  selectionPreviewVideo.src = currentFile.fileUrl;
  selectionPreviewVideo.load();
  selectionPreviewOverlay.hidden = false;
  selectionPreviewRangeLabel.textContent = `${formatTime(range.start)} – ${formatTime(range.end)}`;
  selectionPreviewPlay.innerHTML = soleusIcon("play") + " Play";
  selectionPreviewSeek.value = "0";
  selectionPreviewVideo.onloadedmetadata = async () => {
    try {
      selectionPreviewVideo.currentTime = selectionPreviewStart;
      if (Math.abs(selectionPreviewVideo.currentTime - selectionPreviewStart) > 0.001) {
        await new Promise((resolve, reject) => {
          const done = () => { cleanup(); resolve(); };
          const fail = () => { cleanup(); reject(new Error("Could not seek to the selected range.")); };
          const cleanup = () => {
            selectionPreviewVideo.removeEventListener("seeked", done);
            selectionPreviewVideo.removeEventListener("error", fail);
          };
          selectionPreviewVideo.addEventListener("seeked", done, { once:true });
          selectionPreviewVideo.addEventListener("error", fail, { once:true });
        });
      }
      updateSelectionPreviewDisplay();
    } catch (error) {
      setMessage(error.message || "Selection preview could not be opened.", "error");
    }
  };
}
previewRangeButton.addEventListener("click", openSelectionPreview);
$("close-selection-preview").addEventListener("click", stopRangePreview);
selectionPreviewOverlay.addEventListener("click", event => {
  if (event.target === selectionPreviewOverlay) stopRangePreview();
});
selectionPreviewPlay.addEventListener("click", async () => {
  if (selectionPreviewVideo.paused) {
    if (selectionPreviewVideo.currentTime < selectionPreviewStart || selectionPreviewVideo.currentTime >= selectionPreviewEnd - 0.03) {
      selectionPreviewVideo.currentTime = selectionPreviewStart;
      await new Promise(resolve => selectionPreviewVideo.addEventListener("seeked", resolve, { once:true }));
    }
    try { await selectionPreviewVideo.play(); }
    catch (error) { setMessage(error.message || "Could not play the selected range.", "error"); }
  } else selectionPreviewVideo.pause();
});
selectionPreviewVideo.addEventListener("timeupdate", () => {
  if (selectionPreviewVideo.currentTime >= selectionPreviewEnd - 0.03) {
    selectionPreviewVideo.pause();
    selectionPreviewVideo.currentTime = selectionPreviewEnd;
  }
  updateSelectionPreviewDisplay();
});
selectionPreviewVideo.addEventListener("play", () => { selectionPreviewPlay.innerHTML = soleusIcon("pause") + " Pause"; });
selectionPreviewVideo.addEventListener("pause", () => { editorButtonLabel(selectionPreviewPlay, "play", "Play"); });
selectionPreviewSeek.addEventListener("input", () => {
  const span = selectionPreviewEnd - selectionPreviewStart;
  selectionPreviewVideo.currentTime = selectionPreviewStart + span * Number(selectionPreviewSeek.value) / 1000;
});


playPauseButton.addEventListener("click", () => { if (isRangePreviewing) stopRangePreview(); togglePlayback(); });
videoPreview.addEventListener("click", togglePlayback);
stepBackButton.addEventListener("click", () => seekTo(videoPreview.currentTime - FRAME_STEP));
stepForwardButton.addEventListener("click", () => seekTo(videoPreview.currentTime + FRAME_STEP));
fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === previewCard) {
      await document.exitFullscreen();
    } else if (!document.fullscreenElement) {
      await previewCard.requestFullscreen();
    }
  } catch (error) {
    setMessage(`Fullscreen unavailable: ${error.message}`, "error");
  }
});
document.addEventListener("fullscreenchange", () => {
  const active = document.fullscreenElement === previewCard;
  editorButtonLabel(fullscreenButton, active ? "exitFullscreen" : "fullscreen");
  fullscreenButton.setAttribute("aria-pressed", String(active));
  fullscreenButton.setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
  fullscreenButton.title = active ? "Exit fullscreen (Esc)" : "Enter fullscreen";
});

muteButton.addEventListener("click", () => { videoPreview.muted = !videoPreview.muted; editorButtonLabel(muteButton, videoPreview.muted ? "mute" : "volume"); muteButton.setAttribute("aria-label",videoPreview.muted?"Unmute":"Mute"); muteButton.title=videoPreview.muted?"Unmute":"Mute"; });
const selectionMute = $("selection-preview-mute");
editorButtonLabel(selectionMute, "volume");
selectionMute.addEventListener("click", () => {
  selectionPreviewVideo.muted = !selectionPreviewVideo.muted;
  editorButtonLabel(selectionMute, selectionPreviewVideo.muted ? "mute" : "volume");
  selectionMute.title = selectionPreviewVideo.muted ? "Unmute" : "Mute";
  selectionMute.setAttribute("aria-label", selectionMute.title);
});
let timelineScrubbing = false;
function seekFromTimeline(event) { const rect = timelineTrack.getBoundingClientRect(); const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)); seekTo(ratio * durationSeconds); }
timelineTrack.addEventListener("pointerdown", event => { if (event.target === startRange || event.target === endRange) return; timelineScrubbing = true; timelineTrack.setPointerCapture(event.pointerId); seekFromTimeline(event); });
timelineTrack.addEventListener("pointermove", event => { if (timelineScrubbing) seekFromTimeline(event); });
timelineTrack.addEventListener("pointerup", () => { timelineScrubbing = false; });
timelineTrack.addEventListener("pointercancel", () => { timelineScrubbing = false; });
markInButton.addEventListener("click", () => markPoint("in"));
markOutButton.addEventListener("click", () => markPoint("out"));
document.addEventListener("keydown", event => { const tag = event.target?.tagName; if ($("crop-batch-dialog")?.open || deleteDialog.open || event.ctrlKey || event.altKey || event.metaKey || ["INPUT","TEXTAREA","SELECT","BUTTON"].includes(tag) || editor.hidden) return; if (event.code === "Space") { event.preventDefault(); togglePlayback(); } else if (!editor.classList.contains("crop-mode") && event.key.toLowerCase() === "i") markPoint("in"); else if (!editor.classList.contains("crop-mode") && event.key.toLowerCase() === "o") markPoint("out"); else if (event.key === "ArrowLeft") { event.preventDefault(); seekTo(videoPreview.currentTime - FRAME_STEP); } else if (event.key === "ArrowRight") { event.preventDefault(); seekTo(videoPreview.currentTime + FRAME_STEP); } });
startRange.addEventListener("input", handleStartRange);
endRange.addEventListener("input", handleEndRange);
for (const prefix of ["start", "end"]) {
  for (const unit of timeFields) {
    const input = timeInput(prefix, unit);
    input.addEventListener("input", handleTimeInput);
    input.addEventListener("blur", () => {
      if (input.value.trim() === "") input.value = "0";
      updateRangeDisplay();
    });
  }
}
$("reset-range").addEventListener("click", () => setRange(0, durationSeconds));
editModeInputs.forEach(input => input.addEventListener("change", () => {
  const selected = editModeInputs.find(item => item.checked);
  editMode = selected ? selected.value : "keep";
  timelineTrack.classList.toggle("remove-mode", editMode === "remove");
  updateRangeDisplay();
}));
exportButton.addEventListener("click", exportTrim);
cancelButton.addEventListener("click", cancelExport);
cancelButton.hidden = true;


renderMediaBin();
