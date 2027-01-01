/* Local, display-only media thumbnails for the shared Trim/Crop, Audio and STT Media panes.
   Decode at most two previews at a time. Never seek or reload the editor's
   player, make temporary files, or start an export to generate a thumbnail. */
(function (root, factory) {
  const create = factory();
  if (typeof module === "object" && module.exports) module.exports = create;
  else root.soleusEditorThumbnails = create(root.document);
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  return function createThumbnails(document, { concurrency = 2, maxCached = 160, timeoutMs = 7000 } = {}) {
    const cache = new Map(), pending = [], thumbnails = new Map();
    let running = 0;
    function apply(thumb, data) {
      if (!data) return;
      const img = document.createElement("img");
      img.src = data; img.alt = ""; img.draggable = false;
      thumb.replaceChildren(img);
    }
    function decode(entry) {
      return new Promise(resolve => {
        const video = document.createElement("video");
        video.muted = true; video.preload = "auto"; video.playsInline = true;
        let settled = false;
        const done = data => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { video.removeAttribute("src"); video.load(); } catch {}
          resolve(data);
        };
        const timer = setTimeout(() => done(null), timeoutMs);
        entry.cancel = () => done(null);
        video.addEventListener("error", () => done(null), { once: true });
        video.addEventListener("loadeddata", () => {
          if (settled) return;
          try {
            const w = video.videoWidth, h = video.videoHeight;
            if (!w || !h) return done(null);
            const canvas = document.createElement("canvas");
            canvas.width = 160; canvas.height = 90;
            const ctx = canvas.getContext("2d");
            if (!ctx) return done(null);
            const scale = Math.max(160 / w, 90 / h);
            ctx.drawImage(video, (160 - w * scale) / 2, (90 - h * scale) / 2, w * scale, h * scale);
            done(canvas.toDataURL("image/jpeg", .74));
          } catch { done(null); }
        }, { once: true });
        try { video.src = entry.url; } catch { done(null); }
      });
    }
    function pump() {
      while (running < concurrency && pending.length) {
        const entry = pending.shift();
        if (entry.evicted) continue;
        running++;
        decode(entry).then(data => {
          if (entry.evicted) return;
          thumbnails.delete(entry.key);
          cache.set(entry.key, data);
          while (cache.size > maxCached) cache.delete(cache.keys().next().value);
          for (const thumb of entry.views) apply(thumb, data);
          entry.views.clear();
        }).finally(() => { running--; pump(); });
      }
    }
    function thumbnail(file) {
      const thumb = document.createElement("span");
      thumb.className = "media-bin-thumb";
      thumb.setAttribute("aria-hidden", "true");
      const hasVideo = !Array.isArray(file?.streams) || file.streams.some(stream => stream.type === "video" && !stream.attachedPic);
      thumb.textContent = hasVideo ? "▶" : "♫";
      if (!hasVideo) { thumb.classList.add("media-audio-thumb"); return thumb; }
      if (!file?.fileUrl) return thumb;
      // A changed size/duration after a re-import requests a fresh image.
      const key = JSON.stringify([file.fileUrl, file.size, file.duration, file.revision]);
      if (cache.has(key)) {
        const data = cache.get(key);
        cache.delete(key); cache.set(key, data);
        apply(thumb, data);
      } else {
        let entry = thumbnails.get(key);
        if (!entry) {
          entry = { key, url: file.fileUrl, views: new Set() };
          thumbnails.set(key, entry); pending.push(entry);
        }
        // A Media Bin redraw may detach earlier views. Don't retain those
        // indefinitely when a large media library is still decoding.
        for (const view of entry.views) if (view.isConnected === false) entry.views.delete(view);
        entry.views.add(thumb);
        pump();
      }
      return thumb;
    }
    thumbnail.evict = file => {
      for (const [key] of cache) if (JSON.parse(key)[0] === file.fileUrl) cache.delete(key);
      for (const [key, entry] of thumbnails) {
        if (entry.url !== file.fileUrl) continue;
        entry.evicted = true;
        entry.views.clear();
        thumbnails.delete(key);
        const index = pending.indexOf(entry);
        if (index >= 0) pending.splice(index, 1);
        entry.cancel?.();
      }
    };
    return thumbnail;
  };
});
