const runtimeInfo = document.getElementById("runtime-info");
const status = document.getElementById("app-status");
const importButton = document.getElementById("import-button");
const message = document.getElementById("message");
const filePanel = document.getElementById("file-panel");
const fileName = document.getElementById("file-name");
const metadataGrid = document.getElementById("metadata-grid");
const streamList = document.getElementById("stream-list");

if (window.soleus) {
  const { electron, chrome } = window.soleus.versions;
  runtimeInfo.textContent = `Electron ${electron} · Chromium ${chrome}`;
} else {
  runtimeInfo.textContent = "Desktop runtime unavailable";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "Unknown";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 2)} ${units[unit]}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "Unknown";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return [hours, minutes, secs].map(value => String(value).padStart(2, "0")).join(":");
}

function addMetadata(label, value) {
  const item = document.createElement("div");
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = label;
  detail.textContent = value;
  item.append(term, detail);
  metadataGrid.append(item);
}

function renderVideo(file) {
  fileName.textContent = file.name;
  metadataGrid.replaceChildren();
  streamList.replaceChildren();

  addMetadata("Container", file.format);
  addMetadata("File size", formatBytes(file.size));
  addMetadata("Duration", formatDuration(file.duration));

  const videoStream = file.streams.find(stream => stream.type === "video");
  if (videoStream?.width && videoStream?.height) {
    addMetadata("Resolution", `${videoStream.width} × ${videoStream.height}`);
  }

  for (const [index, stream] of file.streams.entries()) {
    const item = document.createElement("article");
    item.className = "stream-item";
    const title = document.createElement("strong");
    const detail = document.createElement("span");
    title.textContent = `${stream.type || "Unknown"} · ${stream.codec || "Unknown codec"}`;

    const parts = [];
    if (stream.width && stream.height) parts.push(`${stream.width} × ${stream.height}`);
    if (stream.sampleRate) parts.push(`${Number(stream.sampleRate).toLocaleString()} Hz`);
    if (stream.channels) parts.push(`${stream.channels} channels`);
    detail.textContent = parts.join(" · ") || `Stream ${index + 1}`;
    item.append(title, detail);
    streamList.append(item);
  }

  filePanel.hidden = false;
}

importButton.addEventListener("click", async () => {
  importButton.disabled = true;
  status.textContent = "Inspecting…";
  message.textContent = "Choose a video file. FFprobe is reading its metadata…";

  try {
    const result = await window.soleus.media.selectAndProbeVideo();
    if (result.canceled) {
      message.textContent = "No file selected.";
      status.textContent = "Ready";
      return;
    }

    renderVideo(result.file);
    message.textContent = "Video metadata loaded successfully. No video data was modified.";
    status.textContent = "Video loaded";
  } catch (error) {
    message.textContent = error.message || "Could not inspect this video.";
    status.textContent = "Error";
  } finally {
    importButton.disabled = false;
  }
});
