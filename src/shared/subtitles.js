/* Plain-text subtitle timeline, shared by the trusted export engine and UI. Times are integer milliseconds. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.soleusSubtitles=api;})(typeof window==="undefined"?globalThis:window,()=>{
  const MAX_CUES=30000, MAX_TEXT=2000, MAX_MS=7*24*3600000;
  function time(ms,sep=".") {
    ms=Math.max(0,Math.round(ms));const h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;
    return [h,m,s].map(v=>String(v).padStart(2,"0")).join(":")+sep+String(ms%1000).padStart(3,"0");
  }
  function parseTime(value) {
    const m=/^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})$/.exec(String(value).trim());
    if(!m||Number(m[2])>59||Number(m[3])>59)return null;
    const ms=Number(m[1]||0)*3600000+Number(m[2])*60000+Number(m[3])*1000+Number(m[4]);return ms<=MAX_MS?ms:null;
  }
  function cleanText(value) {
    if(typeof value!=="string")throw Error("Subtitle text must be a string.");
    return value.replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").replace(/\n{2,}/g,"\n").trim();
  }
  function validate(cues,duration=MAX_MS) {
    if(!Array.isArray(cues)||cues.length>MAX_CUES)throw Error("Too many or invalid subtitle cues.");
    let previous=0;
    return cues.map((cue,index)=>{
      const text=cleanText(cue?.text),start=cue?.start,end=cue?.end;
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start<previous||end<=start||end>duration||end>MAX_MS||!text||text.length>MAX_TEXT)
        throw Error("Cue "+(index+1)+": check text, time range and ordering (cues must not overlap).");
      previous=end;return {start,end,text};
    });
  }
  function shift(cues,delta,duration) {
    if(!Number.isSafeInteger(delta)||!Number.isSafeInteger(duration)||duration<=0)throw Error("Invalid time offset.");
    return validate(cues).map(c=>({start:Math.max(0,c.start+delta),end:Math.min(duration,c.end+delta),text:c.text})).filter(c=>c.end>c.start);
  }
  function wordsToCues(words,duration,{chars=76,maxMs=6000}={}) {
    const result=[];let current=null;
    for(const w of words){
      if(!w||typeof w.text!=="string"||!Number.isFinite(w.start)||!Number.isFinite(w.end))continue;
      const text=cleanText(w.text);if(!text)continue;
      const start=Math.max(current?.end||result.at(-1)?.end||0,Math.round(w.start*1000),0);
      const end=Math.min(duration,Math.max(start+1,Math.round(w.end*1000)));
      if(start>=duration||end<=start)continue;
      const word=text.slice(0,MAX_TEXT), next=current?current.text+(w.join?"":" ")+word:word;
      if(current&&(next.length>chars||end-current.start>maxMs||start-current.end>850||(/[.!?؟。！]$/.test(current.text)&&!w.join))){
        result.push(current);current=null;
      }
      if(!current)current={start,end,text:word};else{current.end=end;current.text+=(w.join?"":" ")+word;}
      if(result.length>=MAX_CUES)throw Error("Too many subtitle cues. Split the source into shorter videos.");
    }
    if(current)result.push(current);
    return validate(result,duration);
  }
  function serialize(cues,format) {
    const list=validate(cues);
    if(format==="json")return JSON.stringify({version:1,timeUnit:"ms",cues:list},null,2)+"\n";
    if(format==="txt")return list.map(c=>c.text).join("\n")+"\n";
    if(!["srt","vtt"].includes(format))throw Error("Unsupported subtitle format.");
    // VTT uses escaped literal text. SRT is plain text; escape HTML-like markup
    // for players and libass that interpret it (no active markup from imports).
    const escape=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    return (format==="vtt"?"WEBVTT\n\n":"")+list.map((c,i)=>(format==="srt"?String(i+1)+"\n":"")+time(c.start,format==="srt"?",":".")+" --> "+time(c.end,format==="srt"?",":".")+"\n"+escape(c.text)).join("\n\n")+"\n";
  }
  function parse(input,format) {
    if(typeof input!=="string"||input.length>20*1024*1024)throw Error("Subtitle file is too large.");
    if(format==="json"){const data=JSON.parse(input.replace(/^\uFEFF/,""));if(data?.version!==1||data.timeUnit!=="ms")throw Error("Unsupported subtitle JSON.");return validate(data.cues);}
    if(!["srt","vtt"].includes(format))throw Error("Choose an SRT, VTT or Soleus JSON subtitle file.");
    let text=input.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").trim();
    if(format==="vtt"){if(!/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(text))throw Error("Invalid WebVTT header.");text=text.replace(/^WEBVTT[^\n]*(?:\n[^\n]+)*\n\n/,"").replace(/^WEBVTT[^\n]*\n?/,"");}
    const cues=[];
    for(const block of text.split(/\n[ \t]*\n+/)){
      const lines=block.split("\n");if(!block.trim()||(format==="vtt"&&/^(NOTE(?:\s|$)|STYLE$|REGION$)/.test(lines[0])))continue;
      let i=lines.findIndex(line=>line.includes(" --> "));if(i<0)throw Error("Invalid subtitle timing block.");
      const m=/^(\S+)\s+-->\s+(\S+)(?:\s.*)?$/.exec(lines[i]);if(!m)throw Error("Invalid subtitle timing.");
      const start=parseTime(m[1]),end=parseTime(m[2]);if(start===null||end===null)throw Error("Invalid subtitle timestamp.");
      const body=lines.slice(i+1).join("\n").replace(/<[^>]*>/g,"").replace(/&(?:amp|lt|gt|nbsp);/g,x=>({"&amp;":"&","&lt;":"<","&gt;":">","&nbsp;":" "})[x]);
      cues.push({start,end,text:body});
    }
    return validate(cues);
  }
  return {MAX_CUES,MAX_TEXT,MAX_MS,time,parseTime,validate,shift,wordsToCues,serialize,parse};
});
