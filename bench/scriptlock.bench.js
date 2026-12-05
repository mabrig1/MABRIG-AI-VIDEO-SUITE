// Script Lock benchmark: seeded error injection on synthetic deliveries.
//
// A "delivery" is made from a script by injecting the mistakes preachers make
// (wrong words, skipped words, fillers, restarts, extra words, ad-libs) at a set rate,
// giving each spoken word a time stamp, and optionally adding ASR substitution noise.
// Script Lock's align() then has to recover what happened. Scoring is token-level:
//   - every script word is labelled ok / wrong / missing
//   - every spoken word is labelled script / wrong / filler / restart / extra / adlib
// and we score the decision that matters in the edit: which spoken words get cut.
//
//   node bench/scriptlock.bench.js            → prints a summary, writes bench/results/scriptlock.json
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { align, cutRanges, normalize } from '../engine/scriptlock.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Public-domain King James Version passages plus sermon-style lines with scripture references and numbers.
const PASSAGES = [
  'The Lord is my shepherd; I shall not want. He maketh me to lie down in green pastures: he leadeth me beside the still waters. He restoreth my soul: he leadeth me in the paths of righteousness for his name\'s sake.',
  'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.',
  'Charity suffereth long, and is kind; charity envieth not; charity vaunteth not itself, is not puffed up, doth not behave itself unseemly, seeketh not her own, is not easily provoked, thinketh no evil.',
  'Our Father which art in heaven, Hallowed be thy name. Thy kingdom come, Thy will be done in earth, as it is in heaven. Give us this day our daily bread.',
  'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.',
  'But they that wait upon the Lord shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint.',
  'Trust in the Lord with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.',
  'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.',
  'Now faith is the substance of things hoped for, the evidence of things not seen.',
  'Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the Lord thy God is with thee whithersoever thou goest.',
  'Turn with me to John 3:16 this morning, because the whole gospel fits inside that one verse.',
  'Jesus fasted 40 days in the wilderness, and when the tempter came he answered with the written word every single time.',
  'Romans 8:28 does not promise that everything is good; it promises that God works everything together for good.',
  'In 1 Corinthians 13 Paul lists 15 marks of love, and not one of them is a feeling.',
  'Church, I want you to write this down: fear is a liar, but faith takes God at his word.',
  'Stay on fire and never stop burning, because the same Spirit that raised Christ from the dead lives in you today.',
];
const FILLER = ['um', 'uh', 'er', 'erm', 'ah', 'hmm'];
const ADLIB = [['amen'], ['hallelujah'], ['praise', 'the', 'Lord'], ['glory']];
const EXTRA = ['really', 'just', 'now', 'you', 'know', 'so', 'okay', 'right', 'listen', 'friends', 'see', 'today'];

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, xs) => xs[Math.floor(r() * xs.length)];

