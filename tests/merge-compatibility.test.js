const { test } = require("node:test");
const assert = require("node:assert/strict");
const { describe } = require("../src/main/media/merge-compatibility");

const video = (overrides = {}) => ({
  codec_type:"video",codec_name:"h264",profile:"High",level:40,codec_tag_string:"avc1",
  time_base:"1/12800",width:1920,height:1080,pix_fmt:"yuv420p",sample_aspect_ratio:"1:1",
  field_order:"progressive",r_frame_rate:"25/1",avg_frame_rate:"25/1",
  color_range:"tv",color_space:"bt709",color_transfer:"bt709",color_primaries:"bt709",chroma_location:"left",
  bits_per_raw_sample:"8",extradata_hash:"SHA256:video",disposition:{default:1},tags:{language:"und"},
  duration:"10.000",...overrides
});
const audio = (overrides = {}) => ({
  codec_type:"audio",codec_name:"aac",profile:"LC",codec_tag_string:"mp4a",time_base:"1/48000",
  r_frame_rate:"0/0",sample_fmt:"fltp",sample_rate:"48000",channels:2,channel_layout:"stereo",
  extradata_hash:"SHA256:audio",disposition:{default:1},tags:{language:"und"},duration:"10.000",...overrides
});
const source = (name,streams = [video(),audio()],overrides = {}) => ({
  file:name,duration:10,format:{format_name:"mov,mp4,m4a,3gp,3g2,mj2",format_long_name:"QuickTime / MOV",size:"1024000",bit_rate:"800000"},
  streams,...overrides
});
const find = (plan,code) => plan.issues.find(issue => issue.code === code);
const values = issue => issue.groups.map(({value,clipIndexes})=>({value,clipIndexes}));

test("file size, file duration and bitrate do not block stream copy", () => {
  const a = source("a.mp4");
  const b = source("b.mp4",[video({duration:"3",bit_rate:"120000"}),audio({duration:"3",bit_rate:"10000"})],
    {duration:3,format:{...a.format,size:"666000",bit_rate:"450000"}});
  const plan = describe([a,b,a]);
  assert.equal(plan.canCopy,true);
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.duration,23);
  assert.equal(plan.sources[0].size,1024000);
  assert.equal(plan.sources[1].duration,3);
  assert.equal(plan.sources[1].size,666000);
  assert.equal(plan.sources[0].streams.length,2);
  assert.equal(plan.sources[0].streams[1].channels,2);
  assert.equal(plan.sources[0].streams[1].sampleRate,48000);
  assert.equal(plan.sources[0].streams[0].width,1920);
  assert.doesNotThrow(()=>JSON.stringify(plan));
});

test("report every independent mismatch and group identical values by original timeline index", () => {
  const a = source("a.mp4");
  const b = source("b.mp4",[video({codec_name:"hevc",width:1280,height:720,r_frame_rate:"30/1",extradata_hash:"SHA256:hevc"})]);
  const c = source("c.mp4",[video({width:1280,height:720}),audio({sample_rate:"44100",channels:1,channel_layout:"mono"})]);
  const plan = describe([a,b,a,c]);
  assert.equal(plan.canCopy,false);
  assert.deepEqual(values(find(plan,"video:1:resolution")),[
    {value:"1920 × 1080",clipIndexes:[0,2]},
    {value:"1280 × 720",clipIndexes:[1,3]}
  ]);
  assert.deepEqual(values(find(plan,"video:1:codec")),[
    {value:"H264",clipIndexes:[0,2,3]},
    {value:"HEVC",clipIndexes:[1]}
  ]);
  assert.equal(find(plan,"video:1:frame-rate"),undefined);
  assert.equal(find(plan,"video:1:initialization"),undefined);
  assert.equal(plan.issues.length,5);
  assert.deepEqual(find(plan,"track-layout").groups.map(g=>g.clipIndexes),[[0,2,3],[1]]);
  assert.deepEqual(values(find(plan,"audio:1:sample-rate")),[
    {value:"48000 Hz",clipIndexes:[0,2]},
    {value:"44100 Hz",clipIndexes:[3]}
  ]);
  assert.ok(find(plan,"audio:1:channels"));
  assert.equal(plan.sources[1].streams.length,1);
  assert.equal(plan.sources[3].streams[1].channelLayout,"mono");
  assert.match(plan.reason,/Track layout/);
});

