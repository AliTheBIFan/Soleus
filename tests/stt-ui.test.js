"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");

const html=fs.readFileSync("src/renderer/index.html","utf8");
const js=fs.readFileSync("src/renderer/scripts/stt.js","utf8");
const css=fs.readFileSync("src/renderer/styles/stt.css","utf8");
const sttIpc=fs.readFileSync("src/main/media/stt-ipc.js","utf8");
const sectionStart=html.indexOf('<section id="stt-workspace"');
const sectionEnd=html.indexOf('<dialog class="stt-guide-dialog"',sectionStart);
const section=sectionStart>=0&&sectionEnd>sectionStart?html.slice(sectionStart,sectionEnd):"";
const ids=[...section.matchAll(/\bid="(stt-[^"]+)"/g)].map(m=>m[1]);

test("STT workspace exposes unique, labelled controls for every user workflow",()=>{
  assert.ok(section.length>5000,"STT workspace markup is present");
  const duplicates=ids.filter((id,i)=>ids.indexOf(id)!==i);
  assert.deepEqual(duplicates,[],"STT DOM IDs must be unique");
  for(const id of ["stt-media-list","stt-preview","stt-video","stt-audio-preview","stt-prev","stt-next","stt-context-menu","stt-canvas","stt-overlay","stt-track","stt-language","stt-beam","stt-hotwords","stt-scope","stt-transcribe","stt-mode","stt-format","stt-font","stt-font-size","stt-position","stt-margin","stt-color","stt-padding-enabled","stt-padding-position","stt-padding-size","stt-padding-color","stt-crf","stt-export","stt-cancel","stt-queue","stt-load-subtitle","stt-add-cue","stt-copy-cues","stt-offset","stt-shift","stt-search","stt-page-prev","stt-page-next","stt-cues"])
    assert.ok(ids.includes(id),"Missing STT control: "+id);
  for(const id of ["stt-video","stt-seek","stt-play","stt-mute","stt-fullscreen","stt-search"])
    assert.match(section,new RegExp('(?:id="'+id+'"[^>]*(?:aria-label|title)=|(?:aria-label|title)="[^"]*"[^>]*id="'+id+'")'),id+" needs an accessible name");
  assert.match(section,/role="list"[^>]*aria-label="Subtitle cues"/);
  assert.match(section,/aria-label="Queued media"/);
});

test("the shared Trim, Crop, Merge and Audio Extractor Guides use one accordion dialog",()=>{
  for(const id of ["editor-guide-open","merge-guide-open","audio-guide-open","stt-guide-open"])assert.match(html,new RegExp('id="'+id+'"'));
  const guide=fs.readFileSync("src/renderer/scripts/tool-guide.js","utf8");
  for(const key of ['trim:','crop:','merge:','audio:'])assert.ok(guide.includes(key),"Missing guide section "+key);
  assert.match(guide,/document\.querySelectorAll\("\[data-guide\]"\)/);
  assert.match(guide,/item\.open\)for\(const sibling of content\.querySelectorAll/);
});
test("Guide dialog is keyboard-addressable and has complete topic coverage",()=>{
  assert.match(html,/<dialog[^>]*id="stt-guide-dialog"[^>]*aria-labelledby="stt-guide-title"/);
  assert.match(html,/id="stt-guide-open"[^>]*aria-haspopup="dialog"/);
  assert.match(html,/id="stt-guide-close"[^>]*aria-label="Close guide"/);
  const topics=[...html.matchAll(/<details class="stt-guide-item">/g)].length;
  assert.ok(topics>=7,"Expected at least seven detailed Guide topics; found "+topics);
  assert.match(js,/querySelectorAll\("\.stt-guide-item"\)\.forEach\(item=>item\.addEventListener\("toggle"/);
  assert.match(js,/if\(item\.open\)[\s\S]*?if\(other!==item\)other\.open=false/,"Opening a topic must close all other topics");
  assert.match(js,/guide-dialog"\)\.showModal\(\)/);
  assert.match(js,/guide-dialog"\)\.close\(\)/);
});

test("STT UI handles loading, playback, fullscreen, seeking and preview failures",()=>{
  for(const event of ["loadedmetadata","timeupdate","seeked","play","pause","error"])
    assert.match(js,new RegExp('addEventListener\\("'+event+'"'),"Missing "+event+" media event handling");
  assert.match(js,/requestFullscreen\(\)/);
  assert.match(js,/document\.exitFullscreen\(\)/);
  assert.match(js,/fullscreenchange/);
  assert.match(js,/readyState>=1/);
  assert.match(js,/Preview unavailable/);
  assert.match(js,/dir="auto"/);
  assert.match(css,/unicode-bidi:plaintext/);
});

test("STT actions are guarded and report cancellation and partial failures",()=>{
  for(const id of ["transcribe","export","load-subtitle","add-cue","shift","copy-cues","cancel","remove","clear"])
    assert.match(js,new RegExp('el\\("'+id+'"\\)'),"Missing handler/control integration for "+id);
  assert.match(js,/if\(busy\)return/);
  assert.match(js,/api\.sttCancel\(jobId\)/);
  assert.match(js,/Completed with errors/);
  assert.match(js,/Replace the existing subtitle draft/);
  assert.match(js,/Burn subtitles permanently/);
  assert.match(js,/MAX_FILES=50/);
  assert.match(js,/PAGE_SIZE=100/);
  assert.match(js,/function duplicateQueue\(\)/);
  assert.match(js,/sequence\.move\(queue,id,to\)/);
  assert.match(js,/el\("context-menu"\)/);
  assert.match(js,/api\.importMedia\(\)/);
  assert.match(js,/const audioOnlyTarget=targets\(\)/);
  assert.match(js,/const el=id=>\$\("stt-"\+id\)/);
  assert.match(js,/el\("audio-preview"\)/);
  assert.match(section,/id="stt-audio-preview"/);
  assert.match(sttIpc,/results\.push\(\{id:item\.id,path:item\.file\.path,\.\.\.result\}\)/);
  assert.match(sttIpc,/results\.push\(\{id:item\.id,path:item\.file\.path,error:error\.message\}\)/);
});

test("Responsive and accessible styling preserves one scroll owner in the Guide",()=>{
  assert.match(css,/@media\(max-width:950px\)/);
  assert.match(css,/@media\(max-width:620px\)/);
  assert.match(css,/\.stt-guide-dialog[^}]*overflow:hidden/);
  assert.match(css,/\.stt-guide-content[^}]*overflow-y:auto/);
  assert.match(css,/\.stt-guide-content[^}]*min-height:0/);
  assert.match(css,/\.stt-workspace :is\(input,textarea,select,button\):focus-visible/);
  assert.match(css,/#stt-preview:fullscreen/);
  assert.match(css,/\.stt-canvas video/);
  assert.match(css,/\.stt-overlay/);
});
