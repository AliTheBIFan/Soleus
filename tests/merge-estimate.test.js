const {test}=require("node:test");
const assert=require("node:assert/strict");
const {estimateMergeSizes,encodedAudioBytes}=require("../src/main/media/merge-estimate");
const {describeMerge,encoderArgs}=require("../src/main/media/merge-audio");
const {audioBitrate}=require("../src/main/media/merge-encoding");

const video=(overrides={})=>({index:0,codec_type:"video",codec_name:"h264",width:1920,height:1080,avg_frame_rate:"30/1",pix_fmt:"yuv420p",time_base:"1/90000",extradata_hash:"v",bit_rate:"4000000",duration:"10",...overrides});
const audio=(overrides={})=>({index:1,codec_type:"audio",codec_name:"aac",profile:"LC",sample_rate:"48000",channels:2,channel_layout:"stereo",time_base:"1/48000",bit_rate:"192000",duration:"10",extradata_hash:"a",extradata_size:5,extradata:"\n00000000: 1190 56e5 00                             ..V..\n",...overrides});
const clip=(file,streams,size=5250000)=>({file,duration:10,streams,format:{size:String(size),format_name:"mov,mp4"}});
const av=clip("av.mp4",[video(),audio()]), silent=clip("silent.mp4",[video()],5010000);
const match={kind:"silence",codec:"aac",sampleRate:48000,channels:2};
const convert={kind:"convert",codec:"aac",sampleRate:48000,channels:2};

test("size counts every timeline occurrence and uses actual file sizes for ordinary stream copy",()=>{
  const result=describeMerge([av,av,av]);
  assert.equal(result.estimatedBytes.copy,15750000);
  assert.equal(describeMerge([av,av]).estimatedBytes.copy,10500000);
  assert.equal(describeMerge([silent,av]).estimatedBytes.copy,null);
  assert.ok(describeMerge([silent,av]).estimatedBytes.normalize>0);
});
test("audio repair estimates preserve video bytes, remove source audio or account for the selected encoder",()=>{
  const files=[av,silent];
  const remove=describeMerge(files,{kind:"remove"}).estimatedBytes;
  const fill=describeMerge(files,match).estimatedBytes;
  const transcode=describeMerge(files,convert).estimatedBytes;
  assert.ok(remove.copy<fill.copy);
  assert.ok(remove.copy<transcode.copy);
  assert.ok(remove.normalize<fill.normalize);
  const mono=describeMerge([av,av],{...convert,channels:1}).estimatedBytes;
  const stereo=describeMerge([av,av],convert).estimatedBytes;
  assert.ok(mono.copy<stereo.copy);
  assert.ok(mono.normalize<stereo.normalize);
  const mp3high=describeMerge([av,av],{kind:"convert",codec:"mp3",sampleRate:48000,channels:2}).estimatedBytes;
  const mp3low=describeMerge([av,av],{kind:"convert",codec:"mp3",sampleRate:24000,channels:2}).estimatedBytes;
  assert.ok(mp3low.copy<mp3high.copy);
  assert.ok(describeMerge([av,av],{kind:"convert",codec:"flac",sampleRate:48000,channels:2}).estimatedBytes.copy>stereo.copy);
  for(const target of [convert,{...convert,channels:1},{kind:"convert",codec:"mp3",sampleRate:24000,channels:2}]){
    const args=encoderArgs(target);
    assert.equal(Number(args[args.indexOf("-b:a")+1]),audioBitrate(target));
  }
  assert.ok(encodedAudioBytes(match,10,true)<encodedAudioBytes(match,10,false));
  assert.deepEqual(describeMerge([av,silent],{...match,channels:1}).estimatedBytes,{copy:null,normalize:null});
});

test("normalization estimate uses first clip target, codec and frame rate; copy is unaffected",()=>{
  const small=clip("small.mp4",[video({width:640,height:360,avg_frame_rate:"24/1",bit_rate:"600000"}),audio()],1000000);
  const a=describeMerge([av,small]);
  const b=describeMerge([small,av]);
  assert.equal(a.canCopy,false);
  assert.equal(a.estimatedBytes.copy,null);
  assert.ok(a.estimatedBytes.normalize>b.estimatedBytes.normalize);
  const hevc=clip("hevc.mp4",[video({codec_name:"hevc"}),audio()]);
  assert.ok(estimateMergeSizes([hevc,hevc]).normalize>estimateMergeSizes([av,av]).normalize);
});

test("unknown per-stream bitrates use available container size and Matroska stream tags",()=>{
  const tagged=clip("tagged.mkv",[video({bit_rate:undefined,tags:{NUMBER_OF_BYTES:"5000000"}}),audio({bit_rate:undefined,tags:{BPS:"192000"}})]);
  const missing=clip("missing.mkv",[video({bit_rate:undefined}),audio({bit_rate:undefined})]);
  for(const c of [tagged,missing]){
    const raw=estimateMergeSizes([c,c]);
    const removed=estimateMergeSizes([c,c],{kind:"remove"});
    assert.equal(raw.copy,10500000);
    assert.ok(Number.isFinite(raw.normalize) && raw.normalize>0);
    assert.ok(removed.copy<raw.copy);
  }
});
