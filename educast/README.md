# Mabrig EduCast

**A screen recorder for teaching.** OBS records your whole screen at one fixed size, so small text, code, menus and settings end up too small to read on a phone. EduCast works like a camera operator: it zooms in where you click, follows your cursor, and zooms out when you're done. Viewers always see the detail you're talking about.

What you see in the preview is exactly what gets recorded.

---

## Features

| Area | What it does |
|---|---|
| **Auto-zoom on click** | Click anything and the camera zooms in on it (1.25× to 4×), then follows your cursor smoothly. Typing keeps it zoomed in. It zooms back out after a few idle seconds. |
| **Hotkey zoom** | Or zoom in and out yourself with `Ctrl+Alt+Z`, and change the zoom level live with `Ctrl+Alt+=` / `Ctrl+Alt+-`. |
| **Magnifier lens** | A round loupe on the cursor (1.5× to 5×) that shows tiny details without zooming the whole frame. |
| **Spotlight** | Dims everything except the area around your cursor. |
| **Cursor highlight** | A soft coloured halo, so viewers never lose your pointer. |
| **Click ripples** | Yellow for left-click, blue for right-click. |
| **Keystroke overlay** | Shows shortcuts on screen (`Ctrl + Shift + P`, `Ctrl + C ×2`…). You can show shortcuts only, or every key. |
| **Two cameras** | Camera 1 and Camera 2: any USB webcam, or your **iPhone / Android phone over Wi-Fi**. Each one is a bubble (circle or rounded square, any corner, size, mirror). |
| **Scenes** | Switch live between **Screen** (cameras as bubbles), **Cam 1** full screen, **Cam 2** full screen, and **Both** side by side (stacked in vertical mode). Hotkeys `Ctrl+Alt+1…4`. |
| **Phone as camera** | Scan a QR code and the phone streams its camera to EduCast. Works on **iPhone X** (Safari or Chrome, iOS 11+) and older Android Chrome. No app to install on the phone. |
| **Audio** | Microphone with noise and echo reduction, plus computer sound on Windows. The two are mixed so your voice stays on top. |
| **Studio frame** | Padded, rounded screen with a drop shadow on a gradient background (Fire, Night, Ocean, Slate, Paper). |
| **Watermark** | e.g. "Mabrig Korie Ministries", bottom corner. |
| **Vertical mode** | 1080×1920 for Shorts, Reels and TikTok. The 9:16 crop follows your cursor around a wide screen. |
| **Quality presets** | 1080p30 (default, light on any PC), 1080p60 (16 Mbps), 1440p60 (28 Mbps), 4K30 (45 Mbps). High bitrates are what keep text sharp. |
| **Mini recorder** | While recording, the window shrinks to a small always-on-top recorder in the corner, with a live preview, timer, Stop/Pause and zoom controls. It stays on your taskbar (the title shows `● REC 02:14`) and does not appear in the video (Windows 10 2004+ and macOS). |
| **Long recordings** | Video is written to disk every second, so a 2-hour lecture doesn't fill up memory. |
| **MP4 that plays everywhere** | Every recording is saved as H.264 High, 4:2:0, BT.709, constant frame rate, AAC stereo, in a standard mp42 file. It opens in Windows Media Player, Films & TV, VLC, QuickTime, phones, smart TVs and WhatsApp, and edits in CapCut and Premiere. |
| **Fix old videos** | *Saving › Fix old videos…* converts any video (including recordings from earlier versions) into that same playable MP4, saved next to the original as "(compatible).mp4". |

---

## Install and run (Windows)

You need **Node.js 20 or newer**: https://nodejs.org

```bash
cd mabrig-educast
npm install
npm start
```

### Build a Windows installer (.exe)

```bash
npm run dist
```

The installer is written to `dist/Mabrig EduCast Setup 1.0.0.exe`.
(Run this on Windows. Use `npm run dist:mac` on a Mac, or `npm run dist:linux` on Linux.)

---

## How to use it

