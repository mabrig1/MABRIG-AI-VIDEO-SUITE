"""
Mabrig AI Video Suite — cloud GPU worker for text-to-video and image-to-video.

Runs Wan 2.2 TI2V-5B (Apache-2.0) on a free/cheap cloud GPU (Kaggle, Modal,
Lightning, any CUDA box) and exposes a small HTTP API that the desktop app
calls. Long videos (up to 60 s+) are made by chaining ~5 s segments: each new
segment starts from the last frame of the previous one, so motion continues.

    python server.py                  # real model (needs CUDA)
    MABRIG_MOCK=1 python server.py    # fake frames, for testing without a GPU

API (all routes except /health need  Authorization: Bearer <MABRIG_TOKEN>):
    GET  /health
    POST /jobs                {mode, prompt, scenes[], image_b64, seconds, resolution, aspect, steps, guidance, seed, continuity}
    GET  /jobs/{id}           status + progress
    GET  /jobs/{id}/video     the finished MP4
    POST /jobs/{id}/cancel
"""
from __future__ import annotations

import base64
import io
import os
import secrets
import subprocess
import threading
import time
import traceback
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, Field

# Default: FastWan 2.2 TI2V-5B (Apache-2.0) — a distilled Wan 2.2 that needs only ~4 steps (about 6x faster,
# which is what makes free T4 GPUs practical). Set MABRIG_MODEL=Wan-AI/Wan2.2-TI2V-5B-Diffusers for the
# original 25-50 step model.
MODEL_ID = os.environ.get("MABRIG_MODEL", "FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers")
TURBO = "fastwan" in MODEL_ID.lower()
MOCK = os.environ.get("MABRIG_MOCK") == "1"
TOKEN = os.environ.get("MABRIG_TOKEN") or secrets.token_urlsafe(18)
OUT_DIR = Path(os.environ.get("MABRIG_OUT", "./mabrig_outputs")).resolve()
OUT_DIR.mkdir(parents=True, exist_ok=True)
FPS = 24
MAX_SECONDS = int(os.environ.get("MABRIG_MAX_SECONDS", "120"))

# Resolutions must be multiples of 32 for the Wan 2.2 VAE (16x16) + patching.
SIZES = {
    "480p": {"16:9": (832, 480), "9:16": (480, 832), "1:1": (640, 640), "4:5": (576, 704)},
    "720p": {"16:9": (1280, 704), "9:16": (704, 1280), "1:1": (960, 960), "4:5": (768, 960)},
}
NEGATIVE = (
    "overexposed, static, blurry details, subtitles, watermark, text, logo, painting, still image, gray overall, "
    "worst quality, low quality, JPEG artifacts, ugly, deformed, disfigured, extra fingers, poorly drawn hands, "
    "poorly drawn face, malformed limbs, fused fingers, frozen frame, cluttered background, three legs, walking backwards"
)


# --------------------------------------------------------------------------- jobs
class JobRequest(BaseModel):
    mode: str = Field("t2v", pattern="^(t2v|i2v)$")
    prompt: str = ""
    scenes: List[str] = []  # optional: one prompt per segment (cycled if fewer)
    negative_prompt: str = ""
    image_b64: Optional[str] = None  # required for i2v
    seconds: float = Field(10, ge=1, le=600)
    segment_seconds: float = Field(5, ge=2, le=10)
    resolution: str = Field("480p", pattern="^(480p|720p)$")
    aspect: str = Field("16:9", pattern="^(16:9|9:16|1:1|4:5)$")
    steps: int = Field(4 if TURBO else 30, ge=1, le=60)
    guidance: float = Field(0.0 if TURBO else 5.0, ge=0, le=12)
    seed: int = -1
    continuity: bool = True  # chain segments from the previous last frame


