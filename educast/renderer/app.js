'use strict';
/*
 * Mabrig EduCast — renderer
 * Compositor: screen frames -> virtual camera (zoom/follow) -> overlays -> canvas -> MediaRecorder.
 * What you see in the preview is exactly what gets recorded.
 */
// `edu` is the bridge exposed by preload.js (window.edu)
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ------------------------------------------------------------------ settings
const PRESETS = {
  '1080p60': { w: 1920, h: 1080, fps: 60, bitrate: 16e6 },
  '1080p30': { w: 1920, h: 1080, fps: 30, bitrate: 10e6 },
  '1440p60': { w: 2560, h: 1440, fps: 60, bitrate: 28e6 },
  '4k30':    { w: 3840, h: 2160, fps: 30, bitrate: 45e6 },
  'shorts':  { w: 1080, h: 1920, fps: 60, bitrate: 14e6 }
};
const BACKGROUNDS = {
  fire:  ['#2a0a00', '#ff5a1f'],
  night: ['#0f1024', '#3b2a7a'],
  ocean: ['#03203a', '#0f7c9c'],
  slate: ['#15171c', '#2a2e38'],
  paper: ['#f3f4f6', '#d9dde5']
};
const DEFAULTS = {
  preset: '1080p30', framing: 'fit',
  zoomMode: 'auto', zoomLevel: 2, smooth: 6, idleSec: 3,
  spotlight: false, lens: false, lensZoom: 2.5, lensSize: 14,
  highlight: true, highlightColor: '#ffd400', clicks: true, keys: 'combos',
  cam: false, camId: '', camPos: 'br', camSize: 22, camShape: 'circle', camMirror: true,
  cam2: false, cam2Id: 'phone', cam2Pos: 'bl', cam2Size: 22, cam2Shape: 'circle', cam2Mirror: false,
  scene: 'screen',
  mic: true, micId: '', noiseSuppression: true, systemAudio: true,
  frame: false, bg: 'fire', watermark: '',
  outDir: '', exportFormat: 'mp4', countdown: '3',
  lastSourceName: ''
};
const STORE_KEY = 'educast.settings.v2';
let S = (() => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') }; }
  catch { return { ...DEFAULTS }; }
})();
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch { /* ignore */ } };
const P = () => PRESETS[S.preset] || PRESETS['1080p30'];

// ------------------------------------------------------------------ state
let INFO = { platform: 'win32', hooks: false, ffmpeg: false, outDir: '' };
const canvas = $('#out');
const ctx = canvas.getContext('2d', { alpha: false });

let screenStream = null, screenSrc = null, srcInfo = null;
// Two camera slots. Each is a local webcam (deviceId) or 'phone' (the phone link).
const camSlots = { 1: { stream: null, src: null, token: 0 }, 2: { stream: null, src: null, token: 0 } };
const ck = (i, name = '') => (i === 1 ? 'cam' : 'cam2') + name;   // settings key for slot i
const phone = { pc: null, src: null, label: '', state: 'off', info: null, dropTimer: null, forced: false };
let micStream = null;
let audioCtx = null, micAnalyser = null, mixDest = null, mixNodes = [];

const cursor = { x: 0.5, y: 0.5, on: false };
const camera = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1, init: false };
let zoomOn = false;            // manual mode toggle
let lastActivity = -1e9;       // auto mode: last click/key time
let wasActive = false;
let ripples = [];
let keyLabel = null;
let bgCache = { key: '', canvas: null };

let rec = null;                // active recording
let busy = false;
let fpsCounter = { n: 0, t: performance.now(), fps: 0 };

// ------------------------------------------------------------------ frame sources
// Reads frames straight off the MediaStreamTrack so it keeps working while the window is hidden.
class FrameSource {
  constructor(track) {
    this.track = track;
    this.latest = null;
    this.alive = true;
    if ('MediaStreamTrackProcessor' in window) {
      const proc = new MediaStreamTrackProcessor({ track });
      this.reader = proc.readable.getReader();
      this.pump();
    } else {
      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.srcObject = new MediaStream([track]);
      this.video.play().catch(() => {});
    }
  }
  async pump() {
    try {
      while (this.alive) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (this.latest) this.latest.close();
        this.latest = value;
      }
    } catch { /* track ended */ }
  }
  get width() { return this.latest ? this.latest.displayWidth : (this.video ? this.video.videoWidth : 0); }
  get height() { return this.latest ? this.latest.displayHeight : (this.video ? this.video.videoHeight : 0); }
  image() { return this.latest || this.video || null; }
  stop() {
    this.alive = false;
    try { this.reader && this.reader.cancel(); } catch { /* ignore */ }
    if (this.latest) { this.latest.close(); this.latest = null; }
    if (this.video) { this.video.srcObject = null; }
    try { this.track.stop(); } catch { /* ignore */ }
  }
}

// ------------------------------------------------------------------ helpers
const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const easeOut = t => 1 - Math.pow(1 - t, 3);
const fmtTime = ms => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};
const trackable = () => !!srcInfo && srcInfo.type === 'screen';
function hexToRgba(hex, a) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
let toastTimer = null;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ------------------------------------------------------------------ canvas setup
function applyPreset() {
  const p = P();
  canvas.width = p.w;
  canvas.height = p.h;
  bgCache.key = '';
  fitCanvas();
  ticker.postMessage({ fps: p.fps });
}
function fitCanvas() {
  const wrap = $('#previewWrap');
  const pad = 24;
  const aw = wrap.clientWidth - pad, ah = wrap.clientHeight - pad;
  const a = canvas.width / canvas.height;
  let w = aw, h = aw / a;
  if (h > ah) { h = ah; w = ah * a; }
  canvas.style.width = Math.max(10, w) + 'px';
  canvas.style.height = Math.max(10, h) + 'px';
}
window.addEventListener('resize', fitCanvas);

// ------------------------------------------------------------------ layout + camera
function layout(W, H, sw, sh) {
  const pad = S.frame ? Math.round(Math.min(W, H) * 0.055) : 0;
  const availW = W - 2 * pad, availH = H - 2 * pad;
  const srcA = sw / sh;
  let dw, dh, baseW, baseH;
  if (S.framing === 'fill') {
    dw = availW; dh = availH;
    const dA = dw / dh;
    if (srcA > dA) { baseH = sh; baseW = sh * dA; } else { baseW = sw; baseH = sw / dA; }
  } else {
    const aA = availW / availH;
    if (srcA > aA) { dw = availW; dh = availW / srcA; } else { dh = availH; dw = availH * srcA; }
    baseW = sw; baseH = sh;
  }
  return { dx: (W - dw) / 2, dy: (H - dh) / 2, dw, dh, baseW, baseH, pad };
}