1. **Pick a screen** at the top left. A live preview appears on the right.
2. **Choose your look**: quality, zoom mode, webcam, studio frame.
3. Press **Start recording** (or `Ctrl+Alt+R`). The window shrinks into the **mini recorder** in the bottom-right corner, counts down from 3, then starts recording. You can drag it anywhere.
4. **Teach.** Click where you want viewers to look.
5. Press **Stop & save** in the mini recorder (or `Ctrl+Alt+R`). The window returns to full size. The video is saved to `Videos\Mabrig EduCast\` and you can open it straight away.

### Hotkeys (they work in any app)

| Keys | Action |
|---|---|
| `Ctrl+Alt+R` | Start / stop recording |
| `Ctrl+Alt+P` | Pause / resume |
| `Ctrl+Alt+Z` | Zoom in / out now |
| `Ctrl+Alt+=` / `Ctrl+Alt+-` | More / less zoom |
| `Ctrl+Alt+S` | Spotlight on/off |
| `Ctrl+Alt+L` | Magnifier lens on/off |
| `Ctrl+Alt+1` / `2` / `3` / `4` | Scene: Screen / Camera 1 / Camera 2 / Both |

---

## Using your iPhone (or any phone) as a camera

1. In **5 · Cameras**, click **📱 Connect iPhone / phone camera**. A QR code appears, and Camera 2 is set to "Phone".
2. Put the phone on the **same Wi-Fi** as the computer.
3. Scan the QR code with the iPhone **Camera** app (or type the link into Safari or Chrome).
4. You'll see a privacy warning, because the link uses your own computer's security certificate:
   - **Safari:** *Show Details → visit this website → Visit Website*
   - **Chrome:** *Advanced → Proceed*
5. Tap **Start camera** and allow camera access. The bubble in EduCast turns live.
6. If Windows asks about the firewall, tick **Private networks** and click **Allow**.

The link stays the same every time, so you can bookmark it or "Add to Home Screen" on the phone. On the phone you can switch between the front and back camera and choose 480p, 720p or 1080p.

**Tips:** set the iPhone's *Auto-Lock* to *Never* while recording. If the camera freezes after you leave Safari, tap *Start camera* again. Some public or hotel Wi-Fi networks block devices from seeing each other; a home router or a phone hotspot works.

---

## Tips for the sharpest tutorials

- **Record a full screen, not a single window.** Cursor effects and follow-zoom need to know where the cursor is on the screen.
- If you have a **4K or 1440p monitor**, use the **1440p60** or **4K30** preset so the zoom has real pixels to work with.
- At 1080p, setting Windows display scaling to **125%** and your editor font to **14–16px** makes zoomed shots look crisp.
- **Zoom 2× with smoothness 6** is a comfortable default for viewers. For fast demos, lower the smoothness.
- For **phone-first content** (Shorts/Reels), use the Vertical preset with the cursor highlight on.

---

## Troubleshooting

- **"Overlays need uiohook-napi"**: the click and keystroke helper didn't install. Run `npm install` again. On some PCs it needs the *Visual Studio Build Tools* ("Desktop development with C++").
- **A hotkey does nothing**: another app (often a graphics driver tool or a game overlay) already uses that shortcut. You can change the shortcuts in `HOTKEYS` in `main.js`.
- **No computer sound**: system audio capture works on Windows only. Turn on *Computer sound*, then click your screen thumbnail again.
- **A video won't play**: it was probably saved by version 1.0.x. Use *Saving › Fix old videos…*.
- **The phone can't connect**: both devices must be on the same Wi-Fi; allow EduCast through the Windows firewall (Control Panel › Windows Defender Firewall › Allow an app); turn off VPNs.
- **The mini recorder shows up in the video**: Windows can only hide it on Windows 10 version 2004 or newer (Settings › System › About shows your version). Drag it onto a second monitor, or a corner you aren't using.
- **Choppy or laggy recording**: stay on 1080p · 30 fps and close heavy apps. 60 fps and 4K need a dedicated graphics card.
- **macOS**: give the app *Screen Recording* permission, plus *Accessibility* permission for the click and key overlays (System Settings › Privacy & Security).

**Privacy:** key presses are used only to draw the on-screen shortcut label. They are never saved or sent anywhere.

---

## Project layout

```
main.js            Electron main process: sources, cursor tracking, input hook, hotkeys, saving and ffmpeg
preload.js         Safe bridge between the UI and the main process
renderer/
  index.html       Main window
  styles.css
  app.js           Compositor (virtual camera, overlays) and recorder
  ticker.js        Frame clock (skips frames instead of lagging on slow PCs)
  phone/           Page the phone opens (plain ES5 so older phones run it)
```
