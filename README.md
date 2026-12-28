# Soleus

**Video Toolbox that doesn't Re-Encode the video**

Soleus is a Windows-first desktop video toolbox. Its goal is to perform supported video operations without unnecessary re-encoding, preserving the original streams and quality whenever possible.

## Current development status

- Electron desktop shell
- FFmpeg and FFprobe runtime dependencies
- Video file selection through the native system dialog
- Video container, duration, file size, and stream metadata inspection using FFprobe

Video editing and export operations are not implemented yet.

## Requirements

- Windows 11 (initial target)
- Node.js 20 or newer
- npm

## Getting started

```bash
npm install
npm start
```

The first install downloads the platform-specific FFmpeg and FFprobe binaries through their npm packages.

## Project structure

- `src/main` — Electron main process and application lifecycle
- `src/main/media` — media inspection and processing services
- `src/preload` — secure bridge between the main process and renderer
- `src/renderer` — user interface, styles, and renderer scripts
- `src/shared` — shared modules and constants
- `resources/ffmpeg` — reserved for future bundled media resources
- `docs` — project documentation
- `tests` — automated tests
- `scripts` — development and build scripts

## Security

The renderer runs with context isolation enabled and Node.js integration disabled. Privileged functionality is exposed through a narrow preload API. File selection is handled by Electron's native dialog, and FFprobe is launched from the main process without a shell.