@dataclass
class Job:
    id: str
    req: JobRequest
    status: str = "queued"  # queued | running | done | error | cancelled
    progress: float = 0.0
    message: str = "Waiting in queue"
    segments_total: int = 0
    segments_done: int = 0
    created: float = field(default_factory=time.time)
    started: float = 0.0
    finished: float = 0.0
    eta_seconds: Optional[float] = None
    output: Optional[str] = None
    error: Optional[str] = None
    cancel: bool = False

    def public(self):
        return {
            "id": self.id, "status": self.status, "progress": round(self.progress, 4), "message": self.message,
            "segments_total": self.segments_total, "segments_done": self.segments_done,
            "eta_seconds": None if self.eta_seconds is None else round(self.eta_seconds),
            "elapsed_seconds": round((self.finished or time.time()) - self.started) if self.started else 0,
            "error": self.error, "has_video": bool(self.output and Path(self.output).exists()),
        }


class Cancelled(Exception):
    pass


JOBS: dict[str, Job] = {}
QUEUE: list[str] = []
LOCK = threading.Lock()
WAKE = threading.Event()
STATE = {"model": "loading", "detail": "", "gpu": "", "sec_per_step": None}


# --------------------------------------------------------------------------- model
class Generator:
    """Wraps the Wan 2.2 pipelines and picks the best memory layout for the GPU(s) available."""

    def __init__(self):
        import torch
        from diffusers import AutoencoderKLWan, WanImageToVideoPipeline, WanPipeline
        from transformers import AutoTokenizer, UMT5EncoderModel

        self.torch = torch
        n = torch.cuda.device_count()
        if n == 0:
            raise RuntimeError("No CUDA GPU found. In Kaggle: Settings → Accelerator → GPU T4 x2.")
        props = [torch.cuda.get_device_properties(i) for i in range(n)]
        vram = props[0].total_memory / 2**30
        STATE["gpu"] = f"{n}× {props[0].name} ({vram:.0f} GB)"
        self.dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16

        STATE["detail"] = "Downloading/loading text encoder"
        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, subfolder="tokenizer")
        self.text_encoder = UMT5EncoderModel.from_pretrained(MODEL_ID, subfolder="text_encoder", torch_dtype=self.dtype)
        # Text encoder placement: its own GPU when there are 2 (Kaggle T4 x2), on the main GPU if it is big,
        # otherwise it is moved to the GPU only while encoding.
        if n >= 2:
            self.te_device, self.te_swap = "cuda:1", False
        elif vram >= 40:
            self.te_device, self.te_swap = "cuda:0", False
        else:
            self.te_device, self.te_swap = "cuda:0", True
        if not self.te_swap:
            self.text_encoder.to(self.te_device)

        STATE["detail"] = "Downloading/loading video model"
        vae = AutoencoderKLWan.from_pretrained(MODEL_ID, subfolder="vae", torch_dtype=torch.float32)
        self.t2v = WanPipeline.from_pretrained(MODEL_ID, vae=vae, text_encoder=None, tokenizer=self.tokenizer, torch_dtype=self.dtype)
        self.i2v = WanImageToVideoPipeline.from_pretrained(
            MODEL_ID, vae=vae, text_encoder=None, tokenizer=self.tokenizer, transformer=self.t2v.transformer,
            scheduler=self.t2v.scheduler, torch_dtype=self.dtype,
        )
        if TURBO:  # distilled model: UniPC with a high flow shift, few steps, no CFG
            from diffusers import UniPCMultistepScheduler
            sched = UniPCMultistepScheduler.from_config(self.t2v.scheduler.config, flow_shift=8.0)
            self.t2v.scheduler = sched
            self.i2v.scheduler = sched
        for fn in ("enable_tiling", "enable_slicing"):
            try:
                getattr(vae, fn)()
            except Exception:
                pass
        # Transformer + VAE: resident on GPU when there is room, else model-level CPU offload.
        main_free = vram if n >= 2 else vram - (0 if self.te_swap else 11)
        self.offload = main_free < 20
        if not self.offload:
            self.t2v.to("cuda:0")
        self.active = None
        STATE["detail"] = "Ready"

    def _use(self, pipe):
        if not self.offload or self.active is pipe:
            return pipe
        for p in (self.t2v, self.i2v):
            try:
                p.remove_all_hooks()
            except Exception:
                pass
        pipe.enable_model_cpu_offload(gpu_id=0)
        self.active = pipe
        return pipe

    def encode(self, texts: List[str]):
        torch = self.torch
        if self.te_swap:
            self.text_encoder.to(self.te_device)
        tok = self.tokenizer(texts, padding="max_length", max_length=512, truncation=True, add_special_tokens=True,
                             return_attention_mask=True, return_tensors="pt")
        ids, mask = tok.input_ids.to(self.te_device), tok.attention_mask.to(self.te_device)
        with torch.no_grad():
            hidden = self.text_encoder(ids, mask).last_hidden_state
        lens = mask.gt(0).sum(dim=1).long()
        out = []
        for h, l in zip(hidden, lens):
            u = h[:l]
            out.append(torch.cat([u, u.new_zeros(512 - u.size(0), u.size(1))]))
        emb = torch.stack(out).to("cuda:0", dtype=self.dtype)
        if self.te_swap:
            self.text_encoder.to("cpu")
            torch.cuda.empty_cache()
        return emb

    def segment(self, prompt, negative, image: Optional[Image.Image], w, h, frames, steps, guidance, seed, on_step):
        torch = self.torch
        pe = self.encode([prompt])
        ne = self.encode([negative]) if guidance > 1 else None
        g = torch.Generator(device="cpu").manual_seed(seed)

        def cb(pipe, i, t, kwargs):
            on_step(i + 1)
            return kwargs

        args = dict(prompt_embeds=pe, negative_prompt_embeds=ne, height=h, width=w, num_frames=frames,
                    guidance_scale=guidance, num_inference_steps=steps, generator=g, output_type="np",
                    callback_on_step_end=cb)
        if image is None:
            out = self._use(self.t2v)(**args)
        else:
            out = self._use(self.i2v)(image=image, **args)
        return (np.clip(out.frames[0], 0, 1) * 255).astype(np.uint8)  # [F, H, W, 3]


