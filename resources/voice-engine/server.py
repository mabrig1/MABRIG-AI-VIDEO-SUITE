"""Mabrig voice engine - local Chatterbox server used by the Voice tab.

Started by the desktop app (engine/voice_local.js). Listens on 127.0.0.1 only and
requires the X-Mabrig-Token header (random per session) so web pages can't call it.

  POST /tts   {text, ref_path, engine, language, exaggeration, cfg_weight, temperature, seed} -> audio/wav
  POST /vc    {source_path, ref_path} -> audio/wav   (speech-to-speech, up to 60 s per call)
  POST /load  {engine}  preload a model
  GET  /health
"""
from __future__ import annotations

import argparse
import io
import logging
import os
import secrets
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import soundfile as sf  # noqa: E402
import uvicorn  # noqa: E402
from fastapi import Depends, FastAPI, Header, HTTPException  # noqa: E402
from fastapi.responses import Response  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from voice_engine import ENGINES, SAMPLE_RATE, manager  # noqa: E402

TOKEN = os.environ.get("MABRIG_VOICE_TOKEN") or secrets.token_hex(16)
app = FastAPI(title="Mabrig voice engine", version="1.0")
log = logging.getLogger("mabrig.voice")


def auth(x_mabrig_token: str = Header(default="")) -> None:
    if not secrets.compare_digest(x_mabrig_token, TOKEN):
        raise HTTPException(401, "Missing or wrong token")


@app.get("/health", dependencies=[Depends(auth)])
def health() -> dict:
    return {"service": "mabrig-voice-engine", **manager.info()}


class LoadBody(BaseModel):
    engine: str = "standard"


@app.post("/load", dependencies=[Depends(auth)])
def load(body: LoadBody) -> dict:
    threading.Thread(target=lambda: _safe_load(body.engine), daemon=True).start()
    return {"ok": True}


def _safe_load(kind: str) -> None:
    try:
        manager.ensure(kind)
    except Exception as exc:  # reported through /health
        log.error("Model load failed: %s", exc)


class TTSBody(BaseModel):
    text: str
    ref_path: str
    engine: str = "standard"
    language: str = "en"
    exaggeration: float = 0.5
    cfg_weight: float = 0.5
    temperature: float = 0.8
    seed: int | None = None


@app.post("/tts", dependencies=[Depends(auth)])
def tts(body: TTSBody) -> Response:
    if body.engine not in ENGINES:
        raise HTTPException(400, f"Unknown engine {body.engine}")
    ref = Path(body.ref_path)
    if not ref.is_file():
        raise HTTPException(400, "Reference voice file not found")
    if not body.text.strip():
        raise HTTPException(400, "Empty text")
    try:
        audio = manager.synth(
            body.text[:600], ref, kind=body.engine, language=body.language,
            exaggeration=body.exaggeration, cfg_weight=body.cfg_weight, temperature=body.temperature, seed=body.seed,
        )
    except Exception as exc:
        log.exception("Synthesis failed")
        raise HTTPException(500, f"{type(exc).__name__}: {exc}") from exc
    buf = io.BytesIO()
    sf.write(buf, audio, SAMPLE_RATE, format="WAV", subtype="PCM_16")
    return Response(buf.getvalue(), media_type="audio/wav")


class VCBody(BaseModel):
    source_path: str
    ref_path: str


@app.post("/vc", dependencies=[Depends(auth)])
def vc(body: VCBody) -> Response:
    src, ref = Path(body.source_path), Path(body.ref_path)
    if not src.is_file():
        raise HTTPException(400, "Recording to convert not found")
    if not ref.is_file():
        raise HTTPException(400, "Reference voice file not found")
    if sf.info(str(src)).duration > 60:
        raise HTTPException(400, "Send at most 60 seconds per request")
    try:
        audio = manager.convert(src, ref)
    except Exception as exc:
        log.exception("Conversion failed")
        raise HTTPException(500, f"{type(exc).__name__}: {exc}") from exc
    buf = io.BytesIO()
    sf.write(buf, audio, SAMPLE_RATE, format="WAV", subtype="PCM_16")
    return Response(buf.getvalue(), media_type="audio/wav")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=7861)
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
