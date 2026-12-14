#!/usr/bin/env python3
"""Build the benchmark inputs from high-resolution originals.

Ground-truth protocol
---------------------
HR original  --(downscaler D)-->  LR test input  --(method under test)-->  SR
score(SR, HR)

D is deliberately *not* any method under test. The default is PIL bicubic
(Image.BICUBIC, a = -0.5, kernel support widened by the scale factor, i.e.
antialiased). It is the closest widely available match to MATLAB's
imresize(..., 'bicubic'), which is what the published Set5/Set14/BSD100/Urban100
numbers use. Two alternative downscalers are built for the Set14 sensitivity
table, because the choice changes the ranking:
  box       area averaging (what a camera sensor bin or a video encoder's
            downscale looks like)
  imlanczos ImageMagick -filter Lanczos -resize: the "inverse crime" for the
            ImageMagick Lanczos row and a near-inverse of our own Lanczos-3

Layout written under $BENCH_DATA/prepared/<set>/x<scale>/{hr,lr}/<name>.png
"""
import argparse, glob, os, subprocess, sys, tempfile
from PIL import Image

DATA = os.environ.get('BENCH_DATA', os.path.expanduser('~/.cache/mabrig-upscaler-bench'))
SRC = {
    'set5': 'selfexsr/data/Set5/image_SRF_4/*_HR.png',
    'set14': 'selfexsr/data/Set14/image_SRF_4/*_HR.png',
    'bsd100': 'selfexsr/data/BSD100/image_SRF_4/*_HR.png',
    'urban100': 'selfexsr/data/Urban100/image_SRF_4/*_HR.png',
    'div2k': 'div2k/DIV2K_valid_HR/0[89][0-9][0-9].png',
}


def modcrop(im, m=4):
    w, h = im.size
    return im.crop((0, 0, w - w % m, h - h % m))


def down(im, s, method):
    w, h = im.size
    if method == 'bicubic':
        return im.resize((w // s, h // s), Image.BICUBIC, reducing_gap=None)
    if method == 'box':
        return im.resize((w // s, h // s), Image.BOX)
    if method == 'imlanczos':
        with tempfile.TemporaryDirectory() as d:
            a, b = os.path.join(d, 'a.png'), os.path.join(d, 'b.png')
            im.save(a)
            subprocess.run(['convert', a, '-filter', 'Lanczos', '-resize', f'{w // s}x{h // s}!', b], check=True)
            return Image.open(b).convert('RGB')
    raise ValueError(method)


def short(name):
    base = os.path.basename(name).replace('_SRF_4_HR', '')
    return os.path.splitext(base)[0]


def save_pair(set_name, scale, name, hr, lr):
    root = os.path.join(DATA, 'prepared', set_name, f'x{scale}')
    os.makedirs(os.path.join(root, 'hr'), exist_ok=True)
    os.makedirs(os.path.join(root, 'lr'), exist_ok=True)
    hr.save(os.path.join(root, 'hr', name + '.png'))
    lr.save(os.path.join(root, 'lr', name + '.png'))


def standard(set_name, files, down_method='bicubic', tag=''):
    for f in files:
        hr = modcrop(Image.open(f).convert('RGB'))
        for s in (2, 4):
            save_pair(set_name + tag, s, short(f), hr, down(hr, s, down_method))


def degraded(files):
    """Low-res web media: GT is a 1280x720 frame; inputs are 640x360 (2x) and
    320x180 (4x) after bicubic downscale and then the degradation."""
    for f in files:
        im = Image.open(f).convert('RGB')
        w, h = im.size
        ch = min(h, w * 9 // 16); cw = ch * 16 // 9
        x0, y0 = (w - cw) // 2, (h - ch) // 2
        gt = im.crop((x0, y0, x0 + cw, y0 + ch)).resize((1280, 720), Image.LANCZOS)
        n = short(f)
        for s in (2, 4):
            lr = down(gt, s, 'bicubic')
            with tempfile.TemporaryDirectory() as d:
                src = os.path.join(d, 'in.png'); lr.save(src)
                # ffmpeg palettegen/paletteuse is how most GIFs on the web are made;
                # sierra2_4a is its default error-diffusion dither.
                for tag, dither in (('gif_dither', 'sierra2_4a'), ('gif_nodither', 'none')):
                    g = os.path.join(d, tag + '.gif')
                    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-vf',
                                    f'split[a][b];[a]palettegen=max_colors=256[p];[b][p]paletteuse=dither={dither}',
                                    g], check=True)
                    save_pair(tag, s, n, gt, Image.open(g).convert('RGB'))
                j = os.path.join(d, 'q.jpg')
                lr.save(j, quality=20)
                save_pair('jpeg_q20', s, n, gt, Image.open(j).convert('RGB'))


def screens(files):
    for f in files:
        gt = Image.open(f).convert('RGB')
        for s in (2, 4):
            save_pair('screens', s, short(f), gt, down(gt, s, 'bicubic'))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', default=os.path.join(DATA, 'raw'))
    ap.add_argument('--only', nargs='*', help='rebuild just these source sets')
    a = ap.parse_args()
    for name, pat in SRC.items():
        if a.only and name not in a.only:
            continue
        files = sorted(glob.glob(os.path.join(a.raw, pat)))
        if not files:
            sys.exit(f'missing {name}: run fetch_data.sh first ({pat})')
        if name == 'div2k':
            standard('div2k', files[:100])
            degraded(files[10:30])          # 0811-0830, disjoint from div2k10
        else:
            standard(name, files)
        print(name, len(files))
    if a.only:
        return
    set14 = sorted(glob.glob(os.path.join(a.raw, SRC['set14'])))
    standard('set14', set14, 'box', '_box')
    standard('set14', set14, 'imlanczos', '_imlanczos')
    shots = sorted(glob.glob(os.path.join(a.raw, 'screens', '*.png')))
    screens(shots)
    print('screens', len(shots))


if __name__ == '__main__':
    main()