class MockGenerator:
    """Moving colour field — lets the whole pipeline be tested without a GPU."""

    def __init__(self):
        STATE["gpu"] = "mock (no GPU)"
        STATE["detail"] = "Ready (mock)"

    def segment(self, prompt, negative, image, w, h, frames, steps, guidance, seed, on_step):
        rng = np.random.default_rng(seed)
        base = np.asarray(image.convert("RGB").resize((w, h)), dtype=np.float32) if image is not None else \
            np.broadcast_to(rng.integers(30, 220, 3).astype(np.float32), (h, w, 3)).copy()
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        out = np.empty((frames, h, w, 3), np.uint8)
        for f in range(frames):
            wave = 40 * np.sin((xx + f * 6) / 37.0)[..., None] * np.cos((yy - f * 4) / 53.0)[..., None]
            out[f] = np.clip(base + wave * (f / max(1, frames - 1)), 0, 255).astype(np.uint8)
        for s in range(steps):
            time.sleep(0.01)
            on_step(s + 1)
        return out


GEN = None


def load_model():
    global GEN
    try:
        GEN = MockGenerator() if MOCK else Generator()
        STATE["model"] = "ready"
    except Exception as e:  # keep the API up so the app can show the error
        STATE["model"] = "error"
        STATE["detail"] = f"{type(e).__name__}: {e}"
        traceback.print_exc()


# --------------------------------------------------------------------------- helpers
def ffmpeg_exe():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return "ffmpeg"


def write_mp4(frames: np.ndarray, path: Path):
    h, w = frames.shape[1:3]
    p = subprocess.Popen([ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}",
                          "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "17",
                          "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path)], stdin=subprocess.PIPE)
    p.stdin.write(frames.tobytes())
    p.stdin.close()
    if p.wait() != 0:
        raise RuntimeError("ffmpeg failed to write a segment")


def concat(parts: List[Path], out: Path):
    lst = out.with_suffix(".txt")
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts))
    r = subprocess.run([ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                        "-c", "copy", "-movflags", "+faststart", str(out)])
    lst.unlink(missing_ok=True)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg concat failed")


