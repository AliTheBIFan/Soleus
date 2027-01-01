"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const html=fs.readFileSync("src/renderer/index.html","utf8");
const js=fs.readFileSync("src/renderer/scripts/stt.js","utf8");
const css=fs.readFileSync("src/renderer/styles/stt.css","utf8");
const subs=require("../src/shared/subtitles");

function extractFunction(name){
  const start=js.indexOf("function "+name+"(");
  assert.notEqual(start,-1,"Missing "+name+" implementation");
  let brace=js.indexOf("{",start),depth=0,quote="",escape=false;
  for(let i=brace;i<js.length;i++){
    const c=js[i];
    if(quote){if(escape)escape=false;else if(c==="\\")escape=true;else if(c===quote)quote="";continue;}
    if(c==="'"||c==='"'||c==="\x60"){quote=c;continue;}
    if(c==="{")depth++;
    if(c==="}"&&--depth===0)return js.slice(start,i+1);
  }
  throw Error("Unclosed function "+name);
}
const cueAt=Function("return ("+extractFunction("cueAt")+");")();

test("Preview player markup has a video stage, subtitle canvas and accessible transport",()=>{
  for(const id of ["stt-preview","stt-video","stt-canvas","stt-overlay","stt-player-empty","stt-play","stt-seek","stt-mute","stt-fullscreen"])
    assert.match(html,new RegExp('id="'+id+'"'),"Missing "+id);
  for(const id of ["stt-video","stt-seek","stt-play","stt-mute","stt-fullscreen"])
    assert.match(html,new RegExp('(?:id="'+id+'"[^>]*(?:aria-label|title)=|(?:aria-label|title)="[^"]*"[^>]*id="'+id+'")'),id+" needs accessible naming");
  assert.match(html,/stt-preview[\s\S]*?stt-canvas[\s\S]*?stt-video[\s\S]*?stt-overlay/);
});

test("Cue timing is correct at starts, ends, gaps, boundaries and long timelines",()=>{
  const cues=[{start:0,end:1000,text:"سلام"},{start:1200,end:2200,text:"hello"},{start:3600000,end:3601500,text:"مرحبا"}];
  assert.equal(cueAt(cues,0),0);
  assert.equal(cueAt(cues,999),0);
  assert.equal(cueAt(cues,1000),-1,"Cue end is exclusive");
  assert.equal(cueAt(cues,1100),-1,"Gaps must clear the overlay");
  assert.equal(cueAt(cues,1200),1);
  assert.equal(cueAt(cues,2199),1);
  assert.equal(cueAt(cues,2200),-1);
  assert.equal(cueAt(cues,3600000),2);
  assert.equal(cueAt([],0),-1);
});

test("Imported subtitle formats and multilingual cue text remain previewable",()=>{
  const cues=[
    {start:0,end:900,text:"سلام دنیا"},
    {start:1000,end:1900,text:"English subtitle"},
    {start:2000,end:3000,text:"العربية & <tag>"},
    {start:3100,end:4100,text:"日本語 🎬"}
  ];
  for(const format of ["srt","vtt","json"]){
    const parsed=subs.parse(subs.serialize(cues,format),format);
    assert.deepEqual(parsed,cues,format+" round-trip");
    for(let i=0;i<parsed.length;i++)assert.equal(cueAt(parsed,parsed[i].start),i);
  }
  assert.match(js,/overlay\.textContent=index<0\?"":item\.cues\[index\]\.text/,"Subtitle text must be assigned as text, not HTML");
  assert.match(js,/body\.dir="auto"/,"Subtitle editor must auto-detect text direction");
  assert.match(js,/unicodeBidi="plaintext"/);
});

test("Preview style matrix covers position, size, font, color, margin and burn padding",()=>{
  for(const setting of ["position","color","font-size","font","margin","padding-enabled","padding-position","padding-size","padding-color"])
    assert.match(html,new RegExp('id="stt-'+setting+'"'),"Missing setting "+setting);
  const overlay=extractFunction("updateOverlay");
  for(const token of ["padding-size","padding-position","padTop","padBottom","totalHeight","fontFamily","unicodeBidi","scaledMargin","margin*(totalHeight*scale)/288","canvasHeight/2","stt-video-top","stt-video-height"])
    assert.ok(overlay.includes(token),"Preview layout must account for "+token);
  assert.match(overlay,/pos==="top"/);
  assert.match(overlay,/pos==="center"/);
  assert.match(overlay,/pos==="bottom"/);
  assert.match(overlay,/overlay\.style\.bottom=pos==="bottom"\?scaledMargin\+"px"/);
  assert.match(js,/addEventListener\("input",updateOverlay\)/);
  assert.match(html,/id="stt-font-size" type="number" min="1" max="200"/);
  assert.match(css,/\.stt-overlay\[data-color="yellow"\]/);
  assert.match(css,/\.stt-overlay\[data-color="black"\]/);
  for(const size of ["18","26","32","40"])assert.match(css,new RegExp('data-size="'+size+'"'));
  assert.match(css,/\.stt-overlay\[data-position="top"\]/);
});

test("Player state transitions update subtitles on load, seek, playback, error and fullscreen resize",()=>{
  for(const event of ["loadedmetadata","loadeddata","timeupdate","seeked","play","pause","error"])
    assert.match(js,new RegExp('addEventListener\\("'+event+'"'),"Missing "+event+" handler");
  assert.match(js,/function updateTime\(\)[\s\S]*?cueAt\(item\?\.cues\|\|\[\],ms\)/);
  assert.match(js,/function seek\(ms\)[\s\S]*?player\.currentTime=/);
  assert.match(js,/requestFullscreen\(\)/);
  assert.match(js,/fullscreenchange/);
  assert.match(js,/ResizeObserver\(updateOverlay\)/);
  assert.match(js,/Preview unavailable/);
  assert.match(js,/overlay\.hidden=index<0\|\|!active\|\|!el\("player-empty"\)\.hidden/);
  assert.match(css,/#stt-preview:fullscreen/);
});

test("Responsive preview keeps the subtitle canvas within the stage",()=>{
  assert.match(css,/\.stt-stage[\s\S]*?overflow:hidden/);
  assert.match(css,/\.stt-canvas\{[^}]*overflow:hidden/);
  assert.match(css,/\.stt-canvas video\{[^}]*object-fit:contain/);
  assert.match(css,/@media\(max-width:620px\)/);
  assert.match(css,/#stt-preview:fullscreen \.stt-stage/);
});
