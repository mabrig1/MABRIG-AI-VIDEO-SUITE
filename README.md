# 🔥 Mabrig AI Video Suite

**An offline AI video studio for Windows.** Turn a whole sermon into ready-to-post Shorts in one click, clone your voice, edit, auto-cut, caption, clean up voices, remove backgrounds, record your screen and export for YouTube, Shorts, Reels, TikTok and WhatsApp. No monthly subscription and no paid APIs. Everything runs on your own PC.

Built for Mabrig Korie Ministries · *Stay on fire. Never stop burning.*

---

## Features

| Area | What it does | Powered by |
|---|---|---|
| **🆕 Sermon → Shorts** | Drop in a long sermon, teaching or podcast. The app transcribes every word offline, scores each passage on its hook, message, vocal energy and ending, and shows the best moments with a viral score and the reasons. One click exports them all as vertical 9:16 Shorts that **follow the speaker's face**, with **word-by-word animated captions**, a hook title, a progress bar and pauses cut out, plus a `.txt` with the title, caption and hashtags for posting | whisper.cpp word timings + Mabrig scoring + 1 MB face detector (MIT) |
| **🆕 Word-by-word captions** | The spoken word lights up and pops (four looks) in any project, not only Shorts | libass |
| **🆕 AI Generate (text/image → video)** | Up to 60 s videos from a prompt or a photo, with a scene list for storytelling. Runs on free cloud GPUs: Kaggle, Hugging Face ZeroGPU or Modal ([setup guide](gpu-worker/README.md)) | Wan 2.2 / FastWan 2.2 (Apache-2.0) |
| **🆕 Voice cloning** | Clone a voice from 10–20 s of audio (record in the app or import a file), then type a script, paste one, or use your captions, and get a voice-over in that voice, placed on the timeline. Music ducks under it automatically. Scripture references are read naturally. 23 languages, plus delivery presets from calm teaching to fiery preaching. Runs **offline on this PC** (one-click install) or on **free Hugging Face GPUs**. Consent check per voice, and every file is watermarked. | Chatterbox by Resemble AI (MIT) |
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

1. Run `Mabrig-AI-Video-Suite-Setup-1.3.0.exe` (installer), or just double-click `Mabrig-AI-Video-Suite-1.3.0-Portable.exe` (no install needed).
2. Open the app, go to **AI Tools → Setup**, then click **Install** (Whisper engine) and **Get** on the *base* model. Click **Get** on the background-removal model and the face tracker if you want those features. These are one-time, free downloads.

## Sermon → Shorts (Shorts tab)

1. **Choose a long video** (or *Use timeline clip*). Any length; a 1-hour sermon is fine.
2. **Find the best moments.** Pick how many (3–10), the length (15–30, 25–60 or 45–90 s), the language and your own hashtags. Whisper transcribes the whole video with word timings (offline), then every possible window is scored on:
   - **Hook:** opens with a question, talks to the viewer, a strong first line
   - **Message:** density of words that carry weight (faith, fire, breakthrough, healing…)
   - **Delivery:** pace, dead air, and **vocal energy** compared with the speaker's normal level (passion peaks)
   - **Ending:** lands on a complete thought, "Amen!" or "Hallelujah", and doesn't trail into filler
   - Announcements, the offering and other housekeeping are filtered out.
3. **Review** the moments as vertical cards: play each one, edit its hook title and hashtags, untick any you don't want, or send one to the timeline (*Edit in timeline*) to finish by hand.
4. **Export.** Each Short is 1080×1920 (or 720×1280 for WhatsApp) and gets:
   - a crop that **follows the speaker's face** like a calm camera operator (needs the 1.3 MB face tracker; one click on first use). Centre crop or blurred-background fit are also available.
   - **word-by-word captions:** Fire (yellow), Bold green, Orange highlight or Clean
   - a **hook title** for the first 3.5 s, a **progress bar**, **jump cuts** over long pauses, voice clean-up, -14 LUFS loudness, an optional look and your logo
   - a `.txt` next to it with the title, caption text and hashtags, ready to paste

   Files go to `Videos\Mabrig Shorts\<video name>`.

The engine is `engine/shorts.js` (scoring, jump cuts, rendering) and `engine/reframe.js` (face tracking and the crop path). Word-by-word captions live in `engine/subtitles.js` and `engine/karaoke.js`, and the Captions tab can use them in any project.

