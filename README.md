# 🔥 Mabrig AI Video Suite

**An offline AI video studio for Windows.** Preach without memorising (Script Lock), clone your voice, edit, auto-cut, caption, clean up voices, remove backgrounds, record your screen and export for YouTube, Shorts, Reels, TikTok and WhatsApp. No monthly subscription and no paid APIs. Everything runs on your own PC, except the optional Live AI Guest, which uses your own Tavus account.

Built for Mabrig Korie Ministries · *Stay on fire. Never stop burning.*

---

## Features

| Area | What it does | Powered by |
|---|---|---|
| **🆕 Mabrig Social (AI social media manager)** | An agent that plans, writes, adapts and schedules a campaign for 11 platforms (Instagram, TikTok, YouTube Shorts, Facebook, X, LinkedIn, Threads, Bluesky, Mastodon, Pinterest, WhatsApp Status). One post is adapted to every platform's rules: character counting, threads, hashtags, links and video length/shape. Posts go to the slots where *your* audience engages, learned from your results (it even works out a different time zone). Nothing publishes until you approve it. Publishes to Bluesky and Mastodon directly, and to anything else through a webhook (Zapier, Make, n8n). Runs offline without a key, or with Claude. [Benchmark](docs/SOCIAL_BENCHMARK.md) | Claude (optional) + Mabrig social engine |
| **🆕 Script Lock** | Record with energy, mistakes and all, then paste the script you meant to say. Script Lock compares your take with the script word by word and marks every wrong, skipped and extra word, filler and restart with its time. It cuts the stumbles off the timeline in one click and makes captions from your *exact* script, timed to your delivery. It also saves a fix list for the coming voice + lip-sync regeneration step. Keeps ad-libs ("Amen"). Scripture references match as digits or words. Offline. | whisper.cpp word timestamps + Mabrig diff engine |
| **🆕 Verse Check** | Preachers quote scripture from memory. Verse Check (in the web Script Lock at vstudio.mabrigkorie.org/scriptlock/) hears every Bible reference in the recording, spoken ("first Corinthians thirteen verse four") or written ("John 3:16"), finds the quote around it, and compares it word by word with the verse: *exact*, *misquoted* (with each added, missing or changed word and its time), *paraphrased* (another translation) or *cited only*. It then times on-screen scripture cards to the reading, showing the verse as written. No script needed. KJV loaded on demand, or import your own Bible file. | Mabrig reference parser + Smith-Waterman quote finder |
| **🆕 Sermon Toolkit** | Seven more offline tools from the same transcript (web Script Lock): **Clip Finder** (15–60 s Shorts/Reels moments with hooks and scripture, plus vertical-crop FFmpeg commands), **Auto Chapters** and a ready YouTube description, **Delivery Coach** (pace minute by minute, fillers, long pauses, crutch phrases), **Privacy Guard** (spoken phone/card numbers, emails, addresses and prayer-request names, muted in the preview and by an FFmpeg filter; never put in a clip), **Accessible Captions** (42 characters a line, 2 lines, 17 characters a second), **Study Guide** for small groups (outline, scripture text, key lines, questions), and an **AI disclosure label + provenance record** with a SHA-256 fingerprint of the original. | Mabrig engine (engine/sermonkit.js) |
| **🆕 Live AI Guest** | Talk face to face with a real-time AI video guest (a cyber threat analyst, tech explainer, respectful skeptic, interviewer, or your own) and record it as a show: split-screen 16:9, stacked 9:16 for Shorts/TikTok, or guest full-screen with you in a bubble, with the show title, topic and name tags drawn in, and the AI clearly labelled "AI GUEST". The recording lands on your timeline. Optional cloud feature: uses your own Tavus API key. | Tavus CVI + daily-js |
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
2. Open the app, go to **AI Tools → Setup**, then click **Install** (Whisper engine) and **Get** on the *base* model. Click **Get** on the background-removal model if you want that feature. These are one-time, free downloads.

