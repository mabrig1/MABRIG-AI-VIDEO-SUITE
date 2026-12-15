#!/usr/bin/env python3
"""Turn results/*.json into the tables and crops that bench/RESULTS.md embeds.

Writes bench/upscaler/results/tables.md and bench/upscaler/crops/*.png, then
renders bench/RESULTS.md from bench/upscaler/RESULTS.template.md by replacing
{{TABLES}}, {{SPEED}}, {{GIF}}, {{CROPS}}, {{HARDWARE}}.
"""
import json, os, platform, subprocess
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
D = os.environ.get('BENCH_DATA', os.path.expanduser('~/.cache/mabrig-upscaler-bench'))
R = os.path.join(HERE, 'results')

LABEL = {
    'drawImage': 'canvas drawImage (default, "low")',
    'drawImage-high': 'canvas drawImage ("high")',
    'im-catrom': 'ImageMagick Catmull-Rom',
    'im-lanczos': 'ImageMagick Lanczos',
    'before-plain': 'Mabrig BEFORE, plain',
    'before-default': 'Mabrig BEFORE, defaults',
    'after-plain': 'Mabrig AFTER, plain',
    'after-default': 'Mabrig AFTER, defaults',
    'waifu2x-cunet': 'waifu2x cunet (ncnn)',
    'upscayl-standard': 'Upscayl standard-4x (ncnn)',
    'realesrgan-x4plus': 'Real-ESRGAN x4plus (x2plus at 2x)',
    'realesrgan-anime6b': 'Real-ESRGAN anime 6B',
    'dcci': 'DCCI edge-directed (prototype, numpy)',
}
ORDER = list(LABEL)
SETS = [('set5', 'Set5'), ('set14', 'Set14'), ('bsd100', 'BSD100'), ('urban100', 'Urban100'),
        ('div2k', 'DIV2K valid'), ('gif_dither', 'GIF 256 colours, dithered'),
        ('gif_nodither', 'GIF 256 colours, no dither'), ('jpeg_q20', 'JPEG quality 20'),
        ('screens', 'UI screenshots'),
        ('set14_box', 'Set14, inputs made with a box downscaler'),
        ('set14_imlanczos', 'Set14, inputs made with ImageMagick Lanczos')]


def fmt(v, f):
    return '–' if v is None else format(v, f)


def table(rows, names=None):
    """rows: method -> agg dict. If names is given, means are over those images only."""
    out = ['| method | n | PSNR-Y ↑ | SSIM-Y ↑ | LPIPS ↓ | median ms | peak MB |',
           '|---|--:|--:|--:|--:|--:|--:|']
    stats = {}
    for m in ORDER:
        if m not in rows:
            continue
        a = rows[m]
        if names:
            pi = [a['per_image'][n] for n in names if n in a['per_image']]
            if len(pi) < len(names):
                continue
            ps, ss, lp = (float(np.mean([p[k] for p in pi])) for k in ('psnr', 'ssim', 'lpips'))
            n = len(pi)
        else:
            ps, ss, lp, n = a['psnr'], a['ssim'], a['lpips'], a['n']
        stats[m] = (ps, ss, lp)
        mem = a.get('peakMB_max') or a.get('gpuMB')
        out.append(f"| {LABEL[m]} | {n} | {ps:.2f} | {ss:.4f} | {lp:.4f} | {fmt(a.get('ms_median'), '.0f')} | "
                   f"{fmt(mem, '.0f')} |")
    if stats:
        bp = max(stats, key=lambda m: stats[m][0]); bs = max(stats, key=lambda m: stats[m][1])
        bl = min(stats, key=lambda m: stats[m][2])
        note = f"\nBest PSNR: **{LABEL[bp]}** · best SSIM: **{LABEL[bs]}** · best LPIPS: **{LABEL[bl]}**"
        if len({bp, bl}) > 1:
            note += ' — *the distortion and perceptual metrics disagree here.*'
        out.append(note)
    return '\n'.join(out)


def tables(scores):
    md = []
    for key, title in SETS:
        if key not in scores:
            continue
        for sc in ('x2', 'x4'):
            rows = scores[key].get(sc)
            if not rows:
                continue
            md.append(f'### {title} — {sc[1:]}×\n')
            ns = {m: rows[m]['n'] for m in rows if m in LABEL}
            full = max(ns.values())
            md.append(table({m: r for m, r in rows.items() if m in LABEL and r['n'] == full}))
            partial = sorted({v for v in ns.values() if v < full})
            for k in partial:
                names = sorted(next(r['names'] for m, r in rows.items() if m in LABEL and r['n'] == k))
                md.append(f'\nSame protocol on the first {k} images only, so the methods that only ran on '
                          f'that subset can be compared like for like:\n')
                md.append(table({m: r for m, r in rows.items() if m in LABEL}, names))
            md.append('')
    return '\n'.join(md)


CROPS = [  # (set, scale, image, x, y) — 128x128 window at the HR scale
    ('urban100', 'x4', 'img_004.png', 300, 200),
    ('set14', 'x4', 'img_013.png', 150, 150),
    ('screens', 'x4', 'home.png', 360, 250),
    ('gif_dither', 'x4', '0815.png', 500, 300),
    ('jpeg_q20', 'x4', '0815.png', 500, 300),
    ('div2k', 'x4', '0803.png', 900, 700),
]
CROP_METHODS = ['drawImage', 'im-lanczos', 'before-default', 'after-default', 'waifu2x-cunet',
                'upscayl-standard', 'realesrgan-x4plus', 'realesrgan-anime6b']


