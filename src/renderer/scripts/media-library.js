// One session catalogue and one filter for Trim, Crop and Merge.
(function (root) {
  "use strict";
  function createMediaLibrary() {
    const groups = { imported: new Map(), edited: new Map() };
    let filter = "imported";
    const scroll = { imported: 0, edited: 0 };
    const listeners = new Set();
    const notify = () => listeners.forEach(listener => listener());
    const valid = file => file?.path && file.fileUrl && Number.isFinite(Number(file.duration)) &&
      Number(file.duration) > 0 && file.streams?.some(stream => stream.type === "video");
    return {
      get filter() { return filter; },
      scrollPosition() { return scroll[filter]; },
      setScrollPosition(value) { if (Number.isFinite(value)) scroll[filter] = Math.max(0, value); },
      setFilter(next) {
        if (!Object.hasOwn(groups, next) || next === filter) return;
        filter = next; notify();
      },
      list(kind = filter) { return [...groups[kind].values()]; },
      get(path) { return groups.imported.get(path) || groups.edited.get(path); },
      import(files) {
        for (const file of files) if (valid(file) && !groups.edited.has(file.path)) groups.imported.set(file.path, file);
        notify();
      },
      addEdit(file) {
        if (!valid(file) || !["crop", "trim", "rotate"].includes(file.editKind) || groups.imported.has(file.path)) {
          throw new Error("The temporary edit does not contain valid video metadata.");
        }
        groups.edited.set(file.path, file);
        notify();
        return file;
      },
      remove(path) {
        const file = groups.imported.get(path) || groups.edited.get(path);
        if (!file) return null;
        groups.imported.delete(path); groups.edited.delete(path);
        notify(); return file;
      },
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }
    };
  }
  if (typeof module === "object" && module.exports) module.exports = createMediaLibrary;
  else root.soleusMediaLibrary = createMediaLibrary();
})(typeof window !== "undefined" ? window : globalThis);
