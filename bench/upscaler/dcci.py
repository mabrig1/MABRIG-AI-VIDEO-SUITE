"""Directional Cubic Convolution Interpolation (Zhou, Shen & Liu, IET Image
Processing 2012) — a reference prototype used only to decide whether a
gradient-directed upscaler is worth porting to the WebGL engine.

2x per pass (4x = two passes). Edge strength is measured on luma and the same
direction choice is applied to all three channels. DCCI puts LR pixel i on HR
pixel 2i; the benchmark's ground truth is centre-aligned (LR i sits at HR
2i + 0.5), so the result is shifted back by (s - 1) / 2 px with a cubic
spline. That shift is applied once at the end, after all passes.
"""
import numpy as np
from scipy.ndimage import shift as nd_shift

T, K = 1.15, 5.0
CUBIC = np.array([-1, 9, 9, -1], np.float64) / 16


def _blend(d1, d2, p1, p2):
    """p1 interpolates along direction 1, p2 along direction 2. A large d1 means
    strong change across direction 1, so the edge runs along direction 2."""
    w1, w2 = 1 / (1 + d1 ** K), 1 / (1 + d2 ** K)
    soft = (w1[..., None] * p1 + w2[..., None] * p2) / (w1 + w2)[..., None]
    out = np.where(((1 + d1) / (1 + d2) > T)[..., None], p2, soft)
    return np.where(((1 + d2) / (1 + d1) > T)[..., None], p1, out)


def dcci2x(img):
    """img: HxWx3 float64 in [0, 255]. Returns (2H)x(2W)x3 on the corner-aligned grid."""
    h, w, _ = img.shape
    P = np.pad(img, ((2, 3), (2, 3), (0, 0)), mode='edge')
    Y = P @ np.array([0.299, 0.587, 0.114])
    at = lambda A, dy, dx: A[2 + dy: 2 + dy + h, 2 + dx: 2 + dx + w]
    # step 1: centre of each 2x2 LR block (HR odd, odd)
    d45 = sum(np.abs(at(Y, r - 1, c + 1) - at(Y, r, c)) for r in (0, 1, 2) for c in (-1, 0, 1))
    d135 = sum(np.abs(at(Y, r + 1, c + 1) - at(Y, r, c)) for r in (-1, 0, 1) for c in (-1, 0, 1))
    p45 = sum(k * at(P, dy, dx) for k, (dy, dx) in zip(CUBIC, [(2, -1), (1, 0), (0, 1), (-1, 2)]))
    p135 = sum(k * at(P, dy, dx) for k, (dy, dx) in zip(CUBIC, [(-1, -1), (0, 0), (1, 1), (2, 2)]))
    H = np.full((2 * h, 2 * w, 3), np.nan)
    H[0::2, 0::2] = img
    H[1::2, 1::2] = _blend(d45, d135, p45, p135)
    # step 2: the remaining pixels, from their horizontal and vertical neighbours
    Q = np.pad(H, ((3, 3), (3, 3), (0, 0)), mode='edge')
    # edge padding copies NaNs in the gaps; fill those from the nearest known pixel
    while np.isnan(Q).any():
        for ax in (0, 1):
            for d in (1, -1):
                m = np.isnan(Q)
                Q[m] = np.roll(Q, d, axis=ax)[m]
    QY = Q @ np.array([0.299, 0.587, 0.114])
    for oy, ox in ((0, 1), (1, 0)):
        ys, xs = np.mgrid[oy:2 * h:2, ox:2 * w:2]
        g = lambda A, dy, dx: A[ys + 3 + dy, xs + 3 + dx]
        dh = sum(abs(g(QY, 0, b + 2) - g(QY, 0, b)) for b in (-3, -1, 1)) + \
             sum(abs(g(QY, a, b + 2) - g(QY, a, b)) for a in (-1, 1) for b in (-2, 0))
        dv = sum(abs(g(QY, b + 2, 0) - g(QY, b, 0)) for b in (-3, -1, 1)) + \
             sum(abs(g(QY, b + 2, a) - g(QY, b, a)) for a in (-1, 1) for b in (-2, 0))
        ph = sum(k * g(Q, 0, d) for k, d in zip(CUBIC, (-3, -1, 1, 3)))
        pv = sum(k * g(Q, d, 0) for k, d in zip(CUBIC, (-3, -1, 1, 3)))
        H[oy::2, ox::2] = _blend(dh, dv, ph, pv)
    return H


def upscale(img, s):
    x = img.astype(np.float64)
    n = {2: 1, 4: 2}[s]
    for _ in range(n):
        x = dcci2x(x)
    off = (s - 1) / 2
    x = np.stack([nd_shift(x[..., c], (off, off), order=3, mode='nearest') for c in range(3)], -1)
    return np.clip(x + 0.5, 0, 255).astype(np.uint8)