// unique = each passage at most once (no repeated text); otherwise passages repeat, as refrains do in sermons
function makeScript(r, minWords, unique = false) {
  const out = [];
  if (unique) {
    const order = PASSAGES.map((p) => [r(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    for (const p of order) { if (out.length >= minWords) break; out.push(...p.split(/\s+/)); }
    return out;
  }
  while (out.length < minWords) out.push(...pick(r, PASSAGES).split(/\s+/));
  return out;
}

// The spoken form of a script word: digits are said as words ("3:16" → "three sixteen").
const spokenForm = (w) => {
  if (!/\d/.test(w)) return [w];
  return normalize(w);
};

/**
 * Inject mistakes. rate = probability per script word that some mistake happens next to it.
 * Returns { words:[{text,start,end}], gtScript:[label], gtSpoken:[label] }.
 */
function deliver(r, script, { rate, asrNoise = 0, asrModel = 'mutate' }) {
  const said = []; // { text, label }
  const gtScript = new Array(script.length).fill('ok');
  const kinds = ['wrong', 'missing', 'filler', 'restart', 'extra', 'adlib'];
  const vocab = [...new Set(script.map((w) => normalize(w).join(' ')).filter((w) => w && !/\d/.test(w)))];
  for (let i = 0; i < script.length; i++) {
    const w = script[i];
    const kind = r() < rate ? pick(r, kinds) : null;
    const forms = spokenForm(w);
    if (kind === 'missing') { gtScript[i] = 'missing'; continue; }
    if (kind === 'wrong') {
      const own = normalize(w).join(' ');
      let sub = pick(r, vocab);
      for (let k = 0; k < 10 && sub === own; k++) sub = pick(r, vocab);
      gtScript[i] = 'wrong';
      said.push({ text: sub, label: 'wrong' });
      continue;
    }
    if (kind === 'filler') said.push({ text: pick(r, FILLER), label: 'filler' });
    if (kind === 'restart') {
      const prev = said.filter((s) => s.label === 'script').slice(-2);
      const tok = normalize(w)[0] || '';
      if (prev.length && r() < 0.5) {
        // "the Lord ... the Lord is": the speaker repeats the last one or two words
        prev.slice(r() < 0.5 ? -1 : -2).forEach((p) => said.push({ text: p.text, label: 'restart' }));
      } else if (tok.length >= 5) {
        said.push({ text: tok.slice(0, 3 + Math.floor(r() * 2)), label: 'restart' }); // "shep-" before "shepherd"
      } else said.push({ text: w, label: 'restart' }); // said a short word twice
    }
    if (kind === 'extra') said.push({ text: pick(r, EXTRA), label: 'extra' });
    if (kind === 'adlib') pick(r, ADLIB).forEach((t) => said.push({ text: t, label: 'adlib' }));
    forms.forEach((f) => said.push({ text: f, label: 'script' }));
  }
  // timings: ~2.5 words/s with natural jitter, longer pauses at punctuation and after stumbles
  let t = 0.5;
  const words = said.map((s) => {
    const dur = 0.18 + 0.06 * Math.min(10, s.text.length) * (0.7 + 0.6 * r());
    const start = t, end = t + dur;
    t = end + 0.05 + 0.15 * r() + (/[.;:!?,]$/.test(s.text) ? 0.35 : 0) + (s.label !== 'script' ? 0.25 * r() : 0);
    let text = s.text;
    // ASR noise only on correctly spoken words: the recogniser mishears them
    if (asrNoise && s.label === 'script' && r() < asrNoise) {
      if (asrModel === 'mutate') {
        // a near-miss the recogniser might produce: one letter changed, added or dropped ("restoreth" -> "restored")
        const w = normalize(text).join('') || text, at = Math.floor(r() * w.length), c = 'abcdefghijklmnopqrstuvwxyz'[Math.floor(r() * 26)];
        const op = r();
        text = op < 0.4 ? w.slice(0, at) + c + w.slice(at + 1) : op < 0.7 ? w.slice(0, at) + c + w.slice(at) : (w.length > 2 ? w.slice(0, at) + w.slice(at + 1) : w + c);
        if (text === w) text = w + c;
      } else {
        // worst case: replaced by another word of the script, which can pull the alignment
        const own = normalize(text).join(' ');
        let sub = pick(r, vocab);
        for (let k = 0; k < 10 && sub === own; k++) sub = pick(r, vocab);
        text = sub;
      }
    }
    return { text, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000 };
  });
  return { words, gtScript, gtSpoken: said.map((s) => s.label) };
}

const CUT = new Set(['filler', 'restart', 'extra']);

function score(script, d, method = 'anchored') {
  const res = align(script.join(' '), d.words, undefined, { method });
  const issueOfSpoken = new Array(d.words.length).fill(null);
  res.issues.forEach((iss) => iss.spoken.forEach((j) => { issueOfSpoken[j] = iss; }));
  // In "the Lord the Lord is", cutting either copy of "the Lord" gives the same edit.
  // When the aligner cuts the other copy of a repeated word, swap the labels before scoring.
  const gtSpoken = [...d.gtSpoken];
  const norm = (j) => normalize(d.words[j].text).join(' ');
  gtSpoken.forEach((gt, j) => {
    if (gt !== 'restart' || issueOfSpoken[j]) return;
    for (let k = Math.max(0, j - 3); k <= Math.min(d.words.length - 1, j + 3); k++) {
      if (k !== j && gtSpoken[k] === 'script' && issueOfSpoken[k]?.type === 'restart' && norm(k) === norm(j)) {
        gtSpoken[k] = 'restart'; gtSpoken[j] = 'script'; issueOfSpoken[j] = null; break;
      }
    }
  });
  d = { ...d, gtSpoken };

  // spoken words: should it be cut? was it cut?
  let tp = 0, fp = 0, fn = 0, tn = 0;
  const perType = {};
  d.gtSpoken.forEach((gt, j) => {
    const iss = issueOfSpoken[j];
    const cut = iss?.action === 'cut';
    const want = CUT.has(gt);
    if (want && cut) tp++; else if (!want && cut) fp++; else if (want && !cut) fn++; else tn++;
    if (gt !== 'script') {
      perType[gt] ??= { n: 0, flagged: 0, typed: 0 };
      perType[gt].n++;
      if (iss) perType[gt].flagged++;
      if (iss && iss.type === gt) perType[gt].typed++;
    }
  });
  // script words: wrong / missing
  d.gtScript.forEach((gt, i) => {
    if (gt === 'ok') return;
    const issId = res.scriptWords[i].issue;
    const iss = issId == null ? null : res.issues[issId];
    perType[gt] ??= { n: 0, flagged: 0, typed: 0 };
    perType[gt].n++;
    if (iss) perType[gt].flagged++;
    if (iss && iss.type === gt) perType[gt].typed++;
  });
  // false alarms on correctly delivered script words
  const okWords = d.gtScript.filter((g) => g === 'ok').length;
  const falseAlarms = d.gtScript.filter((g, i) => g === 'ok' && res.scriptWords[i].issue != null).length;

  // time-level check of the edit: share of stumble time removed, share of good speech time lost
  const ranges = cutRanges(res.issues, d.words);
  const inRanges = (w) => { const mid = (w.start + w.end) / 2; return ranges.some((rg) => mid >= rg.start && mid <= rg.end); };
  let stumbleT = 0, stumbleCut = 0, goodT = 0, goodCut = 0;
  d.words.forEach((w, j) => {
    const dur = w.end - w.start;
    if (CUT.has(d.gtSpoken[j])) { stumbleT += dur; if (inRanges(w)) stumbleCut += dur; }
    if (d.gtSpoken[j] === 'script') { goodT += dur; if (inRanges(w)) goodCut += dur; }
  });
  return { tp, fp, fn, tn, perType, okWords, falseAlarms, stumbleT, stumbleCut, goodT, goodCut };
}

function addInto(acc, s) {
  for (const k of ['tp', 'fp', 'fn', 'tn', 'okWords', 'falseAlarms', 'stumbleT', 'stumbleCut', 'goodT', 'goodCut']) acc[k] = (acc[k] || 0) + s[k];
  acc.perType ??= {};
  for (const [k, v] of Object.entries(s.perType)) {
    acc.perType[k] ??= { n: 0, flagged: 0, typed: 0 };
    for (const f of ['n', 'flagged', 'typed']) acc.perType[k][f] += v[f];
  }
  return acc;
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
function summarise(acc) {
  const precision = pct(acc.tp, acc.tp + acc.fp), recall = pct(acc.tp, acc.tp + acc.fn);
  const f1 = precision + recall ? Math.round((20 * precision * recall) / (precision + recall)) / 10 : 0;
  const perType = Object.fromEntries(Object.entries(acc.perType).map(([k, v]) => [k, { n: v.n, detected: pct(v.flagged, v.n), correctType: pct(v.typed, v.n) }]));
  return {
    cut: { precision, recall, f1 },
    falseAlarmRate: pct(acc.falseAlarms, acc.okWords),
    stumbleTimeRemoved: pct(acc.stumbleCut, acc.stumbleT),
    goodSpeechTimeLost: pct(acc.goodCut, acc.goodT),
    perType,
  };
}

function runGrid({ seeds = 30 } = {}) {
  const grid = [];
  const noises = [[0, 'none'], [0.05, 'mutate'], [0.1, 'mutate'], [0.05, 'vocab'], [0.1, 'vocab']];
  for (const method of ['greedy', 'anchored'])
  for (const [scriptKind, words, unique] of [['unique', 400, true], ['repeated', 600, false]]) {
    for (const [asrNoise, asrModel] of noises) {
      for (const rate of [0.02, 0.05, 0.1]) {
        const acc = {};
        let scriptWords = 0;
        for (let s = 1; s <= seeds; s++) {
          const r = rng(1000 * s + Math.round(rate * 100) + Math.round(asrNoise * 1000) * 7 + (unique ? 0 : 99991));
          const script = makeScript(r, words, unique);
          scriptWords += script.length;
          addInto(acc, score(script, deliver(r, script, { rate, asrNoise, asrModel }), method));
        }
        grid.push({ method, scriptKind, asrNoise, asrModel, rate, seeds, scriptWords, ...summarise(acc) });
      }
    }
  }
  return grid;
}

function runSpeed() {
  const out = [];
  for (const n of [1000, 4000, 8000, 16000]) {
    const r = rng(n);
    const script = makeScript(r, n);
    const d = deliver(r, script, { rate: 0.05 });
    const med = (method) => {
      align(script.join(' '), d.words, undefined, { method }); // warm-up
      const times = [];
      for (let k = 0; k < 5; k++) { const t0 = performance.now(); align(script.join(' '), d.words, undefined, { method }); times.push(performance.now() - t0); }
      return Math.round(times.sort((a, b) => a - b)[2] * 10) / 10;
    };
    out.push({ scriptWords: script.length, spokenWords: d.words.length, minutesOfSpeech: Math.round(d.words.at(-1).end / 6) / 10, greedyMs: med('greedy'), anchoredMs: med('anchored') });
  }
  return out;
}

// numbers and scripture references said as words must not count as mistakes
function referenceCheck() {
  const cases = [
    ['Turn to John 3:16 with me', 'turn to john three sixteen with me'],
    ['Jesus fasted 40 days', 'jesus fasted forty days'],
    ['Read Psalm 119:105 aloud', 'read psalm one hundred nineteen one hundred five aloud'],
    ['the 3rd day he rose', 'the third day he rose'],
  ];
  return cases.map(([script, said]) => {
    const words = said.split(' ').map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 }));
    const res = align(script, words);
    return { script, said, issues: res.issues.length, accuracy: res.stats.accuracy };
  });
}

const grid = runGrid();
const speed = runSpeed();
const refs = referenceCheck();
const result = { generated: new Date().toISOString(), node: process.version, cpu: os.cpus()[0]?.model, grid, speed, refs };
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
fs.writeFileSync(path.join(here, 'results', 'scriptlock.json'), JSON.stringify(result, null, 2));

console.log(`Script Lock benchmark · ${result.cpu} · Node ${result.node}`);
console.log('\nmethod   script   asr  model  rate | cut P   cut R   F1    | false-alarm | stumble time cut | good time lost');
for (const g of grid) console.log(`${g.method.padEnd(8)} ${g.scriptKind.padEnd(8)} ${String(g.asrNoise).padEnd(4)} ${g.asrModel.padEnd(6)} ${String(g.rate).padEnd(4)} | ${String(g.cut.precision).padEnd(6)}  ${String(g.cut.recall).padEnd(6)}  ${String(g.cut.f1).padEnd(5)} | ${String(g.falseAlarmRate).padEnd(11)} | ${String(g.stumbleTimeRemoved).padEnd(16)} | ${g.goodSpeechTimeLost}`);
console.log('\nper type, unique scripts, rate 0.05, no ASR noise:');
console.log(grid.find((g) => g.method === 'anchored' && g.scriptKind === 'unique' && g.rate === 0.05 && g.asrNoise === 0).perType);
console.log('\nspeed:', speed);
console.log('\nreferences:', refs);
