#!/usr/bin/env bash
# Download every dataset, comparison tool and model weight the upscaler bench uses.
# Nothing here is committed: it all lands in $BENCH_DATA (default ~/.cache/mabrig-upscaler-bench).
# Needs: git, curl, unzip, python3 (venv), and for the ncnn tools a Vulkan driver
# (on a machine with no GPU: `apt-get install mesa-vulkan-drivers` gives llvmpipe).
set -euo pipefail
D="${BENCH_DATA:-$HOME/.cache/mabrig-upscaler-bench}"
mkdir -p "$D/raw" "$D/tools" "$D/weights"
cd "$D/raw"

# Set5 / Set14 / BSD100 / Urban100 HR images, as redistributed with Huang et al.,
# "Single Image Super-Resolution from Transformed Self-Exemplars" (CVPR 2015).
if [ ! -d selfexsr ]; then
  git clone -q --depth 1 --filter=blob:none --sparse https://github.com/jbhuang0604/SelfExSR selfexsr
  git -C selfexsr sparse-checkout set --no-cone \
    '/data/Set5/image_SRF_4/*_HR.png' '/data/Set14/image_SRF_4/*_HR.png' \
    '/data/BSD100/image_SRF_4/*_HR.png' '/data/Urban100/image_SRF_4/*_HR.png'
fi

# DIV2K validation HR (Agustsson & Timofte, NTIRE 2017), 100 images, ~450 MB.
if [ ! -d div2k/DIV2K_valid_HR ]; then
  mkdir -p div2k
  curl -sSL -o div2k/DIV2K_valid_HR.zip https://data.vision.ee.ethz.ch/cvl/DIV2K/DIV2K_valid_HR.zip
  (cd div2k && unzip -q DIV2K_valid_HR.zip && rm DIV2K_valid_HR.zip)
fi

cd "$D/weights"
for u in \
  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth \
  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth \
  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.2.4/RealESRGAN_x4plus_anime_6B.pth; do
  [ -f "$(basename "$u")" ] || curl -sSLO "$u"
done

cd "$D/tools"
if [ ! -d waifu2x-ncnn-vulkan-20220728-ubuntu ]; then
  curl -sSLO https://github.com/nihui/waifu2x-ncnn-vulkan/releases/download/20220728/waifu2x-ncnn-vulkan-20220728-ubuntu.zip
  unzip -q waifu2x-ncnn-vulkan-20220728-ubuntu.zip
fi
if [ ! -d upscayl-bin-20251207-174704-linux ]; then
  # Upscayl's own inference binary (a fork of realesrgan-ncnn-vulkan). AGPL-3.0.
  curl -sSLO https://github.com/upscayl/upscayl-ncnn/releases/download/20251207-174704/upscayl-bin-20251207-174704-linux.zip
  unzip -q upscayl-bin-20251207-174704-linux.zip
  chmod +x upscayl-bin-20251207-174704-linux/upscayl-bin
fi
if [ ! -d upscayl-src ]; then
  # Upscayl's bundled models (resources/models), used by the desktop app.
  git clone -q --depth 1 --filter=blob:none --sparse https://github.com/upscayl/upscayl upscayl-src
  git -C upscayl-src sparse-checkout set resources/models
fi

# Python side: metrics (PSNR/SSIM via scikit-image, LPIPS-alex) and Real-ESRGAN on PyTorch CPU.
if [ ! -x "$D/venv/bin/python" ]; then
  python3 -m venv "$D/venv"
  "$D/venv/bin/pip" install -q torch torchvision numpy pillow scikit-image lpips psutil
fi
echo "bench data ready in $D"
