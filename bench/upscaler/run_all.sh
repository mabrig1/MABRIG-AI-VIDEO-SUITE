#!/usr/bin/env bash
# Full benchmark, in the order used for bench/RESULTS.md. Runs sequentially so
# per-image timings do not compete for the CPU.
#   bash bench/upscaler/run_all.sh before   # pre-upgrade engine, drawImage, ImageMagick
#   bash bench/upscaler/run_all.sh dcci     # gradient-directed DCCI prototype (numpy)
#   bash bench/upscaler/run_all.sh neural   # Real-ESRGAN, waifu2x, Upscayl (hours on a CPU)
#   bash bench/upscaler/run_all.sh after    # upgraded engine only (same protocol)
#   bash bench/upscaler/run_all.sh score    # metrics + RESULTS tables
set -euo pipefail
cd "$(dirname "$0")"
D="${BENCH_DATA:-$HOME/.cache/mabrig-upscaler-bench}"
PY="$D/venv/bin/python"
ALL=set5,set14,bsd100,urban100,div2k,gif_dither,gif_nodither,jpeg_q20,screens,set14_box,set14_imlanczos
case "${1:-before}" in
  before)
    node run_browser.mjs --methods drawImage,drawImage-high,before-default,before-plain --sets $ALL
    $PY run_external.py --methods im-lanczos,im-catrom --sets $ALL
    ;;
  dcci)
    # Gradient-directed DCCI prototype (numpy, CPU): is a line-art mode worth building?
    $PY run_external.py --methods dcci --sets ${ALL/div2k,/}
    $PY run_external.py --methods dcci --sets div2k --limit 10
    ;;
  neural)
    # Real-ESRGAN on PyTorch CPU: every set, but DIV2K only its first 10 images
    # (2040 px images take minutes each on 4 cores).
    $PY run_external.py --methods realesrgan-x4plus,realesrgan-anime6b --sets ${ALL/div2k,/}
    $PY run_external.py --methods realesrgan-x4plus,realesrgan-anime6b --sets div2k --limit 10
    # waifu2x and Upscayl run through ncnn on Vulkan; with no GPU that is llvmpipe,
    # roughly 30x slower than PyTorch on the same CPU. They get a fixed subset:
    # Set5, Set14 and screens whole, the first 10 images of the other sets, no DIV2K.
    for m in waifu2x-cunet upscayl-standard; do
      $PY run_external.py --methods $m --sets set5,set14,screens
      $PY run_external.py --methods $m --sets bsd100,urban100,gif_dither,gif_nodither,jpeg_q20 --limit 10
    done
    ;;
  after)
    node run_browser.mjs --methods after-default,after-plain --sets $ALL
    ;;
  score)
    $PY score.py
    $PY report.py
    ;;
esac
