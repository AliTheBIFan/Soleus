// Shared selection/progress dialog for Crop and time-based Trim.
(() => {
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
          const result = await state.options.check(entry.file);
          if (batch !== state || state.phase !== "select") return;
          entry.payload = result.payload;
          entry.status = result.issue ? "blocked" : "ready";
          entry.note = result.issue || result.note || "Ready";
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
  function openBatch(options) {
    if (isExporting || batchDialog.open) return false;
    const state = {
      options, category: mediaLibrary.filter, selected: new Set(), rows: new Map(),
      phase: "select", stop: false,
      entries: categories.flatMap(category => mediaLibrary.list(category)
        .filter(file => file.streams?.some(stream => stream.type === "video" && !stream.attachedPic))
        .map(file => ({ category, file, status: "checking", note: "Checking compatibility…" })))
    };
    batch = state;
    $("crop-batch-title").textContent = options.title;
    $("crop-batch-spec").textContent = options.specLabel;
    batchStatus.textContent = "Checking compatibility. Select videos from either tab.";
    renderBatch(state);
    batchDialog.showModal();
    void checkBatch(state);
    return true;
  }
  function closeBatch() {
    if (!batch || batch.phase === "running") return;
    const opener = batch.options.opener;
    batch = null;
    batchDialog.close();
    opener?.focus();
  }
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
    state.options.sync?.();
    updateBatch(state);
    let saved = 0, reused = 0, failed = 0, stopped = 0;
    try {
      for (const [index, entry] of selected.entries()) {
        if (state.stop) {
          entry.status = "skipped"; entry.note = "Not processed"; stopped++;
          updateBatch(state);
          continue;
        }
        entry.status = "running"; entry.note = state.options.runningLabel || "Applying edit…";
        batchStatus.textContent = "Processing " + (index + 1) + " / " + selected.length + ": " + entry.file.name;
        updateBatch(state);
        try {
          const result = await state.options.apply(entry.file, entry.payload);
          entry.status = "saved";
          entry.note = result.reused ? "Already in Edited Videos" : "Saved to Edited Videos";
          if (result.reused) reused++; else saved++;
        } catch (error) {
          failed++;
          entry.status = "blocked"; entry.note = error.message || "Edit failed.";
        }
        updateBatch(state);
      }
    } finally {
      state.phase = "complete";
      lockEditorSave(false);
      state.options.sync?.();
      const summary = saved + " saved · " + reused + " already saved · " + failed + " failed" + (stopped ? " · " + stopped + " not processed" : "");
      batchStatus.textContent = summary;
      setMessage(summary + ". Results are in Edited Videos.", failed ? "error" : "success");
      updateBatch(state);
    }
  });

  window.soleusOpenMediaBatch = openBatch;
})();
