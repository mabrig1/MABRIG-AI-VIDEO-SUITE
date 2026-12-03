# 🔥 Mabrig AI Video Suite

**An offline AI video studio for Windows.** Edit, auto-cut, caption, clean up voices, remove backgrounds, record your screen and export for YouTube, Shorts, Reels, TikTok and WhatsApp. No monthly subscription and no paid APIs. Everything runs on your own PC.

Built for Mabrig Korie Ministries · *Stay on fire. Never stop burning.*

---

## Features

| Area | What it does | Powered by |
|---|---|---|
| **🆕 AI Generate (text/image → video)** | Up to 60 s videos from a prompt or a photo, with a scene list for storytelling. Runs on free cloud GPUs: Kaggle, Hugging Face ZeroGPU or Modal ([setup guide](gpu-worker/README.md)) | Wan 2.2 / FastWan 2.2 (Apache-2.0) |
| **Timeline editor** | Multi-track timeline (video, text, captions, music), drag to reorder, trim edges, split (S), undo/redo, autosave, `.mabrig` project files | Mabrig engine |
| **Formats** | 16:9, 9:16, 1:1, 4:5. Smart framing: *blur-fill* (CapCut-style), fit, or crop | FFmpeg |
| **Cinematic looks** | Epic Cinema, Teal & Orange, Golden Hour, Revival Fire, Noir, Vintage Film, Heavenly Glow, Cool Blue, plus 2.39:1 letterbox and fades | FFmpeg filters |
| **Transitions** | 15 transitions (fade, dissolve, dip to black/white, wipes, slides, circle, radial, zoom…) | FFmpeg `xfade` |
| **Text** | Bold titles, lower thirds, captions, scripture cards, with fade/pop animation | libass |
| **AI auto-captions** | Offline speech-to-text in 90+ languages, translate to English, editable caption list, SRT import/export, burned-in styled captions | whisper.cpp |
| **AI auto-edit** | Removes silences and dead air from talking-head footage in one click | Mabrig engine + FFmpeg |
| **AI voice enhancer** | RNNoise neural noise removal, studio EQ, compression, loudness normalisation (-14 LUFS) | RNNoise + FFmpeg |
| **AI background removal** | Blur, green-screen, solid colour, or transparent `.webm` | Robust Video Matting model + ONNX Runtime |
| **Music** | Background music with automatic ducking under speech, fades, volume | FFmpeg sidechain compression |
| **Ken Burns** | Smooth zoom on photos | FFmpeg `zoompan` |
| **Logo / watermark** | Corner logo with size and opacity | FFmpeg |
| **Screen recorder** | Screen or window + webcam bubble + mic + system sound, 3-2-1 countdown, auto-converted to MP4 and added to the timeline | Chromium capture |
| **Quick Cut** | Instant **lossless** trimming (no re-encode), multi-segment, merge, or frame-accurate mode | FFmpeg stream copy |
| **File tools** | Clean voice, extract MP3, compress for WhatsApp, convert to MP4 | FFmpeg |
| **Export** | 1080p, 4K, Web, WhatsApp presets, H.264/AAC MP4, optional NVIDIA GPU encoding | FFmpeg |

## Install on Windows (end users)

1. Run `Mabrig-AI-Video-Suite-Setup-1.1.0.exe` (installer), or just double-click `Mabrig-AI-Video-Suite-1.1.0-Portable.exe` (no install needed).
2. Open the app, go to **AI Tools → Setup**, then click **Install** (Whisper engine) and **Get** on the *base* model. Click **Get** on the background-removal model if you want that feature. These are one-time, free downloads.

## Build it yourself (developers)

Requirements: Windows 10/11 x64, [Node.js 22](https://nodejs.org), Git.

```bash
git clone https://github.com/mabrig1/mabrig-ai-video-suite
cd mabrig-ai-video-suite
npm install
npm test              # renders real videos with FFmpeg to prove the engine works
npm run dev           # live-reload development
npm run dist          # → release/Mabrig-AI-Video-Suite-Setup-1.1.0.exe
```

Building from Linux or macOS without Wine? Run `npm run dist:cross`. It makes the portable `.exe` and sets the icon with a pure-JavaScript resource editor.

Or push a tag such as `v1.0.0` to GitHub. The included workflow (`.github/workflows/build-windows.yml`) builds and tests the installer on a Windows machine and attaches it to the release.

## Project layout

```
electron/   main process: window, IPC, local media protocol, recorder saving
engine/     the video/AI engine (plain Node, fully testable without the UI)
  render.js     timeline → FFmpeg filtergraph (transitions, looks, text, captions, music ducking, logo)
  autoedit.js   silence detection → speech segments
  enhance.js    RNNoise voice chain
  subtitles.js  whisper.cpp transcription, SRT/ASS
  matting.js    background removal (ONNX)
  lossless.js   Quick Cut, merge, extract, compress
  models.js     one-click downloads of Whisper and the matting model
  looks.js      looks, transitions, formats, export presets, text styles
  timeline.js   shared timeline maths
src/        React UI (Vite)
resources/  bundled RNNoise model
test/       end-to-end engine tests
```

## Roadmap ideas
- Word-by-word animated "karaoke" captions (whisper.cpp token timestamps)
- Auto-reframe 16:9 → 9:16 that follows the speaker's face
- AI B-roll suggestions from the transcript
- Batch "sermon → 5 Shorts" clip finder
- Swap in a permissively licensed segmentation model so it can be bundled

## Licensing
See **[LICENSING.md](LICENSING.md)** for the full analysis of every repository in the original brief, and **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** for credits. In short: Mabrig's own code is proprietary to Mabrig Korie Ministries. GPL projects inspired features but none of their code is included.
