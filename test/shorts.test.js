// Sermon → Shorts tests: word timings, word-by-word captions, moment scoring,
// jump cuts, the reframe "camera operator", and real FFmpeg renders of Shorts.
// Optional: FACE_MODEL=<version-RFB-320.onnx> FACE_IMG=<photo with one face> runs face tracking for real.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabrig-shorts-'));
const P = (n) => path.join(dir, n);

// A 3-minute "service": announcements, teaching, a passionate climax, then the offering.
const PARTS = [
  [0, 40, 'Good morning church. Please be seated. We have a few announcements before we begin. The youth meeting is on Saturday at four. And the choir will rehearse after service. So let us open our Bibles to the book of Acts chapter two. We will read from verse one.'],
  [40, 94, 'In the book of Acts the disciples waited in the upper room. They were together in one accord. And suddenly there came a sound from heaven like a rushing mighty wind. It filled the whole house where they were sitting. Then there appeared tongues like fire on each of them. And they were all filled with the Holy Spirit. Peter stood up that day and preached with power. Three thousand souls were added to the church.'],
  [95, 141, 'Why do you keep praying and nothing changes? Listen to me. God has not forgotten you. The enemy wants you to quit right before your breakthrough. But I tell you today, your season is changing. The fire of God will burn every chain in your life. Your marriage will rise again. Your faith will not fail. You will rise again stronger than before. Stay on fire and never stop burning! Amen!'],
  [142, 180, 'So um let us bow our heads now. We will now take the offering. The ushers will come forward with the baskets. And after that we will have the benediction. Thank you for coming and God bless you all. Please drive safely on your way home.'],
];
function sermonWords() {
  const words = [];
  for (const [a, b, text] of PARTS) {
    const sents = text.match(/[^.!?]+[.!?]+/g).map((s) => s.trim());
    const nw = sents.reduce((n, s) => n + s.split(/\s+/).length, 0);
    const per = (b - a - 0.45 * sents.length) / nw;
    let t = a;
    for (const s of sents) {
      for (const w of s.split(/\s+/)) { words.push({ start: +t.toFixed(3), end: +(t + per * 0.85).toFixed(3), text: w }); t += per; }
      t += 0.45;
    }
  }
  return words;
}
const WORDS = sermonWords();
// loud passion between 95 s and 141 s, like a preacher reaching the climax
const ENERGY = { step: 0.5, db: Array.from({ length: 360 }, (_, i) => (i / 2 >= 95 && i / 2 < 141 ? -13 : -25)) };

before(async () => {
  E.configure({
    ffmpeg: process.env.MABRIG_FFMPEG || require('ffmpeg-static'),
    ffprobe: process.env.MABRIG_FFPROBE || require('ffprobe-static').path,
    dataDir: path.join(dir, 'data'),
  });
  // 16:9 talking video (20 s) with a voiced tone, and a vertical one
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=20', '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*190*t)*lt(mod(t,3),2.4)':s=48000:d=20",
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-c:a', 'aac', '-shortest', P('talk.mp4')]);
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=200:d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', P('vert.mp4')]);
});

// ------------------------------------------------------------------ captions
test('whisper word output is cleaned: junk dropped, stray punctuation glued, times monotonic', () => {
  const raw = [
    { start: 0, end: 0.3, text: ' Listen' }, { start: 0.3, end: 0.32, text: '.' }, { start: 0.2, end: 0.6, text: ' God' },
    { start: 0.6, end: 0.6, text: ' is' }, { start: 0.7, end: 1, text: ' [BLANK_AUDIO]' }, { start: 1, end: 1.4, text: ' good!' },
  ];
  const w = E.cleanWords(raw);
  assert.deepEqual(w.map((x) => x.text), ['Listen.', 'God', 'is', 'good!']);
  for (let i = 1; i < w.length; i++) assert.ok(w[i].start >= w[i - 1].end - 1e-9 && w[i].end > w[i].start);
});

