const { test } = require("node:test");
const assert = require("node:assert/strict");
const inspector = require("../src/renderer/scripts/merge-inspector");

// A minimal DOM test double: the renderer uses createElement, textContent and
// append only. This verifies actual generated text, grouping and report reset.
const doc = {createElement: tag => new Element(tag)};
class Element {
  constructor(tag) {this.tag=tag;this.ownerDocument=doc;this.children=[];this.hidden=false;this._text="";}
  set textContent(text) {this._text=String(text);this.children=[];}
  get textContent() {return this._text+this.children.map(child=>child.textContent).join(" ");}
  append(...children) {this.children.push(...children);}
  replaceChildren(...children) {this.children=children;this._text="";}
  set innerHTML(_) {throw Error("Unsafe HTML interpolation");}
}
const el = tag => doc.createElement(tag);
const clip = (id,name,url,crop) => ({id,url,crop,file:{name,path:"/"+name,duration:10,size:2000,streams:[{type:"video",codec:"h264",width:100,height:100}]}});
const formatTime = time => time+" seconds";
const formatBytes = bytes => bytes+" bytes";

test("selected clip details show actual cropped size, resolution and all track types", () => {
  const target=el("div");
  const input=clip("A","<img onerror=bad>.mp4","crop-preview",{width:80,height:60});
  const meta={format:"MOV",extension:".mp4",duration:10.25,size:1234,streams:[
    {type:"video",title:"Video #1",codec:"h264",width:80,height:60,frameRate:"30000/1001",parameters:[{label:"Time base",value:"1/30000"}]},
    {type:"audio",title:"Audio #1",codec:"aac",sampleRate:48000,channels:2,channelLayout:"stereo"},
    {type:"subtitle",title:"Subtitle #1",codec:"mov_text"}]};
  inspector.renderClip(target,input,{source:meta,index:2,formatTime,formatBytes});
  const output=target.textContent;
  for (const expected of ["<img onerror=bad>.mp4","#3","Crop preview size","1234 bytes","10.25 seconds","3 tracks · 1 video + 1 audio + 1 subtitle","H264","80 × 60","29.97 fps","AAC","48000 Hz","2 ch (stereo)","MOV_TEXT","Time base","1/30000"]) assert.ok(output.includes(expected),expected);
  assert.ok(!output.includes("2000 bytes"),"original file size must not replace the cropped artifact's size");
  inspector.renderClip(target,input,{index:2,formatTime,formatBytes,state:"loading"});
  assert.match(target.textContent,/Source size/);
  assert.match(target.textContent,/Verifying the actual cropped file/);
  inspector.renderClip(target,null);
  assert.match(target.textContent,/No clip selected/);
  assert.doesNotMatch(target.textContent,/1234 bytes/);
});

test("report includes values and original filenames, disambiguates duplicate and cropped clips, and clears cleanly", () => {
  const a=clip("A","a.mp4","original-a");
  const b=clip("B","b.mp4","original-b");
  const c=clip("C","a.mp4","crop-a",{width:80,height:60});
  const clips=[a,b,{...a,id:"A2"},c];
  const panel=el("section"),count=el("span"),list=el("div"),jump=el("button");
  const issues=[{title:"Video #1 · Resolution",explanation:"Frame dimensions differ.",groups:[
    {value:"1920 × 1080",clipIndexes:[0,2]},{value:"1280 × 720",clipIndexes:[1,3]}
  ]}];
  inspector.renderIssues(panel,count,list,jump,issues,clips);
  assert.equal(panel.hidden,false);
  assert.equal(jump.hidden,false);
  assert.equal(count.textContent,"1 issue");
  for(const expected of ["1920 × 1080","#1, #3 · a.mp4","1280 × 720","#2 · b.mp4","#4 · a.mp4 (cropped)"])
    assert.ok(list.textContent.includes(expected),expected);
  inspector.renderIssues(panel,count,list,jump,[],clips);
  assert.equal(panel.hidden,true);
  assert.equal(jump.hidden,true);
  assert.equal(list.textContent,"");
  assert.equal(inspector.statusTracks([{type:"video"}]),"1 track · 1 video (no audio)");
  assert.equal(inspector.statusTracks([{type:"audio"}]),"1 track · 1 audio (no video)");
});
