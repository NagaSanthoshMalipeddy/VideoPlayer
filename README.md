# NovaPlayer

A VLC-style desktop media player for Windows built with Electron. Plain HTML/CSS/JavaScript — no React, no framework, no build step for the UI.

## Download & install

1. Open the [latest release](https://github.com/NagaSanthoshMalipeddy/VideoPlayer/releases/latest).
2. Download one of:
   - **`NovaPlayer-Setup-x.y.z.exe`** — installer (Start-menu + desktop shortcut, uninstaller, "Open with NovaPlayer" for video/audio files).
   - **`NovaPlayer-Portable-x.y.z.exe`** — single exe, no installation.
3. Run it. The app isn't code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"* — click **More info → Run anyway**.

To make it the default player: right-click a video → **Open with → Choose another app → NovaPlayer → Always**.

## Run from source

```powershell
npm install
npm start                      # open the player
npx electron . "C:\path\movie.mp4"   # open a file directly
npm run dist                   # build dist\NovaPlayer-Setup-*.exe and NovaPlayer-Portable-*.exe
```

### Publishing a release

Bump `version` in `package.json`, then push a matching tag:

```powershell
git tag v1.0.1
git push origin v1.0.1
```

The **Release** GitHub Action builds the installer and portable exe on Windows and attaches them to a GitHub Release for that tag.

## Features

| Area | What you get |
| --- | --- |
| Open | Files, whole folders (recursive), drag & drop files/folders, `.m3u` playlists, network URLs (HTTP/HTTPS and HLS `.m3u8` via hls.js), command-line files, single-instance (new files go to the running window) |
| Playback | Play/pause/stop, prev/next, seek bar with hover time and buffer indicator, ±3 s / 10 s / 1 min jumps, 0–9 percentage jumps, jump-to-time, frame step, speed 0.25×–4×, A-B loop, repeat off/all/one, shuffle |
| Resume | Remembers where you stopped in every file (over 1 min) and resumes there; recent-media list on the start screen |
| Playlist | Side panel, double-click to play, drag to reorder, multi-select + Delete, search, sort, durations, save as `.m3u` |
| Audio | Volume up to 200 % with limiter, mute, 10-band equalizer with preamp and VLC presets, spectrum visualizer + cone art for audio-only files |
| Voice Tuner | Preview funny voices, adjust pitch, robot and echo, and save a new WAV without changing the recording's duration |
| Sound modes | Standard / Movie / Music / Voice / Night / 3D Headphones; virtual surround (HRTF), dialogue boost, night mode, volume levelling, bass boost, stereo width, balance, mono / swap, surround downmix, audio delay |
| Tracks | Audio-track switching for multi-audio files, subtitle-track menu (embedded MKV/MP4 text tracks + subtitle files) |
| Bookmarks & chapters | Chapters read from MKV/MP4, bookmarks per file (K), next/previous chapter, auto-generated "smart" chapters from scene changes |
| Library | Watched folders, thumbnails, Continue watching, Recently added, Movies, TV shows (grouped by season), Music, search |
| Video | Fullscreen with auto-hiding controls, seek-bar thumbnail preview, aspect ratio (fit/fill/crop/16:9/4:3/21:9/1:1), zoom, rotate, mirror/flip, brightness/contrast/saturation/hue/sepia/blur, snapshot (saved to `Pictures\NovaPlayer`), picture-in-picture, always on top |
| Subtitles | `.srt` / `.vtt` (UTF-8, UTF-16, Windows-1252), embedded text subtitles in MKV/MP4, auto-loads matching subtitle files (`Movie.en.srt`, `Subs/`), drag & drop, delay ±50 ms (G/H), size |
| Info | Media information panel (resolution, fps, buffer, subtitle, EQ…), keyboard shortcut sheet (F1) |

## Make a funny voiceover

1. Click **Voice Tuner** on the welcome screen or open **Audio → Voice Tuner** (`Ctrl+Shift+V`). If a local audio file is already playing, it pauses and loads into the tuner.
2. Choose or drop a recording (WAV, MP3, M4A, AAC, FLAC, Ogg, Opus or WebM; up to 5 minutes and 64 MB).
3. Press Play and try **Chipmunk**, **Giant**, **Robot**, **Alien** or **Echo**. Compare with **Original**, or adjust the sliders. Pitch changes by up to an octave in either direction without speeding up or slowing down the clip.
4. Click **Save WAV** and choose a new filename. Processing stays on your computer. The preview and export use the same 44.1 kHz, 16-bit mono WAV. Player volume, EQ and sound modes are not applied to the saved file.

## Keyboard shortcuts (VLC-compatible)

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| Space | Play / pause | F / double-click | Fullscreen |
| S | Stop | Esc | Exit fullscreen |
| N / P | Next / previous | A / Z | Aspect ratio / zoom |
| ← / → | Seek 10 s (Shift: 3 s, Ctrl: 1 min) | Ctrl+R | Rotate |
| 0–9 | Jump to 0–90 % | B | A-B loop |
| E | Next frame | L / R | Repeat / shuffle |
| [ ] = | Slower / faster / normal | V | Next subtitle track / off |
| ↑ / ↓, mouse wheel | Volume | G / H | Subtitle delay |
| M | Mute | Shift+S | Snapshot |
| Shift+M | Next sound mode | Shift+A | Next audio track |
| K | Add bookmark | Shift+N / Shift+P | Next / previous chapter |
| Ctrl+B | Media library | Ctrl+K | Bookmarks & chapters |
| Ctrl+Shift+E | Audio effects | Ctrl+Shift+T | Track menu |
| Ctrl+Shift+V | Voice Tuner | | |
| Ctrl+O / Ctrl+F / Ctrl+N | Open file / folder / network | Ctrl+L / E / J / I | Playlist / equalizer / effects / info |

## How it works

- `src/main.js` – window, VLC-style menus, dialogs, media library scanning/thumbnail cache, and a privileged `nova://` protocol that serves the UI (`nova://app/…`), local media (`nova://media/<path>`) with HTTP Range support, and thumbnails (`nova://thumb/…`), so seeking is instant and Web Audio (equalizer) and canvas snapshots work.
- `src/media-probe.js` – a small MKV/MP4 reader that extracts embedded text subtitles, chapters and audio-track counts without ffmpeg.
- `src/preload.js` – a small, context-isolated API (`window.nova`).
- `src/renderer/` – the player UI (`app.js`), media library (`library.js`), SRT/VTT parsing (`subtitles.js`), styles.

## Formats

Playback uses Chromium's decoders: MP4/M4V/MOV (H.264, H.265 where the OS provides it, AV1), WebM/MKV (VP8/VP9/AV1, H.264 in MKV), MP3, AAC/M4A, WAV, FLAC, Ogg/Opus, and HLS streams. Files needing codecs Chromium doesn't ship (e.g. old AVI/DivX, WMV, AC-3/DTS audio) show an "Unsupported format/codec" message and the playlist moves on. VLC bundles its own decoders (libavcodec) for those.

## Tests

Run `npx electron test/voice-tuner.js` for the self-contained voice tuner test (generated tone, presets, preview, export and overwrite protection).

```powershell
npx electron test/smoke.js "C:\path\video.mp4" "C:\path\audio.mp3"
```

Starts the real app with a throw-away profile, plays both files, exercises the keyboard, seek, speed, A-B loop, volume boost, equalizer, snapshot, playlist, audio mode and fullscreen, then prints a JSON report and writes screenshots to `%TEMP%\nova-smoke`.
