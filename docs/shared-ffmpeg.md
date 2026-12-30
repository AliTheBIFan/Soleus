# Shared FFmpeg (development)

On Windows, Soleus uses the existing executables in:

- `D:\Soleus\Shared\ffmpeg\ffmpeg.exe`
- `D:\Soleus\Shared\ffmpeg\ffprobe.exe`

Set the `SOLEUS_FFMPEG_DIR` environment variable before launching Soleus to use another directory. Both executables must be present. The shared directory is not bundled with the app.

Verify both executables with their `-version` commands before testing. The existing Electron dependency is unchanged. For redistribution, review FFmpeg licensing and packaging separately.
