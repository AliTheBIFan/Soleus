"use strict";

// AAC AudioSpecificConfig, ISO/IEC 14496-3 (GASpecificConfig). Limit the
// equivalence check to the AAC-LC layouts the silence encoder can actually
// reproduce. A hash difference is not evidence of an incompatible decoder,
// but matching only profile/rate/channels is not enough either.
const rates=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350];

function probeBytes(stream) {
  const size=Number(stream?.extradata_size);
  if (!Number.isSafeInteger(size) || size<2 || size>512 || typeof stream.extradata!=="string") return null;
  const parts=[];
  let length=0;
  for(const line of stream.extradata.split(/\r?\n/)) {
    if(!line.trim())continue;
    // FFprobe prints a hex dump, then two or more spaces and ASCII. Do not
    // include the ASCII column, even if it contains hexadecimal characters.
    const match=/^\s*([0-9a-f]{8,}):\s+(.+)$/i.exec(line);
    if(!match || parseInt(match[1],16)!==length)return null;
    const hex=match[2].split(/\s{2,}/,1)[0].replace(/\s/g,"");
    if(!/^(?:[0-9a-f]{2})+$/i.test(hex))return null;
    const bytes=Buffer.from(hex,"hex");
    length+=bytes.length;
    if(length>size)return null;
    parts.push(bytes);
  }
  return length===size?Buffer.concat(parts):null;
}
class Bits {
  constructor(bytes){this.bits=Array.from(bytes,n=>n.toString(2).padStart(8,"0")).join("");this.pos=0;}
  read(n){
    if(this.pos+n>this.bits.length)throw new Error("Truncated AAC configuration");
    const value=n?parseInt(this.bits.slice(this.pos,this.pos+n),2):0;
    this.pos+=n;return value;
  }
  get tail(){return this.bits.slice(this.pos);}
  align(){return this.read((8-this.pos%8)%8);}
  type(){const t=this.read(5);return t===31?32+this.read(6):t;}
  rate(){const i=this.read(4);return i===15?this.read(24):rates[i];}
}
function simplePce(bits,sampleRate) {
  // Native AAC can emit a Program Config Element instead of channel_config
  // 1/2. Support a single front SCE (mono) or CPE (stereo), tag zero, with
  // no additional elements or mixdown instructions. Its comment is not
  // decoder configuration (it often contains the encoder version).
  if(bits.read(4)!==0 || bits.read(2)!==1 || rates[bits.read(4)]!==sampleRate)return null;
  const front=bits.read(4),side=bits.read(4),back=bits.read(4),lfe=bits.read(2),assoc=bits.read(3),cc=bits.read(4);
  if(front!==1 || side || back || lfe || assoc || cc)return null;
  if(bits.read(1) || bits.read(1) || bits.read(1))return null;
  const pair=bits.read(1);
  if(bits.read(4)!==0 || bits.align()!==0)return null;
  const commentBytes=bits.read(8);
  for(let i=0;i<commentBytes;i++)bits.read(8);
  return pair?2:1;
}
function noActiveExtension(bits) {
  if(/^0*$/.test(bits.tail))return true;
  // An optional sync extension can explicitly state SBR is absent. It is
  // equivalent to the ordinary LC configuration (no active SBR/PS).
  const marker="01010110111"; // syncExtensionType 0x2b7
  const position=bits.tail.indexOf(marker);
  if(position<0 || !/^0*$/.test(bits.tail.slice(0,position)))return false;
  bits.pos+=position;
  if(bits.read(11)!==0x2b7 || bits.type()!==5 || bits.read(1)!==0)return false;
  if(/^0*$/.test(bits.tail))return true;
  return bits.read(11)===0x548 && bits.read(1)===0 && /^0*$/.test(bits.tail);
}
function aacLcConfig(stream) {
  if(stream?.codec_name!=="aac" || stream.profile!=="LC")return null;
  const bytes=probeBytes(stream);
  if(!bytes)return null;
  try {
    const bits=new Bits(bytes);
    if(bits.type()!==2)return null; // AAC-LC, not HE-AAC / Main / LD
    const sampleRate=bits.rate(),channelConfig=bits.read(4);
    if(!sampleRate || sampleRate!==Number(stream.sample_rate))return null;
    if(bits.read(1)!==0 || bits.read(1)!==0)return null; // 1024 samples, no core coder
    const extensionFlag=bits.read(1);
    const channels=channelConfig===0?simplePce(bits,sampleRate):channelConfig;
    if(![1,2].includes(channels) || channels!==Number(stream.channels))return null;
    if(stream.channel_layout && stream.channel_layout!==(channels===1?"mono":"stereo"))return null;
    if(extensionFlag && bits.read(1)!==0)return null;
    if(!noActiveExtension(bits))return null;
    return {sampleRate,channels,pce:channelConfig===0};
  }catch{return null;}
}
function sameDecoderConfiguration(a,b) {
  if(!a || !b || a.codec_name!==b.codec_name)return false;
  if(a.extradata_hash && a.extradata_hash===b.extradata_hash)return true;
  if(a.codec_name==="aac") {
    const x=aacLcConfig(a),y=aacLcConfig(b);
    return !!(x && y && x.sampleRate===y.sampleRate && x.channels===y.channels && x.pce===y.pce);
  }
  // Other codecs keep the previous exact-header rule. MP3/AC-3 and PCM
  // normally have no container-global decoder config.
  return (a.extradata_hash??null)===(b.extradata_hash??null);
}
module.exports={aacLcConfig,sameDecoderConfiguration};
