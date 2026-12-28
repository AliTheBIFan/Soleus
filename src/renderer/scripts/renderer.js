const $ = id => document.getElementById(id);
const runtimeInfo = $("runtime-info");
const status = $("app-status");
const importButton = $("import-button");
const emptyImportButton = $("empty-import-button");
const changeVideoButton = $("change-video-button");
const emptyState = $("empty-state");
const editor = $("editor");
const message = $("message");
const startTimeInput = $("start-time");
const endTimeInput = $("end-time");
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

let currentFile = null;
let durationSeconds = 0;
let activeJobId = null;
let isExporting = false;
let removeProgressListener = null;

if (window.soleus) {
  const { electron, chrome } = window.soleus.versions;
  runtimeInfo.textContent = `Electron ${electron} · Chromium ${chrome}`;
} else {
  runtimeInfo.textContent = "Desktop runtime unavailable";
}

function formatTime(seconds, milliseconds = true) {
  if (!Number.isFinite(seconds)) return "00:00:00";
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe - Math.floor(safe)) * 1000);
  const base = [hours, minutes, secs].map(value => String(value).padStart(2, "0")).join(":");
  return milliseconds ? `${base}.${String(ms).padStart(3, "0")}` : base;
}

function parseTime(value) {
  const match = /^(\d{1,3}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds + Number(`0.${match[4] || "0"}`);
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

function setRange(start, end) {
  const safeStart = Math.max(0, Math.min(start, durationSeconds));
  const safeEnd = Math.max(0, Math.min(end, durationSeconds));
  if (safeEnd <= safeStart) return;
  startTimeInput.value = formatTime(safeStart);
  endTimeInput.value = formatTime(safeEnd);
  startRange.value = String(Math.round((safeStart / durationSeconds) * 1000));
  endRange.value = String(Math.round((safeEnd / durationSeconds) * 1000));
  updateRangeDisplay();
}

function readRange() {
  const start = parseTime(startTimeInput.value);
  const end = parseTime(endTimeInput.value);
  if (start === null || end === null || start < 0 || end <= start || end > durationSeconds + 0.001) {
    return null;
  }
  return { start, end: Math.min(end, durationSeconds) };
}

function updateRangeDisplay() {
  const range = readRange();
  if (!range) {
    clipDuration.textContent = "Invalid range";
    outputEstimate.textContent = "Check trim times";
    exportButton.disabled = true;
    rangeSelected.style.left = "0%";
    rangeSelected.style.width = "0%";
    return;
  }
  const length = range.end - range.start;
  clipDuration.textContent = formatTime(length, false);
  const left = (range.start / durationSeconds) * 100;
  const width = (length / durationSeconds) * 100;
  rangeSelected.style.left = `${left}%`;
  rangeSelected.style.width = `${width}%`;
  outputEstimate.textContent = currentFile?.size
    ? `~${formatBytes(currentFile.size * length / durationSeconds)}`
    : "Size unavailable";
  exportButton.disabled = isExporting;
}

function renderFile(file) {
  currentFile = file;
  durationSeconds = Number(file.duration);
  $("file-name").textContent = file.name;
  const video = file.streams.find(stream => stream.type === "video");
  const resolution = video?.width && video?.height ? `${video.width} × ${video.height}` : "Unknown resolution";
  $("file-summary").textContent = `${formatBytes(file.size)} · ${formatTime(durationSeconds, false)} · ${resolution}`;
  totalDuration.textContent = formatTime(durationSeconds, false);
  $("start-hint").textContent = "00:00:00";
  $("end-hint").textContent = formatTime(durationSeconds, false);
  startRange.max = "1000";
  endRange.max = "1000";
  startRange.value = "0";
  endRange.value = "1000";
  startTimeInput.value = "00:00:00.000";
  endTimeInput.value = formatTime(durationSeconds);
  emptyState.hidden = true;
  editor.hidden = false;
  updateRangeDisplay();
}

async function chooseVideo() {
  if (isExporting) return;
  importButton.disabled = true;
  emptyImportButton.disabled = true;
  changeVideoButton.disabled = true;
  status.textContent = "Inspecting…";
  setMessage("Choose a video. FFprobe is reading its streams…");
  try {
    const result = await window.soleus.media.selectAndProbeVideo();
    if (result.canceled) {
      setMessage("No file selected.");
      status.textContent = currentFile ? "Video loaded" : "Ready";
      return;
    }
    if (!Number.isFinite(Number(result.file.duration)) || Number(result.file.duration) <= 0) {
      throw new Error("This file does not report a usable duration, so it cannot be trimmed yet.");
    }
    renderFile(result.file);
    status.textContent = "Video loaded";
    setMessage("Video inspected. Choose a range and export using stream copy.", "success");
  } catch (error) {
    status.textContent = "Error";
    setMessage(error.message || "Could not inspect this video.", "error");
  } finally {
    importButton.disabled = false;
    emptyImportButton.disabled = false;
    changeVideoButton.disabled = false;
  }
}

function handleStartRange() {
  const start = Number(startRange.value) / 1000 * durationSeconds;
  const currentEnd = parseTime(endTimeInput.value);
  if (start >= currentEnd) {
    startRange.value = String(Math.max(0, Math.round(((currentEnd - 0.05) / durationSeconds) * 1000)));
  }
  startTimeInput.value = formatTime(Number(startRange.value) / 1000 * durationSeconds);
  updateRangeDisplay();
}

function handleEndRange() {
  const end = Number(endRange.value) / 1000 * durationSeconds;
  const currentStart = parseTime(startTimeInput.value);
  if (end <= currentStart) {
    endRange.value = String(Math.min(1000, Math.round(((currentStart + 0.05) / durationSeconds) * 1000)));
  }
  endTimeInput.value = formatTime(Number(endRange.value) / 1000 * durationSeconds);
  updateRangeDisplay();
}

function handleTimeInput() {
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
    setMessage("Enter a valid start and end time within the source video's duration.", "error");
    return;
  }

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
  setMessage("Stream copy is active. The original source file will not be changed.");

  removeProgressListener = window.soleus.media.onTrimProgress(payload => {
    if (payload.jobId !== activeJobId) return;
    progressFill.style.width = `${payload.percent}%`;
    progressPercent.textContent = `${payload.percent}%`;
    progressTitle.textContent = "Copying original streams…";
  });

  try {
    const result = await window.soleus.media.trimVideo({
      jobId: activeJobId,
      inputPath: currentFile.path,
      start: range.start,
      end: range.end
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
    setMessage(`Saved ${result.outputPath} · ${formatBytes(result.size)}. No re-encoding was performed.`, "success");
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

function cancelExport() {
  if (!activeJobId) return;
  window.soleus.media.cancelTrim(activeJobId);
  cancelButton.disabled = true;
  progressTitle.textContent = "Cancelling…";
  setMessage("Stopping FFmpeg and cleaning up the incomplete output…");
}

importButton.addEventListener("click", chooseVideo);
emptyImportButton.addEventListener("click", chooseVideo);
changeVideoButton.addEventListener("click", chooseVideo);
startRange.addEventListener("input", handleStartRange);
endRange.addEventListener("input", handleEndRange);
startTimeInput.addEventListener("change", handleTimeInput);
endTimeInput.addEventListener("change", handleTimeInput);
$("reset-range").addEventListener("click", () => setRange(0, durationSeconds));
exportButton.addEventListener("click", exportTrim);
cancelButton.addEventListener("click", cancelExport);
cancelButton.hidden = true;
