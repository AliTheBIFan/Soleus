// Offsets are measured independently against each video's original duration.
// Keep integer milliseconds so the calculation matches the Trim time fields.
(function () {
  function parseDistance(start, end) {
    const parse = value => {
      const raw = String(value).trim();
      if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(raw)) return null;
      const ms = Math.round(Number(raw) * 1000);
      return Number.isSafeInteger(ms) && ms >= 0 && ms <= 3599999999 ? ms : null;
    };
    const fromStart = parse(start), fromEnd = parse(end);
    if (fromStart === null || fromEnd === null) return {error: "Enter non-negative seconds (up to 3 decimal places)."};
    if (!fromStart && !fromEnd) return {error: "Enter a distance greater than 0 at either end."};
    return {fromStart, fromEnd};
  }
  function rangeForDuration(duration, spec) {
    if (spec.error) return {issue: spec.error};
    const total = Math.floor(Number(duration) * 1000 + 1e-6);
    if (!Number.isSafeInteger(total) || total <= 0 || total > 3599999999) return {issue: "Video duration is unavailable or exceeds the supported time range."};
    const start = spec.fromStart, end = total - spec.fromEnd;
    if (end - start <= 20) return {issue: "The combined offsets leave no usable video in this clip."};
    return {range:{start:start / 1000,end:end / 1000}, remaining:(end - start) / 1000, removed:(start + spec.fromEnd) / 1000};
  }
  if (typeof module === "object" && module.exports) {
    module.exports = {parseDistance, rangeForDuration};
    return;
  }

  const fromStart = $("distance-start"), fromEnd = $("distance-end");
  const setButton = $("distance-set-range"), applyButton = $("distance-apply-to");
  editorButtonLabel(setButton, "range", "Set range");
  editorButtonLabel(applyButton, "check", "Apply to…");
  const getSpec = () => parseDistance(fromStart.value, fromEnd.value);
  const seconds = value => String(Number(value.toFixed(3))) + " s";
  const preciseTime = value => formatTime(value, true);
  const describeRange = result => preciseTime(result.range.start) + " – " + preciseTime(result.range.end);
  function updateDistance() {
    const spec = getSpec();
    const result = rangeForDuration(durationSeconds, spec);
    const noMedia = !currentFile;
    $("distance-range").textContent = noMedia || result.issue ? "—" : describeRange(result);
    $("distance-durations").textContent = noMedia || result.issue ? "—" : seconds(result.removed) + " / " + seconds(result.remaining);
    $("distance-hint").textContent = spec.error || (noMedia ? "Select a video first." : result.issue
      ? result.issue + " You can still apply to other videos."
      : "0 leaves that edge unchanged. " + (trimQualityMode==="stream-copy"?"Stream Copy cuts may snap to keyframes.":"Exact Cut re-encodes media to honor the selected timestamps."));
    $("distance-hint").classList.toggle("distance-error", !!spec.error || !!result.issue);
    setButton.disabled = !!result.issue || noMedia || isExporting;
    applyButton.disabled = !!spec.error || isExporting || !(mediaLibrary.list("imported").length + mediaLibrary.list("edited").length);
  }
  function selectRange(range) {
    editMode = "keep";
    editModeInputs.forEach(input => { input.checked = input.value === "keep"; });
    timelineTrack.classList.remove("remove-mode");
    stopRangePreview();
    setRange(range.start, range.end);
  }
  for (const field of [fromStart, fromEnd]) field.addEventListener("input", updateDistance);
  document.addEventListener("soleus:source-changed", updateDistance);
  document.addEventListener("soleus:trim-quality-changed", updateDistance);
  mediaLibrary.subscribe(updateDistance);
  $("open-distance-tool").addEventListener("click", () => {
    showStreamTool("distance");
    updateDistance();
    fromStart.focus();
  });
  $("distance-back-button").addEventListener("click", () => showStreamTool());
  setButton.addEventListener("click", () => {
    const result = rangeForDuration(durationSeconds, getSpec());
    if (!currentFile || isExporting || result.issue) return;
    selectRange(result.range);
    streamOptionsPanel.hidden = true;
    streamOptionsButton.setAttribute("aria-expanded", "false");
    streamOptionsButton.focus();
    setMessage("Trim range set. Click Done to save an Edited Video or Export to save a file.", "success");
  });
  applyButton.addEventListener("click", () => {
    const spec=getSpec();
    if(isExporting||spec.error)return;
    const quality=trimQualityMode;
    window.soleusOpenMediaBatch({
      title:"Apply trim to media",
      specLabel:"From start: "+seconds(spec.fromStart/1000)+" · From end: "+seconds(spec.fromEnd/1000)+
        (quality==="stream-copy"?" · Stream Copy (keyframe-dependent)":" · Exact Cut (re-encode)"),
      opener:applyButton,
      runningLabel:quality==="stream-copy"?"Trimming with Stream Copy…":"Re-encoding exact trims…",
      sync: updateDistance,
      check(file) {
        const result = rangeForDuration(file.duration, spec);
        return result.issue ? {issue:result.issue} : {
          note:"Keep " + describeRange(result) + " · " + seconds(result.remaining) + " remaining",
          payload:result.range
        };
      },
      async apply(file, range) {
        const result=await saveTrimVersion(file,range,"keep",quality);
        if (currentFile?.path === file.path) selectRange(range);
        return result;
      }
    });
  });
  updateDistance();
})();
