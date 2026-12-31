// Geometry in source pixels; proximity in rendered CSS pixels. Cropper
// requires even coordinates, so an exact half-frame can be off by one pixel.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.soleusCropLayout = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const even = n => Math.round(n / 2) * 2;
  const clamp = (n, max) => Math.max(0, Math.min(max, n));
  function centerDrag(rect, frame, display, enabled, previous = {}) {
    function axis(value, size, full, pixels, wasSnapped) {
      const ideal = (full - size) / 2;
      const target = clamp(even(ideal), full - size);
      const distance = Math.abs(value - ideal) * pixels / full;
      const aligned = Boolean(enabled && pixels > 0 && distance <= (wasSnapped ? 12 : 8));
      return { value: aligned ? target : clamp(even(value), full - size), aligned };
    }
    const x = axis(rect.x, rect.width, frame.width, display.width, previous.x);
    const y = axis(rect.y, rect.height, frame.height, display.height, previous.y);
    return { rect: { ...rect, x: x.value, y: y.value }, guides: { x: x.aligned, y: y.aligned } };
  }
  function cropIssue(spec, frame) {
    if (!frame?.supported) return frame?.reason || "This video does not support Crop.";
    const { width, height } = frame;
    const { x, y, width: w, height: h } = spec;
    if (![x,y,w,h].every(n => Number.isSafeInteger(n) && n >= 0 && n % 2 === 0) || w < 2 || h < 2) return "Invalid crop coordinates.";
    if (x + w > width || y + h > height) return "Crop does not fit " + width + " × " + height + ".";
    if (x === 0 && y === 0 && w === width && h === height) return "Selection covers the entire frame; no change.";
    return null;
  }
  return { centerDrag, cropIssue };
});
