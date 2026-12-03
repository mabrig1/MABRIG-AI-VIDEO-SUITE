---
title: Mabrig Voice Convert
emoji: 🔥
colorFrom: red
colorTo: yellow
sdk: gradio
sdk_version: 6.8.0
python_version: "3.11"
app_file: app.py
pinned: false
license: mit
short_description: Turn any recording into your cloned voice (Chatterbox VC)
---

# Mabrig Voice Convert

Speech-to-speech voice conversion with Resemble AI's open-source [Chatterbox](https://github.com/resemble-ai/chatterbox) VC model (MIT licence).
You upload a recording and a 6–20 s sample of a voice, and get the recording back in that voice, with the same words, timing and emotion.

It powers **Convert a recording** in:
- the [Mabrig AI Video Suite](https://vstudio.mabrigkorie.org) (Voice tab, cloud mode)
- the Mabrig Voice phone app: https://vstudio.mabrigkorie.org/voice/

The apps split long recordings into parts of about 20 s, so this Space runs on free CPU hardware.
Its source lives in `cloud/voice-convert-space/` of [mabrig1/MABRIG-AI-VIDEO-SUITE](https://github.com/mabrig1/MABRIG-AI-VIDEO-SUITE).

**API:** `POST /gradio_api/call/convert` with `{"data": [source_audio, target_voice_audio]}`, where each item is a Gradio FileData from `/gradio_api/upload`.

Only convert to a voice you own or have permission to use. Every output carries Resemble's inaudible Perth watermark.
