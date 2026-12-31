/* Pure sequence operations are shared by the renderer and regression tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.soleusMergeSequence = api;
})(typeof window === "undefined" ? globalThis : window, () => {
  function move(clips, id, destination) {
    const from = clips.findIndex(clip => clip.id === id);
    if (from < 0 || !Number.isInteger(destination) || destination < 0 || destination >= clips.length || from === destination) return false;
    const [clip] = clips.splice(from, 1);
    clips.splice(destination, 0, clip);
    return true;
  }
  function dropDestination(clips, id, boundary) {
    const from = clips.findIndex(clip => clip.id === id);
    if (from < 0 || !Number.isInteger(boundary) || boundary < 0 || boundary > clips.length) return -1;
    return boundary > from ? boundary - 1 : boundary;
  }
  function duplicate(clips, id, newId, limit) {
    const i = clips.findIndex(clip => clip.id === id);
    if (i < 0 || clips.length >= limit || clips.some(clip => clip.id === newId)) return null;
    const copy = { ...clips[i], id: newId };
    clips.splice(i + 1, 0, copy);
    return copy;
  }
  function position(clips, time) {
    if (!clips.length) return null;
    let index = 0;
    let rest = Math.max(0, Number(time) || 0);
    while (index < clips.length - 1 && rest >= Number(clips[index].file.duration)) rest -= Number(clips[index++].file.duration);
    return { clip: clips[index], time: Math.min(rest, Number(clips[index].file.duration)) };
  }
  return { move, dropDestination, duplicate, position };
});
