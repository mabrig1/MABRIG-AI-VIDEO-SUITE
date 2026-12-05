// Script Lock: comparison engine and timeline operations (pure JS, no FFmpeg needed).
import { test } from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { align, normalize, withActions, cutRanges, subtractRanges, sourceToTimeline, scriptCues, fixList } from '../engine/scriptlock.js';
import { layout } from '../engine/timeline.js';

const said = (text, start = 0, step = 0.4) => text.split(' ').map((w, i) => ({ text: w, start: +(start + i * step).toFixed(2), end: +(start + i * step + step - 0.05).toFixed(2) }));
const kinds = (r) => r.issues.map((i) => [i.type, i.action, i.should, i.said]);

test('normalize handles punctuation, apostrophes, numbers and accents', () => {
  assert.deepEqual(normalize('God’s,'), ['gods']);
  assert.deepEqual(normalize('3:16'), ['three', 'sixteen']);
  assert.deepEqual(normalize('“Fire!”'), ['fire']);
  assert.deepEqual(normalize('well-being'), ['well', 'being']);
  assert.deepEqual(normalize('2026'), ['two', 'thousand', 'twenty', 'six']);
  assert.deepEqual(normalize('Ọlọrun'), ['olorun']);
});

test('a perfect read has no issues', () => {
  const r = align('For God so loved the world, that he gave his only begotten Son.', said('for god so loved the world that he gave his only begotten son'));
  assert.deepEqual(r.issues, []);
  assert.equal(r.stats.accuracy, 100);
  assert.equal(r.scriptWords[0].start, 0);
});

test('wrong word is found with its time', () => {
  const r = align('The Lord is my shepherd; I shall not want.', said('the lord is my shepherd i will not want'));
  assert.deepEqual(kinds(r), [['wrong', 'regenerate', 'shall', 'will']]);
  assert.equal(r.issues[0].start, 2.4);
  assert.equal(r.scriptWords[6].issue, 0);
});

test('skipped word', () => {
  const r = align('Stay on fire and never stop burning.', said('stay on fire never stop burning'));
  assert.deepEqual(kinds(r), [['missing', 'insert', 'and', '']]);
});

test('restart with a filler is cut, ad-lib is kept', () => {
  const r = align('The Lord is my shepherd I shall not want', said('the lord is um the lord is my shepherd hallelujah I shall not want'));
  assert.deepEqual(r.issues.map((i) => [i.type, i.action]), [['restart', 'cut'], ['adlib', 'keep']]);
  assert.equal(r.stats.accuracy, 100);
});

test('half-said word is a restart', () => {
  assert.deepEqual(align('Walk in the Spirit', said('walk in the spi- Spirit')).issues.map((i) => i.type), ['restart']);
});

test('scripture references match digits or words', () => {
  assert.deepEqual(align('Read John 3:16 today', said('read john three sixteen today')).issues, []);
  const r = align('Read John 3:16 today', said('read john three fifteen today'));
  assert.deepEqual(r.issues.map((i) => [i.type, i.should]), [['wrong', '3:16']]);
});

test('custom keep list and user actions', () => {
  const r = align('Jesus is Lord', said('jesus is amen lord'), '');
  assert.equal(r.issues[0].action, 'cut');
  const changed = withActions(r.issues, { [r.issues[0].key]: 'keep' });
  assert.equal(changed[0].action, 'keep');
});

test('empty inputs', () => {
  assert.equal(align('', []).stats.accuracy, 0);
  assert.deepEqual(align('Hello there', []).issues.map((i) => i.type), ['missing']);
});

test('large sermon aligns quickly', () => {
  const vocab = 'the lord is my shepherd i shall not want fire grace mercy holy spirit power glory nations'.split(' ');
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const script = Array.from({ length: 6000 }, () => vocab[Math.floor(rnd() * vocab.length)]);
  const spoken = script.flatMap((w) => (rnd() < 0.02 ? [] : rnd() < 0.03 ? ['um', w] : [w]));
  const t = Date.now();
  const r = align(script.join(' '), said(spoken.join(' ')));
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
  assert.ok(r.stats.accuracy > 90);
});

test('cut ranges swallow the pause after a restart', () => {
  const words = [
    { text: 'the', start: 0, end: 0.3 }, { text: 'lord', start: 0.35, end: 0.7 }, { text: 'um', start: 0.8, end: 1.1 },
    { text: 'the', start: 2.0, end: 2.3 }, { text: 'lord', start: 2.35, end: 2.7 }, { text: 'is', start: 2.75, end: 3.0 },
  ];
  const r = align('The Lord is', words);
  const ranges = cutRanges(r.issues, words);
  assert.equal(ranges.length, 1);
  assert.ok(ranges[0].start <= 0.01 && ranges[0].start >= -0.05, JSON.stringify(ranges));
  assert.ok(ranges[0].end > 1.1 && ranges[0].end <= 1.92, JSON.stringify(ranges));
});