## Voice cloning (Voice tab)

1. **Where the AI runs:**
   - **This PC:** click *Install offline voice engine* once. It downloads [uv](https://github.com/astral-sh/uv), Python 3.11, PyTorch (the CUDA build when an NVIDIA GPU is found) and Chatterbox into the app's data folder: about 3 GB with a GPU or 1 GB without, plus the ~2 GB model on first use. After that it is offline and unlimited. Without an NVIDIA GPU, pick the **Turbo** model.
   - **Cloud GPU:** nothing to install. It uses the public Chatterbox Spaces on Hugging Face's free ZeroGPU (a few minutes per day). Your Hugging Face token from *Generate* is reused for more daily time.
2. **My voices → New voice:** read the on-screen script for 15–20 s, or import a clip. Confirm it's your voice (or that you have permission). The app grades the sample and tells you what to fix.
3. **Script:** type a script, paste one, import a `.txt`, or click **From captions**. Pick a delivery style, then click **Generate voice-over**. The file is saved in `Videos\Mabrig Voice-overs` (WAV + MP3) and added to the Music / Voice track at the playhead.

The offline engine is `resources/voice-engine/server.py`. It listens on 127.0.0.1 only and needs a random per-session token, so web pages can't use it.

## Phone app (Mabrig Voice)

`website/voice/` is an installable web app (PWA) for Android and iPhone at **https://vstudio.mabrigkorie.org/voice/**. You record or upload your voice, type a script, and share the voice-over to WhatsApp. Voices stay on the phone (IndexedDB), and speech is generated on the same free Hugging Face Chatterbox Spaces. On Android the website offers the browser's one-tap install. On iPhone it shows the two *Add to Home Screen* steps, because Apple doesn't allow automatic installs.

The website (`website/download.js`) detects the device:
- **Windows:** auto-downloads the newest installer from GitHub Releases on the first visit, with a 3-second countdown and Cancel, or whenever the page is opened with `?download`.
- **Phones:** offers the Voice app install, plus "send the Windows link to my PC".

`engine/voice_text.js` is shared by the desktop and phone apps. After editing it, copy it to `website/voice/voice_text.js`; a test checks that the two copies match.

## Build it yourself (developers)

Requirements: Windows 10/11 x64, [Node.js 22](https://nodejs.org), Git.

```bash
git clone https://github.com/mabrig1/mabrig-ai-video-suite
cd mabrig-ai-video-suite
npm install
npm test              # renders real videos with FFmpeg to prove the engine works
npm run dev           # live-reload development
npm run dist          # → release/Mabrig-AI-Video-Suite-Setup-1.3.0.exe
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
  subtitles.js  whisper.cpp transcription (lines or word timings), SRT/ASS, word-by-word captions
  karaoke.js    caption looks shared by the renderer and the preview
  shorts.js     Sermon → Shorts: moment scoring, jump cuts, vertical renders, batch export
  reframe.js    face tracking (ONNX) and the smooth 9:16 crop path
  matting.js    background removal (ONNX)
  lossless.js   Quick Cut, merge, extract, compress
  models.js     one-click downloads of Whisper, the matting model and the face tracker
  voice.js      voice library, reference clean-up, voice-overs (Hugging Face or local engine)
  voice_local.js  one-click install + lifecycle of the offline Chatterbox engine
  voice_text.js   script clean-up, scripture reading, chunking (shared with the phone app)
  looks.js      looks, transitions, formats, export presets, text styles
  timeline.js   shared timeline maths
src/        React UI (Vite)
resources/  bundled RNNoise model, voice-engine/ (Python Chatterbox server)
website/    download site (Cloudflare Workers) + voice/ phone app (PWA)
test/       end-to-end engine tests
```

## Roadmap ideas
- AI B-roll suggestions from the transcript
- Follow-the-speaker reframing for clips edited by hand on the timeline (today it is applied by the Shorts export)
- Optional local LLM to re-rank moments and write titles
- Post Shorts straight to YouTube / TikTok / Facebook from the app
- Swap in a permissively licensed segmentation model so it can be bundled

## Licensing
See **[LICENSING.md](LICENSING.md)** for the full analysis of every repository in the original brief, and **[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)** for credits. In short: Mabrig's own code is proprietary to Mabrig Korie Ministries. GPL projects inspired features but none of their code is included.
