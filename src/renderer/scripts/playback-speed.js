/* One preview-only playback rate, shared by every media player. */
(() => {
  "use strict";
  const rates = [.25,.5,.75,1,1.25,1.5,1.75,2,2.5,3,4];
  const controls = [];
  let speed = 1;
  const label = rate => rate + "×";
  function close(control, focus = false) {
    control.menu.hidden = true;
    control.button.setAttribute("aria-expanded","false");
    if (focus) control.button.focus();
  }
  function closeAll(except = null) {
    controls.forEach(control => { if (control !== except) close(control); });
  }
  function applyRate(player) {
    player.defaultPlaybackRate = speed;
    player.playbackRate = speed;
  }
  function setRate(rate) {
    if (!rates.includes(rate)) return;
    speed = rate;
    for (const control of controls) {
      applyRate(control.player);
      control.button.textContent = label(speed);
      control.button.setAttribute("aria-label","Playback speed, " + label(speed));
      control.options.forEach(option => option.setAttribute("aria-pressed",String(Number(option.dataset.speedRate) === speed)));
    }
  }
  for (const host of document.querySelectorAll("[data-speed-player]")) {
    const player = document.getElementById(host.dataset.speedPlayer);
    if (!player) continue;
    const id = host.dataset.speedPlayer + "-speed";
    host.innerHTML = '<button type="button" class="speed-button" id="'+id+'" aria-label="Playback speed, 1×" title="Playback speed (preview only)" aria-expanded="false" aria-controls="'+id+'-menu">1×</button>'+
      '<div class="speed-menu" id="'+id+'-menu" role="group" aria-label="Playback speed" hidden><strong>Playback speed</strong><div class="speed-options"></div></div>';
    const button = document.getElementById(id), menu = document.getElementById(id+"-menu");
    const optionHost = menu.querySelector(".speed-options");
    const options = rates.map(rate => {
      const option = document.createElement("button");
      option.type = "button"; option.dataset.speedRate = String(rate);
      option.textContent = label(rate); option.setAttribute("aria-pressed",String(rate === speed));
      optionHost.append(option);
      return option;
    });
    const control = {host,player,button,menu,options};
    controls.push(control);
    button.addEventListener("click", () => {
      if (!menu.hidden) { close(control); return; }
      closeAll(control); menu.hidden=false; button.setAttribute("aria-expanded","true");
      options.find(option=>Number(option.dataset.speedRate)===speed)?.focus();
    });
    options.forEach(option=>option.addEventListener("click",()=>{
      setRate(Number(option.dataset.speedRate)); close(control,true);
    }));
    host.addEventListener("keydown",event=>{
      if (event.key==="Escape" && !menu.hidden) { event.preventDefault(); event.stopPropagation?.(); close(control,true); }
      if (!menu.hidden && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(event.key)) {
        const index=options.indexOf(event.target);
        if (index<0) return;
        event.preventDefault();event.stopPropagation?.();
        const next=event.key==="Home"?0:event.key==="End"?options.length-1:
          Math.max(0,Math.min(options.length-1,index+(["ArrowLeft","ArrowUp"].includes(event.key)?-1:1)));
        options[next].focus();
      }
    });
    player.addEventListener("loadedmetadata",()=>applyRate(player));
    applyRate(player);
  }
  document.addEventListener("pointerdown",event=>{
    controls.forEach(control=>{if(!control.host.contains(event.target))close(control);});
  });
  document.addEventListener("keydown",event=>{if(event.key==="Escape")closeAll();});
  document.addEventListener("fullscreenchange",()=>closeAll());
  for (const id of ["nav-trimmer","nav-crop","nav-merge","nav-audio","nav-stt","close-selection-preview"]) {
    document.getElementById(id)?.addEventListener("click",()=>closeAll());
  }
  setRate(1);
})();