test('words group into caption lines that keep their word timings', () => {
  const cues = E.wordsToCues(WORDS.slice(0, 30), { maxChars: 22, maxWords: 3 });
  assert.ok(cues.length >= 10);
  for (const c of cues) {
    assert.ok(c.words.length >= 1 && c.words.length <= 3);
    assert.equal(c.text, c.words.map((w) => w.text).join(' '));
    assert.ok(E.cueWordsMatch(c));
  }
  assert.equal(cues[0].text, 'Good morning church.'); // breaks at the full stop
});

test('word-by-word captions: one ASS event per spoken word, highlight + pop on the active word', () => {
  const cue = { start: 1, end: 2.2, text: 'Stay on fire', words: [{ text: 'Stay', start: 1, end: 1.3 }, { text: 'on', start: 1.35, end: 1.5 }, { text: 'fire', start: 1.6, end: 2.1 }] };
  const doc = E.buildAssDoc(1080, 1920, { cues: [cue], subStyle: { karaoke: 'fire' } });
  const ev = doc.split('\n').filter((l) => l.startsWith('Dialogue:'));
  assert.equal(ev.length, 3);
  assert.match(ev[0], /0:00:01\.00,0:00:01\.35,Kar/);
  assert.match(ev[2], /0:00:01\.60,0:00:02\.20/);
  assert.match(ev[1], /STAY \{\\c&H4FD5FF&\\fscx100\\fscy100\\t\(0,90,\\fscx115\\fscy115\)\}ON\{\\r\} FIRE/);
  // highlight box style uses a coloured outline on the active word only
  assert.match(E.buildAssDoc(1080, 1920, { cues: [cue], subStyle: { karaoke: 'box' } }), /\\3c&H0C58EA&\\bord\d+/);
  // retyped caption → word timings no longer match → plain line, still in the karaoke look
  const edited = E.buildAssDoc(1080, 1920, { cues: [{ ...cue, text: 'Stay on FIRE always' }], subStyle: { karaoke: 'fire' } }).split('\n').filter((l) => l.startsWith('Dialogue:'));
  assert.equal(edited.length, 1);
  assert.match(edited[0], /STAY ON FIRE ALWAYS$/);
  // classic captions are untouched
  assert.match(E.buildAssDoc(1920, 1080, { cues: [cue] }), /,Sub,,0,0,0,,Stay on fire/);
  assert.equal(E.activeWord(cue, 1.4), 1);
});

test('timeline render burns word-by-word captions (real FFmpeg/libass)', async () => {
  const talk = await E.probe(P('talk.mp4'));
  const words = [{ text: 'God', start: 0.2, end: 0.5 }, { text: 'is', start: 0.55, end: 0.7 }, { text: 'good!', start: 0.75, end: 1.3 }];
  const project = { aspect: '9:16', fps: 30, fit: 'fill', clips: [{ path: talk.path, in: 0, out: 2, info: talk }],
    subtitles: { burn: true, style: { karaoke: 'green' }, cues: [{ start: 0.2, end: 1.3, text: 'God is good!', words }] } };
  const job = E.buildRender(project, { preset: 'whatsapp', out: P('kar.mp4') });
  const ass = fs.readFileSync(job.temps.find((t) => t.endsWith('.ass')), 'utf8');
  assert.equal(ass.split('\n').filter((l) => l.startsWith('Dialogue:')).length, 3);
  for (const t of job.temps) fs.rmSync(t, { force: true });
  await E.renderProject(project, P('kar.mp4'), { preset: 'whatsapp' });
  const o = await E.probe(P('kar.mp4'));
  assert.equal(o.width, 720); assert.ok(Math.abs(o.duration - 2) < 0.2);
});

