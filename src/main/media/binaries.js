const path = require("node:path");

function getMediaBinary(name) {
  if (!["ffmpeg", "ffprobe"].includes(name)) throw new Error("Invalid media binary.");
  const directory = process.env.SOLEUS_FFMPEG_DIR || "D:\\Soleus\\Shared\\ffmpeg";
  return path.join(directory, process.platform === "win32" ? name + ".exe" : name);
}

module.exports = { getMediaBinary };
