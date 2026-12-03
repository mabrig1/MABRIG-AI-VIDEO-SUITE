"""Mabrig Voice Convert - speech-to-speech voice conversion.

Upload a recording and a short sample of a voice; get the recording back spoken in
that voice, keeping its words, timing and emotion. Uses Resemble AI's open-source
Chatterbox VC model (MIT licence). Every output carries Resemble's inaudible Perth watermark.

Called by the Mabrig AI Video Suite (Voice tab, cloud mode) and the Mabrig Voice phone
app (https://vstudio.mabrigkorie.org/voice/). Both apps split long recordings into parts
of up to ~20 s, so each request stays short on free CPU hardware.

API (Gradio):  /gradio_api/call/convert   data: [source_audio, target_voice_audio] -> audio
"""
from __future__ import annotations

import os
import tempfile
import threading

import gradio as gr
import librosa
import soundfile as sf
import torch

try:  # ZeroGPU when the Space owner has it; harmless no-op otherwise
    import spaces

    gpu = spaces.GPU(duration=60)
except Exception:  # pragma: no cover
    def gpu(fn):
        return fn

from chatterbox.vc import ChatterboxVC

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
MAX_SOURCE_SECONDS = 45   # per request; the apps send ~20 s parts
torch.set_num_threads(max(1, os.cpu_count() or 2))

_model: ChatterboxVC | None = None
_lock = threading.Lock()


def get_model() -> ChatterboxVC:
    global _model
    with _lock:
        if _model is None:
            _model = ChatterboxVC.from_pretrained(DEVICE)
    return _model


# Load in the background at start-up so the first request after a wake-up is faster.
threading.Thread(target=lambda: get_model(), daemon=True).start()


@gpu
def convert(source_audio: str | None, target_voice: str | None) -> str:
    """Convert speech in `source_audio` to the voice in `target_voice` (6-20 s of clean speech)."""
    if not source_audio:
        raise gr.Error("Upload the recording to convert.")
    if not target_voice:
        raise gr.Error("Upload a sample of the target voice (6-20 seconds of speech).")
    seconds = librosa.get_duration(path=source_audio)
    if seconds > MAX_SOURCE_SECONDS:
        raise gr.Error(f"Send at most {MAX_SOURCE_SECONDS} s per request. The Mabrig apps split long recordings automatically.")
    if librosa.get_duration(path=target_voice) < 3:
        raise gr.Error("The voice sample is too short. Use 6-20 seconds of speech.")
    model = get_model()
    with _lock:
        wav = model.generate(source_audio, target_voice_path=target_voice)
    out = tempfile.NamedTemporaryFile(suffix=".wav", delete=False).name
    sf.write(out, wav.squeeze(0).detach().cpu().numpy(), model.sr, subtype="PCM_16")
    return out


with gr.Blocks(title="Mabrig Voice Convert") as demo:
    gr.Markdown(
        "# 🔥 Mabrig Voice Convert\n"
        "Turn any recording into **your cloned voice**, keeping the words, timing and emotion.\n\n"
        "Use the free **Mabrig Voice** app for long recordings: "
        "[vstudio.mabrigkorie.org/voice](https://vstudio.mabrigkorie.org/voice/). "
        "Only convert to a voice you own or have permission to use. Outputs are watermarked."
    )
    with gr.Row():
        with gr.Column():
            src = gr.Audio(sources=["upload", "microphone"], type="filepath", label="Recording to convert (up to 45 s here)")
            tgt = gr.Audio(sources=["upload", "microphone"], type="filepath", label="Target voice sample (6-20 s)")
            btn = gr.Button("Convert to this voice", variant="primary")
        out = gr.Audio(label="Converted", type="filepath")
    btn.click(convert, inputs=[src, tgt], outputs=out, api_name="convert")

demo.queue(max_size=24, default_concurrency_limit=1)

if __name__ == "__main__":
    demo.launch(show_error=True)
