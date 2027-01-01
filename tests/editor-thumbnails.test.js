const {test}=require("node:test");
const assert=require("node:assert/strict");
const createThumbnails=require("../src/renderer/scripts/media-thumbnails");
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
  const videos=[],draws=[];
  const document={createElement(tag){
    const element={tag,children:[],listeners:{},attributes:{},isConnected:true,
      addEventListener(type,fn){this.listeners[type]=fn;},
      setAttribute(key,val){this.attributes[key]=val;},
      replaceChildren(...children){this.children=children;this.textContent="";},
      removeAttribute(key){delete this[key];},
      load(){this.released=true;},
      getContext(){return {drawImage(...args){draws.push(args);}};},
      toDataURL(){return "data:image/jpeg;base64,thumbnail";},
    };
    if(tag==="video"){element.videoWidth=1920;element.videoHeight=1080;videos.push(element);}
    return element;
  }};
  return {document,videos,draws};
}
test("editor Media thumbnails use detached decoders with a two-job limit and deduplicate cached sources",async()=>{
  const {document,videos,draws}=fixture();
  const thumbnail=createThumbnails(document,{timeoutMs:1000});
  const file=n=>({fileUrl:"file:///video-"+n+".mp4",size:1000,duration:5});
  const a=thumbnail(file(1)), same=thumbnail(file(1)), b=thumbnail(file(2)), c=thumbnail(file(3));
  assert.equal(videos.length,2);
  assert.equal(a.textContent,"▶");
  videos[0].listeners.loadeddata();await tick();
  assert.equal(videos.length,3);
  assert.equal(a.children[0].tag,"img");
  assert.equal(same.children[0].src,a.children[0].src);
  assert.equal(draws.length,1);
  assert.ok(videos[0].released);
  assert.equal(thumbnail(file(1)).children[0].tag,"img");
  assert.equal(videos.length,3);
  videos[1].listeners.error();videos[2].listeners.loadeddata();await tick();
  assert.equal(b.textContent,"▶");
  assert.equal(c.children[0].tag,"img");
  assert.equal(thumbnail(file(2)).textContent,"▶");
  const revised=thumbnail({...file(1),size:2000});
  assert.equal(videos.length,4);
  videos[3].listeners.loadeddata();await tick();
  assert.equal(revised.children[0].tag,"img");
});
test("audio-only media uses a music icon and never starts a video decoder",()=>{
  const {document,videos}=fixture();
  const thumbnail=createThumbnails(document);
  const audio=thumbnail({fileUrl:"file:///music.wav",streams:[{type:"audio"}]});
  assert.equal(audio.textContent,"♫");
  assert.equal(audio.className.includes("media-audio-thumb"),true);
  assert.equal(videos.length,0);
});
test("thumbnail failure/timeout leaves a usable fallback and frees the queue",async()=>{
  const {document,videos}=fixture();
  const thumbnail=createThumbnails(document,{concurrency:1,timeoutMs:20});
  const a=thumbnail({fileUrl:"file:///unsupported.mp4"}),b=thumbnail({fileUrl:"file:///next.mp4"});
  assert.equal(videos.length,1);
  for(let i=0;i<50 && (videos.length<2 || !videos.every(v=>v.released));i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(videos.length,2);
  assert.equal(a.textContent,"▶");
  assert.equal(b.textContent,"▶");
  assert.ok(videos.every(v=>v.released));
});

test("evict releases deleted video decoders, removes the cache, and permits a clean re-import",async()=>{
  const {document,videos}=fixture();
  const thumbnail=createThumbnails(document,{concurrency:1,timeoutMs:1000});
  const file={fileUrl:"file:///deleted.mp4",size:10,duration:1};
  const old=thumbnail(file);
  thumbnail.evict(file);
  assert.ok(videos[0].released);
  const fresh=thumbnail(file);await tick();
  assert.equal(videos.length,2);
  videos[0].listeners.loadeddata();
  videos[1].listeners.loadeddata();await tick();
  assert.equal(old.textContent,"▶");
  assert.equal(fresh.children[0].tag,"img");
  thumbnail.evict(file);
  thumbnail(file);
  assert.equal(videos.length,3);
  thumbnail.evict(file);await tick();
});
