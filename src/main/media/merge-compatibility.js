"use strict";

const path = require("node:path");
const supportedExtensions = new Set([".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi", ".mpeg", ".mpg", ".wmv", ".flv", ".3gp"]);
const needsInitialization = new Set(["h264", "hevc", "av1", "aac", "opus", "vorbis"]);
const TRACK_END_TOLERANCE = 0.25;
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const finite = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
const display = value => value == null ? "Not reported" : typeof value === "object" ? JSON.stringify(value) : String(value);
const codec = value => value == null ? "Not reported" : String(value).toUpperCase();
const quantity = (value, unit) => value == null ? "Not reported" : value + " " + unit;
const typeName = type => ({video:"Video", audio:"Audio", subtitle:"Subtitle", data:"Data", attachment:"Attachment"})[type] || String(type || "Unknown");
const displayResolution = ([w,h]) => positive(w) && positive(h) ? w + " × " + h : "Width: " + display(w) + " · Height: " + display(h);
function displayFrameRate(value) {
  if (value == null) return "Not reported";
  const [n,d = 1] = String(value).split("/").map(Number);
  return n > 0 && d > 0 && Number.isFinite(n/d) ? Number((n/d).toFixed(3)) + " fps (" + value + ")" : String(value);
}
function displayDisposition(value) {
  const enabled = Object.keys(value || {}).filter(key => value[key]);
  return enabled.length ? enabled.join(", ") : "No flags";
}

// Each group accounts for exactly the fields used by the stream-copy decision.
// The same definitions provide the selected-track details and comparison values.
const fields = [
  ["codec", "Codec", ["codec_name"], codec, "Codecs must match for corresponding tracks."],
  ["resolution", "Resolution", ["width","height"], displayResolution, "Frame dimensions differ."],
  ["frame-rate", "Frame rate", ["r_frame_rate"], displayFrameRate, "Reported nominal frame rates differ."],
  ["sample-rate", "Audio sample rate", ["sample_rate"], v => quantity(v,"Hz"), "Audio sample rates differ."],
  ["channels", "Audio channels", ["channels","channel_layout"], ([n,l]) => display(n) + " channel(s) · " + display(l), "Channel count or channel layout differs."],
  ["profile", "Profile / level", ["profile","level"], ([p,l]) => "Profile: " + display(p) + " · Level: " + display(l), "Codec profiles or levels differ."],
  ["pixel-format", "Pixel format", ["pix_fmt"], display, "Pixel formats differ."],
  ["sample-format", "Audio sample format", ["sample_fmt"], display, "Audio sample formats differ."],
  ["time-base", "Time base", ["time_base"], display, "Packet timestamp units differ."],
  ["aspect", "Pixel aspect ratio", ["sample_aspect_ratio"], display, "Pixel aspect ratios differ."],
  ["field-order", "Field order", ["field_order"], display, "Interlacing or field order differs."],
  ["color", "Color parameters", ["color_range","color_space","color_transfer","color_primaries","chroma_location"],
    values => ["Range","Space","Transfer","Primaries","Chroma"].map((key,i) => key + ": " + display(values[i])).join(" · "), "Color or chroma metadata differs."],
  ["codec-tag", "Codec tag", ["codec_tag_string"], display, "Container codec tags differ."],
  ["bit-depth", "Bit depth", ["bits_per_raw_sample"], v => quantity(v,"bits"), "Reported bit depths differ."],
  ["initialization", "Codec initialization data", ["extradata_hash"], display, "Codec headers/configuration differ (for example SPS/PPS or audio configuration)."],
  ["side-data", "Orientation / side data", ["side_data_list"], v => v.length ? v.map(item =>
    (item.side_data_type || "Side data") + (item.rotation !== undefined ? " · rotation " + item.rotation + "°" : "")).join(" · ") : "None",
    "Rotation, display matrix, HDR or other stream side data differs."],
  ["disposition", "Track flags", ["disposition"], displayDisposition, "Track flags such as default or forced differ."],
  ["language", "Track language", ["language"], display, "Track language metadata differs."]
].map(([code,label,keys,format,explanation]) => ({code,label,keys,format,explanation}));

