#!/usr/bin/env python3
"""Score every SR output under $BENCH_DATA/out against its ground truth.

Conventions (the usual ones in SR papers, so numbers are comparable in kind):
  PSNR, SSIM  on the Y channel of BT.601 YCbCr (MATLAB rgb2ycbcr), with `scale`
              pixels shaved from each border. SSIM: Gaussian window sigma 1.5,
              K1=0.01, K2=0.03 (Wang et al. 2004).
  LPIPS       AlexNet variant (Zhang et al. 2018, v0.1) on full RGB, inputs in
              [-1, 1], same border shave. Lower is better.
Per-image results are cached in $BENCH_DATA/scores/; the aggregate is written to
bench/upscaler/results/scores.json.
"""
import glob, json, os, sys
import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity

D = os.environ.get('BENCH_DATA', os.path.expanduser('~/.cache/mabrig-upscaler-bench'))
HERE = os.path.dirname(os.path.abspath(__file__))
_lp = None


def lpips_model():
    global _lp
    if _lp is None:
        import lpips, torch
        torch.set_num_threads(os.cpu_count())
        _lp = lpips.LPIPS(net='alex', verbose=False).eval()
    return _lp


def y(a):
    a = a.astype(np.float64)
    return 16. + (65.481 * a[..., 0] + 128.553 * a[..., 1] + 24.966 * a[..., 2]) / 255.


def score(sr_path, hr_path, s):
    import torch
    sr = np.asarray(Image.open(sr_path).convert('RGB'))
    hr = np.asarray(Image.open(hr_path).convert('RGB'))
    if sr.shape != hr.shape:
        raise ValueError(f'{sr_path}: {sr.shape} != {hr.shape}')
    sr, hr = sr[s:-s, s:-s], hr[s:-s, s:-s]
    ys, yh = y(sr), y(hr)
    mse = np.mean((ys - yh) ** 2)
    psnr = 10 * np.log10(255. ** 2 / mse) if mse > 0 else 99.
    ssim = structural_similarity(ys, yh, data_range=255., gaussian_weights=True, sigma=1.5,
                                 use_sample_covariance=False)
    t = lambda a: torch.from_numpy(a.astype(np.float32) / 127.5 - 1).permute(2, 0, 1)[None]
    with torch.no_grad():
        lp = float(lpips_model()(t(sr), t(hr)).item())
    return {'psnr': float(psnr), 'ssim': float(ssim), 'lpips': lp}


def main():
    only = set(sys.argv[1:])
    agg = {}
    for tdir in sorted(glob.glob(os.path.join(D, 'out', '*', '*', 'x*'))):
        method, st, sc = tdir.split(os.sep)[-3:]
        if only and method not in only:
            continue
        s = int(sc[1:])
        cache = os.path.join(D, 'scores', f'{method}__{st}__{sc}.json')
        os.makedirs(os.path.dirname(cache), exist_ok=True)
        per = json.load(open(cache)) if os.path.exists(cache) else {}
        timing = {}
        tf = os.path.join(tdir, 'timing.jsonl')
        if os.path.exists(tf):
            for line in open(tf):
                r = json.loads(line); timing[r['name']] = r
        names = sorted(f for f in os.listdir(tdir) if f.endswith('.png'))
        for n in names:
            mt = os.path.getmtime(os.path.join(tdir, n))
            if n in per and per[n].get('mtime') == mt:
                continue
            per[n] = score(os.path.join(tdir, n), os.path.join(D, 'prepared', st, sc, 'hr', n), s)
            per[n]['mtime'] = mt
        json.dump(per, open(cache, 'w'))
        rows = [per[n] for n in names]
        ms = [timing[n]['ms'] for n in names if n in timing]
        mb = [timing[n]['peakMB'] for n in names if n in timing and 'peakMB' in timing[n]]
        # WebGL methods: GPU texture bytes, not process RSS. The upgraded engine reports
        # its own; for the frozen baseline and drawImage they are computed from sizes.
        gpu = []
        for n in names:
            st_ = (timing.get(n) or {}).get('stats') or {}
            if 'gpuBytes' in st_:
                gpu.append(st_['gpuBytes'] / 2**20); continue
            if method.startswith(('before-', 'drawImage')):
                with Image.open(os.path.join(D, 'prepared', st, sc, 'hr', n)) as H, \
                     Image.open(os.path.join(D, 'prepared', st, sc, 'lr', n)) as L:
                    (W, Hh), (w, h) = H.size, L.size
                if method.startswith('drawImage'):
                    b = (w * h + W * Hh) * 4
                else:   # src + [denoise] + horizontal + [vertical] + drawing buffer, all RGBA8
                    b = w * h * 4 * (2 if 'default' in method else 1) + W * h * 4 + W * Hh * 4 * (2 if 'default' in method else 1)
                gpu.append(b / 2**20)
        if gpu and not mb:
            mb = gpu
        agg.setdefault(st, {}).setdefault(sc, {})[method] = {
            'n': len(rows), 'names': names,
            'psnr': float(np.mean([r['psnr'] for r in rows])),
            'ssim': float(np.mean([r['ssim'] for r in rows])),
            'lpips': float(np.mean([r['lpips'] for r in rows])),
            'ms_mean': float(np.mean(ms)) if ms else None,
            'ms_median': float(np.median(ms)) if ms else None,
            'peakMB_max': float(np.max(mb)) if mb else None,
            'per_image': {n: {k: per[n][k] for k in ('psnr', 'ssim', 'lpips')} for n in names},
        }
        print(f'{method:22s} {st:16s} {sc}: n={len(rows):3d} PSNR {agg[st][sc][method]["psnr"]:.2f} '
              f'SSIM {agg[st][sc][method]["ssim"]:.4f} LPIPS {agg[st][sc][method]["lpips"]:.4f}', flush=True)
    os.makedirs(os.path.join(HERE, 'results'), exist_ok=True)
    path = os.path.join(HERE, 'results', 'scores.json')
    old = json.load(open(path)) if (only and os.path.exists(path)) else {}
    for st, v in agg.items():
        for sc, m in v.items():
            old.setdefault(st, {}).setdefault(sc, {}).update(m)
    json.dump(old, open(path, 'w'), indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