function autoActive(now) { return now - lastActivity < S.idleSec * 1000; }

function updateCamera(now, dt, L, sw, sh) {
  const track = trackable() && cursor.on;
  const cx = cursor.x * sw, cy = cursor.y * sh;

  if (!camera.init) {
    camera.x = camera.tx = sw / 2; camera.y = camera.ty = sh / 2;
    camera.z = camera.tz = 1; camera.init = true;
  }

  let tz = 1;
  if (S.zoomMode === 'manual') {
    tz = zoomOn ? S.zoomLevel : 1;
    if (zoomOn && !wasActive && track) { camera.tx = cx; camera.ty = cy; }
    wasActive = zoomOn;
  } else if (S.zoomMode === 'auto') {
    const active = autoActive(now);
    if (active) {
      tz = S.zoomLevel;
      if (!wasActive && track) { camera.tx = lastClickPos.x * sw; camera.ty = lastClickPos.y * sh; }
    }
    wasActive = active;
  } else {
    wasActive = false;
  }
  camera.tz = tz;

  const tvw = L.baseW / tz, tvh = L.baseH / tz;
  if (track) {
    // Dead-zone follow: the camera only moves when the cursor nears the edge of the view.
    const mx = tvw * 0.28, my = tvh * 0.28;
    if (cx < camera.tx - tvw / 2 + mx) camera.tx = cx + tvw / 2 - mx;
    if (cx > camera.tx + tvw / 2 - mx) camera.tx = cx - tvw / 2 + mx;
    if (cy < camera.ty - tvh / 2 + my) camera.ty = cy + tvh / 2 - my;
    if (cy > camera.ty + tvh / 2 - my) camera.ty = cy - tvh / 2 + my;
  } else if (!trackable()) {
    camera.tx = sw / 2; camera.ty = sh / 2;
  }
  camera.tx = clamp(camera.tx, tvw / 2, sw - tvw / 2);
  camera.ty = clamp(camera.ty, tvh / 2, sh - tvh / 2);

  // Smoothness 1 (snappy) .. 10 (very smooth)
  const kPos = 15 - S.smooth * 1.2;
  const kZoom = 13 - S.smooth * 1.0;
  const aP = 1 - Math.exp(-dt * kPos);
  const aZ = 1 - Math.exp(-dt * kZoom);
  camera.z += (camera.tz - camera.z) * aZ;
  camera.x += (camera.tx - camera.x) * aP;
  camera.y += (camera.ty - camera.y) * aP;

  const vw = L.baseW / camera.z, vh = L.baseH / camera.z;
  camera.x = clamp(camera.x, vw / 2, sw - vw / 2);
  camera.y = clamp(camera.y, vh / 2, sh - vh / 2);
  return { sx: camera.x - vw / 2, sy: camera.y - vh / 2, vw, vh, track, cx, cy };
}
let lastClickPos = { x: 0.5, y: 0.5 };

// ------------------------------------------------------------------ drawing
// Expensive things (gradients, blurred shadows) are rendered once into offscreen
// canvases and re-used every frame, so the recorder stays light even at 4K.
function paintBackground(W, H, L, unit) {
  if (!S.frame) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
  const key = [S.bg, W, H, L ? [L.dx, L.dy, L.dw, L.dh].map(Math.round).join(',') : '-'].join('|');
  if (bgCache.key !== key) {
    const c = bgCache.canvas || document.createElement('canvas');
    c.width = W; c.height = H;
    const g2 = c.getContext('2d');
    const [a, b] = BACKGROUNDS[S.bg] || BACKGROUNDS.fire;
    const g = g2.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, a); g.addColorStop(1, b);
    g2.fillStyle = g; g2.fillRect(0, 0, W, H);
    if (L) {
      g2.shadowColor = 'rgba(0,0,0,0.45)';
      g2.shadowBlur = 50 * unit;
      g2.shadowOffsetY = 14 * unit;
      g2.fillStyle = '#000';
      g2.beginPath();
      if (g2.roundRect) g2.roundRect(L.dx, L.dy, L.dw, L.dh, 18 * unit); else g2.rect(L.dx, L.dy, L.dw, L.dh);
      g2.fill();
    }
    bgCache = { key, canvas: c };
  }
  ctx.drawImage(bgCache.canvas, 0, 0);
}

const spriteCache = new Map();
// A soft drop-shadow under a rounded shape, pre-blurred once.
function shadowSprite(w, h, r, blur, alpha) {
  const key = [w, h, r, blur, alpha].map(v => Math.round(v)).join('|') + alpha;
  let sp = spriteCache.get(key);
  if (!sp) {
    const m = Math.ceil(blur * 2);
    const c = document.createElement('canvas');
    c.width = Math.ceil(w + m * 2); c.height = Math.ceil(h + m * 2);
    const g = c.getContext('2d');
    g.shadowColor = `rgba(0,0,0,${alpha})`; g.shadowBlur = blur; g.fillStyle = '#000';
    g.beginPath();
    if (g.roundRect) g.roundRect(m, m, w, h, r); else g.rect(m, m, w, h);
    g.fill();
    sp = { c, m };
    if (spriteCache.size > 40) spriteCache.clear();
    spriteCache.set(key, sp);
  }
  return sp;
}
function drawShadow(x, y, w, h, r, blur, alpha = 0.5) {
  const sp = shadowSprite(w, h, r, blur, alpha);
  ctx.drawImage(sp.c, x - sp.m, y - sp.m);
}

