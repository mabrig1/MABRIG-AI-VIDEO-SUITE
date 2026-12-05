// Mabrig auto-edit (FFmpeg silencedetect) vs auto-editor on the same files: time to a cut list, and agreement.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { detectSpeech } from '../../engine/autoedit.js';

const files = process.argv.slice(2);
const kept = (segs) => segs.reduce((a, s) => a + s.end - s.start, 0);
const overlap = (a, b) => { let t = 0; for (const x of a) for (const y of b) t += Math.max(0, Math.min(x.end, y.end) - Math.max(x.start, y.start)); return t; };
const rows = [];
for (const f of files) {
  let t = performance.now();
  const m = await detectSpeech(f);
  const mabrigS = (performance.now() - t) / 1000;
  const mSegs = m.segments;
  t = performance.now();
  const out = f.replace(/\.mp4$/, '') + '_ae.v3';
  execFileSync('auto-editor', [f, '--export', 'v3', '-o', out, '--no-open'], { stdio: 'pipe' });
  const aeS = (performance.now() - t) / 1000;
  const tl = JSON.parse(fs.readFileSync(out, 'utf8'));
  const tb = eval(String(tl.timebase || '30/1').replace(':', '/'));
  const clips = (tl.v?.[0] || tl.a?.[0] || []);
  const aSegs = clips.map((c) => ({ start: c.offset / tb, end: (c.offset + c.dur) / tb }));
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
  const ov = overlap(mSegs, aSegs), km = kept(mSegs), ka = kept(aSegs);
  let truth = null; try { truth = JSON.parse(fs.readFileSync(f + '.truth.json', 'utf8')); } catch {}
  const score = (segs) => { if (!truth) return null; const sp = truth.filter((x) => x.type === 'speech'), pa = truth.filter((x) => x.type === 'pause' && x.end - x.start >= 0.5);
    return { speechKeptPct: +(100 * overlap(segs, sp) / kept(sp)).toFixed(1), longPauseRemovedPct: +(100 * (1 - overlap(segs, pa) / kept(pa))).toFixed(1) }; };
  rows.push({ file: f.split('/').pop(), minutes: +(dur / 60).toFixed(1), mabrigS: +mabrigS.toFixed(2), autoEditorS: +aeS.toFixed(2),
    mabrigKeptPct: +(100 * km / dur).toFixed(1), autoEditorKeptPct: +(100 * ka / dur).toFixed(1),
    agreementPct: +(100 * (dur - (km + ka - 2 * ov)) / dur).toFixed(1), mabrigSegs: mSegs.length, autoEditorSegs: aSegs.length, mabrig: score(mSegs), autoEditor: score(aSegs) });
}
console.log(JSON.stringify(rows, null, 1));
