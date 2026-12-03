# 🔥 Mabrig AI Generate: free cloud GPUs for text-to-video and image-to-video

The **Generate** tab in Mabrig AI Video Suite makes AI video up to **60 seconds** (and longer) from a text prompt or a start image. The heavy AI work runs on a free cloud GPU, so your laptop doesn't need a graphics card.

**How 60 seconds works:** open video models make about 5-second shots. Mabrig chains them: each new shot starts from the last frame of the previous one, so the motion continues. Then FFmpeg joins them into one video. You can write one prompt, or a **scene list** with one line per 5-second shot, to tell a story.

**Model:** Wan 2.2 TI2V-5B (Apache-2.0, free for commercial use). The worker uses the distilled **FastWan 2.2** version by default. It needs only about 4 steps instead of 25–50, which is what makes free GPUs practical.

## Pick a free GPU

| Option | Cost | GPU | Good for | Connects to the app? |
|---|---|---|---|---|
| **Kaggle notebook** (recommended) | Free, about 30 GPU-hours/week | 2× T4 (16 GB each) | Full 60 s videos | ✅ Yes, via a free Cloudflare link |
| **Hugging Face ZeroGPU** | Free (a few GPU-minutes/day) · PRO $9/mo (about 25 min/day) | Shared H200-class | Quick 5–25 s clips with no setup | ✅ Yes, built in. Just add your HF token |
| **Modal** | $30/month free credits (Starter plan) | L40S / A10G | Fastest, always available | ✅ Yes |
| **Google Colab (free)** | Free, variable | T4 | Generate and download only | ❌ Colab's free tier doesn't allow public web servers |

Speed varies with GPU load. The app measures your real speed after the first shot and shows an estimate. As a rough guide with FastWan at 480p: a 5-second shot takes a few minutes on a free T4, and under a minute on Modal or ZeroGPU. 720p takes about 2–3× longer.

---

## Option 1: Kaggle (free, 60-second videos)

1. Create a free account at **kaggle.com**. Then go to **Settings → Phone verification** (Kaggle requires it before notebooks can use the internet).
2. Open **kaggle.com/code → New Notebook → File → Import Notebook**, and upload [`mabrig_kaggle_worker.ipynb`](mabrig_kaggle_worker.ipynb).
3. In the right panel, set **Accelerator → GPU T4 x2** and **Internet → On**.
4. Click **Run All**. The first run downloads the model (~25 GB, about 5–10 minutes).
5. Cell 3 prints a **WORKER URL** (`https://….trycloudflare.com`) and an **ACCESS TOKEN**.
6. In Mabrig, go to **Generate → ⚡ GPU worker → Change**, paste both, and click **Connect**. When the dot turns green, you're ready.

Keep the Kaggle tab open while generating. A session lasts up to 12 hours. The link changes every time you restart the notebook, so paste the new one into the app.

## Option 2: Hugging Face (free, zero setup)

1. Go to **huggingface.co → Settings → Access Tokens → Create new token** and choose type **Read**.
2. In Mabrig, go to **Generate → 🤗 Hugging Face**, paste the token, and click **Connect**.

Text-to-video runs on the `Upsampler/wan-2-2-5b-video` Space (Wan 2.2 5B). Image-to-video and the follow-on shots run on `zerogpu-aoti/wan2-2-fp8da-aoti-faster` (Wan 2.2 14B Fast), which gives higher quality. Each shot uses your own daily ZeroGPU minutes. If they run out partway, Mabrig keeps the shots already made and tells you.

## Option 3: Modal ($30/month free credits, fastest)

```bash
pip install modal
modal setup
modal secret create mabrig-token MABRIG_TOKEN=choose-a-long-password
cd gpu-worker
modal deploy modal_app.py
```
Paste the printed `https://…modal.run` URL and your password into **Generate → GPU worker**. The GPU only runs (and only uses credits) while you generate, and it shuts down 5 minutes after the last request.

## Option 4: Google Colab (generate and download)

Open [`mabrig_colab_generator.ipynb`](mabrig_colab_generator.ipynb) in Colab. Set **Runtime → T4 GPU**, fill in the form, and run. The MP4 downloads at the end. Then import it into Mabrig.

---

## Tips for great results
- Write prompts like a director: **subject + action + setting + lighting + camera move + style**. For example: *"A pastor walks onto a stage in a dark auditorium, warm spotlight, haze, slow dolly-in, cinematic 35 mm."*
- For 60 seconds, a scene list of 12 short lines gives far better stories than one long prompt.
- Wan makes silent video. Add music or a voice-over in the editor, then use auto-captions.
- Long chains can slowly drift in colour and detail. The worker colour-matches each shot to the first one to limit this. For best quality, cut between scenes with transitions in the editor.

## Run the worker anywhere
`server.py` runs on any CUDA machine: `pip install -r requirements.txt && python server.py`. Environment variables:
`MABRIG_TOKEN` (password), `MABRIG_MODEL` (default `FastVideo/FastWan2.2-TI2V-5B-FullAttn-Diffusers`; set it to `Wan-AI/Wan2.2-TI2V-5B-Diffusers` for the original 25–50 step model), `MABRIG_MAX_SECONDS`, `PORT`, and `MABRIG_MOCK=1` for a no-GPU test mode.
