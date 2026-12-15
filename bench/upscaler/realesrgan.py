"""Real-ESRGAN inference on PyTorch (CPU), without the basicsr/realesrgan packages
(they no longer import against current torchvision).

RRDBNet below is the network definition from BasicSR (Apache-2.0,
https://github.com/XPixelGroup/BasicSR/blob/master/basicsr/archs/rrdbnet_arch.py),
reduced to what inference needs. The official weights load into it unchanged.
"""
import torch
import torch.nn as nn
import torch.nn.functional as F


class RDB(nn.Module):
    def __init__(self, nf=64, gc=32):
        super().__init__()
        self.conv1 = nn.Conv2d(nf, gc, 3, 1, 1)
        self.conv2 = nn.Conv2d(nf + gc, gc, 3, 1, 1)
        self.conv3 = nn.Conv2d(nf + 2 * gc, gc, 3, 1, 1)
        self.conv4 = nn.Conv2d(nf + 3 * gc, gc, 3, 1, 1)
        self.conv5 = nn.Conv2d(nf + 4 * gc, nf, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, True)

    def forward(self, x):
        x1 = self.lrelu(self.conv1(x))
        x2 = self.lrelu(self.conv2(torch.cat((x, x1), 1)))
        x3 = self.lrelu(self.conv3(torch.cat((x, x1, x2), 1)))
        x4 = self.lrelu(self.conv4(torch.cat((x, x1, x2, x3), 1)))
        x5 = self.conv5(torch.cat((x, x1, x2, x3, x4), 1))
        return x5 * 0.2 + x


class RRDB(nn.Module):
    def __init__(self, nf, gc=32):
        super().__init__()
        self.rdb1, self.rdb2, self.rdb3 = RDB(nf, gc), RDB(nf, gc), RDB(nf, gc)

    def forward(self, x):
        return self.rdb3(self.rdb2(self.rdb1(x))) * 0.2 + x


def pixel_unshuffle(x, s):
    b, c, h, w = x.shape
    x = x.view(b, c, h // s, s, w // s, s)
    return x.permute(0, 1, 3, 5, 2, 4).reshape(b, c * s * s, h // s, w // s)


class RRDBNet(nn.Module):
    def __init__(self, num_block=23, scale=4, nf=64, gc=32):
        super().__init__()
        self.scale = scale
        cin = 3 * (16 if scale == 1 else 4 if scale == 2 else 1)
        self.conv_first = nn.Conv2d(cin, nf, 3, 1, 1)
        self.body = nn.Sequential(*[RRDB(nf, gc) for _ in range(num_block)])
        self.conv_body = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up1 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_up2 = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_hr = nn.Conv2d(nf, nf, 3, 1, 1)
        self.conv_last = nn.Conv2d(nf, 3, 3, 1, 1)
        self.lrelu = nn.LeakyReLU(0.2, True)

    def forward(self, x):
        if self.scale == 2:
            x = pixel_unshuffle(x, 2)
        feat = self.conv_first(x)
        feat = feat + self.conv_body(self.body(feat))
        feat = self.lrelu(self.conv_up1(F.interpolate(feat, scale_factor=2, mode='nearest')))
        feat = self.lrelu(self.conv_up2(F.interpolate(feat, scale_factor=2, mode='nearest')))
        return self.conv_last(self.lrelu(self.conv_hr(feat)))


MODELS = {
    # name: (weights file, num_block, native scale)
    'realesrgan-x4plus': ('RealESRGAN_x4plus.pth', 23, 4),
    'realesrgan-x2plus': ('RealESRGAN_x2plus.pth', 23, 2),
    'realesrgan-x4plus-anime': ('RealESRGAN_x4plus_anime_6B.pth', 6, 4),
}


def load(path, num_block, scale):
    net = RRDBNet(num_block=num_block, scale=scale)
    sd = torch.load(path, map_location='cpu', weights_only=True)
    net.load_state_dict(sd.get('params_ema', sd.get('params', sd)), strict=True)
    return net.eval()


@torch.no_grad()
def upscale(net, img, pad=10):
    """img: float tensor 1x3xHxW in [0,1]. Reflect-pads like the official
    inference script (pre_pad=10) and crops the pad back off."""
    s = net.scale
    h, w = img.shape[2:]
    x = F.pad(img, (0, pad, 0, pad), mode='reflect')
    if s == 2:   # pixel_unshuffle needs even sizes
        x = F.pad(x, (0, x.shape[3] % 2, 0, x.shape[2] % 2), mode='reflect')
    y = net(x)
    return y[:, :, : h * s, : w * s].clamp(0, 1)