test('a mistake at the start of the take leaves no sliver of silence', () => {
  const words = [{ text: 'um', start: 0.3, end: 0.6 }, { text: 'amen', start: 1.0, end: 1.4 }];
  const r = align('Amen', words);
  assert.deepEqual(cutRanges(r.issues, words, { takeIn: 0, takeOut: 2 }).map((x) => x.start), [0]);
});

test('subtractRanges splits clips of the same file and is idempotent', () => {
  const clips = [
    { id: 'a', path: 'take.mp4', in: 0, out: 10, speed: 1, transition: { type: 'fade', duration: 0.5 } },
    { id: 'b', path: 'other.mp4', in: 0, out: 5, speed: 1 },
  ];
  const ranges = [{ start: 2, end: 3 }, { start: 7, end: 7.5 }];
  const once = subtractRanges(clips, 'take.mp4', ranges);
  assert.deepEqual(once.map((c) => [c.path, c.in, c.out]), [['take.mp4', 0, 2], ['take.mp4', 3, 7], ['take.mp4', 7.5, 10], ['other.mp4', 0, 5]]);
  assert.equal(once[0].id, 'a');
  assert.equal(once[0].transition, null);
  assert.deepEqual(once[2].transition, { type: 'fade', duration: 0.5 });
  const twice = subtractRanges(once, 'take.mp4', ranges);
  assert.deepEqual(twice.map((c) => [c.in, c.out]), once.map((c) => [c.in, c.out]));
});

test('source times map to the timeline after cuts and give script-exact captions', () => {
  const words = said('the lord is um the lord is my shepherd i will not want');
  const script = 'The Lord is my shepherd; I shall not want.';
  const r = align(script, words);
  const ranges = cutRanges(r.issues, words);
  const clips = subtractRanges([{ id: 'a', path: 'take.mp4', in: 0, out: 6, speed: 1 }], 'take.mp4', ranges);
  const { items } = layout(clips);
  const map = (t) => sourceToTimeline(clips, items, 'take.mp4', t);
  assert.equal(map(0.5), null, 'the first take was cut');
  const cues = scriptCues(r.scriptWords, r.issues, map);
  assert.equal(cues.map((c) => c.text).join(' '), script);
  assert.ok(cues[0].start >= 0 && cues[0].start < 0.2, JSON.stringify(cues));
  cues.forEach((c, i) => { assert.ok(c.end > c.start); if (cues[i + 1]) assert.ok(c.end <= cues[i + 1].start + 1e-9); });
  const fl = fixList({ source: 'take.mp4', take: { in: 0, out: 6 }, script, result: r, issues: r.issues });
  assert.deepEqual(fl.fixes.map((f) => f.action), ['cut', 'regenerate']);
});

test('the website copy of the engine matches engine/scriptlock.js', () => {
  const a = fs.readFileSync(new URL('../engine/scriptlock.js', import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('../website/scriptlock/scriptlock.js', import.meta.url), 'utf8');
  assert.equal(b, a, 'website/scriptlock/scriptlock.js is out of date: copy engine/scriptlock.js over it');
});

test('ordinals are read as words: "3rd" matches "third"', () => {
  assert.deepEqual(normalize('3rd'), ['third']);
  assert.deepEqual(normalize('21st'), ['twenty', 'first']);
  assert.deepEqual(normalize('40th'), ['fortieth']);
  const r = align('He rose on the 3rd day', 'he rose on the third day'.split(' ').map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 })));
  assert.equal(r.issues.length, 0);
});

test('a repeated refrain does not pull the alignment onto the wrong copy', () => {
  const refrain = 'The Lord is my shepherd I shall not want.';
  const script = [refrain, refrain, refrain, refrain].join(' ');
  // first time through: a filler, and "want." is dropped; the other three are word-perfect
  const spoken = ('The Lord is my shepherd I um shall not ' + [refrain, refrain, refrain].join(' ')).split(/\s+/);
  const words = spoken.map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 }));
  const summary = (r) => r.issues.map((i) => `${i.type}:${i.said}|${i.should}`);
  const r = align(script, words);
  assert.deepEqual(summary(r), ['filler:um|', 'missing:|want.'], JSON.stringify(summary(r)));
  // the v1 longest-block diff marked 9 correct words for cutting here
  const v1 = align(script, words, undefined, { method: 'greedy' });
  assert.ok(v1.issues.some((i) => i.action === 'cut' && i.spoken.length >= 8), JSON.stringify(summary(v1)));
});