// ------------------------------------------------------------------ finding moments
test('moment finder picks the passionate climax first and skips announcements and the offering', () => {
  const ms = E.shorts.findMoments(WORDS, { count: 5, minLen: 25, maxLen: 60, energy: ENERGY, hashtags: ['StayOnFire'] });
  assert.ok(ms.length >= 1 && ms.length <= 5);
  const top = ms[0];
  assert.ok(top.start >= 94 && top.start < 96, `top starts at ${top.start}`);
  assert.equal(top.title, 'Why Do You Keep Praying and Nothing Changes?');
  assert.ok(top.score >= 80, String(top.score));
  assert.ok(top.reasons.includes('Opens with a question'));
  assert.ok(top.hashtags[0] === '#Shorts' && top.hashtags.includes('#StayOnFire') && top.hashtags.includes('#Prayer'));
  for (const m of ms) {
    assert.ok(m.end - m.start <= 60.6 && m.end - m.start >= 24, `${m.title}: ${m.end - m.start}`);
    assert.ok(!/offering|announcements|be seated/i.test(m.text), `housekeeping chosen: ${m.title}`);
  }
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) assert.ok(ms[i].end <= ms[j].start || ms[j].end <= ms[i].start, 'moments overlap');
  // shorter Shorts find the strongest single line
  const quick = E.shorts.findMoments(WORDS, { count: 3, minLen: 15, maxLen: 30, energy: ENERGY });
  assert.ok(quick.some((m) => /Fire of God/i.test(m.title)), quick.map((m) => m.title).join(' | '));
});

test('energy makes the difference between two equal passages', () => {
  const ws = E.shorts.sentences(WORDS);
  const climax = ws.filter((s) => s.start >= 95 && s.end <= 141);
  const loud = E.shorts.scoreWindow(climax, { energy: ENERGY, baseline: -25 });
  const flat = E.shorts.scoreWindow(climax, { energy: { step: 0.5, db: ENERGY.db.map(() => -25) }, baseline: -25 });
  assert.ok(loud.score > flat.score);
  assert.ok(loud.reasons.length <= 3);
});

test('jump cuts: long pauses are removed and times map from source to output', () => {
  const ws = [{ start: 10, end: 10.5, text: 'a' }, { start: 10.6, end: 11, text: 'b' }, { start: 12.5, end: 13, text: 'c' }, { start: 13.1, end: 13.6, text: 'd' }];
  const r = E.shorts.keepRanges(ws, 9.9, 14);
  assert.equal(r.length, 2);
  assert.ok(Math.abs(r[0].end - 11.12) < 1e-6 && Math.abs(r[1].start - 12.38) < 1e-6);
  assert.equal(E.shorts.mapTime(r, 9.9), 0);
  assert.ok(Math.abs(E.shorts.mapTime(r, 12.5) - (11.12 - 9.9 + 0.12)) < 1e-6);
  assert.equal(E.shorts.mapTime(r, 11.8), null); // inside the removed pause
});

// ------------------------------------------------------------------ reframe
const evalX = (expr, t) => new Function('t', 'IF', 'lt', `return ${expr.replace(/\bif\(/g, 'IF(')};`)(t, (c, a, b) => (c ? a : b), (a, b) => a < b);

