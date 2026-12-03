// Sermon → Shorts: find the strongest moments in a long video and turn each
// into a vertical Short with word-by-word captions, a hook title, a progress
// bar and a face-following crop. Everything runs offline on this PC.
import fs from 'node:fs';
import path from 'node:path';
import { analyze, probe, runFFmpeg, tmpFile, filterPath } from './ffmpeg.js';
import { transcribeWords, wordsToCues, buildAssDoc } from './subtitles.js';
import { trackFaces, planCrop, cropFilter } from './reframe.js';
import { voiceFilter } from './enhance.js';
import { LOOKS, TEXT_STYLES } from './looks.js';

const r3 = (n) => Math.round(n * 1000) / 1000;
const clean = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, '');

// ---------------------------------------------------------------- scoring data
const CONJ = new Set(['and', 'but', 'so', 'or', 'because', 'cause', 'then', 'also', 'which', 'that', 'um', 'uh', 'er', 'ah', 'like', 'yeah', 'okay', 'ok']);
const HOOK_START = ['listen', 'if you', 'the reason', "here's", 'here is', 'this is why', 'never', 'stop', "don't", 'do not', 'how', 'what', 'why', 'the secret',
  'i tell you', 'let me tell you', 'nobody', 'everybody', 'you need', 'you must', 'you will', "you're", 'you are', 'the truth', 'there is', "there's", 'imagine',
  'the problem', 'the day', 'one thing', 'god', 'jesus', 'the bible', 'the devil', 'the enemy', 'i want you', 'many people', 'most people', 'some of you', 'every'];