def fit_image(img: Image.Image, w: int, h: int) -> Image.Image:
    """Cover-crop the start image to the target size."""
    img = img.convert("RGB")
    s = max(w / img.width, h / img.height)
    img = img.resize((max(w, round(img.width * s)), max(h, round(img.height * s))), Image.LANCZOS)
    l, t = (img.width - w) // 2, (img.height - h) // 2
    return img.crop((l, t, l + w, t + h))


def color_match(frame: np.ndarray, ref: np.ndarray) -> np.ndarray:
    """Match per-channel mean/std to the first segment, to limit colour drift over long chains."""
    f = frame.astype(np.float32)
    r = ref.astype(np.float32)
    fm, fs = f.mean((0, 1)), f.std((0, 1)) + 1e-5
    rm, rs = r.mean((0, 1)), r.std((0, 1)) + 1e-5
    out = (f - fm) / fs * rs + rm
    return np.clip(0.6 * out + 0.4 * f, 0, 255).astype(np.uint8)


def frames_for(seconds: float) -> int:
    return int(round(seconds * FPS / 4)) * 4 + 1  # Wan needs 4k+1 frames


# --------------------------------------------------------------------------- worker loop
def run_job(job: Job):
    r = job.req
    w, h = SIZES[r.resolution][r.aspect]
    seg_frames = frames_for(r.segment_seconds)
    seg_len = (seg_frames - 1) / FPS
    n = max(1, int(np.ceil(r.seconds / seg_len - 1e-6)))
    job.segments_total = n
    total_steps = n * r.steps
    seed = r.seed if r.seed >= 0 else int.from_bytes(os.urandom(4), "little")
    prompts = [p.strip() for p in r.scenes if p.strip()] or [r.prompt.strip()]
    if not any(prompts):
        raise ValueError("Write a prompt describing the video.")
    base = r.prompt.strip()
    negative = r.negative_prompt.strip() or NEGATIVE

    image = None
    if r.mode == "i2v":
        if not r.image_b64:
            raise ValueError("Image-to-video needs a start image.")
        raw = base64.b64decode(r.image_b64.split(",")[-1])
        image = fit_image(Image.open(io.BytesIO(raw)), w, h)

    work = OUT_DIR / job.id
    work.mkdir(exist_ok=True)
    parts, counts, ref, last = [], [], None, None
    done_steps = 0
    t0 = time.time()

    for k in range(n):
        if job.cancel:
            raise Cancelled()
        scene = prompts[k % len(prompts)]
        prompt = scene if (not base or scene == base) else f"{base}. {scene}"
        start = image if k == 0 else (Image.fromarray(color_match(last, ref)) if r.continuity else None)
        job.message = f"Generating segment {k + 1} of {n}"

        def on_step(i, _k=k):
            nonlocal done_steps
            if job.cancel:
                raise Cancelled()
            done = _k * r.steps + i
            job.progress = 0.02 + 0.95 * done / total_steps
            el = time.time() - t0
            if done > 0:
                STATE["sec_per_step"] = el / done
                job.eta_seconds = el / done * (total_steps - done)

        frames = GEN.segment(prompt, negative, start, w, h, seg_frames, r.steps, r.guidance, seed + k, on_step)
        if ref is None:
            ref = frames[0]
        last = frames[-1]
        # When continuing from the previous last frame, drop the duplicated first frame.
        clip = frames[1:] if (k > 0 and r.continuity) else frames
        # Trim the final segment so the total length matches the request.
        remaining = int(round(r.seconds * FPS)) - sum(counts)
        clip = clip[: max(1, remaining)] if k == n - 1 else clip
        part = work / f"seg{k:03d}.mp4"
        write_mp4(clip, part)
        counts.append(len(clip))
        parts.append(part)
        job.segments_done = k + 1
        done_steps = (k + 1) * r.steps

    job.message = "Joining segments"
    out = OUT_DIR / f"{job.id}.mp4"
    concat(parts, out)
    for p in parts:
        p.unlink(missing_ok=True)
    job.output = str(out)


