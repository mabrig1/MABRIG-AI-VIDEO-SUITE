"""
Voice engines for the Mabrig AI Video Suite voice tab (shared with Mabrig Voice Studio).

All real engines use Resemble AI's open-source Chatterbox models (MIT licence,
free for commercial use, runs fully offline after the first model download).

  standard      English, best quality, expressiveness ("exaggeration") control
  turbo         English, much faster, supports tags like [laugh] [chuckle] [sigh]
  multilingual  23 languages (French, Spanish, Swahili, Arabic, Hindi, ...)
  mock          No AI - makes placeholder audio. For testing the UI only.

Only one model is kept in memory at a time so it fits on small GPUs.
"""
from __future__ import annotations

import gc
import logging
import os
import threading
from pathlib import Path

import numpy as np

log = logging.getLogger("mvs.engine")

SAMPLE_RATE = 24000

ENGINES = {
    "standard": "Standard · best quality (English)",
    "turbo": "Turbo · fastest (English)",
    "multilingual": "Multilingual · 23 languages",
}

MULTILINGUAL_LANGUAGES = {
    "ar": "Arabic", "da": "Danish", "de": "German", "el": "Greek", "en": "English",
    "es": "Spanish", "fi": "Finnish", "fr": "French", "he": "Hebrew", "hi": "Hindi",
    "it": "Italian", "ja": "Japanese", "ko": "Korean", "ms": "Malay", "nl": "Dutch",
    "no": "Norwegian", "pl": "Polish", "pt": "Portuguese", "ru": "Russian",
    "sv": "Swedish", "sw": "Swahili", "tr": "Turkish", "zh": "Chinese",
}


def pick_device() -> str:
    forced = os.environ.get("MVS_DEVICE", "").strip()
    if forced:
        return forced
    try:
        import torch

        if torch.cuda.is_available():
            return "cuda"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            return "mps"
    except ImportError:
        pass
    return "cpu"


def mock_mode() -> bool:
    return os.environ.get("MVS_ENGINE", "").strip().lower() == "mock"


class EngineManager:
    """Loads Chatterbox models on demand and caches the voice conditioning."""

    def __init__(self) -> None:
        self.device = "cpu" if mock_mode() else pick_device()
        self.mock = mock_mode()
        self._model = None
        self._kind: str | None = None
        self._cond_key = None
        self._lock = threading.RLock()
        self.status = "idle"  # idle | loading | ready | error
        self.error: str | None = None

    # ------------------------------------------------------------------ info
    def info(self) -> dict:
        gpu = None
        if not self.mock and self.device == "cuda":
            try:
                import torch

                gpu = torch.cuda.get_device_name(0)
            except Exception:
                gpu = "CUDA GPU"
        return {
            "mock": self.mock,
            "device": self.device,
            "gpu": gpu,
            "loaded_model": self._kind,
            "status": self.status,
            "error": self.error,
            "engines": ENGINES,
            "languages": MULTILINGUAL_LANGUAGES,
        }

    # --------------------------------------------------------------- loading
    def _unload(self) -> None:
        self._model = None
        self._kind = None
        self._cond_key = None
        gc.collect()
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except Exception:
            pass

    def ensure(self, kind: str) -> None:
        if kind not in ENGINES and kind != "vc":
            raise ValueError(f"Unknown engine '{kind}'. Choose one of: {', '.join(ENGINES)}")
        with self._lock:
            if self._kind == kind and (self._model is not None or self.mock):
                return
            self._unload()
            self.status, self.error = "loading", None
            try:
                if self.mock:
                    self._model = "mock"
                else:
                    log.info("Loading Chatterbox '%s' on %s (first run downloads the model)...", kind, self.device)
                    if kind == "standard":
                        from chatterbox.tts import ChatterboxTTS

                        self._model = ChatterboxTTS.from_pretrained(device=self.device)
                    elif kind == "vc":
                        from chatterbox.vc import ChatterboxVC

                        self._model = ChatterboxVC.from_pretrained(device=self.device)
                    elif kind == "turbo":
                        from chatterbox.tts_turbo import ChatterboxTurboTTS

                        self._model = ChatterboxTurboTTS.from_pretrained(device=self.device)
                    else:
                        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

                        self._model = ChatterboxMultilingualTTS.from_pretrained(device=self.device)
                self._kind = kind
                self.status = "ready"
                log.info("Model '%s' ready.", kind)
            except Exception as exc:  # surface install problems clearly in the UI
                self._unload()
                self.status, self.error = "error", f"{type(exc).__name__}: {exc}"
                raise

    # ------------------------------------------------------------- synthesis
    def _condition(self, ref_path: Path, exaggeration: float) -> None:
        key = (str(ref_path), ref_path.stat().st_mtime, self._kind)
        if self._cond_key == key:
            return
        if self._kind == "turbo":
            self._model.prepare_conditionals(str(ref_path), exaggeration=0.0)
        else:
            self._model.prepare_conditionals(str(ref_path), exaggeration=exaggeration)
        self._cond_key = key

    def synth(
        self,
        text: str,
        ref_path: Path,
        *,
        kind: str = "standard",
        language: str = "en",
        exaggeration: float = 0.5,
        cfg_weight: float = 0.5,
        temperature: float = 0.8,
        seed: int | None = None,
    ) -> np.ndarray:
        """Return mono float32 audio at SAMPLE_RATE for one chunk of text."""
        with self._lock:
            self.ensure(kind)
            if self.mock:
                return _mock_speech(text, ref_path, seed)

            import torch

            if seed is not None and seed >= 0:
                torch.manual_seed(seed)
                if torch.cuda.is_available():
                    torch.cuda.manual_seed_all(seed)

            self._condition(ref_path, exaggeration)
            with torch.inference_mode():
                if kind == "turbo":
                    wav = self._model.generate(
                        text, temperature=temperature, exaggeration=0.0, cfg_weight=0.0, min_p=0.0
                    )
                elif kind == "multilingual":
                    wav = self._model.generate(
                        text,
                        language_id=language,
                        exaggeration=exaggeration,
                        cfg_weight=cfg_weight,
                        temperature=temperature,
                    )
                else:
                    wav = self._model.generate(
                        text, exaggeration=exaggeration, cfg_weight=cfg_weight, temperature=temperature
                    )
            audio = wav.squeeze(0).detach().cpu().numpy().astype(np.float32)
            sr = getattr(self._model, "sr", SAMPLE_RATE)
            if sr != SAMPLE_RATE:
                import librosa

                audio = librosa.resample(audio, orig_sr=sr, target_sr=SAMPLE_RATE)
            return audio