function fieldValue(stream, field) {
  const get = key => key === "side_data_list" ? stream.side_data_list ?? [] :
    key === "disposition" ? stream.disposition ?? {} :
    key === "language" ? stream.tags?.language ?? null : stream[key] ?? null;
  return field.keys.length === 1 ? get(field.keys[0]) : field.keys.map(get);
}
function reported(value) {
  return Array.isArray(value) ? value.length > 0 && value.some(item => item != null) : value != null;
}
function tracks(source) {
  const counts = new Map();
  return source.streams.map(stream => {
    const type = stream.codec_type || "unknown";
    const ordinal = (counts.get(type) || 0) + 1;
    counts.set(type, ordinal);
    return { type, ordinal, key: type + ":" + ordinal, stream,
      title: typeName(type) + " #" + ordinal };
  });
}
function layout(source) {
  return source.streams.map(s => [s.codec_type || "unknown", !!s.disposition?.attached_pic]);
}
function displayLayout(value) {
  if (!value.length) return "No tracks";
  const counts = new Map();
  const order = value.map(([type,cover]) => {
    const name = cover ? "Cover art" : typeName(type);
    counts.set(name, (counts.get(name) || 0) + 1);
    return name;
  });
  return value.length + (value.length === 1 ? " track · " : " tracks · ") +
    [...counts].map(([name,count]) => count + " " + name).join(" + ") +
    (value.length > 1 ? " (" + order.join(" → ") + ")" : "");
}
function simpleLayout(source) {
  return source.streams.filter(x => x.codec_type === "video").length === 1 &&
    source.streams.filter(x => x.codec_type === "audio").length <= 1 &&
    source.streams.every(x => ["video","audio"].includes(x.codec_type)) &&
    !source.streams.some(x => x.disposition?.attached_pic);
}

function groupValues(items, format) {
  const groups = new Map();
  for (const {index,value} of items) {
    const key = JSON.stringify(value);
    if (!groups.has(key)) groups.set(key, {value: format(value), clipIndexes: []});
    groups.get(key).clipIndexes.push(index);
  }
  const result = [...groups.entries()];
  // If different raw values would have identical human-readable labels (e.g.
  // display matrices with the same rotation), retain exact distinguishing data.
  const counts = new Map();
  for (const [,group] of result) counts.set(group.value,(counts.get(group.value)||0)+1);
  return result.map(([raw,group]) => counts.get(group.value) > 1 ? {...group,rawValue:raw} : group);
}
function sourceDetails(source) {
  return {
    duration: source.duration,
    size: finite(source.format?.size),
    bitrate: finite(source.format?.bit_rate),
    format: source.format?.format_long_name || source.format?.format_name || "Unknown",
    formatId: source.format?.format_name || null,
    extension: path.extname(source.file).toLowerCase(),
    trackLayout: displayLayout(layout(source)),
    streams: tracks(source).map(({stream,type,ordinal,title}) => ({
      type, ordinal, title, codec: stream.codec_name ?? null, profile: stream.profile ?? null,
      attachedPicture: !!stream.disposition?.attached_pic,
      width: finite(stream.width), height: finite(stream.height),
      frameRate: stream.avg_frame_rate || stream.r_frame_rate || null,
      nominalFrameRate: stream.r_frame_rate ?? null,
      sampleRate: finite(stream.sample_rate), channels: finite(stream.channels),
      channelLayout: stream.channel_layout ?? null,
      bitrate: finite(stream.bit_rate), duration: finite(stream.duration),
      parameters: fields.filter(field => reported(fieldValue(stream,field))).map(field => ({
        label: field.label, value: ["side-data","disposition"].includes(field.code)
          ? field.format(fieldValue(stream,field)) + " · " + JSON.stringify(fieldValue(stream,field)) : field.format(fieldValue(stream,field))
      }))
    }))
  };
}