def worker_loop():
    while True:
        WAKE.wait()
        with LOCK:
            jid = QUEUE.pop(0) if QUEUE else None
            if not QUEUE:
                WAKE.clear()
        if not jid:
            continue
        job = JOBS[jid]
        if job.cancel:
            job.status, job.message = "cancelled", "Cancelled"
            continue
        while STATE["model"] == "loading":
            job.message = f"Loading model… {STATE['detail']}"
            time.sleep(2)
        if STATE["model"] != "ready":
            job.status, job.error, job.message = "error", STATE["detail"], "Model failed to load"
            continue
        job.status, job.started = "running", time.time()
        try:
            run_job(job)
            job.status, job.progress, job.message = "done", 1.0, "Finished"
        except Cancelled:
            job.status, job.message = "cancelled", "Cancelled"
        except Exception as e:
            traceback.print_exc()
            job.status, job.error, job.message = "error", f"{type(e).__name__}: {e}", "Failed"
        finally:
            job.finished = time.time()
            job.eta_seconds = None
            try:
                import torch
                torch.cuda.empty_cache()
            except Exception:
                pass


# --------------------------------------------------------------------------- HTTP API
app = FastAPI(title="Mabrig GPU worker", version="1.0")


def auth(authorization: str = Header(default="")):
    if not secrets.compare_digest(authorization, f"Bearer {TOKEN}"):
        raise HTTPException(401, "Wrong or missing access token")


@app.get("/health")
def health():
    return {"ok": True, "service": "mabrig-gpu-worker", "model": MODEL_ID, "state": STATE["model"],
            "detail": STATE["detail"], "gpu": STATE["gpu"], "sec_per_step": STATE["sec_per_step"],
            "queue": len(QUEUE), "busy": any(j.status == "running" for j in JOBS.values()),
            "max_seconds": MAX_SECONDS, "mock": MOCK, "turbo": TURBO,
            "defaults": {"steps": 4 if TURBO else 30, "guidance": 0.0 if TURBO else 5.0}}


@app.post("/jobs", dependencies=[Depends(auth)])
def create_job(req: JobRequest):
    if req.seconds > MAX_SECONDS:
        raise HTTPException(400, f"Maximum length on this worker is {MAX_SECONDS} s")
    job = Job(id=uuid.uuid4().hex[:12], req=req)
    with LOCK:
        JOBS[job.id] = job
        QUEUE.append(job.id)
        WAKE.set()
    return job.public()


@app.get("/jobs/{jid}", dependencies=[Depends(auth)])
def get_job(jid: str):
    if jid not in JOBS:
        raise HTTPException(404, "Unknown job")
    return JOBS[jid].public()


@app.get("/jobs/{jid}/video", dependencies=[Depends(auth)])
def get_video(jid: str):
    job = JOBS.get(jid)
    if not job or not job.output or not Path(job.output).exists():
        raise HTTPException(404, "Video not ready")
    return FileResponse(job.output, media_type="video/mp4", filename=f"mabrig-{jid}.mp4")


@app.post("/jobs/{jid}/cancel", dependencies=[Depends(auth)])
def cancel_job(jid: str):
    if jid not in JOBS:
        raise HTTPException(404, "Unknown job")
    JOBS[jid].cancel = True
    return JOBS[jid].public()


threading.Thread(target=load_model, daemon=True).start()
threading.Thread(target=worker_loop, daemon=True).start()

if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    print(f"\n  Mabrig GPU worker on http://0.0.0.0:{port}\n  ACCESS TOKEN: {TOKEN}\n", flush=True)
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")
