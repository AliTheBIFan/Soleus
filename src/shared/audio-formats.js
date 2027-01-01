/* The renderer and FFmpeg command builder share one allowlist. */
(function(root, factory) {
  const formats = factory();
  if (typeof module === "object" && module.exports) module.exports = formats;
  else root.soleusAudioFormats = formats;
})(typeof window === "undefined" ? globalThis : window, () => {
  const commonRates = [32000, 44100, 48000];
  const qualityRates = [32000, 44100, 48000, 88200, 96000];
return Object.freeze([
  { id: "mp3", label: "MP3 (.mp3)", codec: "mp3", extension: ".mp3", encoder: "libmp3lame", rates: commonRates, bitrates: [64, 96, 128, 160, 192, 256, 320] },
  { id: "aac", label: "AAC (.m4a)", codec: "aac", extension: ".m4a", encoder: "aac", rates: qualityRates, bitrates: [64, 96, 128, 160, 192, 256, 320] },
  { id: "opus", label: "Opus (.opus)", codec: "opus", extension: ".opus", encoder: "libopus", rates: [48000], bitrates: [48, 64, 96, 128, 160, 192, 256] },
  { id: "flac", label: "FLAC (.flac)", codec: "flac", extension: ".flac", encoder: "flac", rates: qualityRates, depths: [16, 24] },
  { id: "wav", label: "WAV (.wav)", extension: ".wav", encoders: ["pcm_s16le", "pcm_s24le"], rates: qualityRates, depths: [16, 24] }
]);
});