test('reframe: a calm camera that holds still, then glides to the speaker', () => {
  const W = 1920, H = 1080;
  const still = Array.from({ length: 30 }, (_, i) => ({ t: i / 3, cx: 0.5 + (i % 2 ? 0.01 : -0.01) })); // jitter only
  const p1 = E.reframe.planCrop(still, { srcW: W, srcH: H });
  assert.equal(p1.cw, 608); assert.equal(p1.ch, 1080);
  assert.equal(new Set(p1.keys.map((k) => k.x)).size, 1, 'jitter must not move the camera');
  const moves = [...Array.from({ length: 15 }, (_, i) => ({ t: i / 3, cx: 0.3 })), ...Array.from({ length: 15 }, (_, i) => ({ t: 5 + i / 3, cx: 0.7 }))];
  const p2 = E.reframe.planCrop(moves, { srcW: W, srcH: H });
  const expr = E.reframe.cropXExpr(p2.keys);
  const x0 = evalX(expr, 1), x1 = evalX(expr, 9);
  assert.equal(x0, Math.round(0.3 * W - 304));
  assert.equal(x1, Math.round(0.7 * W - 304));
  const mid = p2.keys.find((k, i) => i && k.x !== p2.keys[i - 1].x);
  const xm = evalX(expr, mid.t - 0.3);
  assert.ok(xm > x0 && xm < x1, 'moves smoothly, not a jump cut');
  assert.equal(E.reframe.planCrop(moves, { srcW: 1080, srcH: 1920 }), null, 'vertical video needs no crop');
  assert.equal(E.reframe.planCrop([{ t: 0, cx: null }], { srcW: W, srcH: H }).keys[0].x, 656, 'no face → centre');
  assert.match(E.reframe.cropFilter(p2), /^crop=w=608:h=1080:x='if\(lt\(t,/);
});

test('face detector post-processing: confident boxes, NMS, the speaker is the big face', () => {
  const scores = new Float32Array([0.9, 0.1, 0.05, 0.95, 0.06, 0.94, 0.2, 0.8]);
  const boxes = new Float32Array([0, 0, 0.1, 0.1, 0.6, 0.2, 0.8, 0.5, 0.61, 0.21, 0.79, 0.5, 0.1, 0.1, 0.15, 0.16]);
  const faces = E.reframe.decodeFaces(scores, boxes);
  assert.equal(faces.length, 2); // the two overlapping big boxes merge
  assert.ok(Math.abs(E.reframe.pickSpeaker(faces).cx - 0.7) < 0.02);
});

// ------------------------------------------------------------------ real Shorts renders
const talkWords = () => {
  const ws = [];
  const said = 'Listen to me God has not forgotten you your season is changing stay on fire and never stop burning amen'.split(' ');
  // speech from 1 s to 9 s with a 1.5 s pause after word 6
  let t = 1;
  said.forEach((w, i) => { ws.push({ text: i === said.length - 1 ? 'amen!' : w, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) }); t += 0.38 + (i === 5 ? 1.5 : 0); });
  return ws;
};

test('render a Short: 9:16, jump cut, captions, hook, progress bar, logo and a caption file', async () => {
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'color=c=orange:s=200x80', '-frames:v', '1', P('logo.png')]);
  const ws = talkWords();
  const m = { start: 0.85, end: ws[ws.length - 1].end + 0.35, title: 'God Has Not Forgotten You', text: ws.map((w) => w.text).join(' '), hashtags: ['#Shorts', '#Faith'], score: 88 };
  const r = await E.shorts.renderShort(P('talk.mp4'), m, ws, P('short-center.mp4'), { framing: 'center', watermark: { path: P('logo.png') } });
  assert.equal(r.cuts, 1);
  const o = await E.probe(r.out);
  assert.equal(o.width, 1080); assert.equal(o.height, 1920); assert.ok(o.hasAudio);
  assert.ok(Math.abs(o.duration - r.duration) < 0.25 && r.duration < m.end - m.start - 1, `${o.duration} vs ${r.duration}`);
  const txt = fs.readFileSync(P('short-center.txt'), 'utf8');
  assert.match(txt, /^God Has Not Forgotten You\n/); assert.match(txt, /#Shorts #Faith/);
});

test('render a Short: blurred-background framing, WhatsApp size, no extras; vertical source', async () => {
  const ws = talkWords();
  const m = { start: 0.85, end: 5, title: 'Stay on Fire' };
  const r = await E.shorts.renderShort(P('talk.mp4'), m, ws, P('short-blur.mp4'), { framing: 'blur', preset: 'whatsapp', jumpCuts: false, captions: 'none', hook: false, progress: false, enhance: false });
  const o = await E.probe(r.out);
  assert.equal(o.width, 720); assert.equal(o.height, 1280);
  assert.ok(Math.abs(o.duration - 4.15) < 0.25, String(o.duration));
  const v = await E.shorts.renderShort(P('vert.mp4'), { start: 0, end: 4, title: 'Vertical' }, [{ text: 'Hello', start: 0.5, end: 1 }], P('short-vert.mp4'), { framing: 'face' });
  assert.equal(v.followedFace, false);
  assert.equal((await E.probe(v.out)).height, 1920);
});