function roundRectPath(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function drawPlaceholder(W, H, unit) {
  ctx.fillStyle = '#f0eff6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${44 * unit}px "Segoe UI", Inter, sans-serif`;
  ctx.fillText('Choose a screen on the left to start', W / 2, H / 2 - 20 * unit);
  ctx.font = `400 ${26 * unit}px "Segoe UI", Inter, sans-serif`;
  ctx.fillStyle = '#9998ab';
  ctx.fillText('Your live preview appears here — exactly what will be recorded', W / 2, H / 2 + 36 * unit);
}

function draw(now, dt) {
  const W = canvas.width, H = canvas.height;
  const unit = Math.min(W, H) / 1080;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Camera scenes (full-screen camera, or both cameras side by side)
  if (S.scene !== 'screen' && drawScene(W, H, unit)) { drawKeys(now, W, H, unit); drawWatermark(W, H, unit); return; }

  const img = screenSrc && screenSrc.image();
  const sw = screenSrc ? screenSrc.width : 0, sh = screenSrc ? screenSrc.height : 0;
  if (!img || !sw || !sh) { paintBackground(W, H, null, unit); drawPlaceholder(W, H, unit); drawCam(W, H, unit); return; }

  const L = layout(W, H, sw, sh);
  paintBackground(W, H, L, unit);
  const v = updateCamera(now, dt, L, sw, sh);
  const radius = S.frame ? 18 * unit : 0;

  // screen
  ctx.save();
  roundRectPath(L.dx, L.dy, L.dw, L.dh, radius);
  ctx.clip();
  ctx.drawImage(img, v.sx, v.sy, v.vw, v.vh, L.dx, L.dy, L.dw, L.dh);

  const scale = L.dw / v.vw; // dest px per source px
  const toDest = (x, y) => [L.dx + (x - v.sx) * scale, L.dy + (y - v.sy) * scale];

  if (v.track) {
    const [px, py] = toDest(v.cx, v.cy);

    if (S.spotlight) {
      const r = 0.2 * L.dh;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r * 1.25);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.72, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.62)');
      ctx.fillStyle = g;
      ctx.fillRect(L.dx, L.dy, L.dw, L.dh);
    }

    if (S.highlight && !S.lens) {
      const r = 30 * unit * Math.sqrt(camera.z);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(S.highlightColor, 0.28);
      ctx.fill();
      ctx.lineWidth = 2.5 * unit;
      ctx.strokeStyle = hexToRgba(S.highlightColor, 0.75);
      ctx.stroke();
    }
  }

  // click ripples (anchored to the screen, so they stay put while the camera moves)
  if (S.clicks && ripples.length) {
    ripples = ripples.filter(r => now - r.t < 650);
    for (const r of ripples) {
      const p = clamp((now - r.t) / 650, 0, 1);
      const [x, y] = toDest(r.x * sw, r.y * sh);
      const col = r.b === 2 ? '#4fc3ff' : S.highlightColor;
      const rad = (12 + 46 * easeOut(p)) * unit * Math.sqrt(camera.z);
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.lineWidth = 5 * unit * (1 - p) + 1;
      ctx.strokeStyle = hexToRgba(col, 1 - p);
      ctx.stroke();
      if (p < 0.35) {
        ctx.beginPath();
        ctx.arc(x, y, 9 * unit, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(col, 0.9 * (1 - p / 0.35));
        ctx.fill();
      }
    }
  }
  ctx.restore(); // end screen clip

  // magnifier lens (drawn over the frame edge if needed)
  if (v.track && S.lens) {
    const [px, py] = toDest(v.cx, v.cy);
    const R = (S.lensSize / 100) * L.dh;
    const srcR = R / (scale * S.lensZoom);
    drawShadow(px - R, py - R, R * 2, R * 2, R, 30 * unit, 0.5);
    ctx.save();
    ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(img, v.cx - srcR, v.cy - srcR, srcR * 2, srcR * 2, px - R, py - R, R * 2, R * 2);
    ctx.restore();
    ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2);
    ctx.lineWidth = 5 * unit; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.beginPath(); ctx.arc(px, py, R + 5 * unit, 0, Math.PI * 2);
    ctx.lineWidth = 3 * unit; ctx.strokeStyle = hexToRgba(S.highlightColor, 0.9); ctx.stroke();
  }

  drawKeys(now, W, H, unit);
  drawCam(W, H, unit);
  drawWatermark(W, H, unit);
}

function drawKeys(now, W, H, unit) {
  if (!keyLabel || S.keys === 'off') return;
  const age = now - keyLabel.t;
  if (age > 1800) { keyLabel = null; return; }
  const alpha = age < 1400 ? 1 : 1 - (age - 1400) / 400;
  const text = keyLabel.count > 1 ? `${keyLabel.text}  ×${keyLabel.count}` : keyLabel.text;
  const fs = 40 * unit;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${fs}px "Segoe UI", Inter, sans-serif`;
  const tw = ctx.measureText(text).width;
  const pw = tw + 48 * unit, ph = fs + 34 * unit;
  const x = (W - pw) / 2, y = H - ph - 70 * unit;
  drawShadow(x, y, Math.round(pw / 8) * 8, ph, 16 * unit, 24 * unit, 0.45);
  roundRectPath(x, y, pw, ph, 16 * unit);
  ctx.fillStyle = 'rgba(16,16,22,0.88)'; ctx.fill();
  ctx.lineWidth = 2 * unit; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, y + ph / 2 + 1 * unit);
  ctx.restore();
}

// ---- cameras -------------------------------------------------------------
function camSource(i) {
  if (!S[ck(i)]) return null;
  return S[ck(i, 'Id')] === 'phone' ? phone.src : camSlots[i].src;
}
function camReady(i) {
  const src = camSource(i);
  return !!(src && src.image() && src.width && src.height);
}
function bubbleShown(i) {
  if (!S[ck(i)]) return false;
  if (S.scene === 'cam' + i && camReady(i)) return false;            // already full screen
  if (S.scene === 'split' && (camReady(1) || camReady(2))) return false;
  return camReady(i) || (S[ck(i, 'Id')] === 'phone' && !rec);       // "waiting for phone" only in preview
}
function bubbleRect(i, W, H, unit) {
  const size = (S[ck(i, 'Size')] / 100) * Math.min(W, H);
  const m = 36 * unit;
  const pos = S[ck(i, 'Pos')];
  let x = pos.endsWith('l') ? m : W - size - m;
  const y = pos.startsWith('t') ? m : H - size - m;
  if (i === 2 && S.camPos === pos && bubbleShown(1)) {               // same corner: sit beside camera 1
    const s1 = (S.camSize / 100) * Math.min(W, H);
    x = pos.endsWith('l') ? x + s1 + m * 0.5 : x - s1 - m * 0.5;
  }
  return { x, y, size, r: S[ck(i, 'Shape')] === 'circle' ? size / 2 : 26 * unit };
}
// Cover-crop a camera into any rectangle (keeps faces in proportion).
function drawCover(src, mirror, x, y, w, h, r) {
  const img = src.image(), cw = src.width, ch = src.height;
  const a = w / h;
  let sw = cw, sh = cw / a;
  if (sh > ch) { sh = ch; sw = ch * a; }
  ctx.save();
  roundRectPath(x, y, w, h, r);
  ctx.clip();
  if (mirror) { ctx.translate(x * 2 + w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(img, (cw - sw) / 2, (ch - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}
function drawBubble(i, W, H, unit) {
  const b = bubbleRect(i, W, H, unit);
  drawShadow(b.x, b.y, b.size, b.size, b.r, 30 * unit, 0.5);
  if (camReady(i)) {
    drawCover(camSource(i), S[ck(i, 'Mirror')], b.x, b.y, b.size, b.size, b.r);
  } else {
    ctx.save();
    roundRectPath(b.x, b.y, b.size, b.size, b.r);
    ctx.fillStyle = '#16161f'; ctx.fill();
    ctx.fillStyle = '#c9c8d8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.max(14, b.size * 0.085)}px "Segoe UI", sans-serif`;
    ctx.fillText('📱 Waiting', b.x + b.size / 2, b.y + b.size / 2 - b.size * 0.07);
    ctx.fillText('for phone…', b.x + b.size / 2, b.y + b.size / 2 + b.size * 0.07);
    ctx.restore();
  }
  ctx.save();
  roundRectPath(b.x, b.y, b.size, b.size, b.r);
  ctx.lineWidth = 6 * unit; ctx.strokeStyle = i === 1 ? '#ff6a1f' : '#ffb020'; ctx.stroke();
  ctx.restore();
}
function drawCam(W, H, unit) {
  for (const i of [1, 2]) if (bubbleShown(i)) drawBubble(i, W, H, unit);
}
function drawScene(W, H, unit) {
  const pad = S.frame ? Math.round(Math.min(W, H) * 0.055) : 0;
  const r = S.frame ? 18 * unit : 0;
  if (S.scene === 'split') {
    const a = camReady(1), b = camReady(2);
    if (!a && !b) return false;
    paintBackground(W, H, null, unit);
    if (a && b) {
      const gap = S.frame ? Math.round(pad * 0.6) : Math.round(8 * unit);
      if (W >= H) {
        const w = (W - 2 * pad - gap) / 2, h = H - 2 * pad;
        drawCover(camSource(1), S.camMirror, pad, pad, w, h, r);
        drawCover(camSource(2), S.cam2Mirror, pad + w + gap, pad, w, h, r);
      } else {
        const w = W - 2 * pad, h = (H - 2 * pad - gap) / 2;
        drawCover(camSource(1), S.camMirror, pad, pad, w, h, r);
        drawCover(camSource(2), S.cam2Mirror, pad, pad + h + gap, w, h, r);
      }
    } else {
      const i = a ? 1 : 2;
      drawCover(camSource(i), S[ck(i, 'Mirror')], pad, pad, W - 2 * pad, H - 2 * pad, r);
    }
    return true;
  }
  const i = S.scene === 'cam1' ? 1 : 2;
  if (!camReady(i)) return false;   // camera not connected: fall back to the screen
  paintBackground(W, H, null, unit);
  drawCover(camSource(i), S[ck(i, 'Mirror')], pad, pad, W - 2 * pad, H - 2 * pad, r);
  drawCam(W, H, unit);              // the other camera as a bubble
  return true;
}

