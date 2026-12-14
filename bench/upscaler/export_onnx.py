#!/usr/bin/env python3
"""Export the Real-ESRGAN weights to ONNX (opset 17, dynamic H/W) for the
onnxruntime-web timing in neural.mjs. Writes $BENCH_DATA/onnx/<model>.onnx."""
import os
import torch
from realesrgan import MODELS, load

D = os.environ.get('BENCH_DATA', os.path.expanduser('~/.cache/mabrig-upscaler-bench'))
os.makedirs(os.path.join(D, 'onnx'), exist_ok=True)
for key in ('realesrgan-x4plus-anime', 'realesrgan-x4plus'):
    f, nb, s = MODELS[key]
    net = load(os.path.join(D, 'weights', f), nb, s)
    out = os.path.join(D, 'onnx', key + '.onnx')
    torch.onnx.export(net, torch.rand(1, 3, 64, 64), out, input_names=['input'], output_names=['output'],
                      opset_version=17, dynamic_axes={'input': {2: 'h', 3: 'w'}, 'output': {2: 'H', 3: 'W'}},
                      dynamo=False)
    print(key, f'{os.path.getsize(out) / 2**20:.1f} MiB')
