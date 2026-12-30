# Soleus

**A Windows-first desktop video toolbox built around stream copying and avoiding unnecessary re-encoding.**

Soleus is an Electron-based video utility for inspecting, trimming, splitting, and cropping video. Its editing workflows aim to preserve original media streams whenever possible, with explicit encoding only for operations that need it.

> **Project status:** Early development. Windows 11 is the initial target. Features and compatibility are still evolving; keep a backup of important source media.

## Features

### Media inspection
- Import common video formats.
- Read container and stream metadata with FFprobe.
- Inspect duration, file size, container/format, bitrate, resolution, codecs, frame rate, audio sample rate, and channel information where available.
- View imported media in the shared media bin and preview player.

### Video trimming
- Set start and end points with timeline controls and precise time fields.
- Preview the selected range before exporting.
- **Keep selection:** export only the selected interval.
- **Remove selection:** remove the selected interval and join the remaining beginning and ending portions.
- Export progress and cancellation support.

Trimming uses FFmpeg stream copy (-c copy), so copied streams are not decoded and re-encoded. This preserves their encoded quality and codecs, and output size generally follows the amount of media retained.

**Accuracy note:** stream-copy cuts are constrained by keyframes and packet boundaries. The exported start/end may not match the requested timestamps exactly. Frame-accurate cuts generally require re-encoding; Soleus does not silently switch this trimming workflow to re-encoding.

### Video splitting
- Split a video into sequential segments using a chosen segment duration.
- Save generated segments into a dedicated output folder.
- Uses stream copy to avoid re-encoding.

Segment boundaries depend on keyframes and source stream/container compatibility.

### Display crop
- Interactive crop rectangle with drag-to-move and resize handles.
- Aspect-ratio presets: Original, Free, 16:9, 9:16, 1:1, 4:3, and 4:5.
- Numeric frame-coordinate controls for precise positioning.
- Choose what happens outside the selected rectangle:
  - **Remove · No re-encode:** change the visible frame dimensions using H.264/H.265 bitstream metadata.
  - **Fill · Black / Fill · White:** paint the outside area black or white by encoding the video stream; audio and other compatible streams are copied.
- Crop and trim can be configured in either order and exported together as one operation.

**No-re-encode crop limitations:** this mode currently supports a single progressive 4:2:0 H.264 (AVC) or H.265 (HEVC) video stream in MP4, MOV, M4V, or MKV containers, subject to source bitstream and FFmpeg build. It changes visible frame/crop metadata; it does not erase pixels outside the crop from the underlying encoded picture. Some players may still reveal those pixels. **Do not use this feature to redact confidential or sensitive visual information.**

The black/white fill modes re-encode the video as H.264. Compatible non-video streams are copied, but the video is no longer bit-for-bit or codec-identical to the source.

### Player and editing UI
- Shared video preview for the editing tools.
- Playback, pause, frame stepping, mute, and fullscreen controls.
- Consistent purple-accented interface and vector playback icons.

## Technology

- [Electron](https://www.electronjs.org/) — desktop application shell
- JavaScript, HTML, and CSS — renderer and application logic
- [FFmpeg](https://ffmpeg.org/) — media processing
- FFprobe — media metadata inspection

## Requirements

- Windows 11 (initial supported target)
- Node.js 20 or newer
- npm
- FFmpeg and FFprobe binaries

## FFmpeg setup

Soleus resolves its FFmpeg tools from:

    D:\Soleus\Shared\ffmpeg

On Windows, the directory should contain:

    ffmpeg.exe
    ffprobe.exe

You can override this location with the SOLEUS_FFMPEG_DIR environment variable. Point it to the directory containing both binaries (not to the executable files themselves).

The installed FFmpeg build must include the filters/bitstream filters required by the selected crop operation. In particular, no-re-encode crop requires trace_headers and the relevant H.264 or HEVC metadata bitstream filter.

## Getting started

Clone the repository, open a terminal in the project directory, and run:

    npm install
    npm start

The project currently defines start as its Electron development launch command. FFmpeg and FFprobe are external runtime dependencies and must be available at the configured location.

## Project structure

    src/
      main/          Electron main process, IPC handlers, dialogs
        media/       FFmpeg/FFprobe integration and media operations
      preload/       Narrow bridge between renderer and main process
      renderer/      Application UI, styles, and editing scripts
      shared/        Shared modules and constants
    docs/            Project documentation
    tests/           Automated tests
    scripts/         Development and build scripts

## Security notes

- The renderer uses context isolation and does not have direct Node.js integration.
- Privileged file operations, native dialogs, and FFmpeg execution are handled by the Electron main process.
- FFmpeg is launched as a child process without invoking a shell.
- Renderer requests are mediated through the preload bridge and main-process IPC handlers.

## Current limitations

- Windows 11 is the initial development target; macOS and Linux support are not currently promised.
- Preview playback depends on codecs supported by the installed Electron/Chromium runtime. A file may be processable by FFmpeg even when the built-in preview cannot play it.
- Stream-copy trimming and splitting are not guaranteed to be frame-accurate.
- Crop compatibility is intentionally restricted rather than silently falling back to a potentially lossy encode.
- Black/white crop fill explicitly encodes the video stream as H.264.
- Some unusual stream layouts or container combinations may fail. Export operations are designed not to modify the source file.

## Development

The repository is under active development. Please report reproducible issues with the source container, video/audio codecs, FFmpeg build/version, and the operation being attempted. Do not share private or sensitive media when reporting a problem.