let wmCache = { key: '', c: null };
function drawWatermark(W, H, unit) {
  const t = (S.watermark || '').trim();
  if (!t) return;
  const key = t + '|' + unit;
  if (wmCache.key !== key) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const font = `600 ${26 * unit}px "Segoe UI", Inter, sans-serif`;
    g.font = font;
    const pad = Math.ceil(12 * unit);
    c.width = Math.ceil(g.measureText(t).width) + pad * 2;
    c.height = Math.ceil(40 * unit) + pad * 2;
    g.font = font; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowBlur = 8 * unit;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillText(t, pad, c.height / 2);
    wmCache = { key, c };
  }
  // Put the watermark in the first corner no camera bubble is using.
  const used = new Set();
  if (bubbleShown(1)) used.add(S.camPos);
  if (bubbleShown(2)) used.add(S.cam2Pos);
  const corner = ['bl', 'br', 'tl', 'tr'].find(c => !used.has(c)) || 'bl';
  const m = 24 * unit;
  const x = corner.endsWith('l') ? m : W - wmCache.c.width - m;
  const y = corner.startsWith('t') ? m * 0.6 : H - wmCache.c.height - m * 0.6;
  ctx.drawImage(wmCache.c, x, y);
}

// ------------------------------------------------------------------ frame clock
const ticker = new Worker('ticker.js');
let lastT = performance.now();
ticker.onmessage = () => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  try { draw(now, dt); } catch (e) { console.error('draw failed:', e && e.name, e && e.message); }
  fpsCounter.n++;
  if (now - fpsCounter.t > 1000) {
    fpsCounter.fps = Math.round(fpsCounter.n * 1000 / (now - fpsCounter.t));
    fpsCounter.n = 0; fpsCounter.t = now;
    updateStat();
  }
  meterTick();
  ticker.postMessage({ ack: true });
};

// ------------------------------------------------------------------ input events
edu.onCursor(d => {
  cursor.x = d.x; cursor.y = d.y;
  cursor.on = d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1;
});

edu.onClick(({ button }) => {
  if (!trackable() || !cursor.on) return;
  const now = performance.now();
  if (S.clicks) ripples.push({ x: cursor.x, y: cursor.y, t: now, b: button });
  if (S.zoomMode === 'auto') {
    if (!autoActive(now)) lastClickPos = { x: cursor.x, y: cursor.y };
    lastActivity = now;
  }
});

const MOD_KEYS = new Set(['Ctrl', 'CtrlRight', 'Alt', 'AltRight', 'Shift', 'ShiftRight', 'Meta', 'MetaRight']);
const PRETTY = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Enter: 'Enter ↵',
  Backspace: '⌫ Backspace', Delete: 'Del', Space: 'Space', Tab: 'Tab ⇥', CapsLock: 'Caps',
  Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';',
  Quote: "'", Backquote: '`', BracketLeft: '[', BracketRight: ']', PageUp: 'PgUp', PageDown: 'PgDn',
  PrintScreen: 'PrtSc', Insert: 'Ins', NumpadEnter: 'Enter ↵', NumpadAdd: '+', NumpadSubtract: '-',
  NumpadMultiply: '*', NumpadDivide: '/', NumpadDecimal: '.'
};
const SPECIAL = /^(F\d{1,2}|Enter|Escape|Tab|Backspace|Delete|Arrow|Page|Home|End|Insert|PrintScreen|NumpadEnter)/;
function prettyKey(n) {
  if (PRETTY[n]) return PRETTY[n];
  if (/^Numpad\d$/.test(n)) return 'Num ' + n.slice(6);
  return n;
}

