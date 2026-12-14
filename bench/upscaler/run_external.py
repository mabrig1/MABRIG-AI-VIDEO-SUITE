#!/usr/bin/env python3
"""Run the non-browser comparison methods over the prepared sets.

  python bench/upscaler/run_external.py --methods im-lanczos,im-catrom --sets set5,set14 [--limit N]

Writes $BENCH_DATA/out/<method>/<set>/x<scale>/<name>.png and timing.jsonl with
wall-clock ms and peak RSS (MB) per image. CLI tools run one process per image
and peak RSS comes from os.wait4 for that process. PyTorch models run in this
process; their peak is the process RSS high-water mark sampled during the image
(it includes the loaded model).
"""
import argparse, json, os, subprocess, threading, time

D = os.environ.get('BENCH_DATA', os.path.expanduser('~/.cache/mabrig-upscaler-bench'))
T = os.path.join(D, 'tools')
W2X = os.path.join(T, 'waifu2x-ncnn-vulkan-20220728-ubuntu')
UPS = os.path.join(T, 'upscayl-bin-20251207-174704-linux', 'upscayl-bin')
UPS_MODELS = os.path.join(T, 'upscayl-src', 'resources', 'models')


def cli(cmd):
    t0 = time.perf_counter()
    p = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    _, status, ru = os.wait4(p.pid, 0)
    ms = (time.perf_counter() - t0) * 1000
    if status != 0:
        raise RuntimeError(f'{cmd[0]} failed: {p.stderr.read().decode()[-400:]}')
    return ms, ru.ru_maxrss / 1024


def size(path):
    from PIL import Image
    with Image.open(path) as im:
        return im.size


def im_resize(filt):
    def run(lr, hr, out, s):
        w, h = size(hr)
        return cli(['convert', lr, '-filter', filt, '-resize', f'{w}x{h}!', out])
    return run


def waifu2x(lr, hr, out, s):
    # cunet is waifu2x's default and strongest model; noise level 0 = no denoise.
    return cli([os.path.join(W2X, 'waifu2x-ncnn-vulkan'), '-i', lr, '-o', out, '-s', str(s), '-n', '0',
                '-m', os.path.join(W2X, 'models-cunet')])


def upscayl(lr, hr, out, s):
    # upscayl-standard-4x is the desktop app's default model. For 2x the binary
    # runs the 4x model and resizes the result, as the app does.
    return cli([UPS, '-i', lr, '-o', out, '-s', str(s), '-m', UPS_MODELS, '-n', 'upscayl-standard-4x'])


class Torch:
    def __init__(self, name):
        import torch, psutil
        from realesrgan import MODELS, load
        torch.set_num_threads(os.cpu_count())
        self.torch, self.proc = torch, psutil.Process()
        self.name, self.nets = name, {}
        self.MODELS, self.load = MODELS, load

    def net(self, s):
        key = self.name if s == 4 or self.name == 'realesrgan-x4plus-anime' else 'realesrgan-x2plus'
        if key not in self.nets:
            f, nb, ns = self.MODELS[key]
            self.nets[key] = self.load(os.path.join(D, 'weights', f), nb, ns)
        return self.nets[key]

    def __call__(self, lr, hr, out, s):
        import numpy as np
        from PIL import Image
        from realesrgan import upscale
        net = self.net(s)
        peak = [self.proc.memory_info().rss]
        stop = threading.Event()

        def sample():
            while not stop.is_set():
                peak[0] = max(peak[0], self.proc.memory_info().rss)
                time.sleep(0.02)
        th = threading.Thread(target=sample); th.start()
        t0 = time.perf_counter()
        x = self.torch.from_numpy(np.asarray(Image.open(lr).convert('RGB'), dtype=np.float32) / 255.)
        y = upscale(net, x.permute(2, 0, 1)[None])
        y = (y[0].permute(1, 2, 0).numpy() * 255. + 0.5).astype(np.uint8)
        img = Image.fromarray(y)
        w, h = size(hr)
        if img.size != (w, h):   # x4 model used for 2x: Lanczos down, as the official --outscale does
            img = img.resize((w, h), Image.LANCZOS)
        img.save(out)
        ms = (time.perf_counter() - t0) * 1000
        stop.set(); th.join()
        return ms, peak[0] / 2**20


def dcci(lr, hr, out, s):
    import numpy as np
    from PIL import Image
    import dcci as D_
    t0 = time.perf_counter()
    Image.fromarray(D_.upscale(np.asarray(Image.open(lr).convert('RGB')), s)).save(out)
    return (time.perf_counter() - t0) * 1000, None


METHODS = {
    'dcci': lambda: dcci,
    'im-lanczos': lambda: im_resize('Lanczos'),
    'im-catrom': lambda: im_resize('Catrom'),
    'waifu2x-cunet': lambda: waifu2x,
    'upscayl-standard': lambda: upscayl,
    'realesrgan-x4plus': lambda: Torch('realesrgan-x4plus'),
    'realesrgan-anime6b': lambda: Torch('realesrgan-x4plus-anime'),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--methods', default='im-lanczos,im-catrom')
    ap.add_argument('--sets', default='set5,set14,bsd100,urban100,div2k,gif_dither,gif_nodither,jpeg_q20,screens')
    ap.add_argument('--scales', default='2,4')
    ap.add_argument('--limit', type=int, default=0)
    ap.add_argument('--skip-existing', action='store_true')
    a = ap.parse_args()
    for m in a.methods.split(','):
        run = METHODS[m]()
        for st in a.sets.split(','):
            for s in map(int, a.scales.split(',')):
                lrd = os.path.join(D, 'prepared', st, f'x{s}', 'lr')
                if not os.path.isdir(lrd):
                    continue
                names = sorted(f for f in os.listdir(lrd) if f.endswith('.png'))
                if a.limit:
                    names = names[:a.limit]
                od = os.path.join(D, 'out', m, st, f'x{s}')
                os.makedirs(od, exist_ok=True)
                t0 = time.time()
                with open(os.path.join(od, 'timing.jsonl'), 'a' if a.skip_existing else 'w') as tl:
                    for n in names:
                        out = os.path.join(od, n)
                        if a.skip_existing and os.path.exists(out):
                            continue
                        ms, mb = run(os.path.join(lrd, n), os.path.join(D, 'prepared', st, f'x{s}', 'hr', n), out, s)
                        rec = {'name': n, 'ms': ms}
                        if mb is not None:
                            rec['peakMB'] = mb
                        tl.write(json.dumps(rec) + '\n'); tl.flush()
                print(f'{m} {st} x{s}: {len(names)} images in {time.time() - t0:.1f}s', flush=True)


if __name__ == '__main__':
    main()
