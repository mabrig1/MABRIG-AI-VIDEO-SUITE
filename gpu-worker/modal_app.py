"""
Deploy the Mabrig GPU worker on Modal (serverless GPUs, $30/month free credits on the Starter plan).

    pip install modal
    modal setup                                   # one-time login
    modal secret create mabrig-token MABRIG_TOKEN=<choose-a-long-password>
    modal deploy modal_app.py

Modal prints a URL like https://<you>--mabrig-video-gen-web.modal.run — paste it plus your
token into Mabrig → Generate → Connect. You only pay (from the free credits) while a video is generating;
the GPU shuts down 5 minutes after the last request.
"""
import os

import modal

GPU = os.environ.get("MABRIG_GPU", "L40S")  # L40S (48 GB) is fast; "A10G" (24 GB) is cheaper but slower

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg")
    .pip_install("torch==2.7.1", "diffusers>=0.35.0", "transformers>=4.51", "accelerate>=1.1", "sentencepiece",
                 "ftfy", "imageio-ffmpeg", "fastapi[standard]", "pillow", "numpy")
    .env({"HF_HOME": "/cache/hf", "MABRIG_OUT": "/cache/outputs", "MABRIG_MAX_SECONDS": "120"})
    .add_local_file(os.path.join(os.path.dirname(__file__), "server.py"), "/root/server.py")
)
cache = modal.Volume.from_name("mabrig-model-cache", create_if_missing=True)
app = modal.App("mabrig-video-gen")


@app.function(image=image, gpu=GPU, volumes={"/cache": cache}, secrets=[modal.Secret.from_name("mabrig-token")],
              timeout=3600, scaledown_window=300, max_containers=1)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def web():
    import sys
    sys.path.insert(0, "/root")
    import server  # starts model loading + job thread
    return server.app
