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
  function orientedFrame(frame, degrees) {
    if (!frame || degrees % 180 === 0) return frame;
    return { ...frame, width: frame.height, height: frame.width };
  }
  // Rotate the rectangle itself around its center, not the source pixels.
  // Preserve its exact aspect even when the new orientation needs to fit
  // a smaller source dimension. Crop coordinates always remain even.
  function turnSelection(rect, frame) {
    const gcd = (a,b) => b ? gcd(b,a%b) : a;
    const divisor = gcd(rect.width, rect.height);
    const a = rect.height / divisor, b = rect.width / divisor;
    const multiplier = Math.floor(Math.min(divisor, frame.width / a, frame.height / b) / 2) * 2;
    if (multiplier < 2) return null;
    const width = a * multiplier, height = b * multiplier;
    return {
      x: clamp(even(rect.x + (rect.width - width) / 2), frame.width - width),
      y: clamp(even(rect.y + (rect.height - height) / 2), frame.height - height),
      width, height
    };
  }
  // In contrast, a whole-source turn carries the selected pixels with it.
  function turnWithVideo(rect, frame, direction) {
    return direction === "right"
      ? { x: frame.height - rect.y - rect.height, y: rect.x, width: rect.height, height: rect.width }
      : { x: rect.y, y: frame.width - rect.x - rect.width, width: rect.height, height: rect.width };
  }
  function fitRotation(stage, width, height, degrees, padding = 12) {
    const swapped = degrees % 180 !== 0;
    const w = swapped ? height : width, h = swapped ? width : height;
    const scale = Math.min(Math.max(0, stage.width - padding * 2) / w, Math.max(0, stage.height - padding * 2) / h);
    return { width: w * scale, height: h * scale, left: (stage.width - w * scale) / 2, top: (stage.height - h * scale) / 2,
      videoWidth: width * scale, videoHeight: height * scale };
  }
  return { centerDrag, cropIssue, orientedFrame, turnSelection, turnWithVideo, fitRotation };
});