function describe(sources) {
  if (!sources.length) throw new Error("Add at least one clip.");
  const issues = [];
  const ext = path.extname(sources[0].file).toLowerCase();
  const entries = sources.map((source,index) => ({source,index}));
  const add = (code,title,explanation,groups) => issues.push({code,title,explanation,groups});
  const compare = (code,title,explanation,items,format) => {
    const groups = groupValues(items,format);
    if (groups.length > 1) add(code,title,explanation,groups);
  };
  if (!supportedExtensions.has(ext)) add("container-extension","Unsupported copy output format",
    "Soleus cannot select a stream-copy output container from the first clip's file extension.",
    [{value: ext || "No extension",clipIndexes:[0]}]);
  compare("container","Container format","The input containers report different demuxer formats.",
    entries.map(({source,index}) => ({index,value:source.format?.format_name ?? null})),display);
  compare("track-layout","Track layout / order","The number, type or order of tracks does not match.",
    entries.map(({source,index}) => ({index,value:layout(source)})),displayLayout);
  const complex = entries.filter(({source}) => !simpleLayout(source));
  if (complex.length) add("unsupported-tracks","Additional / unsupported tracks",
    "Soleus currently allows stream copy only for one video track and up to one audio track, without additional streams or cover art.",
    groupValues(complex.map(({source,index}) => ({index,value:layout(source)})),displayLayout));

  // Compare corresponding tracks by type and ordinal. Layout differences above
  // still block copy if stream positions differ, without comparing video to audio.
  const byTrack = new Map();
  for (const {source,index} of entries) for (const track of tracks(source)) {
    if (!byTrack.has(track.key)) byTrack.set(track.key, {title:track.title,items:[]});
    byTrack.get(track.key).items.push({index,stream:track.stream});
  }
  for (const [key,{title,items}] of byTrack) {
    for (const field of fields) {
      compare(key + ":" + field.code,title + " · " + field.label,field.explanation,
        items.map(({index,stream}) => ({index,value:fieldValue(stream,field)})),field.format);
    }
    const missing = items.filter(({stream}) => needsInitialization.has(stream.codec_name) && !stream.extradata_hash);
    if (missing.length) add(key + ":initialization-missing",title + " · Codec headers unavailable",
      "FFprobe did not report codec initialization data required by Soleus's conservative stream-copy check.",
      groupValues(missing.map(({index,stream}) => ({index,value:stream.codec_name})), v => codec(v) + " · no initialization data"));
    const timing = items.flatMap(({index,stream}) => {
      const duration = sources[index].duration;
      return positive(stream.duration) && Math.abs(Number(stream.duration) - duration) > TRACK_END_TOLERANCE
        ? [{index,value:[Number(stream.duration),duration]}] : [];
    });
    if (timing.length) add(key + ":duration-gap",title + " · Track duration gap",
      "This track ends more than 250 ms away from its own file duration. Copying may cause gaps or drift.",
      groupValues(timing,([trackDuration,fileDuration]) => "Track " + trackDuration.toFixed(3) + " s · file " +
        fileDuration.toFixed(3) + " s · gap " + Math.abs(trackDuration-fileDuration).toFixed(3) + " s"));
  }
  const canCopy = issues.length === 0;
  const titles = issues.slice(0,3).map(issue => issue.title).join("; ");
  return {
    canCopy, reason: canCopy ? "" : titles + (issues.length > 3 ? "; +" + (issues.length-3) + " more" : "") + ".",
    extension: canCopy ? ext : ".mp4", duration: sources.reduce((total,source) => total + source.duration,0),
    extraTracks: complex.length > 0, issues, sources: sources.map(sourceDetails)
  };
}

module.exports = { describe, sourceDetails };
