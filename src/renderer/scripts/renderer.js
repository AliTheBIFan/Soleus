const runtimeInfo = document.getElementById("runtime-info");

if (window.soleus) {
  const { electron, chrome } = window.soleus.versions;
  runtimeInfo.textContent = `Electron ${electron} · Chromium ${chrome}`;
} else {
  runtimeInfo.textContent = "Desktop runtime unavailable";
}
