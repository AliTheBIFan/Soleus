# Soleus

**A Windows-first desktop video toolbox focused on preserving quality and avoiding unnecessary re-encoding.**

Soleus is an Electron application for inspecting, trimming, cropping, splitting, and merging local videos. It uses FFmpeg and FFprobe for media processing, with stream copying as the preferred workflow whenever the source streams and requested operation allow it.

> **Status:** Early development. Windows 11 is the initial target. Features and compatibility are still evolving; keep backups of important source media.

## Features

### Shared media workspace

- Import multiple local videos into a shared library used by Trim, Crop, and Merge.
- Browse imported and temporarily edited videos separately, with thumbnails.
- Inspect duration, file size, container, codecs, resolution, frame rate, bitrate, audio sample rate, and channel information where available.
- Preview video with playback, frame stepping, mute, and fullscreen controls.
- Remove media from the session without deleting the original file.
- Temporary edits are session artifacts: export them to keep them.

### Trim

- Select start and end points with timeline controls or precise time fields.
- **Keep selected range:** export only the selected interval.
- **Remove selected range:** remove the selected interval and join the remaining portions.
- Set the range by distance from the beginning and end, and apply those offsets to multiple videos.
- View estimated output size and export progress; cancel an active export.
- Uses FFmpeg stream copy.

Stream-copy cuts depend on keyframes and packet boundaries and are not guaranteed to be frame-accurate.

### Split

- Divide a video into consecutive segments using a chosen segment duration.
- The final segment may be shorter.
- Save segments into a dedicated output folder.
- Uses stream copy; actual boundaries depend on keyframes and source/container compatibility.

### Crop

- Drag and resize an interactive crop rectangle, with center snapping and numeric coordinates.
- Aspect-ratio presets: Original, Free, 16:9, 9:16, 1:1, 4:3, and 4:5.
- Apply crop settings to multiple videos.
- Configure crop and trim in either order and export them together.

| Mode | Processing |
| --- | --- |
| Remove outside area | Changes visible crop metadata without re-encoding, when supported. |
| Fill black | Encodes the video with a black outside area. |
| Fill white | Encodes the video with a white outside area. |

**Important:** no-re-encode crop is limited to compatible single progressive 4:2:0 H.264/AVC or H.265/HEVC video streams in MP4, MOV, M4V, or MKV. It does not erase pixels outside the crop from the encoded picture. Some players may reveal them. Do not use it to redact sensitive information.

Black and white fill encode the video as H.264; compatible non-video streams can be copied.

### Merge

- Arrange multiple clips in a visual timeline.
- Inspect per-clip metadata and compatibility before exporting.
- Prefer stream-copy merging for compatible clips; incompatible sources can use the normalization/re-encoding workflow.
- View estimated output size and export progress; cancel an active merge.
- Repair incompatible or missing audio without unnecessarily re-encoding video:
  - Add matching silence where supported.
  - Convert audio only to a compatible format.
  - Remove audio explicitly.

Audio repair supports restricted stream layouts and available FFmpeg encoders. Unsupported tracks are not silently discarded.

## Processing at a glance

| Operation | Preferred processing | Limitation |
| --- | --- | --- |
| Trim | Stream copy | Keyframe/packet accuracy |
| Split | Stream copy | Keyframe-dependent boundaries |
| Crop (remove) | H.264/H.265 metadata | Not secure redaction |
| Crop (fill) | H.264 encoding | Video is re-encoded |
| Merge | Stream copy first | Compatibility required; normalization can re-encode |
| Merge audio repair | Audio-only processing where supported | Restricted stream layouts |

## Technology

