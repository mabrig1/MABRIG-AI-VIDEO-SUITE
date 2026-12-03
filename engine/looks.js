// Cinematic looks, transitions and export presets.
// Pure data, shared by the renderer (FFmpeg filters) and the UI (CSS preview).

export const LOOKS = {
  none: { name: 'Original', ffmpeg: '', css: 'none' },
  epic: {
    name: 'Epic Cinema',
    ffmpeg: 'eq=contrast=1.12:saturation=1.08:gamma=0.96,colorbalance=rs=0.04:bs=0.06:rh=0.06:bh=-0.04,vignette=PI/5',
    css: 'contrast(1.12) saturate(1.08) brightness(0.97)',
    letterbox: true,
  },
  tealorange: {
    name: 'Teal & Orange',
    ffmpeg: 'colorbalance=rs=-0.08:gs=0.02:bs=0.12:rh=0.1:gh=0.02:bh=-0.1,eq=saturation=1.15:contrast=1.06',
    css: 'saturate(1.15) contrast(1.06) hue-rotate(-6deg)',
  },
  golden: {
    name: 'Golden Hour',
    ffmpeg: 'colorbalance=rm=0.08:gm=0.03:bm=-0.08:rh=0.06,eq=saturation=1.12:brightness=0.02',
    css: 'sepia(0.25) saturate(1.25) brightness(1.03)',
  },
  revival: {
    name: 'Revival Fire',
    ffmpeg: 'colorbalance=rs=0.1:gs=0.02:bs=-0.06:rm=0.1:gm=0.02:bm=-0.08,eq=contrast=1.15:saturation=1.2:gamma=0.95,vignette=PI/4.5',
    css: 'sepia(0.3) saturate(1.4) contrast(1.15) hue-rotate(-10deg)',
  },
  noir: {
    name: 'Noir',
    ffmpeg: 'hue=s=0,eq=contrast=1.3:brightness=-0.03,vignette=PI/4',
    css: 'grayscale(1) contrast(1.3) brightness(0.97)',
  },
  vintage: {
    name: 'Vintage Film',
    ffmpeg: 'curves=preset=vintage,noise=alls=10:allf=t+u,vignette=PI/4',
    css: 'sepia(0.45) contrast(0.95) saturate(0.85)',
  },
  dream: {
    name: 'Heavenly Glow',
    ffmpeg: 'eq=brightness=0.05:saturation=0.9:contrast=0.95,gblur=sigma=1.2:steps=1,unsharp=5:5:0.6',
    css: 'brightness(1.08) saturate(0.9) contrast(0.95) blur(0.4px)',
  },
  cool: {
    name: 'Cool Blue',
    ffmpeg: 'colorbalance=rs=-0.05:bs=0.1:rm=-0.04:bm=0.08,eq=saturation=1.05',
    css: 'hue-rotate(10deg) saturate(1.05) brightness(0.98)',
  },
};

// FFmpeg xfade transition names (FFmpeg 4.3+), with friendly labels.
export const TRANSITIONS = {
  none: 'Cut',
  fade: 'Fade',
  dissolve: 'Dissolve',
  fadeblack: 'Dip to Black',
  fadewhite: 'Dip to White',
  wipeleft: 'Wipe Left',
  wiperight: 'Wipe Right',
  slideleft: 'Slide Left',
  slideup: 'Slide Up',
  smoothleft: 'Smooth Left',
  circleopen: 'Circle Open',
  circleclose: 'Circle Close',
  radial: 'Radial',
  pixelize: 'Pixelize',
  zoomin: 'Zoom In',
  hblur: 'Blur',
};

export const ASPECTS = {
  '16:9': { w: 1920, h: 1080, label: 'Landscape 16:9 (YouTube)' },
  '9:16': { w: 1080, h: 1920, label: 'Vertical 9:16 (Shorts / Reels / TikTok)' },
  '1:1': { w: 1080, h: 1080, label: 'Square 1:1 (Instagram)' },
  '4:5': { w: 1080, h: 1350, label: 'Portrait 4:5 (Facebook / IG feed)' },
};

export const EXPORT_PRESETS = {
  high: { name: 'High quality (1080p)', scale: 1, crf: 20, audio: '192k' },
  uhd: { name: '4K Ultra HD', scale: 2, crf: 20, audio: '256k' },
  web: { name: 'Web / Social (balanced)', scale: 1, crf: 24, audio: '160k' },
  whatsapp: { name: 'WhatsApp / small file (720p)', scale: 2 / 3, crf: 28, audio: '96k' },
};

export const TEXT_STYLES = {
  title: { name: 'Bold Title', size: 96, color: '#FFFFFF', box: false, shadow: true, font: 'bold' },
  lower: { name: 'Lower Third', size: 54, color: '#FFFFFF', box: true, boxColor: '#C2410C', shadow: false, font: 'bold' },
  caption: { name: 'Caption', size: 60, color: '#FFFFFF', box: true, boxColor: '#000000', shadow: false, font: 'regular' },
  scripture: { name: 'Scripture', size: 64, color: '#FDE68A', box: false, shadow: true, font: 'serif' },
  hook: { name: 'Hook Title', size: 76, color: '#FFFFFF', box: true, boxColor: '#EA580C', shadow: false, font: 'bold' },
};
