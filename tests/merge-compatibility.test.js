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
  assert.ok(find(plan,"video:1:frame-rate"));
  assert.ok(find(plan,"video:1:initialization"));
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

test("every former signature field remains a diagnosed stream-copy restriction", () => {
  const fields = {
    codec_name:["hevc","codec"],profile:["Main","profile"],level:[41,"profile"],
    codec_tag_string:["hev1","codec-tag"],time_base:["1/90000","time-base"],width:[1280,"resolution"],
    height:[720,"resolution"],pix_fmt:["yuv444p","pixel-format"],sample_aspect_ratio:["4:3","aspect"],
    field_order:["tt","field-order"],r_frame_rate:["30/1","frame-rate"],color_range:["pc","color"],
    color_space:["bt2020nc","color"],color_transfer:["smpte2084","color"],color_primaries:["bt2020","color"],
    chroma_location:["center","color"],sample_fmt:["s16","sample-format"],sample_rate:["44100","sample-rate"],
    channels:[1,"channels"],channel_layout:["mono","channels"],bits_per_raw_sample:["10","bit-depth"],
    extradata_hash:["SHA256:other","initialization"],side_data_list:[[{side_data_type:"Display Matrix",rotation:90}],"side-data"],
    disposition:[{default:0,forced:1},"disposition"],tags:[{language:"eng"},"language"]
  };
  for (const [field,[different,code]] of Object.entries(fields)) {
    const a = source("a.mp4");
    const b = source("b.mp4",[video({[field]:different}),audio()]);
    const plan = describe([a,b]);
    assert.equal(plan.canCopy,false,field);
    assert.ok(find(plan,"video:1:"+code),field + " did not produce a diagnostic");
  }
});

test("track order, unsupported extra tracks, missing codec headers and duration gaps are diagnosed", () => {
  const a = source("a.mp4");
  const reversed = source("b.mp4",[audio(),video()]);
  assert.ok(find(describe([a,reversed]),"track-layout"));
  assert.equal(describe([a,reversed]).issues.length,1,"Track-order mismatch must not compare video with audio");
  const complex = source("extra.mp4",[video(),audio(),audio(),{codec_type:"subtitle",codec_name:"mov_text"}]);
  const extra = describe([complex,complex]);
  assert.equal(extra.extraTracks,true);
  assert.ok(find(extra,"unsupported-tracks"));
  assert.deepEqual(find(extra,"unsupported-tracks").groups[0].clipIndexes,[0,1]);
  const missing = source("missing.mp4",[video({extradata_hash:undefined}),audio()]);
  assert.ok(find(describe([missing,missing]),"video:1:initialization-missing"));
  const gap = source("gap.mp4",[video(),audio({duration:"9.000"})]);
  const timing = find(describe([a,gap]),"audio:1:duration-gap");
  assert.deepEqual(timing.groups[0],{value:"Track 9.000 s · file 10.000 s · gap 1.000 s",clipIndexes:[1]});
  const cover = source("cover.mp4",[video(),{codec_type:"video",codec_name:"mjpeg",disposition:{attached_pic:1}}]);
  assert.ok(find(describe([cover,cover]),"unsupported-tracks"));
  assert.equal(describe([cover]).sources[0].streams[1].attachedPicture,true);
});

test("exact technical values remain available when friendly labels are identical", () => {
  const a=source("a.mp4",[video({side_data_list:[{side_data_type:"Display Matrix",rotation:0,matrix:"one"}]})]);
  const b=source("b.mp4",[video({side_data_list:[{side_data_type:"Display Matrix",rotation:0,matrix:"two"}]})]);
  const issue=find(describe([a,b]),"video:1:side-data");
  assert.equal(issue.groups[0].value,issue.groups[1].value);
  assert.match(issue.groups[0].rawValue,/one/);
  assert.match(issue.groups[1].rawValue,/two/);
});

test("container format and first output extension restrictions are explicit", () => {
  const a=source("a.unknown");
  const b=source("b.mkv",undefined,{format:{format_name:"matroska,webm"}});
  const plan=describe([a,b]);
  assert.ok(find(plan,"container-extension"));
  assert.ok(find(plan,"container"));
  assert.equal(plan.extension,".mp4");
});