test('exportShorts renders a numbered batch into one folder', async () => {
  const ws = talkWords();
  const out = await E.shorts.exportShorts(P('talk.mp4'), [
    { id: 'a', start: 0.85, end: 4.5, title: 'Listen to Me' }, { id: 'b', start: 5, end: 9.5, title: 'Stay on Fire: Never Stop?' },
  ], ws, { outDir: P('batch'), framing: 'center' });
  assert.deepEqual(fs.readdirSync(P('batch')).filter((f) => f.endsWith('.mp4')).sort(), ['01 - Listen to Me.mp4', '02 - Stay on Fire Never Stop.mp4']);
  assert.equal(out.results.length, 2);
});

test('findShorts: transcribes with word timings (-ml 1), measures energy, returns moments', { skip: process.platform === 'win32' && 'uses a fake whisper-cli script' }, async () => {
  // a fake whisper.cpp that "transcribes" the sermon fixture as one word per cue
  const bin = path.join(E.models.binDir(), 'whisper');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(E.models.whisperModelPath('base'), 'fake');
  const srt = E.toSrt(WORDS.filter((w) => w.end < 20).map((w) => ({ ...w, text: ' ' + w.text })));
  fs.writeFileSync(P('fixture.srt'), srt);
  fs.writeFileSync(path.join(bin, 'whisper-cli'), `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(P('args.txt'))}, a.join(' '));
fs.copyFileSync(${JSON.stringify(P('fixture.srt'))}, a[a.indexOf('-of') + 1] + '.srt');`, { mode: 0o755 });
  const r = await E.shorts.findShorts(P('talk.mp4'), { count: 2, minLen: 5, maxLen: 12 });
  assert.match(fs.readFileSync(P('args.txt'), 'utf8'), /-ml 1 -sow/);
  assert.ok(r.words.length > 20 && r.words[0].text === 'Good');
  assert.ok(r.moments.length >= 1);
  // captions in the editor get word timings too
  const cues = await E.transcribe(P('talk.mp4'), { wordTimes: true, in: 2, out: 18 });
  assert.ok(cues[0].words.length >= 1 && E.cueWordsMatch(cues[0]));
});

test('face tracking follows a real face (when FACE_MODEL and FACE_IMG are set)', { skip: !(fs.existsSync(process.env.FACE_MODEL || '/nonexistent') && fs.existsSync(process.env.FACE_IMG || '/nonexistent')) }, async () => {
  fs.copyFileSync(process.env.FACE_MODEL, E.models.faceModelPath());
  // the photo slides across a wide frame: left third for 4 s, then right side
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'color=c=0x202020:s=1920x1080:r=30:d=8', '-loop', '1', '-i', process.env.FACE_IMG, '-f', 'lavfi', '-i', 'sine=f=200:d=8',
    '-filter_complex', "[1:v]scale=-2:1080,crop=min(iw\\,1000):1080[p];[0:v][p]overlay=x='if(lt(t,4),100,820)':y=0:shortest=1,format=yuv420p[v]", '-map', '[v]', '-map', '2:a',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-t', '8', P('moving.mp4')]);
  const track = await E.reframe.trackFaces(P('moving.mp4'), { fps: 2 });
  const early = track.filter((p) => p.t < 3.5 && p.cx != null), late = track.filter((p) => p.t > 5 && p.cx != null);
  assert.ok(early.length >= 5 && late.length >= 4, 'face found in most frames');
  const avg = (a) => a.reduce((s, p) => s + p.cx, 0) / a.length;
  assert.ok(avg(late) - avg(early) > 0.3, `${avg(early)} → ${avg(late)}`);
  const r = await E.shorts.renderShort(P('moving.mp4'), { start: 0, end: 8, title: 'Follow' }, [{ text: 'Hello', start: 1, end: 1.5 }], P('short-face.mp4'), { framing: 'face', jumpCuts: false });
  assert.equal(r.followedFace, true);
});
