/* Merge inspector presentation. All filenames and probe values are plain text. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.soleusMergeInspector = api;
})(typeof window === "undefined" ? globalThis : window, () => {
  const known = value => value !== null && value !== undefined && value !== "";
  const value = input => known(input) ? String(input) : "Not reported";
  const codec = input => known(input) ? String(input).toUpperCase() : "Not reported";
  const types = {video:"Video",audio:"Audio",subtitle:"Subtitle",data:"Data",attachment:"Attachment"};
  const typeName = type => types[type] || "Unknown";
  function fps(rate) {
    const [n,d = 1] = String(rate || "").split("/").map(Number);
    return n > 0 && d > 0 && Number.isFinite(n/d) ? Number((n/d).toFixed(3)) + " fps" : "FPS not reported";
  }
  function statusTracks(streams) {
    const counts = new Map();
    for (const stream of streams) {
      const name = stream.attachedPicture ? "cover art" : typeName(stream.type).toLowerCase();
      counts.set(name,(counts.get(name)||0)+1);
    }
    return streams.length + (streams.length === 1 ? " track" : " tracks") +
      (streams.length ? " · " + [...counts].map(([name,count]) => count + " " + name).join(" + ") : "") +
      (counts.has("video") && !counts.has("audio") ? " (no audio)" : counts.has("audio") && !counts.has("video") ? " (no video)" : "");
  }
  function prefixNumbers(indexes) {
    const sorted = [...new Set(indexes)].sort((a,b)=>a-b);
    const ranges = [];
    for (let i=0; i<sorted.length; i++) {
      const start=sorted[i];
      while (i+1<sorted.length && sorted[i+1]===sorted[i]+1) i++;
      ranges.push(start === sorted[i] ? "#" + (start+1) : "#" + (start+1) + "–#" + (sorted[i]+1));
    }
    return ranges.join(", ");
  }
  function groupClipNames(indexes,clips) {
    const groups = new Map();
    for (const index of indexes) {
      const clip = clips[index];
      if (!clip) continue;
      const key = clip.url || clip.previewFileUrl || clip.file.path || clip.id;
      if (!groups.has(key)) groups.set(key,{name:clip.file.name,cropped:!!clip.crop,indexes:[]});
      groups.get(key).indexes.push(index);
    }
    return [...groups.values()].map(group => prefixNumbers(group.indexes) + " · " + group.name + (group.cropped ? " (cropped)" : ""));
  }
  function fallbackSource(clip) {
    const counts = new Map();
    const streams = (clip.file.streams || []).map(stream => {
      const ordinal = (counts.get(stream.type) || 0) + 1;
      counts.set(stream.type, ordinal);
      const firstVideo = stream.type === "video" && ordinal === 1;
      return {...stream, ordinal, title:typeName(stream.type) + " #" + ordinal,
        width:firstVideo && clip.crop?.width ? clip.crop.width : stream.width,
        height:firstVideo && clip.crop?.height ? clip.crop.height : stream.height};
    });
    return {...clip.file, streams};
  }
  function node(doc,tag,cls,text) {
    const element = doc.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function appendRows(doc, parent, rows) {
    const list = node(doc,"dl","merge-meta-grid");
    for (const [label,entry] of rows) {
      list.append(node(doc,"dt","",label),node(doc,"dd","",value(entry)));
    }
    parent.append(list);
  }

  function renderClip(target, clip, options = {}) {
    const doc = target.ownerDocument;
    target.replaceChildren();
    if (!clip) {
      target.append(node(doc,"strong","","No clip selected"),node(doc,"small","","Select an imported video or timeline clip."));
      return;
    }
    const {source,index,media = false,state,formatTime,formatBytes,audioAction} = options;
    const meta = source || fallbackSource(clip);
    const streams = meta.streams || [];
    const title = node(doc,"strong","merge-inspector-file",clip.file.name);
    title.title = clip.file.path || clip.file.name;
    target.append(title,node(doc,"small","merge-inspector-location",media ? "Media bin" + (clip.crop ? " · Cropped" : "") :
      "Timeline clip #" + (index+1) + (clip.crop ? " · Cropped" : "")));
    const time = Number(meta.duration);
    const bytes = meta.size;
    const format = meta.extension ? meta.extension.slice(1).toUpperCase() : (clip.file.name.split(".").pop() || "Unknown").toUpperCase();
    appendRows(doc,target,[
      ["Duration",known(meta.duration) && Number.isFinite(time) ? formatTime(time) : "Not reported"],
      [clip.crop && !source ? "Source size" : clip.crop ? "Crop preview size" : "File size",known(bytes) && Number.isFinite(Number(bytes)) ? formatBytes(Number(bytes)) : "Not reported"],
      ["Container",format + (meta.formatId && !meta.formatId.split(",").includes(format.toLowerCase()) ? " · " + meta.formatId : "")]
    ]);
    if (audioAction) target.append(node(doc,"small","merge-repair-clip-note","Export audio: "+audioAction+" · source tracks below"));
    const trackHeading = node(doc,"div","merge-inspector-tracks-title",statusTracks(streams));
    target.append(trackHeading);
    for (const stream of streams) {
      const card = node(doc,"div","merge-track-info");
      const heading = node(doc,"div","merge-track-info-heading");
      heading.append(node(doc,"strong","",stream.title || typeName(stream.type)),node(doc,"span","",codec(stream.codec)));
      if (stream.attachedPicture) heading.append(node(doc,"small","","Cover art"));
      card.append(heading);
      if (stream.type === "video") {
        card.append(node(doc,"small","merge-track-info-summary",
          (stream.width && stream.height ? stream.width + " × " + stream.height : "Resolution not reported") + " · " + fps(stream.frameRate)));
      } else if (stream.type === "audio") {
        card.append(node(doc,"small","merge-track-info-summary",
          (stream.sampleRate ? stream.sampleRate + " Hz" : "Sample rate not reported") + " · " +
          (stream.channels ? stream.channels + " ch" + (stream.channelLayout ? " (" + stream.channelLayout + ")" : "") : "Channels not reported")));
      }
      // The values used for compatibility are available without crowding the
      // Inspector. Build them using text nodes, never interpolated HTML.
      if (source && stream.parameters?.length) {
        const technical = node(doc,"details","merge-track-parameters");
        const label = node(doc,"summary","","Stream parameters");
        technical.append(label);
        const rows = stream.parameters.map(item=>[item.label,item.value]);
        if (known(stream.duration)) rows.push(["Track duration",formatTime(Number(stream.duration))]);
        if (known(stream.bitrate)) rows.push(["Bitrate",Number(stream.bitrate) + " bps"]);
        appendRows(doc,technical,rows);
        card.append(technical);
      }
      target.append(card);
    }
    if (source && (source.format || known(source.bitrate))) {
      const technical = node(doc,"details","merge-track-parameters merge-container-parameters");
      technical.append(node(doc,"summary","","Container details"));
      appendRows(doc,technical,[["Format",source.format],["Demuxer",source.formatId],
        ["Total bitrate",known(source.bitrate) ? Number(source.bitrate) + " bps" : "Not reported"]]);
      target.append(technical);
    }
    if (!source && state) target.append(node(doc,"small","merge-inspector-probe-note",
      state === "error" ? "Stream probe failed. Showing imported metadata only." :
        clip.crop ? "Verifying the actual cropped file…" : "Checking stream parameters…"));
  }

  function renderIssues(panel,countLabel,list,jump,issues,clips,repair = null) {
    const doc = list.ownerDocument;
    list.replaceChildren();
    const count = issues.length;
    panel.hidden = jump.hidden = count === 0;
    countLabel.textContent = count + (count === 1 ? " issue" : " issues");
    jump.textContent = "Issues · " + countLabel.textContent;
    jump.title = "Show compatibility report";
    for (const issue of issues) {
      const card = node(doc,"article","merge-issue");
      card.append(node(doc,"strong","merge-issue-title",issue.title),node(doc,"p","merge-issue-explanation",issue.explanation));
      for (const group of issue.groups) {
        const comparison = node(doc,"div","merge-issue-variant");
        const actualValue = node(doc,"b","merge-issue-value",group.value);
        actualValue.title = group.rawValue || group.value;
        comparison.append(actualValue);
        if (group.rawValue) {
          const raw = node(doc,"details","merge-track-parameters");
          raw.append(node(doc,"summary","","Exact stream values"),node(doc,"small","merge-issue-raw",group.rawValue));
          comparison.append(raw);
        }
        for (const label of groupClipNames(group.clipIndexes,clips)) comparison.append(node(doc,"small","merge-issue-sources",label));
        card.append(comparison);
      }
      if (repair && (issue.code==="track-layout" || issue.code.startsWith("audio:"))) {
        if (repair.available) {
          const fix=node(doc,"button","merge-issue-repair","♫  Edit tracks");
          fix.type="button"; fix.disabled=!!repair.disabled;
          fix.setAttribute("aria-controls","merge-repair-editor");
          fix.setAttribute("aria-expanded","false");
          fix.addEventListener("click",()=>repair.open(card,fix));
          card.append(fix);
        } else if (repair.reason) card.append(node(doc,"small","merge-repair-unavailable",repair.reason));
      }
      list.append(card);
    }
  }
  return { renderClip, renderIssues, groupClipNames, statusTracks };
});