edu.onKey(k => {
  const now = performance.now();
  if (S.zoomMode === 'auto' && autoActive(now)) lastActivity = now; // typing keeps the zoom in
  if (S.keys === 'off' || MOD_KEYS.has(k.name)) return;
  const hasMod = k.ctrl || k.alt || k.meta;
  const special = SPECIAL.test(k.name);
  if (S.keys === 'combos' && !hasMod && !special) return;
  const parts = [];
  const mac = INFO.platform === 'darwin';
  if (k.ctrl) parts.push(mac ? '⌃ Ctrl' : 'Ctrl');
  if (k.meta) parts.push(mac ? '⌘ Cmd' : 'Win');
  if (k.alt) parts.push(mac ? '⌥ Opt' : 'Alt');
  if (k.shift && (hasMod || special || S.keys === 'all')) parts.push('Shift');
  parts.push(prettyKey(k.name));
  const text = parts.join(' + ');
  if (keyLabel && keyLabel.text === text && now - keyLabel.t < 1500) keyLabel.count++;
  else keyLabel = { text, count: 1 };
  keyLabel.t = now;
});

// ------------------------------------------------------------------ sources
async function loadSources() {
  const box = $('#sources');
  try {
    const list = await edu.listSources();
    box.innerHTML = '';
    list.sort((a, b) => (a.type === b.type ? 0 : a.type === 'screen' ? -1 : 1));
    if (!list.length) box.innerHTML = '<div class="muted">No screens found. Check screen-recording permission.</div>';
    for (const s of list) {
      const b = document.createElement('button');
      b.className = 'src' + (srcInfo && srcInfo.id === s.id ? ' on' : '');
      b.title = s.name;
      const thumb = s.thumbnail ? `<img src="${s.thumbnail}" alt="">` : '<div class="noimg"></div>';
      b.innerHTML = `${thumb}<div class="type">${s.type === 'screen' ? 'Screen' : 'Window'}</div><div class="name"></div>`;
      $('.name', b).textContent = s.name;
      b.onclick = () => useSource(s);
      box.appendChild(b);
    }
    // auto-pick: last used screen, else first screen
    if (!srcInfo) {
      const pick = list.find(s => s.name === S.lastSourceName && s.type === 'screen') || list.find(s => s.type === 'screen');
      if (pick) useSource(pick);
    }
  } catch (e) {
    console.error(e);
    box.innerHTML = '<div class="muted">Could not list screens: ' + e.message + '</div>';
  }
}

async function useSource(s) {
  if (rec) { toast('Stop the recording before switching source'); return; }
  try {
    stopScreen();
    await edu.selectSource({ id: s.id, systemAudio: S.systemAudio });
    const wantAudio = S.systemAudio && INFO.platform === 'win32';
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: P().fps, max: P().fps } },
      audio: wantAudio
    });
    const vt = screenStream.getVideoTracks()[0];
    try { vt.contentHint = 'detail'; } catch { /* ignore */ } // optimise for sharp text
    screenSrc = new FrameSource(vt);
    srcInfo = s;
    S.lastSourceName = s.name; save();
    vt.addEventListener('ended', () => {
      if (rec) stopRecording();
      stopScreen();
      toast('The captured screen/window closed');
    });
    camera.init = false;
    edu.startCursor();
    $$('.src').forEach(el => el.classList.toggle('on', el.title === s.name));
    $('#windowHint').hidden = s.type === 'screen';
    updateStat();
  } catch (e) {
    console.error(e);
    toast('Could not capture that source: ' + e.message, 5000);
  }
}

function stopScreen() {
  if (screenSrc) screenSrc.stop();
  if (screenStream) screenStream.getTracks().forEach(t => t.stop());
  screenSrc = null; screenStream = null; srcInfo = null;
  edu.stopCursor();
  cursor.on = false;
  updateStat();
}

function systemAudioTrack() {
  if (!screenStream) return null;
  const t = screenStream.getAudioTracks()[0];
  return t && t.readyState === 'live' ? t : null;
}

// ------------------------------------------------------------------ webcam + mic
async function startCamSlot(i) {
  stopCamSlot(i);
  const token = ++camSlots[i].token;
  updatePhoneUI();
  if (!S[ck(i)]) return;
  const id = S[ck(i, 'Id')];
  if (id === 'phone') { startPhoneLink(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: id ? { exact: id } : undefined,
        width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }
      }
    });
    if (token !== camSlots[i].token) { stream.getTracks().forEach(t => t.stop()); return; } // changed meanwhile
    camSlots[i].stream = stream;
    camSlots[i].src = new FrameSource(stream.getVideoTracks()[0]);
    refreshDevices();
  } catch (e) {
    toast(`Camera ${i} unavailable: ${e.message}`, 4500);
  }
}
function stopCamSlot(i) {
  const c = camSlots[i];
  if (c.src) c.src.stop();
  if (c.stream) c.stream.getTracks().forEach(t => t.stop());
  c.src = null; c.stream = null;
}

