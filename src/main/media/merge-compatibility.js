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

// Inspector metadata is intentionally broader than the stream-copy blockers.
// A metadata or codec-header difference alone does not prove re-encoding is needed.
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
function displayLayout(value, showOrder = true) {
  if (!value.length) return "No tracks";
  const counts = new Map();
  const order = value.map(([type,cover]) => {
    const name = cover ? "Cover art" : typeName(type);
    counts.set(name, (counts.get(name) || 0) + 1);
    return name;
  });
  return value.length + (value.length === 1 ? " track · " : " tracks · ") +
    [...counts].map(([name,count]) => count + " " + name).join(" + ") +
    (showOrder && value.length > 1 ? " (" + order.join(" → ") + ")" : "");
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

// These are actual decoded pixel characteristics, not the container's color
// range flag or the memory layout of samples. For example yuvj420p/yuv420p
// both describe 8-bit 4:2:0 samples.
function pixelCharacteristics(value) {
  if (typeof value !== "string") return null;
  const yuv = /^(?:yuvj?|yuva)(420|422|444|440|411|410)p(\d+)?(?:le|be)?$/.exec(value);
  if (yuv) return "YUV " + yuv[1].split("").join(":") + " · " + (yuv[2] || 8) + "-bit" + (value.startsWith("yuva") ? " + alpha" : "");
  const known = {nv12:"YUV 4:2:0 · 8-bit",nv21:"YUV 4:2:0 · 8-bit",p010le:"YUV 4:2:0 · 10-bit",p010be:"YUV 4:2:0 · 10-bit",
    yuyv422:"YUV 4:2:2 · 8-bit",uyvy422:"YUV 4:2:2 · 8-bit",rgb24:"RGB · 8-bit",bgr24:"RGB · 8-bit",
    rgba:"RGB · 8-bit + alpha",bgra:"RGB · 8-bit + alpha",gray:"Gray · 8-bit"};
  return known[value] || null;
}
function known(value) {
  return value !== null && value !== undefined && value !== "" && value !== "unknown" && value !== "N/A";
}
function canonicalLayout(source) {
  return layout(source).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
function timeBase(stream) {
  const [n,d] = String(stream.time_base || "").split("/").map(Number);
  if (!positive(n) || !positive(d)) return null;
  function gcd(a,b) { return b ? gcd(b,a%b) : a; }
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return stream.time_base;
  const g = gcd(n,d);
  return (n/g) + "/" + (d/g);
}
function differs(values) {
  return new Set(values.map(value=>JSON.stringify(value))).size > 1;
}

function describe(sources) {
  if (!sources.length) throw new Error("Add at least one clip.");
  const issues = [];
  const firstExt = path.extname(sources[0].file).toLowerCase();
  const extension = supportedExtensions.has(firstExt) ? firstExt : ".mkv";
  const entries = sources.map((source,index) => ({source,index}));
  const add = (code,title,explanation,groups) => issues.push({code,title,explanation,groups});
  const compare = (code,title,explanation,items,format) => {
    const groups = groupValues(items,format);
    if (groups.length > 1) add(code,title,explanation,groups);
  };
  // Track order alone can be repaired with -map and stream copy. Missing or
  // extra tracks cannot be joined into a single continuous track by that step.
  compare("track-layout","Track layout","The number or type of tracks does not match.",
    entries.map(({source,index}) => ({index,value:canonicalLayout(source)})), value=>displayLayout(value,false));
  const complex = entries.filter(({source}) => !simpleLayout(source));
  const limitations = complex.length ? ["Soleus currently supports stream-copy preparation for one video track and up to one audio track, without additional streams or cover art. Additional tracks are not preserved by Re-encode."] : [];

  const byTrack = new Map();
  for (const {source,index} of entries) for (const track of tracks(source)) {
    if (!byTrack.has(track.key)) byTrack.set(track.key, {title:track.title,type:track.type,items:[]});
    byTrack.get(track.key).items.push({index,stream:track.stream});
  }
  let prepare = extension !== firstExt || differs(sources.map(s=>s.format?.format_name ?? null)) ||
    differs(sources.map(s=>layout(s)));
  let verify = false, headers = false, metadataMayDiffer = false, timingMayGap = false;
  for (const [key,{title,type,items}] of byTrack) {
    if (items.length < 2) continue;
    const compareField = (code,label,explanation,get,valid,format) => compare(key + ":" + code,title + " · " + label,explanation,
      items.map(({index,stream}) => ({index,value:get(stream)})).filter(item=>valid(item.value)),format);
    compareField("codec","Codec","A single output track needs a common codec.",s=>s.codec_name,known,codec);
    if (type === "video") {
      compareField("resolution","Resolution","Frame dimensions differ; Soleus uses a fixed frame size for reliable playback.",s=>[finite(s.width),finite(s.height)],
        ([w,h])=>positive(w)&&positive(h),displayResolution);
      compareField("pixel-format","Pixel format","The actual chroma sampling, bit depth or alpha differs; a stable video format is needed for reliable playback.",
        s=>pixelCharacteristics(s.pix_fmt),known,display);
    } else if (type === "audio") {
      compareField("sample-rate","Audio sample rate","Different sample rates need a common audio format.",s=>finite(s.sample_rate),positive,v=>quantity(v,"Hz"));
      const counts = items.map(({stream})=>finite(stream.channels)).filter(positive);
      if (differs(counts)) {
        compareField("channels","Audio channels","Channel counts differ.",s=>finite(s.channels),positive,v=>quantity(v,"channels"));
      } else {
        compareField("channels","Audio channels","Known audio channel layouts differ.",
          s=>s.channel_layout,v=>known(v)&&!/^(?:\d+ channels?|unspecified)$/i.test(v),display);
      }
    }
    if (differs(items.map(({stream})=>timeBase(stream))) || items.some(({stream})=>!timeBase(stream))) prepare = true;
    const changed = code => {
      const field = fields.find(f=>f.code===code);
      return differs(items.map(({stream})=>fieldValue(stream,field)));
    };
    const initChanged = changed("initialization") || items.some(({stream})=>needsInitialization.has(stream.codec_name) && !stream.extradata_hash);
    if (type === "audio" && initChanged) prepare = true;
    if (type === "video" && items.every(({stream})=>["h264","hevc"].includes(stream.codec_name)) &&
        (initChanged || changed("codec-tag"))) {
      // The concat demuxer only auto-injects H.264 headers. Prepare each H.264
      // or HEVC input independently so its own parameter sets travel in-band.
      prepare = true; headers = true;
    }
    if (initChanged || ["profile","frame-rate","pixel-format","bit-depth","field-order","color","aspect","side-data","sample-format","codec-tag"].some(changed)) verify = true;
    if (["color","aspect","side-data","disposition","language"].some(changed)) metadataMayDiffer = true;
    if (items.some(({index,stream})=>positive(stream.duration) && Math.abs(Number(stream.duration)-sources[index].duration)>TRACK_END_TOLERANCE)) timingMayGap = true;
  }
  const canCopy = issues.length === 0 && limitations.length === 0;
  const titles = issues.slice(0,3).map(issue => issue.title).join("; ");
  const reason = issues.length ? titles + (issues.length > 3 ? "; +" + (issues.length-3) + " more" : "") + "." : limitations.join(" ");
  return {
    canCopy, reason, extension: canCopy ? extension : ".mp4",
    duration: sources.reduce((total,source) => total + source.duration,0),
    extraTracks: complex.length > 0, issues, limitations, sources: sources.map(sourceDetails),
    copy: {prepare,headers,verify:verify || prepare, metadataMayDiffer,timingMayGap}
  };
}

module.exports = { describe, sourceDetails, timeBase };
