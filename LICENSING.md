# Licensing: can Mabrig AI Video Suite be rebranded and sold?

**Short answer:** yes. Mabrig AI Video Suite is original code written for Mabrig Korie Ministries, so you own it and can sell it under your own brand. That only holds if you **keep to the integration rules below**. They are the reason the app calls some open-source tools as separate programs and does not paste their code in.

> This is a practical engineering summary, not legal advice. Before a large commercial launch, have a lawyer read it alongside the licences in `THIRD_PARTY_NOTICES.md`.

## The licences of the repositories you listed (checked on 3 Dec 2026)

| Project | Licence | What it means for selling Mabrig |
|---|---|---|
| FreeCut (walterlow/freecut) | MIT | ✅ You may copy, change and sell its code. Keep its copyright notice. |
| OpenCut (**OpenCut-app/OpenCut**) | MIT | ✅ Same as above. |
| `opencutvideo/OpenCut` (the link in the brief) | **No licence file** | ⛔ No licence means "all rights reserved". Do not copy from it. Use OpenCut-app/OpenCut. |
| whisper.cpp | MIT | ✅ Called as a separate program. Model weights (OpenAI Whisper) are MIT. |
| RNNoise | BSD-3-Clause | ✅ The `std.rnnn` model is bundled. Keep the notice. |
| auto-editor | Public domain (Unlicense) | ✅ Free to use. Mabrig has its own silence cutter anyway. |
| FFmpeg | LGPL-2.1+, or GPL if built with `--enable-gpl` | ⚠️ Allowed as a **separate executable** (see rules). |
| Shotcut | GPL-3.0 | ⛔ Copying its code would force the whole app to become GPL. **Not used.** |
| OBS Studio | GPL-2.0+ | ⛔ Same. **Not used.** Recording is Mabrig's own code using Chromium capture. |
| LosslessCut | GPL-2.0 | ⛔ Same. **Not used.** Quick Cut is Mabrig's own code on FFmpeg stream-copy. |
| Blender | GPL (v2 or later) | ⛔ Same. **Not used.** Looks and motion are Mabrig's own FFmpeg filter presets. |
| Ultra-Light-Fast-Generic-Face-Detector-1MB | MIT | ✅ Used for Shorts face tracking with Mabrig's own ONNX code. Downloaded on first use (1.3 MB); it may also be bundled, keeping its MIT notice. |
| Robust Video Matting | GPL-3.0 | ⚠️ Its code is **not used**. Mabrig has its own ONNX inference code. The model file lives in that GPL repo, so it is **not bundled**: users download it from the AI Tools → Setup screen. |

### What "GPL" means in practice
You *can* sell GPL software. But if your app includes or links GPL code, you must give every buyer the full source code of the whole app under the GPL. They could then legally share it for free. For a product you want to keep proprietary, that is why GPL code stays out of this codebase.

## Rules that keep Mabrig proprietary

1. **Never paste code from Shotcut, OBS, LosslessCut, Blender or RVM** into this repository. Take ideas, UX patterns and feature lists from them, but write the code yourself. MIT code (FreeCut, OpenCut-app) may be copied **with its notice kept**.
2. **FFmpeg runs only as a separate `ffmpeg.exe` process**, never linked as a library. The `ffmpeg-static` Windows binary is a GPL build. Shipping a GPL program *alongside* yours (mere aggregation) is allowed if you:
   - include FFmpeg's licence (done: `THIRD_PARTY_NOTICES.md`), and
   - tell users where to get the matching FFmpeg source code (link in the notices).
   - For the cleanest commercial position, swap in an **LGPL-only FFmpeg build**. Set its path in Settings or `MABRIG_FFMPEG`. Then use the NVIDIA (`h264_nvenc`) encoder or a licensed encoder, because `libx264` is GPL.
3. **Background-removal model:** keep RVM as an optional user download. To bundle a model inside the installer, train or choose one under a permissive licence. For example, MediaPipe Selfie Segmentation is Apache-2.0. Then replace `engine/matting.js`'s model loader.
4. **Trademarks:** don't use the names or logos "Shotcut", "OBS", "CapCut", "Blender" or "FFmpeg" in Mabrig's branding or marketing. "Uses FFmpeg" in the credits is fine.
5. **Codec patents:** H.264/AAC are patented formats. Most small sellers rely on the encoder and OS vendors' licences. If you sell at scale in the US, EU or Japan, ask your lawyer about Via LA licensing for H.264/AAC encoders.
6. **Music and media:** the app never ships stock music. Users must own the rights to whatever they edit.

## What you own
Everything in `electron/`, `engine/`, `src/`, `build/` and `test/` is original work for Mabrig Korie Ministries. You may licence it however you wish: proprietary, a paid licence, or open-source later.