## Script Lock (Script Lock tab)

1. Import your recording and put it on the timeline. Preach it with energy: mistakes are fine.
2. Open **Script Lock**, pick the take, paste (or import) the correct script, then click **Check my delivery**. Use the *Small* or *Medium* Whisper model for best results (get them in **AI Tools → Setup**).
3. Review: wrong words are red, skipped words amber, and stumbles struck through. Click any mistake to play it. Choose **Cut**, **Regenerate**, **Insert** or **Leave** for each one.
4. Click **Cut stumbles from timeline** to remove fillers, restarts and extras (Ctrl+Z to undo). Then click **Captions from script** for captions with your exact words.
5. **Fix list** saves every fix with its times (`.fixes.json`) for the voice + lip-sync regeneration step.

**In the browser:** https://vstudio.mabrigkorie.org/scriptlock/ (`website/scriptlock/`) does the check, review, play-without-stumbles preview, captions and fix list on any phone or laptop. Whisper runs in the browser through Transformers.js, so the video never leaves the device. `website/scriptlock/scriptlock.js` is a copy of `engine/scriptlock.js`, and a test checks that the two copies match.

Engine: `engine/scriptlock.js` (pure JS: alignment, cut ranges, timeline mapping, script captions) and `transcribeWords()` in `engine/subtitles.js`.

## Mabrig Social (AI social media manager)

**In the browser:** https://vstudio.mabrigkorie.org/social/ (`website/social/`). Nothing to install, and your data stays in your browser.

1. **Brand & accounts:** set your name, voice, audience, content pillars, words never to use, and platforms. To use Claude, add your Anthropic API key. It is stored only in this browser. For publishing, add a webhook (Zapier/Make/n8n), a Bluesky app password, or a Mastodon token.
2. **Agent:** type a goal such as *"Plan 7 posts about faith over fear for the next 7 days"*. The agent drafts every post, adapts it to each platform, fixes what breaks a rule or the brand checks, and puts each post in its best slot. The **Offline planner** needs no key; **Claude** writes the posts itself (`claude-opus-5-5` by default).
3. **Compose:** write one master post, attach a video, and see every platform's version live, with counts, errors and warnings.
4. **Queue:** approve, remove, export to your calendar (`.ics`) or CSV, then **Publish approved posts when due**.
5. **Insights:** import your results (`platform,datetime,engagements,reach`). The model learns your audience's real hours and shifts the schedule to match.

Engine: `engine/social/` (pure JS, also copied to `website/social/engine/`; a test checks the copies match).

| File | What it does |
|---|---|
| `platforms.js` | Limits for 11 platforms, plus typical engagement curves by hour of the week |
| `compose.js` | Platform-accurate character counting (X weights, Bluesky graphemes), thread splitting that never cuts a link, smart shortening, hashtag budgets, media checks |
| `learner.js` | A Bayesian engagement model: works out your audience's clock shift, then learns each hour (Gamma-Poisson, Thompson sampling) |
| `scheduler.js` | A heap-based slot assignment with spacing, daily caps, quiet hours and per-post windows. It gives the same result as an exhaustive scan, about 100× faster at 1,000 posts |
| `queue.js` | A publish queue: idempotency keys, per-platform token buckets, retry with exponential backoff and jitter (honouring Retry-After), and a dead-letter list. Publishers for webhooks, Bluesky and Mastodon |
| `agent.js` | A tool-using agent loop on the Claude Messages API (official SDK), plus an offline planner with the same interface |

Benchmark: `node bench/social.bench.js` (add `--live` to include one Claude run). Results are in [docs/SOCIAL_BENCHMARK.md](docs/SOCIAL_BENCHMARK.md).

## Voice cloning (Voice tab)