def crops():
    os.makedirs(os.path.join(HERE, 'crops'), exist_ok=True)
    md = []
    S = 160
    for st, sc, name, x, y in CROPS:
        hr = os.path.join(D, 'prepared', st, sc, 'hr', name)
        if not os.path.exists(hr):
            continue
        tiles = [('ground truth', Image.open(hr).convert('RGB'))]
        lr = Image.open(os.path.join(D, 'prepared', st, sc, 'lr', name)).convert('RGB')
        s = int(sc[1:])
        tiles.append(('input (nearest)', lr.resize((lr.width * s, lr.height * s), Image.NEAREST)))
        for m in CROP_METHODS:
            p = os.path.join(D, 'out', m, st, sc, name)
            if os.path.exists(p):
                tiles.append((m, Image.open(p).convert('RGB')))
        x = min(x, tiles[0][1].width - S); y = min(y, tiles[0][1].height - S)
        sheet = Image.new('RGB', (len(tiles) * (S + 4), S + 18), (20, 20, 20))
        d = ImageDraw.Draw(sheet)
        for i, (lab, im) in enumerate(tiles):
            sheet.paste(im.crop((x, y, x + S, y + S)), (i * (S + 4), 18))
            d.text((i * (S + 4) + 3, 3), lab[:26], fill=(240, 240, 240))
        fn = f'{st}_{sc}_{os.path.splitext(name)[0]}.png'
        sheet.save(os.path.join(HERE, 'crops', fn), optimize=True)
        md.append(f'**{st} {sc}, {name}** (160×160 px at 100%, window at {x},{y})\n\n'
                  f'![{st} {name}](upscaler/crops/{fn})\n')
    return '\n'.join(md)


def speed():
    p = os.path.join(R, 'speed.json')
    if not os.path.exists(p):
        return '(run `node bench/upscaler/speed.mjs --out bench/upscaler/results/speed.json`)'
    s = json.load(open(p))
    out = ['| engine, settings | JS call returns | all passes finished | + full RGBA readback |',
           '|---|--:|--:|--:|']
    for k, v in s['results'].items():
        name = k.replace('baseline', 'BEFORE').replace('engine', 'AFTER')
        out.append(f"| {name} | {v['submitMs']:.1f} ms | {v['gpuMs']:.1f} ms | {v['readMs']:.1f} ms |")
    return '\n'.join(out)


def gif():
    p = os.path.join(R, 'gif_eval.json')
    if not os.path.exists(p):
        return '(run `node bench/upscaler/gif_eval.mjs`)'
    g = json.load(open(p))
    out = []
    for clip, r in g.items():
        out.append(f"**{clip}** — {r['frames']} frames at {r['size']}\n")
        out.append('| palette / dither | PSNR vs unquantised ↑ | excess flicker ↓ | file size | encode time |')
        out.append('|---|--:|--:|--:|--:|')
        for k, v in r['results'].items():
            out.append(f"| {k} | {v['psnr']:.2f} dB | {v['excessFlicker']:.3f} | {v['bytes'] / 1e6:.2f} MB | "
                       f"{v['encodeMs'] / 1000:.1f} s |")
        out.append('')
    return '\n'.join(out)


def hardware():
    cpu = subprocess.run(['sh', '-c', "lscpu | grep 'Model name' | sed 's/.*: *//'"], capture_output=True,
                         text=True).stdout.strip()
    mem = subprocess.run(['sh', '-c', "free -g | awk '/Mem/{print $2}'"], capture_output=True, text=True).stdout.strip()
    bi = os.path.join(D, 'out', 'browser-info.json')
    b = json.load(open(bi)) if os.path.exists(bi) else {}
    import torch
    return '\n'.join([
        f'- CPU: {cpu}, {os.cpu_count()} vCPUs (cloud VM), {mem} GB RAM, **no GPU**',
        f"- Browser: Chromium {b.get('ua', '').split('Chrome/')[-1].split(' ')[0]} headless (Playwright), "
        f"WebGL2 renderer `{b.get('renderer', '?')}`",
        f'- Python {platform.python_version()}, PyTorch {torch.__version__} (CPU), ImageMagick 6.9.12, '
        f'ffmpeg {subprocess.run(["ffmpeg", "-version"], capture_output=True, text=True).stdout.split()[2]}',
        '- ncnn tools on Vulkan via Mesa llvmpipe (software): waifu2x-ncnn-vulkan 20220728, '
        'upscayl-bin 20251207-174704',
    ])


def main():
    scores = json.load(open(os.path.join(R, 'scores.json')))
    t = tables(scores)
    open(os.path.join(R, 'tables.md'), 'w').write(t)
    tpl = open(os.path.join(HERE, 'RESULTS.template.md')).read()
    out = (tpl.replace('{{TABLES}}', t).replace('{{SPEED}}', speed()).replace('{{GIF}}', gif())
              .replace('{{CROPS}}', crops()).replace('{{HARDWARE}}', hardware()))
    open(os.path.join(HERE, '..', 'RESULTS.md'), 'w').write(out)
    print('wrote bench/RESULTS.md')


if __name__ == '__main__':
    main()
