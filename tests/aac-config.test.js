const {test}=require("node:test");
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {aacLcConfig,sameDecoderConfiguration}=require("../src/main/media/aac-config");
const {describeMerge}=require("../src/main/media/merge-audio");

function audio(hex,overrides={}){
  const bytes=Buffer.from(hex,"hex");
  const rows=[];
  for(let i=0;i<bytes.length;i+=16){
    const row=bytes.subarray(i,i+16);
    const groups=row.toString("hex").match(/.{1,4}/g).join(" ");
    rows.push(i.toString(16).padStart(8,"0")+": "+groups.padEnd(40)+" "+row.toString("latin1").replace(/[^ -~]/g,"."));
  }
  return {index:1,codec_type:"audio",codec_name:"aac",profile:"LC",sample_rate:"44100",channels:1,channel_layout:"mono",time_base:"1/44100",extradata_size:bytes.length,extradata:"\n"+rows.join("\n")+"\n",extradata_hash:createHash("sha256").update(bytes).digest("hex"),...overrides};
}
const mono={sampleRate:44100,channels:1,pce:false};
const native=audio("120856e500");
test("AAC-LC accepts equivalent standard, padded and inactive SBR headers",()=>{
  for(const hex of ["1208","1208000000","120856e500","120856e50000"]){
    assert.deepEqual(aacLcConfig(audio(hex)),mono);
    assert.ok(sameDecoderConfiguration(native,audio(hex)));
  }
  const bits="00010"+"1111"+(44100).toString(2).padStart(24,"0")+"0001"+"000"+"0000";
  const explicit=audio(Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2))).toString("hex"));
  // An explicit sampling frequency uses the same actual rate.
  assert.deepEqual(aacLcConfig(explicit),mono);
  assert.ok(sameDecoderConfiguration(native,explicit));
});
test("AAC-LC simple PCE is supported without treating the encoder comment as a decoder setting",()=>{
  const pce=audio("120005040000000d4c61766336312e31392e31303156e500");
  const otherComment=audio("120005040000000d4c61766336322e31392e31303156e500");
  assert.deepEqual(aacLcConfig(pce),{...mono,pce:true});
  assert.ok(sameDecoderConfiguration(pce,otherComment));
  assert.equal(sameDecoderConfiguration(pce,native),false);
});
test("AAC rejects genuinely different or unverified configurations",()=>{
  for(const t of [audio("120c"),audio("120a"),audio("1209"),audio("120856e580"),audio("1208ffff"),audio("12"),audio("1208",{extradata:"not hex"}),audio("1208",{extradata_size:99999}),audio("1208",{profile:"HE-AAC"}),audio("1208",{sample_rate:"48000"}),audio("1208",{channels:2})]){
    assert.equal(aacLcConfig(t),null);
  }
  const stereo=audio("1210",{channels:2,channel_layout:"stereo"});
  const otherRate=audio("1188",{sample_rate:"48000",time_base:"1/48000"});
  assert.equal(sameDecoderConfiguration(native,stereo),false);
  assert.equal(sameDecoderConfiguration(native,otherRate),false);
  assert.equal(sameDecoderConfiguration({codec_name:"opus",extradata_hash:"a"},{codec_name:"opus",extradata_hash:"b"}),false);
  const video={index:0,codec_type:"video",codec_name:"h264",width:160,height:96,pix_fmt:"yuv420p",time_base:"1/12800",duration:"1",extradata_hash:"v"};
  const source=(file,...tracks)=>({file,duration:1,format:{size:"1000",format_name:"mov,mp4"},streams:[video,...tracks]});
  const plan=describeMerge([source("silent.mp4"),source("unknown.mp4",audio("120c"))]);
  assert.equal(plan.repairOptions.match,null);
  assert.match(plan.repairOptions.matchReason,/cannot be reproduced safely/);
  const compatible=describeMerge([source("silent.mp4"),source("native.mp4",native),source("padded.mp4",audio("1208000000"))]);
  assert.equal(compatible.repairOptions.match.codec,"aac");
});
