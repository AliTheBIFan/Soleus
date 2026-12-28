# Soleus

**Video Toolbox that doesn't Re-Encode the video**

Soleus is a Windows-first desktop video toolbox focused on preserving original media streams and avoiding unnecessary re-encoding.

## Current features

- Electron desktop application shell
- FFmpeg and FFprobe runtime dependencies
- Video file selection and technical metadata inspection
- Stream-copy video trimming with a save dialog and progress feedback
- Trim range controls using time fields and timeline sliders
- Export cancellation and incomplete-output cleanup

## No-re-encode trimming

The trimmer uses FFmpeg stream copy (`-c copy`). It does not encode the video or audio again, so the codecs and encoded quality of copied streams are preserved. For a shorter clip, the output file is normally smaller because it contains less media; its exact size depends on the selected range, keyframes, packet boundaries, and stream layout.

**Important accuracy limitation:** stream copy is not frame-accurate. FFmpeg must seek using suitable keyframes, so the actual first/last frames can differ from the requested timestamps. Exact frame cuts generally require decoding and re-encoding. Soleus deliberately chooses stream copy in this trimming mode rather than silently re-encoding.

The current implementation maps all source streams. Some unusual or incompatible stream/container combinations may not be supported by the selected output container and can fail; the source file is never modified.

## Requirements

- Windows 11 (initial target)
- Node.js 20 or newer
- npm

## Getting started

```bash
npm install
npm start
```

The npm packages download platform-specific FFmpeg and FFprobe binaries during installation.

## Project structure

- `src/main` — Electron main process and application lifecycle
- `src/main/media` — media inspection and processing services
- `src/preload` — narrow, secure bridge to the renderer
- `src/renderer` — user interface, styles, and renderer scripts
- `src/shared` — shared modules and constants
- `resources/ffmpeg` — reserved for future bundled media resources
- `docs` — project documentation
- `tests` — automated tests
- `scripts` — development and build scripts

## Security

The renderer runs with context isolation enabled and Node.js integration disabled. Privileged file access and FFmpeg execution are handled by the main process. FFmpeg is launched without a shell, and the renderer can only request the exposed media operations.