- [Electron](https://www.electronjs.org/) — desktop application shell
- JavaScript, HTML, and CSS — application logic and interface
- [FFmpeg](https://ffmpeg.org/) — media processing
- FFprobe — media inspection

## Requirements

- Windows 11 (initial target)
- Node.js 20 or newer
- npm
- FFmpeg and FFprobe executables

## Getting started

Clone the repository and open a terminal in the project directory:

```powershell
git clone https://github.com/AliTheBIFan/Soleus.git
cd Soleus
npm install
npm start
```

The `start` script launches Electron in development mode. FFmpeg and FFprobe are external runtime dependencies; installing npm packages does not install them.

### Configure FFmpeg

By default, Soleus looks for the tools in:

```text
D:\Soleus\Shared\ffmpeg
```

The directory should contain `ffmpeg.exe` and `ffprobe.exe`. To use a different location, set the environment variable to the directory containing both executables:

```powershell
$env:SOLEUS_FFMPEG_DIR = "C:\path\to\ffmpeg\bin"
npm start
```

Use an FFmpeg build with the filters, bitstream filters, and encoders required by the selected operations. No-re-encode crop requires `trace_headers` and the appropriate H.264 or HEVC metadata bitstream filter.

## Typical workflow

1. Import one or more videos into the shared media library.
2. Inspect the source metadata and preview the media.
3. Choose Video Trimmer, Crop & Rotate, Merge & Fix, or Audio Extractor and configure the operation.
4. Review compatibility and estimated size where available.
5. Export the result and check it in your target player.

The application is designed to leave source files unchanged. Verify the output, especially when using stream-copy editing.

### Audio Extractor

Open Audio Extractor, add videos from Imported Videos or Edited Videos, and arrange the clips left to right. Each clip can use a different audio track; the source preview is separate from the exported audio timeline.

- **Original quality:** stream-copy compatible audio without encoding. Output uses an audio-only container suitable for the source codec (e.g. AAC → M4A, MP3 → MP3). A single FLAC track stays FLAC; multiple FLAC clips use audio-only Matroska (.mka) to preserve their packets and timeline.
- **Convert:** choose MP3, AAC/M4A, Opus, FLAC or WAV, then select sample rate, mono/stereo, and bitrate or bit depth as appropriate. Selected tracks are decoded to uniform PCM, joined, and encoded once at export. Encoder availability depends on the local FFmpeg build.
- Audio-incompatible sources are not automatically transcoded. Videos with no audio must be removed or explicitly included as silence in conversion mode.
- The Inspector shows audio-track duration and approximate output size. FLAC conversion displays an uncompressed-size reference, not a guaranteed compressed size. Encoder padding and muxer overhead can affect final duration and size.
- Nothing is exported until **Export audio** is clicked and a save location is confirmed. Exported audio is saved as a separate file; video source files and video edits remain unchanged.
- All players share a preview-only playback speed control (0.25× to 4×). It never changes the actual duration or speed of an exported video or audio file. Video Trimmer displays clip duration to milliseconds.

## Project structure

```text
src/
  main/          Electron main process, IPC handlers, dialogs
    media/       FFmpeg/FFprobe integration and media operations
  preload/       Narrow bridge between renderer and main process
  renderer/      Application UI, styles, and editing scripts
  shared/        Shared modules and constants
docs/            Project documentation
tests/           Automated tests
scripts/         Development and build scripts
```

## Security and limitations

- The renderer uses context isolation and does not have direct Node.js integration.
- Privileged file operations, dialogs, and FFmpeg execution are handled by the main process.
- FFmpeg is launched without invoking a shell.
- Preview playback depends on Electron/Chromium codec support; FFmpeg may process files that the built-in preview cannot play.
- Stream-copy operations are not guaranteed to be frame-accurate or compatible with every source.
- Output size estimates are approximate.
- Windows 11 is the initial target; macOS and Linux support are not currently promised.
- The project is under active development. No packaged release or installer is documented here.

## Development

Run `npm start` to launch the application locally. When reporting a reproducible issue, include the operation, source container and codecs, and FFmpeg version/build. Do not share private or sensitive media.

## License

Soleus is licensed under the [MIT License](LICENSE).
