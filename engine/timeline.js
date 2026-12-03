// Pure timeline maths shared by the UI and the renderer (no Node imports).

export const clipDuration = (c) => Math.max(0.05, ((c.out ?? c.info?.duration ?? 5) - (c.in || 0)) / (c.speed || 1));

/** Start time of every clip on the timeline, accounting for transition overlaps. */
export function layout(clips = []) {
  const out = [];
  let total = 0;
  clips.forEach((c, i) => {
    const D = clipDuration(c);
    if (i === 0) { out.push({ start: 0, dur: D, overlap: 0 }); total = D; return; }
    const prev = clips[i - 1];
    const t = prev.transition;
    let td = 0;
    if (t && t.type && t.type !== 'none' && (t.duration || 0) > 0) {
      td = Math.min(t.duration, clipDuration(prev) / 2, D / 2, total / 2);
    }
    out.push({ start: total - td, dur: D, overlap: td });
    total = total - td + D;
  });
  return { items: out, total };
}

/** Which clip is under timeline time t, and the matching time inside its source file. */
export function locate(clips, t) {
  const { items, total } = layout(clips);
  if (!clips.length) return null;
  const tt = Math.max(0, Math.min(t, total - 1e-3));
  for (let i = items.length - 1; i >= 0; i--) {
    if (tt >= items[i].start - 1e-6) {
      const c = clips[i];
      return { index: i, clip: c, local: (c.in || 0) + (tt - items[i].start) * (c.speed || 1), start: items[i].start, dur: items[i].dur };
    }
  }
  return null;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

export function newProject() {
  return {
    version: 1,
    name: 'Untitled Project',
    aspect: '16:9',
    fps: 30,
    fit: 'blur',
    look: 'none',
    letterbox: false,
    fadeIn: 0,
    fadeOut: 0,
    normalize: true,
    clips: [],
    texts: [],
    music: [],
    subtitles: { burn: true, cues: [], style: { size: 56, color: '#FFFFFF', box: true, uppercase: false } },
    watermark: null,
  };
}

export const fmt = (s = 0) => {
  s = Math.max(0, s);
  const m = Math.floor(s / 60), sec = Math.floor(s % 60), cs = Math.floor((s % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};