test("only substantive differences are reported as blockers", () => {
  const cases = [
    ["video",{codec_name:"hevc"},"codec"],
    ["video",{width:1280,height:720},"resolution"],
    ["video",{pix_fmt:"yuv420p10le",bits_per_raw_sample:"10"},"pixel-format"],
    ["video",{pix_fmt:"yuv444p"},"pixel-format"],
    ["audio",{codec_name:"opus"},"codec"],
    ["audio",{sample_rate:"44100"},"sample-rate"],
    ["audio",{channels:1,channel_layout:"mono"},"channels"],
    ["audio",{channel_layout:"2.0(side)"},"channels"]
  ];
  for (const [type,difference,code] of cases) {
    const a=source("a.mp4");
    const b=source("b.mp4",type==="video"?[video(difference),audio()]:[video(),audio(difference)]);
    const plan=describe([a,b]);
    assert.equal(plan.canCopy,false,code);
    assert.ok(find(plan,type+":1:"+code),code);
    assert.equal(plan.issues.length,1);
  }
});

test("metadata, frame rate, profile and codec header changes do not force re-encode", () => {
  const a=source("a.mp4");
  const b=source("b.mp4",[video({
    color_range:"pc",color_space:"bt2020nc",color_transfer:"smpte2084",color_primaries:"bt2020",
    chroma_location:"center",pix_fmt:"yuvj420p",profile:"Main",level:41,
    r_frame_rate:"30/1",time_base:"1/90000",codec_tag_string:"avc3",extradata_hash:"SHA256:different",
    sample_aspect_ratio:"4:3",field_order:"tt",side_data_list:[{side_data_type:"Display Matrix",rotation:90}],
    disposition:{default:0,forced:1},tags:{language:"eng"}
  }),audio({sample_fmt:"s16",tags:{language:"eng"}})]);
  const plan=describe([a,b]);
  assert.equal(plan.canCopy,true,plan.reason);
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.copy.prepare,true);
  assert.equal(plan.copy.headers,true);
  assert.equal(plan.copy.verify,true);
  assert.equal(plan.copy.metadataMayDiffer,true);
  assert.ok(plan.sources[1].streams[0].parameters.some(p=>p.label==="Color parameters"));
  assert.ok(plan.sources[1].streams[0].parameters.some(p=>p.label==="Codec initialization data"));
});

test("metadata-only changes do not pollute real track-layout issues", () => {
  const a=source("a.mp4");
  const b=source("b.mp4",[video({color_space:"smpte170m",extradata_hash:"SHA256:other",profile:"Main",r_frame_rate:"30/1"})]);
  const plan=describe([a,b]);
  assert.equal(plan.canCopy,false);
  assert.deepEqual(plan.issues.map(issue=>issue.code),["track-layout"]);
});

test("time base, container and track order differences request remux rather than re-encode", () => {
  const a=source("a.mp4");
  const b=source("b.mkv",[audio(),video({time_base:"1/1000"})],{format:{format_name:"matroska,webm"}});
  const plan=describe([a,b]);
  assert.equal(plan.canCopy,true);
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.copy.prepare,true);
  assert.equal(plan.copy.verify,true);
  const equivalent=describe([a,source("b.mp4",[video({time_base:"2/25600"}),audio()])]);
  assert.equal(equivalent.copy.prepare,false);
});

test("unreported parameters are not treated as known mismatches; track gaps are advisory", () => {
  const a=source("a.mp4");
  const b=source("b.mp4",[video({extradata_hash:undefined,pix_fmt:"unknown"}),audio({duration:"9.000",channel_layout:"unknown"})]);
  const plan=describe([a,b]);
  assert.equal(plan.canCopy,true);
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.copy.verify,true);
  assert.equal(plan.copy.headers,true);
  assert.equal(plan.copy.timingMayGap,true);
});

test("current engine limitations are separate from compatibility issues", () => {
  const complex=source("extra.mp4",[video(),audio(),audio(),{codec_type:"subtitle",codec_name:"mov_text"}]);
  const plan=describe([complex,complex]);
  assert.equal(plan.canCopy,false);
  assert.equal(plan.extraTracks,true);
  assert.deepEqual(plan.issues,[]);
  assert.equal(plan.limitations.length,1);
  const cover=source("cover.mp4",[video(),{codec_type:"video",codec_name:"mjpeg",disposition:{attached_pic:1}}]);
  assert.equal(describe([cover,cover]).canCopy,false);
  assert.equal(describe([cover]).sources[0].streams[1].attachedPicture,true);
  const noExtension=source("a.unknown");
  assert.equal(describe([noExtension,noExtension]).canCopy,true);
  assert.equal(describe([noExtension,noExtension]).extension,".mkv");
  assert.equal(describe([noExtension,noExtension]).copy.prepare,true);
});