// ---- phone camera link (WebRTC, answered here; the phone page makes the offer) ----
async function startPhoneLink() {
  try { phone.info = await edu.phoneStart(); }
  catch (e) { toast('Could not start the phone link: ' + e.message, 6000); }
  updatePhoneUI();
}
function waitIce(pc, ms) {
  return new Promise(resolve => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const done = () => resolve();
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') done(); });
    setTimeout(done, ms);
  });
}
function closePhonePeer() {
  clearTimeout(phone.dropTimer);
  if (phone.pc) { try { phone.pc.close(); } catch { /* ignore */ } }
  if (phone.src) phone.src.stop();
  phone.pc = null; phone.src = null;
}
function dropPhone() {
  closePhonePeer();
  phone.state = 'off';
  updatePhoneUI();
}
edu.onPhoneOffer(async (o) => {
  let pc = null;
  try {
    closePhonePeer();
    pc = new RTCPeerConnection({ iceServers: [] });
    phone.pc = pc; phone.label = o.label || 'Phone'; phone.state = 'connecting';
    updatePhoneUI();
    pc.ontrack = (e) => {
      if (e.track.kind !== 'video' || phone.pc !== pc) return;
      if (phone.src) phone.src.stop();
      phone.src = new FrameSource(e.track);
      updatePhoneUI();
    };
    pc.oniceconnectionstatechange = () => {
      if (phone.pc !== pc) return;
      const st = pc.iceConnectionState;
      clearTimeout(phone.dropTimer);
      if (st === 'connected' || st === 'completed') { phone.state = 'live'; updatePhoneUI(); }
      else if (st === 'disconnected') {
        phone.state = 'unstable'; updatePhoneUI();
        phone.dropTimer = setTimeout(() => { if (phone.pc === pc && phone.state === 'unstable') dropPhone(); }, 8000);
      } else if (st === 'failed' || st === 'closed') dropPhone();
    };
    await pc.setRemoteDescription({ type: o.type, sdp: o.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await waitIce(pc, 2500);
    edu.phoneAnswer({ id: o.id, type: pc.localDescription.type, sdp: pc.localDescription.sdp });
  } catch (e) {
    console.error(e);
    edu.phoneAnswer({ id: o.id, error: e.message });
    if (phone.pc === pc) dropPhone();
  }
});
edu.onPhoneBye(() => { dropPhone(); toast('The phone stopped streaming'); });

function phoneInUse() { return [1, 2].some(i => S[ck(i)] && S[ck(i, 'Id')] === 'phone'); }
function updatePhoneUI() {
  const box = $('#phoneBox');
  if (!box) return;
  const show = phoneInUse() || phone.forced || !!phone.pc;
  box.hidden = !show;
  if (!show) return;
  if (show && !phone.info) { phone.info = 'pending'; startPhoneLink(); return; }
  const info = phone.info && phone.info !== 'pending' ? phone.info : null;
  const qr = $('#phoneQr');
  if (info && info.qr && qr.getAttribute('src') !== info.qr) qr.src = info.qr;
  qr.hidden = !info || !info.qr || phone.state === 'live';
  $('#phoneSteps').hidden = phone.state === 'live';
  $('#phoneUrls').innerHTML = info
    ? (info.urls.length ? info.urls.map((u, n) => `<div>${n === 0 ? 'Link' : 'Or'}: <span class="sel">${u}</span></div>`).join('') : 'No Wi-Fi/LAN connection found on this computer.')
    : 'Starting…';
  const dot = $('#phoneDot'), st = $('#phoneStatus');
  dot.className = 'pdot ' + phone.state;
  if (phone.state === 'live' && phone.src && phone.src.width) st.textContent = `Connected: ${phone.label} · ${phone.src.width}×${phone.src.height}`;
  else if (phone.state === 'live' || phone.state === 'connecting') st.textContent = `Connecting to ${phone.label}…`;
  else if (phone.state === 'unstable') st.textContent = 'Weak Wi-Fi: phone connection is unstable…';
  else st.textContent = 'Waiting for your phone…';
  if (!phoneInUse() && phone.state === 'live') st.textContent += '  (choose “📱 Phone” as Camera 1 or 2)';
}

function ensureAudioCtx() {
  if (!audioCtx) audioCtx = new AudioContext({ sampleRate: 48000 });
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}

async function startMic() {
  stopMic();
  if (!S.mic) return;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: S.micId ? { exact: S.micId } : undefined,
        noiseSuppression: S.noiseSuppression,
        echoCancellation: S.noiseSuppression,
        autoGainControl: true,
        channelCount: 1
      }
    });
    const ac = ensureAudioCtx();
    micAnalyser = ac.createAnalyser();
    micAnalyser.fftSize = 512;
    ac.createMediaStreamSource(micStream).connect(micAnalyser);
    refreshDevices();
  } catch (e) {
    toast('Microphone unavailable: ' + e.message, 4500);
  }
}
function stopMic() {
  if (micStream) micStream.getTracks().forEach(t => t.stop());
  micStream = null; micAnalyser = null;
  $('#micMeter').style.width = '0%';
}

const meterBuf = new Float32Array(512);
let meterSkip = 0;
function meterTick() {
  if (!micAnalyser || (meterSkip++ % 3)) return;
  micAnalyser.getFloatTimeDomainData(meterBuf);
  let sum = 0;
  for (let i = 0; i < meterBuf.length; i++) sum += meterBuf[i] * meterBuf[i];
  const rms = Math.sqrt(sum / meterBuf.length);
  const db = 20 * Math.log10(rms + 1e-8);
  $('#micMeter').style.width = clamp((db + 60) / 60 * 100, 0, 100) + '%';
}

function buildMix() {
  const sys = systemAudioTrack();
  const mic = micStream && micStream.getAudioTracks()[0];
  if (!sys && !mic) return null;
  const ac = ensureAudioCtx();
  mixDest = ac.createMediaStreamDestination();
  mixNodes = [];
  if (mic) {
    const src = ac.createMediaStreamSource(new MediaStream([mic]));
    const g = ac.createGain(); g.gain.value = 1.0;
    src.connect(g).connect(mixDest); mixNodes.push(src, g);
  }
  if (sys) {
    const src = ac.createMediaStreamSource(new MediaStream([sys]));
    const g = ac.createGain(); g.gain.value = mic ? 0.8 : 1.0; // keep your voice on top
    src.connect(g).connect(mixDest); mixNodes.push(src, g);
  }
  return mixDest.stream.getAudioTracks()[0];
}
function teardownMix() {
  mixNodes.forEach(n => { try { n.disconnect(); } catch { /* ignore */ } });
  mixNodes = [];
  if (mixDest) mixDest.stream.getTracks().forEach(t => t.stop());
  mixDest = null;
}

async function refreshDevices() {
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const cams = devs.filter(d => d.kind === 'videoinput');
    const phoneOpt = [['phone', '📱 Phone / iPhone over Wi-Fi']];
    fillSelect($('#camSelect'), cams, 'Default webcam', S.camId, phoneOpt);
    fillSelect($('#cam2Select'), cams, 'Default webcam', S.cam2Id, phoneOpt);
    fillSelect($('#micSelect'), devs.filter(d => d.kind === 'audioinput'), 'Default microphone', S.micId);
  } catch { /* ignore */ }
}
function fillSelect(sel, list, def, val, extra = []) {
  sel.innerHTML = '';
  const o0 = document.createElement('option'); o0.value = ''; o0.textContent = def; sel.appendChild(o0);
  for (const [v, t] of extra) {
    const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o);
  }
  list.forEach((d, i) => {
    if (d.deviceId === 'default' || d.deviceId === 'communications') return;
    const o = document.createElement('option');
    o.value = d.deviceId; o.textContent = d.label || `Device ${i + 1}`;
    sel.appendChild(o);
  });
  sel.value = [...sel.options].some(o => o.value === val) ? val : '';
}

// ------------------------------------------------------------------ recording
function pickMime() {
  const c = [
    ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'mp4'],
    ['video/mp4;codecs=avc1.640033,opus', 'mp4'],
    ['video/mp4;codecs=avc1,opus', 'mp4'],
    ['video/webm;codecs=h264,opus', 'webm'],
    ['video/webm;codecs=vp9,opus', 'webm'],
    ['video/webm;codecs=vp8,opus', 'webm'],
    ['video/webm', 'webm']
  ];
  for (const [mime, ext] of c) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return { mime: '', ext: 'webm' };
}

function elapsedMs() {
  if (!rec) return 0;
  const now = performance.now();
  return now - rec.start - rec.pausedMs - (rec.paused ? now - rec.pauseAt : 0);
}

