# Soleus

**Video Toolbox that doesn't Re-Encode the video**

Soleus is a Windows-first desktop video toolbox. Its goal is to perform supported video operations without unnecessary re-encoding, preserving the original streams and quality whenever possible.

## Development status

The project currently contains an initial Electron application shell. Video processing features are not implemented yet.

## Requirements

- Windows 11 (initial target)
- Node.js 20 or newer
- npm

## Getting started

```bash
npm install
npm start
```

## Project structure

- `src/main` — Electron main process and application lifecycle
- `src/preload` — Secure bridge between the main process and renderer
- `src/renderer` — User interface, styles, and renderer scripts
- `src/shared` — Shared modules and constants
- `resources/ffmpeg` — FFmpeg and FFprobe resources
- `docs` — Project documentation
- `tests` — Automated tests
- `scripts` — Development and build scripts

## Security

The renderer runs with context isolation enabled and Node.js integration disabled. Privileged functionality should be exposed through narrowly scoped preload APIs.