def _mock_convert(source_path: Path) -> np.ndarray:
    """Placeholder conversion for test mode: the source, resampled and slightly quieter."""
    import soundfile as sf

    audio, sr = sf.read(str(source_path), dtype="float32", always_2d=True)
    audio = audio.mean(axis=1)
    if sr != SAMPLE_RATE:
        idx = np.linspace(0, len(audio) - 1, int(len(audio) * SAMPLE_RATE / sr))
        audio = np.interp(idx, np.arange(len(audio)), audio).astype(np.float32)
    return (audio * 0.8).astype(np.float32)


def _mock_speech(text: str, ref_path: Path, seed: int | None) -> np.ndarray:
    """Speech-like placeholder: syllable-shaped tones whose pitch follows the reference."""
    import soundfile as sf

    rng = np.random.default_rng(seed if seed is not None and seed >= 0 else abs(hash(text)) % 2**32)
    try:
        ref, sr = sf.read(str(ref_path), dtype="float32")
        if ref.ndim > 1:
            ref = ref.mean(axis=1)
        # crude pitch guess from zero crossings
        zc = np.mean(np.abs(np.diff(np.sign(ref[: sr * 3])))) / 2 * sr
        base = float(np.clip(zc / 4, 90, 260))
    except Exception:
        base = 140.0
    words = max(1, len(text.split()))
    out = []
    for _ in range(words):
        dur = rng.uniform(0.18, 0.38)
        t = np.arange(int(dur * SAMPLE_RATE)) / SAMPLE_RATE
        f0 = base * rng.uniform(0.85, 1.2)
        env = np.sin(np.pi * t / dur) ** 2
        tone = sum(np.sin(2 * np.pi * f0 * k * t) / k for k in range(1, 6))
        out.append(0.18 * env * tone)
        out.append(np.zeros(int(rng.uniform(0.03, 0.09) * SAMPLE_RATE)))
    return np.concatenate(out).astype(np.float32)


def _convert(self: EngineManager, source_path: Path, ref_path: Path) -> np.ndarray:
    """Speech-to-speech: re-voice `source_path` with the voice in `ref_path` (Chatterbox VC)."""
    with self._lock:
        self.ensure("vc")
        if self.mock:
            return _mock_convert(source_path)
        import torch

        with torch.inference_mode():
            wav = self._model.generate(str(source_path), target_voice_path=str(ref_path))
        audio = wav.squeeze(0).detach().cpu().numpy().astype(np.float32)
        sr = getattr(self._model, "sr", SAMPLE_RATE)
        if sr != SAMPLE_RATE:
            import librosa

            audio = librosa.resample(audio, orig_sr=sr, target_sr=SAMPLE_RATE)
        return audio


EngineManager.convert = _convert
manager = EngineManager()