/** Service logistics that make poor Shorts. */
const HOUSEKEEPING = /\b(announcements?|offering|offertory|ushers?|tithes?|be seated|bow (our|your) heads|benediction|choir (will|is)|rehears|(youth|church|prayer) meeting|good morning|good evening|welcome (to|everyone)|open (your|our) bibles?|turn (with me )?to (the book|chapter|page)|(read|reading|start) (from|at) verse|let us read|let's read|drive safely|parking|next (sunday|week)|subscribe|like and share|thank you for (coming|watching|joining))\b/i;

/** Words that tend to carry a Short: faith, conviction, transformation, urgency. */
export const POWER_WORDS = {
  faith: '#Faith', fire: '#Fire', power: '#Power', god: '#God', jesus: '#Jesus', christ: '#Jesus', lord: '#God', holy: '#HolySpirit', spirit: '#HolySpirit',
  prayer: '#Prayer', pray: '#Prayer', praying: '#Prayer', breakthrough: '#Breakthrough', miracle: '#Miracles', miracles: '#Miracles', destiny: '#Destiny',
  blessing: '#Blessing', blessed: '#Blessing', enemy: '#SpiritualWarfare', devil: '#SpiritualWarfare', satan: '#SpiritualWarfare', victory: '#Victory',
  heaven: '#Heaven', love: '#Love', truth: '#Truth', purpose: '#Purpose', never: '', always: '', must: '', secret: '', today: '', now: '', money: '#Money',
  success: '#Success', fear: '#Fear', life: '#Life', heal: '#Healing', healing: '#Healing', healed: '#Healing', free: '#Freedom', freedom: '#Freedom',
  grace: '#Grace', glory: '#Glory', anointing: '#Anointing', kingdom: '#Kingdom', word: '#WordOfGod', believe: '#Faith', change: '', everything: '',
  nothing: '', impossible: '', hope: '#Hope', peace: '#Peace', mercy: '#Mercy', salvation: '#Salvation', saved: '#Salvation', sin: '', repent: '#Repentance',
  worship: '#Worship', revival: '#Revival', fasting: '#Fasting', wisdom: '#Wisdom', vision: '#Vision', dream: '', dreams: '', marriage: '#Marriage',
  family: '#Family', children: '', battle: '#SpiritualWarfare', war: '#SpiritualWarfare', chains: '#Freedom', broken: '', pain: '', tears: '', cry: '',
  stronger: '', strength: '#Strength', courage: '#Courage', mountain: '', storm: '', season: '', promise: '#GodsPromises', promises: '#GodsPromises',
  amen: '', hallelujah: '#Hallelujah', burning: '#Fire', burn: '#Fire',
};

/** Split timed words into sentences (punctuation or a long pause). */
export function sentences(words, { pause = 0.8, maxLen = 25 } = {}) {
  const out = [];
  let cur = [];
  const push = () => { if (cur.length) out.push({ start: cur[0].start, end: cur[cur.length - 1].end, words: cur, text: cur.map((w) => w.text).join(' ') }); cur = []; };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    if (!next || /[.!?]["')\]]?$/.test(w.text) || next.start - w.end > pause || w.end - cur[0].start > maxLen) push();
  });
  return out;
}

/**
 * Loudness per window (RMS dB) for the whole file — passion peaks in preaching are a strong signal.
 * @returns {Promise<{step:number, db:number[]}>}
 */
export async function audioEnergy(file, { step = 0.5, signal } = {}) {
  const sr = 8000, n = Math.round(sr * step);
  const log = await analyze(['-i', file, '-vn', '-af', `aresample=${sr},aformat=channel_layouts=mono,asetnsamples=n=${n}:p=0,astats=metadata=1:reset=1:measure_overall=RMS_level:measure_perchannel=none,ametadata=print:key=lavfi.astats.Overall.RMS_level`, '-f', 'null', '-'], { signal });
  const db = [];
  for (const m of log.matchAll(/RMS_level=(-?[\d.]+|-inf|inf|nan)/g)) db.push(/inf|nan/.test(m[1]) ? -90 : Math.max(-90, Number(m[1])));
  return { step, db };
}

function energyStats(energy, a, b) {
  if (!energy?.db?.length) return null;
  const i0 = Math.floor(a / energy.step), i1 = Math.max(i0 + 1, Math.ceil(b / energy.step));
  const seg = energy.db.slice(i0, i1).filter((x) => x > -80);
  if (!seg.length) return null;
  const mean = seg.reduce((s, x) => s + x, 0) / seg.length;
  const peak = [...seg].sort((x, y) => y - x)[Math.floor(seg.length * 0.1)] ?? mean;
  return { mean, peak };
}

/** Score one candidate window. Returns 0..100 and the human reasons behind it. */
export function scoreWindow(sents, { energy, baseline, target = 45 } = {}) {
  const words = sents.flatMap((s) => s.words);
  const start = sents[0].start, end = sents[sents.length - 1].end, dur = end - start;
  const reasons = [];
  let s = 50;

  // 1) Hook: the first sentence decides whether people keep watching
  const first = sents[0].text.toLowerCase().replace(/^[^\p{L}]+/u, '');
  const firstWord = clean(sents[0].words[0].text);
  if (/\?["')]?$/.test(sents[0].text)) { s += 9; reasons.push('Opens with a question'); }
  if (HOOK_START.some((h) => first.startsWith(h))) { s += 8; reasons.push('Strong hook'); }
  if (/\b(you|your|you're)\b/.test(sents[0].text.toLowerCase().split(/\s+/).slice(0, 10).join(' '))) { s += 4; if (!reasons.includes('Strong hook')) reasons.push('Talks to the viewer'); }
  if (/\b\d+\b|\b(one|two|three|five|seven|ten)\b/i.test(sents[0].text)) s += 2;
  if (CONJ.has(firstWord)) { s -= 10; }

  // 1b) Housekeeping (announcements, offering, "please be seated") is never a Short
  const chores = sents.filter((x) => HOUSEKEEPING.test(x.text)).length;
  s -= Math.min(30, chores * 10);

  // 2) Message: density of words that carry weight
  const hits = words.filter((w) => clean(w.text) in POWER_WORDS).length;
  const density = hits / Math.max(1, words.length);
  s += Math.min(14, density * 140);
  if (density > 0.06) reasons.push('Powerful message');

  // 3) Delivery: pace and pauses
  const wps = words.length / Math.max(1, dur);
  if (wps >= 2.1 && wps <= 4) s += 5; else if (wps < 1.5) s -= 8;
  let dead = 0;
  for (let i = 1; i < words.length; i++) dead += Math.max(0, words[i].start - words[i - 1].end - 0.7);
  s -= Math.min(12, (dead / dur) * 60);

  // 4) Energy: louder than the speaker's usual level = passion
  const e = energyStats(energy, start, end);
  if (e && baseline != null) {
    const lift = e.mean - baseline;
    s += Math.max(-6, Math.min(12, lift * 2.2));
    if (lift > 2.5) reasons.push('High-energy delivery');
  }

  // 5) Ending: lands on a complete thought, doesn't trail into filler
  const last = sents[sents.length - 1];
  const lastText = last.text;
  if (/[.!]["')]?$/.test(lastText)) s += 3;
  if (/\b(amen|hallelujah)\b/i.test(lastText)) { s += 5; reasons.push('Strong ending'); }
  if (sents.slice(0, -1).some((x) => /\b(amen|hallelujah)[.!]*$/i.test(x.text))) s -= 7; // ran past the climax
  if (/\b(um+|uh+|er+)\b/i.test(lastText) || CONJ.has(clean(last.words[0].text))) s -= 4;
  const le = energyStats(energy, last.start, last.end);
  if (le && e && sents.length > 1 && le.mean < e.mean - 4) s -= 5; // energy falls away at the end

  // 6) Length close to the target
  s -= Math.min(8, Math.abs(dur - target) / 4);
  return { score: Math.max(1, Math.min(99, Math.round(s))), reasons: reasons.slice(0, 3) };
}

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
const titleCase = (t) => t.replace(/[\p{L}']+/gu, (w, off) => (off > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase()
  : w === 'I' || /^[A-Z]{2,}$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()));

/** A short, punchy title from the clip's best sentence. */
export function makeTitle(sents) {
  const pick = sents.slice(0, 3).map((x) => ({ x, sc: (/\?$/.test(x.text) ? 3 : 0) + (HOOK_START.some((h) => x.text.toLowerCase().startsWith(h)) ? 2 : 0) + x.words.filter((w) => clean(w.text) in POWER_WORDS).length - (CONJ.has(clean(x.words[0].text)) ? 3 : 0) - (HOUSEKEEPING.test(x.text) ? 6 : 0) }))
    .sort((a, b) => b.sc - a.sc)[0].x;
  let words = pick.words.map((w) => w.text).filter((w, i) => !(i === 0 && CONJ.has(clean(w))));
  let t = words.join(' ').replace(/\s+([,.!?])/g, '$1').replace(/^[^\p{L}\p{N}"]+/u, '');
  if (t.length > 58) { t = t.slice(0, 58).replace(/\s+\S*$/, ''); t = t.replace(/[,;:\-–]$/, '') + '…'; }
  return titleCase(t.replace(/[.,;:]$/, ''));
}

export function makeHashtags(words, extra = []) {
  const count = {};
  for (const w of words) { const tag = POWER_WORDS[clean(w.text)]; if (tag) count[tag] = (count[tag] || 0) + 1; }
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
  return [...new Set(['#Shorts', ...top, ...extra.map((x) => (x.startsWith('#') ? x : `#${x}`))])].slice(0, 8);
}

/**
 * Choose the best non-overlapping moments.
 * @param {Array} words   timed words from transcribeWords()
 * @param {object} o      { count, minLen, maxLen, energy, hashtags }
 */
export function findMoments(words, { count = 5, minLen = 25, maxLen = 60, energy, hashtags = [], minScore = 40 } = {}) {
  const sents = sentences(words);
  if (!sents.length) return [];
  const target = Math.min(maxLen, Math.max(minLen, (minLen + maxLen) / 2));
  let baseline = null;
  if (energy?.db?.length) {
    const sp = sents.map((x) => energyStats(energy, x.start, x.end)?.mean).filter((x) => x != null).sort((a, b) => a - b);
    baseline = sp.length ? sp[Math.floor(sp.length / 2)] : null;
  }
  const cands = [];
  for (let i = 0; i < sents.length; i++) {
    for (let j = i; j < sents.length; j++) {
      const dur = sents[j].end - sents[i].start;
      if (dur > maxLen) break;
      if (dur < minLen) continue;
      const win = sents.slice(i, j + 1);
      cands.push({ i, j, start: sents[i].start, end: sents[j].end, ...scoreWindow(win, { energy, baseline, target }) });
    }
  }
  // a short video can be shorter than minLen: offer it whole
  if (!cands.length) cands.push({ i: 0, j: sents.length - 1, start: sents[0].start, end: sents[sents.length - 1].end, ...scoreWindow(sents, { energy, baseline, target }) });
  cands.sort((a, b) => b.score - a.score || (a.end - a.start) - (b.end - b.start));
  const chosen = [];
  const floor = Math.max(minScore, (cands[0]?.score ?? 0) * 0.45); // don't pad the list with weak moments
  for (const c of cands) {
    if (chosen.length >= count) break;
    if (chosen.length && c.score < floor) break;
    if (chosen.some((x) => c.start < x.end + 1 && c.end > x.start - 1)) continue;
    chosen.push(c);
  }
  return chosen.map((c, k) => {
    const win = sents.slice(c.i, c.j + 1);
    const ws = win.flatMap((x) => x.words);
    return {
      id: `m${k + 1}-${Math.round(c.start * 10)}`,
      start: r3(Math.max(0, c.start - 0.15)), end: r3(c.end + 0.35),
      score: c.score, reasons: c.reasons,
      title: makeTitle(win), hashtags: makeHashtags(ws, hashtags),
      text: ws.map((w) => w.text).join(' '),
    };
  });
}

// ---------------------------------------------------------------- jump cuts

/** Source ranges to keep inside [start,end]: speech, with long pauses removed. */
export function keepRanges(words, start, end, { maxPause = 0.55, pad = 0.12 } = {}) {
  const ws = words.filter((w) => w.end > start && w.start < end);
  if (!ws.length) return [{ start, end }];
  const ranges = [];
  let cur = { start, end: Math.min(end, ws[0].end + pad) };
  for (let i = 1; i < ws.length; i++) {
    const gap = ws[i].start - ws[i - 1].end;
    if (gap > maxPause) { ranges.push(cur); cur = { start: Math.max(cur.end, ws[i].start - pad), end: ws[i].end + pad }; }
    else cur.end = Math.min(end, ws[i].end + pad);
  }
  cur.end = end;
  ranges.push(cur);
  return ranges.filter((r) => r.end - r.start > 0.05).map((r) => ({ start: r3(r.start), end: r3(r.end) }));
}

/** Map a source time to output time for a list of kept ranges (null if it was cut). */
export function mapTime(ranges, t) {
  let acc = 0;
  for (const r of ranges) {
    if (t < r.start) return null;
    if (t <= r.end) return acc + (t - r.start);
    acc += r.end - r.start;
  }
  return null;
}

// ---------------------------------------------------------------- render

export const SHORT_DEFAULTS = {
  captions: 'fire', // karaoke look, or 'none'
  framing: 'face', // 'face' | 'center' | 'blur'
  hook: true, hookSeconds: 3.5,
  progress: true, progressColor: '#F97316',
  captionSize: 92,
  jumpCuts: true,
  enhance: true,
  look: 'none',
  preset: 'high', // 'high' 1080x1920 | 'whatsapp' 720x1280
  gpu: false,
};

/**
 * Build the FFmpeg job for one Short. Pure apart from writing small temp files.
 * @param {object} src   probe() info of the source
 * @param {object} m     { start, end, title }
 * @param {Array}  words source-time words
 * @param {object} o     SHORT_DEFAULTS + { plan, watermark }
 */
export function buildShort(src, m, words, out, o = {}) {
  o = { ...SHORT_DEFAULTS, ...o };
  const W = o.preset === 'whatsapp' ? 720 : 1080, H = o.preset === 'whatsapp' ? 1280 : 1920;
  const ranges = o.jumpCuts ? keepRanges(words, m.start, m.end) : [{ start: m.start, end: m.end }];
  const total = r3(ranges.reduce((a, r) => a + r.end - r.start, 0));
  const temps = [];
  const f = [];
  const inputs = ['-ss', String(m.start), '-t', String(r3(m.end - m.start + 0.05)), '-i', src.path];

  // ---- cut & join (times relative to m.start because of input seeking) ----
  if (ranges.length === 1 && Math.abs(ranges[0].start - m.start) < 1e-3) {
    f.push(`[0:v]trim=duration=${total},setpts=PTS-STARTPTS[vcat]`);
    f.push(src.hasAudio ? `[0:a]atrim=duration=${total},asetpts=PTS-STARTPTS[acat]` : `anullsrc=r=48000:cl=stereo,atrim=duration=${total}[acat]`);
  } else {
    // jump cuts in a single pass: keep only frames/samples inside the ranges, then re-time them
    const keep = ranges.map((r) => `between(t,${r3(r.start - m.start)},${r3(r.end - m.start)})`).join('+');
    f.push(`[0:v]fps=30,select='${keep}',setpts=N/30/TB[vcat]`);
    f.push(src.hasAudio ? `[0:a]aformat=sample_rates=48000,aselect='${keep}',asetpts=N/SR/TB,atrim=duration=${total}[acat]` : `anullsrc=r=48000:cl=stereo,atrim=duration=${total}[acat]`);
  }

  // ---- framing (the colour look is applied before upscaling: ~3x fewer pixels) ----
  const lookF = o.look && LOOKS[o.look]?.ffmpeg ? `${LOOKS[o.look].ffmpeg},` : '';
  const vertical = src.width / src.height <= 9 / 16 + 0.01;
  let frame;
  if (vertical) frame = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},${lookF}null`;
  else if (o.framing === 'blur') {
    frame = null;
    f.push(`[vcat]${lookF}split=2[vb][vf]`, `[vb]scale=${W / 4}:${H / 4}:force_original_aspect_ratio=increase,crop=${W / 4}:${H / 4},boxblur=10:2,scale=${W}:${H},eq=brightness=-0.1[vbg]`,
      `[vf]scale=${W}:${H}:force_original_aspect_ratio=decrease[vfg]`, `[vbg][vfg]overlay=(W-w)/2:(H-h)/2,setsar=1[vframed]`);
  } else if (o.framing === 'face' && o.plan) frame = `${cropFilter(o.plan)},${lookF}scale=${W}:${H}`;
  else {
    const cw = Math.round((src.height * 9) / 16 / 2) * 2;
    frame = `crop=w=${cw}:h=${Math.round(src.height / 2) * 2}:x=(iw-${cw})/2:y=0,${lookF}scale=${W}:${H}`;
  }
  if (frame) f.push(`[vcat]${frame},setsar=1[vframed]`);

  // ---- captions + hook title (one ASS document) ----
  const post = ['fps=30', 'format=yuv420p'];
  const cueWords = words.filter((w) => w.start >= m.start - 0.01 && w.end <= m.end + 0.4)
    .map((w) => {
      const s = mapTime(ranges, w.start) ?? mapTime(ranges, w.end);
      if (s == null) return null;
      const e = mapTime(ranges, w.end) ?? s + (w.end - w.start);
      return { text: w.text, start: r3(s), end: r3(Math.max(e, s + 0.05)) };
    }).filter(Boolean);
  const cues = o.captions && o.captions !== 'none' ? wordsToCues(cueWords, { maxChars: 22, maxWords: 3, gap: 0.5 }) : [];
  const texts = o.hook && m.title ? [{ text: m.title, start: 0, end: Math.min(o.hookSeconds, total), style: 'hook', position: 'top', animation: 'pop' }] : [];
  if (cues.length || texts.length) {
    const ass = tmpFile('.ass');
    fs.writeFileSync(ass, buildAssDoc(W, H, { cues, subStyle: { karaoke: o.captions, marginV: 0.27, size: o.captionSize || 92 }, texts, textStyles: TEXT_STYLES, total }), 'utf8');
    temps.push(ass);
    const fontsDir = process.platform === 'win32' ? ':fontsdir=' + filterPath('C:/Windows/Fonts') : '';
    post.push(`subtitles=${filterPath(ass)}${fontsDir}`);
  }
  f.push(`[vframed]${post.join(',')}[vtxt]`);
  let vLast = 'vtxt';

  // ---- progress bar (retention trick) ----
  if (o.progress) {
    const bh = Math.round(H / 160);
    f.push(`color=c=${o.progressColor.replace('#', '0x')}:s=${W}x${bh}:r=30:d=${total}[bar]`);
    f.push(`[${vLast}][bar]overlay=x='-w+w*t/${total}':y=0:eof_action=pass[vbar]`);
    vLast = 'vbar';
  }

  // ---- logo ----
  if (o.watermark?.path) {
    inputs.push('-loop', '1', '-i', o.watermark.path);
    const mm = Math.round(W * 0.05);
    f.push(`[1:v]scale=${Math.round(W * (o.watermark.scale || 0.16))}:-1,format=rgba,colorchannelmixer=aa=${o.watermark.opacity ?? 0.85}[wm]`);
    f.push(`[${vLast}][wm]overlay=W-w-${mm}:${Math.round(H * 0.035)}:shortest=1[vwm]`);
    vLast = 'vwm';
  }

  // ---- audio ----
  const ach = ['aformat=sample_rates=48000:channel_layouts=stereo'];
  if (o.enhance && src.hasAudio) ach.push(voiceFilter());
  ach.push('loudnorm=I=-14:TP=-1.5:LRA=11', 'aresample=48000');
  f.push(`[acat]${ach.join(',')}[afinal]`);

  const script = tmpFile('.ffgraph');
  fs.writeFileSync(script, f.join(';\n'), 'utf8');
  temps.push(script);
  const crf = o.preset === 'whatsapp' ? 26 : 20;
  const venc = o.gpu ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', String(crf), '-b:v', '0'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf)];
  const args = [...inputs, '-filter_complex_script', script, '-map', `[${vLast}]`, '-map', '[afinal]', ...venc, '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', o.preset === 'whatsapp' ? '128k' : '192k', '-ar', '48000', '-t', String(total), '-movflags', '+faststart', out];
  return { args, duration: total, temps, ranges, cues, width: W, height: H, graph: f };
}

/** Track the speaker inside a moment and plan the crop in output time. */
async function planForMoment(src, m, ranges, { onProgress, signal } = {}) {
  const track = await trackFaces(src.path, { start: m.start, end: m.end, fps: 3, onProgress, signal });
  if (!track) return null;
  const mapped = track.map((p) => ({ ...p, t: mapTime(ranges, p.t) })).filter((p) => p.t != null);
  return planCrop(mapped, { srcW: src.width, srcH: src.height, duration: ranges.reduce((a, r) => a + r.end - r.start, 0) });
}

const safeName = (s) => (s || 'Short').replace(/[^\p{L}\p{N} \-_.]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Short';

/** Render one Short (and its caption .txt next to it). */
export async function renderShort(file, m, words, out, o = {}) {
  const src = await probe(file);
  if (!src.hasVideo) throw new Error('This file has no video.');
  o = { ...SHORT_DEFAULTS, ...o };
  const ranges = o.jumpCuts ? keepRanges(words, m.start, m.end) : [{ start: m.start, end: m.end }];
  let plan = null, followed = false;
  if (o.framing === 'face' && src.width / src.height > 9 / 16 + 0.01) {
    plan = await planForMoment(src, m, ranges, { signal: o.signal, onProgress: (p) => o.onProgress?.(p * 0.25) });
    followed = !!plan;
  }
  const job = buildShort(src, m, words, out, { ...o, plan });
  try {
    await runFFmpeg(job.args, { duration: job.duration, signal: o.signal, onProgress: (p) => o.onProgress?.((o.framing === 'face' ? 0.25 : 0) + p * (o.framing === 'face' ? 0.75 : 1)) });
  } finally {
    for (const t of job.temps) fs.rm(t, { force: true }, () => {});
  }
  const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const said = m.text || words.filter((w) => w.start >= m.start && w.end <= m.end + 0.4).map((w) => w.text).join(' ');
  const txt = [m.title || '', '', `${said.slice(0, 180)}${said.length > 180 ? '…' : ''}`, '', (m.hashtags?.length ? m.hashtags : ['#Shorts']).join(' '), '',
    `— From ${src.name} at ${fmtT(m.start)}–${fmtT(m.end)} · Viral score ${m.score ?? '-'} · Made with Mabrig AI Video Suite`].join('\n');
  fs.writeFileSync(out.replace(/\.mp4$/i, '.txt'), txt, 'utf8');
  return { out, duration: job.duration, followedFace: followed, cuts: ranges.length - 1 };
}

/**
 * Step 1 of the workflow: transcribe (word timings) + measure energy + pick moments.
 * @returns {Promise<{words, moments, duration}>}
 */
export async function findShorts(file, o = {}) {
  const info = await probe(file);
  if (!info.hasAudio) throw new Error('This video has no audio, so there is no speech to find moments in.');
  const words = o.words?.length ? o.words : await transcribeWords(file, { model: o.model || 'base', language: o.language || 'auto', whisperPath: o.whisperPath, signal: o.signal,
    onProgress: (p) => o.onProgress?.(p * 0.85, 'Listening to the whole video…') });
  if (words.length < 8) throw new Error('Not enough speech was found in this video to make Shorts.');
  o.onProgress?.(0.87, 'Measuring energy…');
  const energy = await audioEnergy(file, { signal: o.signal }).catch(() => null);
  o.onProgress?.(0.97, 'Picking the strongest moments…');
  const moments = findMoments(words, { count: o.count || 5, minLen: o.minLen || 25, maxLen: o.maxLen || 60, energy, hashtags: o.hashtags || [] });
  o.onProgress?.(1);
  return { words, moments, duration: info.duration };
}

/** Step 2: render every selected moment into outDir. */
export async function exportShorts(file, moments, words, o = {}) {
  const outDir = o.outDir || path.dirname(file);
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];
  for (let k = 0; k < moments.length; k++) {
    const m = moments[k];
    const out = path.join(outDir, `${String(k + 1).padStart(2, '0')} - ${safeName(m.title)}.mp4`);
    o.onProgress?.(k / moments.length, `Short ${k + 1} of ${moments.length}: ${m.title}`);
    const r = await renderShort(file, m, words, out, { ...o, onProgress: (p) => o.onProgress?.((k + p) / moments.length, `Short ${k + 1} of ${moments.length}: ${m.title}`) });
    results.push({ ...r, id: m.id, title: m.title });
  }
  o.onProgress?.(1);
  return { outDir, results };
}