1. **Where the AI runs:**
   - **This PC:** click *Install offline voice engine* once. It downloads [uv](https://github.com/astral-sh/uv), Python 3.11, PyTorch (the CUDA build when an NVIDIA GPU is found) and Chatterbox into the app's data folder: about 3 GB with a GPU or 1 GB without, plus the ~2 GB model on first use. After that it is offline and unlimited. Without an NVIDIA GPU, pick the **Turbo** model.
   - **Cloud GPU:** nothing to install. It uses the public Chatterbox Spaces on Hugging Face's free ZeroGPU (a few minutes per day). Your Hugging Face token from *Generate* is reused for more daily time.
2. **My voices → New voice:** read the on-screen script for 15–20 s, or import a clip. Confirm it's your voice (or that you have permission). The app grades the sample and tells you what to fix.
3. **Script:** type a script, paste one, import a `.txt`, or click **From captions**. Pick a delivery style, then click **Generate voice-over**. The file is saved in `Videos\Mabrig Voice-overs` (WAV + MP3) and added to the Music / Voice track at the playhead.

The offline engine is `resources/voice-engine/server.py`. It listens on 127.0.0.1 only and needs a random per-session token, so web pages can't use it.

## Live AI Guest (Live AI tab)

Record a conversation with an AI guest, live, for YouTube, Shorts, Reels and TikTok.

1. Create a free account at [platform.tavus.io](https://platform.tavus.io), open **API Keys**, and paste the key into the **Live AI** tab. It's stored encrypted on this PC. Tavus's free plan includes a small number of live minutes each month; longer or more shows need a paid Tavus plan. This is the suite's only feature that needs an outside account.
2. Pick an AI guest face, a guest type (or write your own), your name, the show name and the topic. Paste today's headlines or research into **Briefing notes**: the AI doesn't browse the web, so anything recent it should talk about goes there.
3. Choose a layout and a max length (the call ends by itself at that length, so a forgotten call can't drain your minutes), then click **Go live**. Wear headphones.
4. When the guest appears, click **Start recording**. Stop it any time; the MP4 is saved to `Videos\Mabrig Recordings` and added to the timeline, ready for Script Lock-style trimming, captions and export. Closing the studio or the app ends the Tavus call.

**Griffin:** Tavus's newest, most lifelike model (October 2026) is in a limited research preview and isn't in the public API yet. The face list shows each face's model name, so Griffin faces should show up there once Tavus releases them to the API.

Code: `engine/live.js` (Tavus API: faces, PALs, conversations, prompts; tested in `test/live.test.js` against a fake Tavus server) and `src/components/LiveStudio.jsx` (daily-js call, canvas show layout, audio mix, recorder). The Daily hosts in `src/index.html`'s Content-Security-Policy are only for this call.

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
  subtitles.js  whisper.cpp transcription (cues and word-by-word), SRT/ASS
  scriptlock.js Script Lock: script vs. take alignment (anchored LIS + exact DP), cut ranges, script-exact captions
  sermonkit.js  Sermon Toolkit: clips, chapters, delivery, privacy, accessible captions, study guide, provenance
  versecheck.js Verse Check: Bible references in speech, misquote detection, scripture cards
  matting.js    background removal (ONNX)
  lossless.js   Quick Cut, merge, extract, compress
  models.js     one-click downloads of Whisper and the matting model
  voice.js      voice library, reference clean-up, voice-overs (Hugging Face or local engine)
  voice_local.js  one-click install + lifecycle of the offline Chatterbox engine
  live.js       Live AI Guest: Tavus faces, PALs and real-time conversations
  voice_text.js   script clean-up, scripture reading, chunking (shared with the phone app)
  looks.js      looks, transitions, formats, export presets, text styles
  timeline.js   shared timeline maths
  social/       Mabrig Social: platform rules, adapter, audience learner, scheduler, publish queue, agent
bench/      benchmarks (social.bench.js → docs/SOCIAL_BENCHMARK.md)
src/        React UI (Vite)
resources/  bundled RNNoise model, voice-engine/ (Python Chatterbox server)
website/    download site (Cloudflare Workers) + voice/ phone app (PWA)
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