async function startRecording() {
  if (rec || busy) return;
  if (!screenSrc) { toast('Pick a screen first'); return; }
  busy = true;
  setRecUI();
  try {
    // Shrink into the mini recorder: stays on screen + taskbar, hidden from the capture.
    document.body.classList.add('mini');
    edu.recordingMode();
    const n = parseInt(S.countdown, 10) || 0;
    for (let i = n; i > 0; i--) {
      $('#countdown').hidden = false;
      $('#countdown').textContent = i;
      await sleep(1000);
    }
    $('#countdown').hidden = true;

    const { mime, ext } = pickMime();
    // canvas.captureStream drops frames gracefully if the encoder falls behind,
    // so memory stays flat even on slow PCs.
    const vTrack = canvas.captureStream(P().fps).getVideoTracks()[0];
    try { vTrack.contentHint = 'detail'; } catch { /* ignore */ }
    const tracks = [vTrack];
    const a = buildMix();
    if (a) tracks.push(a);

    const recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType: mime || undefined,
      videoBitsPerSecond: P().bitrate,
      audioBitsPerSecond: 192000
    });
    await edu.recBegin({ ext });
    const r = { recorder, vTrack, ext, mime, chain: Promise.resolve(), start: performance.now(), paused: false, pausedMs: 0, pauseAt: 0, failed: false };
    recorder.ondataavailable = e => {
      if (!e.data || !e.data.size) return;
      r.chain = r.chain.then(async () => edu.recChunk(await e.data.arrayBuffer())).catch(err => {
        r.failed = true; console.error(err);
      });
    };
    recorder.onerror = e => { console.error(e); toast('Recorder error: ' + (e.error && e.error.message)); };
    recorder.start(1000);
    rec = r;
    console.log('[EduCast] recording', mime, P());
  } catch (e) {
    console.error(e);
    toast('Could not start recording: ' + e.message, 6000);
    $('#countdown').hidden = true;
    document.body.classList.remove('mini');
    edu.normalMode();
    teardownMix();
  } finally {
    busy = false;
    pushState();
    setRecUI();
  }
}

async function stopRecording() {
  if (!rec || busy) return;
  busy = true;
  const r = rec;
  const durationSec = elapsedMs() / 1000;
  rec = null;
  pushState();
  setRecUI();
  try {
    const stopped = new Promise(res => { r.recorder.onstop = res; });
    r.recorder.stop();
    await stopped;
    await r.chain;
    try { r.vTrack.stop(); } catch { /* ignore */ }
    teardownMix();
    document.body.classList.remove('mini');
    edu.normalMode();

    showExport();
    const res = await edu.recEnd({ outDir: S.outDir || '', format: S.exportFormat, durationSec, fps: P().fps });
    finishExport(res);
  } catch (e) {
    console.error(e);
    document.body.classList.remove('mini');
    edu.normalMode();
    $('#exportModal').hidden = true;
    toast('Saving failed: ' + e.message, 7000);
  } finally {
    busy = false;
    setRecUI();
  }
}

function togglePause() {
  if (!rec) return;
  const now = performance.now();
  if (rec.paused) {
    rec.pausedMs += now - rec.pauseAt;
    rec.paused = false;
    rec.recorder.resume();
  } else {
    rec.pauseAt = now;
    rec.paused = true;
    rec.recorder.pause();
  }
  pushState();
  setRecUI();
}

// ------------------------------------------------------------------ export modal
let lastFile = null;
edu.onExportProgress(p => { $('#exportBar').style.width = Math.round(p * 100) + '%'; });
function showExport(title = 'Saving your video… (making it play everywhere)') {
  $('#exportTitle').textContent = title;
  $('#exportBar').style.width = '3%';
  $('#exportPath').textContent = '';
  $('#exportNote').textContent = '';
  $('#exportActions').hidden = true;
  $('#exportModal').hidden = false;
}
function finishExport(res) {
  lastFile = res.file;
  $('#exportTitle').textContent = 'Saved ✓';
  $('#exportBar').style.width = '100%';
  $('#exportPath').textContent = res.file;
  $('#exportNote').textContent = res.note || '';
  $('#exportActions').hidden = false;
}
$('#revealBtn').onclick = () => lastFile && edu.reveal(lastFile);
$('#playBtn').onclick = () => lastFile && edu.openPath(lastFile);
$('#closeModal').onclick = () => { $('#exportModal').hidden = true; };

// ------------------------------------------------------------------ commands (buttons, hotkeys, control bar)
function zoomToggle() {
  const now = performance.now();
  if (S.zoomMode === 'off') { setSetting('zoomMode', 'manual'); zoomOn = true; }
  else if (S.zoomMode === 'manual') zoomOn = !zoomOn;
  else if (autoActive(now)) lastActivity = -1e9;
  else { lastClickPos = { x: cursor.x, y: cursor.y }; lastActivity = now + 1e9; } // hold until toggled off or next idle reset
  refreshQuick();
}

function handleCmd(cmd) {
  switch (cmd) {
    case 'toggle-record': rec ? stopRecording() : startRecording(); break;
    case 'stop': stopRecording(); break;
    case 'pause': togglePause(); break;
    case 'zoom-toggle': zoomToggle(); break;
    case 'zoom-in': setSetting('zoomLevel', Math.min(4, +(S.zoomLevel + 0.25).toFixed(2))); break;
    case 'zoom-out': setSetting('zoomLevel', Math.max(1.25, +(S.zoomLevel - 0.25).toFixed(2))); break;
    case 'spotlight': setSetting('spotlight', !S.spotlight); break;
    case 'lens': setSetting('lens', !S.lens); break;
    case 'scene-screen': setSetting('scene', 'screen'); break;
    case 'scene-cam1': setSetting('scene', 'cam1'); break;
    case 'scene-cam2': setSetting('scene', 'cam2'); break;
    case 'scene-split': setSetting('scene', 'split'); break;
  }
  pushState();
}
edu.onCmd(handleCmd);

function zoomActiveNow() {
  if (S.zoomMode === 'manual') return zoomOn;
  if (S.zoomMode === 'auto') return autoActive(performance.now());
  return false;
}

// Taskbar title shows the recording state, e.g. "● REC 02:14 — Mabrig EduCast".
function pushState() {
  let t = 'Mabrig EduCast';
  if (rec) t = (rec.paused ? '❚❚ PAUSED ' : '● REC ') + fmtTime(elapsedMs()) + ' — ' + t;
  else if (busy) t = 'Saving… — ' + t;
  if (document.title !== t) document.title = t;
}
setInterval(() => { pushState(); updateTimer(); refreshQuick(); }, 250);
setInterval(updatePhoneUI, 1000);

