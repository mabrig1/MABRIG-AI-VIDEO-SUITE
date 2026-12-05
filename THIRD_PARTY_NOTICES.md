# Third-party notices — Mabrig AI Video Suite

Mabrig AI Video Suite is © 2026 Mabrig Korie Ministries. It uses or downloads the following open-source components. Their licences are reproduced or linked below.

## Bundled with the app

| Component | Licence | Source |
|---|---|---|
| Electron (incl. Chromium) | MIT (Chromium: BSD-style + others, see `LICENSES.chromium.html` in the install folder) | https://github.com/electron/electron |
| React / React DOM | MIT | https://github.com/facebook/react |
| onnxruntime-node | MIT | https://github.com/microsoft/onnxruntime |
| extract-zip | BSD-2-Clause | https://github.com/max-mapper/extract-zip |
| ffmpeg-static (npm wrapper) | GPL-3.0 (wrapper scripts) | https://github.com/eugeneware/ffmpeg-static |
| ffprobe-static (npm wrapper) | MIT | https://github.com/joshwnj/ffprobe-static |
| **FFmpeg / FFprobe executables** | GPL v3 build (FFmpeg is LGPL-2.1+; this build enables GPL parts such as libx264) | Source code: https://github.com/FFmpeg/FFmpeg · Windows build details: https://www.gyan.dev/ffmpeg/builds/ |
| RNNoise model `std.rnnn` | BSD-3-Clause, © Jean-Marc Valin, Mozilla, Amazon (full text: `resources/models/RNNOISE-LICENSE.txt`) | https://github.com/xiph/rnnoise · model file via https://github.com/richardpl/arnndn-models |

FFmpeg is run as a separate program; it is not linked into Mabrig. On request, Mabrig Korie Ministries will provide a copy of the exact FFmpeg source code that matches the bundled binary, for at least three years from the date of distribution.

## Downloaded on demand by the user (not bundled)

| Component | Licence | Source |
|---|---|---|
| whisper.cpp (`whisper-cli.exe`) | MIT | https://github.com/ggml-org/whisper.cpp |
| Whisper ggml models | MIT (OpenAI Whisper) | https://huggingface.co/ggerganov/whisper.cpp |
| Wan 2.2 TI2V-5B / FastWan 2.2 (run on the user's cloud GPU) | Apache-2.0 | https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers · https://huggingface.co/FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers |
| Robust Video Matting ONNX model | Distributed in a GPL-3.0 repository | https://github.com/PeterL1n/RobustVideoMatting |
| Chatterbox TTS (`chatterbox-tts` + model weights, voice cloning) | MIT, © Resemble AI. Output carries Resemble's Perth watermark (MIT) | https://github.com/resemble-ai/chatterbox · https://huggingface.co/ResembleAI/chatterbox |
| uv (installs Python for the offline voice engine) | MIT or Apache-2.0 | https://github.com/astral-sh/uv |
| Python 3.11 (python-build-standalone) | PSF License | https://github.com/astral-sh/python-build-standalone |
| PyTorch / torchaudio | BSD-3-Clause | https://github.com/pytorch/pytorch |
| FastAPI, Uvicorn, SoundFile, librosa (voice engine) | MIT / BSD-3-Clause / BSD-3-Clause / ISC | PyPI |
| King James Version text (Verse Check, fetched by the web app and cached in the browser) | Public domain (Crown copyright applies in the UK). The JSON files' repository states no licence | https://github.com/aruljohn/Bible-kjv |
| daily-js (video call client for Live AI Guest) | BSD-2-Clause, © Daily | https://github.com/daily-co/daily-js |

## Cloud services the user can choose
| Service | Used for |
|---|---|
| Hugging Face Spaces `ResembleAI/Chatterbox`, `ResembleAI/Chatterbox-Multilingual-TTS` (ZeroGPU) | Voice cloning without installing anything (desktop **Voice** tab in cloud mode, and the Mabrig Voice phone app). Runs on the user's own free Hugging Face GPU allowance. |
| Tavus Conversational Video Interface (tavus.io), calls carried by Daily (daily.co) | **Live AI Guest** tab: real-time AI video guest. Needs the user's own Tavus API key; Tavus has a free monthly allowance and paid plans. |

## Inspiration (no code copied)
Features were designed after studying FreeCut (MIT), OpenCut (MIT), Shotcut, OBS Studio, LosslessCut, auto-editor and Blender. No source code from GPL projects is included.