// ------------------------------------------------------------------ UI wiring
function setRecUI() {
  const btn = $('#recBtn');
  btn.classList.toggle('stop', !!rec);
  $('#recLabel').textContent = rec ? 'Stop & save' : busy ? 'Working…' : 'Start recording';
  btn.disabled = busy;
  $('#pauseBtn').disabled = !rec;
  $('#pauseBtn').textContent = rec && rec.paused ? 'Resume' : 'Pause';
  const b = $('#liveBadge');
  b.className = 'badge' + (rec ? (rec.paused ? ' paused' : ' live') : '');
  b.textContent = rec ? (rec.paused ? 'PAUSED' : '● REC') : 'PREVIEW';
}
function updateTimer() { $('#timer').textContent = fmtTime(elapsedMs()); }
function updateStat() {
  const el = $('#srcStat');
  if (!screenSrc) { el.textContent = 'No source'; return; }
  const p = P();
  el.textContent = `${screenSrc.width}×${screenSrc.height} → ${p.w}×${p.h} · ${fpsCounter.fps || p.fps} fps · ${Math.round(p.bitrate / 1e6)} Mbps`;
}
function refreshQuick() {
  $('#qZoom').classList.toggle('on', zoomActiveNow());
  $('#qZoom').textContent = `🔍 Zoom ${S.zoomLevel}×`;
  $('#qSpot').classList.toggle('on', S.spotlight);
  $('#qLens').classList.toggle('on', S.lens);
}

function setSetting(k, v) {
  S[k] = v; save();
  syncUI();
  onSettingChanged(k);
}

function onSettingChanged(k) {
  switch (k) {
    case 'preset':
      if (rec) { toast('Quality changes apply to the next recording'); break; }
      applyPreset();
      if (S.preset === 'shorts' && S.framing !== 'fill') setSetting('framing', 'fill');
      break;
    case 'cam': case 'camId': startCamSlot(1); break;
    case 'cam2': case 'cam2Id': startCamSlot(2); break;
    case 'scene': {
      const need = { cam1: [1], cam2: [2], split: [1, 2] }[S.scene];
      if (need && !need.some(camReady)) toast(S.scene === 'split' ? 'Turn on Camera 1 and Camera 2 first' : `Camera ${need[0]} is not on yet — showing the screen`);
      break;
    }
    case 'mic': case 'micId': case 'noiseSuppression': if (!rec) startMic(); else toast('Audio changes apply to the next recording'); break;
    case 'systemAudio': if (srcInfo && !rec) useSource(srcInfo); break;
    case 'zoomMode': zoomOn = false; lastActivity = -1e9; break;
    case 'frame': case 'bg': bgCache.key = ''; break;
  }
  refreshQuick();
}

function syncUI() {
  $$('[data-k]').forEach(el => {
    const k = el.dataset.k;
    if (el.type === 'checkbox') el.checked = !!S[k];
    else if (document.activeElement !== el) el.value = S[k];
  });
  $$('output[data-for]').forEach(o => { o.textContent = S[o.dataset.for] + (o.dataset.suffix || ''); });
  $$('[data-seg]').forEach(seg => {
    const k = seg.dataset.seg;
    $$('button', seg).forEach(b => b.classList.toggle('on', String(S[k]) === b.dataset.v));
  });
  $$('[data-show]').forEach(el => {
    const [k, v] = el.dataset.show.split('=');
    el.hidden = String(S[k]) !== v;
  });
  $('#outDirLabel').textContent = S.outDir || INFO.outDir || '';
}

function bindUI() {
  $$('[data-k]').forEach(el => {
    const k = el.dataset.k;
    const evt = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
    el.addEventListener(evt, () => {
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (typeof DEFAULTS[k] === 'number') v = parseFloat(el.value);
      else v = el.value;
      setSetting(k, v);
    });
  });
  $$('[data-seg]').forEach(seg => {
    seg.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) setSetting(seg.dataset.seg, b.dataset.v);
    });
  });
  $$('[data-cmd]').forEach(b => b.addEventListener('click', () => handleCmd(b.dataset.cmd)));
  $('#recBtn').onclick = () => (rec ? stopRecording() : startRecording());
  $('#pauseBtn').onclick = togglePause;
  $('#refreshSources').onclick = loadSources;
  $('#connectPhone').onclick = () => {
    phone.forced = true;
    if (!phoneInUse()) {
      if (!S.cam2 || S.cam2Id === 'phone') { setSetting('cam2Id', 'phone'); setSetting('cam2', true); }
      else if (!S.cam) { setSetting('camId', 'phone'); setSetting('cam', true); }
    }
    startPhoneLink();
  };
  $('#convertBtn').onclick = async () => {
    if (rec || busy) { toast('Finish recording first'); return; }
    let files = [];
    try { files = await edu.convertPick(); } catch (e) { toast(e.message, 5000); return; }
    if (!files.length) return;
    busy = true; setRecUI();
    const outs = [];
    for (let n = 0; n < files.length; n++) {
      showExport(files.length > 1 ? `Converting video ${n + 1} of ${files.length}…` : 'Converting video…');
      try { outs.push(await edu.convertRun(files[n])); }
      catch (e) { console.error(e); toast('Could not convert ' + files[n].split(/[\\/]/).pop(), 6000); }
    }
    busy = false; setRecUI();
    if (outs.length) {
      finishExport({ file: outs[outs.length - 1], note: outs.length > 1 ? `${outs.length} videos converted — saved next to the originals as “(compatible).mp4”.` : 'Saved next to the original as “(compatible).mp4”.' });
    } else $('#exportModal').hidden = true;
  };
  $('#pickFolder').onclick = async () => {
    const d = await edu.chooseFolder();
    if (d) setSetting('outDir', d);
  };
}

function renderChips() {
  const chips = [];
  chips.push(INFO.hooks ? ['ok', 'Click & key overlays'] : ['bad', 'Overlays need uiohook-napi']);
  chips.push(INFO.ffmpeg ? ['ok', 'MP4 export'] : ['bad', 'ffmpeg missing']);
  $('#chips').innerHTML = chips.map(([c, t]) => `<span class="chip ${c}">${t}</span>`).join('');
  $('#hookWarn').hidden = INFO.hooks;
  $('#sysAudioRow').hidden = INFO.platform !== 'win32';
}

// ------------------------------------------------------------------ boot
(async function boot() {
  try { INFO = await edu.info(); } catch { /* defaults */ }
  if (S.preset === 'shorts') S.framing = 'fill';
  S.scene = 'screen';   // always open on the screen scene
  renderChips();
  bindUI();
  syncUI();
  applyPreset();
  setRecUI();
  refreshQuick();
  refreshDevices();
  loadSources();
  if (S.mic) startMic();
  if (S.cam) startCamSlot(1);
  if (S.cam2) startCamSlot(2);
  updatePhoneUI();
  new ResizeObserver(fitCanvas).observe($('#previewWrap'));
})();
