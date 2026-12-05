// Sermon Toolkit: clips, chapters, delivery, privacy, captions, study guide, provenance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from '../engine/sermonkit.js';
import * as V from '../engine/versecheck.js';

// words at a steady pace; "||" in the text inserts a 2.5 s pause
function W(text, { t0 = 0, step = 0.4 } = {}) {
  const out = []; let t = t0;
  for (const tok of text.split(/\s+/).filter(Boolean)) {
    if (tok === '||') { t += 2.5; continue; }
    out.push({ text: tok, start: +t.toFixed(2), end: +(t + step - 0.05).toFixed(2) }); t += step;
  }
  return out;
}
const rep = (s, n) => Array.from({ length: n }, () => s).join(' ');

const intro = rep('Good morning church it is good to be in the house today and we thank everyone for coming out this morning.', 8);
const grace = rep('Grace is unearned favour. Grace saved us. Grace teaches us. Grace is enough for every weakness and every failure.', 8);
const prayer = rep('Prayer changes things. When we pray heaven moves. Prayer is talking with the Father. Prayer is our first response.', 8);
const sermon = `${intro} || ${grace} || Ephesians 2:8 For by grace are ye saved through faith. ${grace} || ${prayer} || ${prayer}`;

test('sentences split at punctuation and long pauses', () => {
  const s = K.sentences(W('Hello there. How are you || fine thanks'));
  assert.deepEqual(s.map((x) => x.text), ['Hello there.', 'How are you', 'fine thanks']);
});

test('clip finder picks hooks and scripture over small talk, without overlaps', () => {
  const words = W(`${intro} What if I told you that God is not finished with you? You are not your past. Your mistakes do not define you. God's grace is greater than your failure and his love will never let you go! || ${intro}`);
  const clips = K.findClips(words, { min: 10, max: 40, count: 3 });
  assert.ok(clips.length >= 1);
  assert.match(clips[0].text, /What if I told you/);
  assert.ok(clips[0].reasons.includes('opens with a hook'), clips[0].reasons.join());
  for (const a of clips) for (const b of clips) if (a !== b) assert.ok(a.end <= b.start || a.start >= b.end);
  assert.match(K.clipCommand('in.mp4', clips[0]), /-ss \d+\.\d\d -to \d+\.\d\d -i "in\.mp4" -vf "crop=ih\*9\/16:ih,scale=1080:1920"/);
});

test('chapters start at 0:00, follow topic shifts and use scripture for titles', () => {
  const words = W(sermon);
  const ch = K.chapters(words, { minLen: 30 });
  assert.ok(ch.length >= 3, JSON.stringify(ch));
  assert.equal(ch[0].start, 0);
  assert.match(ch[0].title, /^Introduction/);
  const titles = ch.map((c) => c.title).join(' | ');
  assert.match(titles, /Grace|Ephesians 2:8/, titles);
  assert.match(titles, /Prayer|Pray/, titles);
  for (let i = 1; i < ch.length; i++) assert.ok(ch[i].start - ch[i - 1].start >= 30);
  const desc = K.youtubeDescription({ title: 'Saved by Grace', chapters: ch, verses: [{ label: 'Ephesians 2:8', status: 'exact' }] });
  assert.match(desc, /^Saved by Grace\n\nChapters\n0:00 Introduction/);
  assert.match(desc, /• Ephesians 2:8/);
  assert.deepEqual(K.chapters(W('too short to chapter')), []);
});

test('delivery coach reports pace, fillers, pauses and crutch phrases', () => {
  const words = W(`${rep('you know we um we serve a faithful God and', 20)} || ${rep('he is good all the time', 10)}`, { step: 0.3 });
  const r = K.deliveryReport(words);
  assert.ok(r.wpm > 150 && r.wpm < 210, String(r.wpm));
  assert.equal(r.fillers, 20);
  assert.equal(r.pauses.length, 1);
  assert.equal(r.crutches[0].phrase, 'you know');
  assert.ok(r.tips.some((t) => /fillers/.test(t)));
});

test('privacy guard finds phone numbers, emails, addresses and prayer-request names', () => {
  const words = W('call me on oh eight oh three four five six seven eight nine one or email grace at gmail dot com. ' +
    'Come to 12 Allen Avenue Ikeja. Please pray for Sister Grace Adeyemi and pray for God to move. Card 4111 1111 1111 1111. We have 3 services in 2026.');
  const f = K.privacyScan(words);
  const types = f.map((x) => x.type);
  assert.deepEqual(types, ['phone', 'email', 'address', 'name', 'card'], JSON.stringify(f));
  assert.match(f[0].said, /^oh eight/);
  assert.equal(f[3].said, 'Sister Grace Adeyemi');
  const ranges = K.muteRanges(f);
  assert.ok(ranges.every((r) => r.end > r.start));
  assert.match(K.muteFilter(ranges), /^volume=enable='between\(t,/);
  assert.deepEqual(K.privacyScan(W('Turn to John 3:16 and Psalm 119:105 in 2026')), []);
});

test('accessible captions keep to 42 characters a line and 17 characters a second', () => {
  const words = W(rep('The Lord is my shepherd I shall not want he maketh me to lie down in green pastures.', 6), { step: 0.36 }); // about 150 words a minute, a normal preaching pace
  const good = K.accessibleCaptions(words);
  const chk = K.checkCaptions(good);
  assert.ok(chk.passed >= 90, JSON.stringify(chk.issues.slice(0, 5)));
  const naive = K.checkCaptions(K.naiveCaptions(words, 12));
  assert.ok(naive.passed < chk.passed, `${naive.passed} vs ${chk.passed}`);
  assert.ok(good.every((c) => c.text.split('\n').every((l) => l.length <= 42)));
});

test('study guide includes outline, scripture text and questions', () => {
  const kjv = JSON.parse(fs.readFileSync(new URL('./fixtures/kjv-sample.json', import.meta.url), 'utf8'));
  const words = W('Turn with me to John 3:16 For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life. What if you really believed that?');
  const verses = V.checkQuotes(V.findReferences(words), words, V.createBible(kjv, { translation: 'KJV' }));
  const md = K.studyGuide({ title: 'God So Loved', words, verses, chapters: [{ start: 0, title: 'Introduction' }, { start: 70, title: 'John 3:16: Love' }] });
  assert.match(md, /^# God So Loved/);
  assert.match(md, /## Scriptures[\s\S]*\*\*John 3:16\*\* \(KJV\)[\s\S]*> For God so loved the world/);
  assert.match(md, /## For discussion\n\n1\. Read John 3:16 together/);
  assert.match(md, /- \*\*1:10\*\* John 3:16: Love/);
});

test('provenance labels real recordings and AI-generated media differently', async () => {
  const real = K.provenance({ source: { name: 'take.mp4', size: 10 }, steps: [{ tool: 'Transcribe', ai: true, detail: 'transcribe speech' }, { tool: 'Cut', ai: false }] });
  assert.match(real.label, /real recording\. AI was used only to transcribe speech; no voice, face or scene was generated/);
  assert.equal(real.manifest.syntheticMedia, false);
  assert.equal(real.manifest.uploaded, false);
  const synth = K.provenance({ generated: [{ start: 83, end: 85.5, kind: 'voice' }], steps: [{ tool: 'Regenerate', ai: true, generative: true }] });
  assert.match(synth.label, /contains AI-generated voice \(1:23–1:25\)/);
  assert.equal(await K.sha256(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('fmtTime handles hours', () => {
  assert.equal(K.fmtTime(65), '1:05');
  assert.equal(K.fmtTime(3725), '1:02:05');
});

test('the website copy of the toolkit matches engine/sermonkit.js', () => {
  const a = fs.readFileSync(new URL('../engine/sermonkit.js', import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('../website/scriptlock/sermonkit.js', import.meta.url), 'utf8');
  assert.equal(b, a, 'website/scriptlock/sermonkit.js is out of date: copy engine/sermonkit.js over it');
});

test('clips never include a spoken phone number or prayer-request name', () => {
  const words = W(`${intro} What if I told you that God is not finished with you? You are not your past. Please pray for Sister Grace Adeyemi and call oh eight oh three four five six seven eight nine one. ${intro}`);
  const pii = K.privacyScan(words);
  assert.equal(pii.length, 2);
  for (const c of K.findClips(words, { min: 5, max: 40, count: 5 })) assert.ok(pii.every((p) => p.end <= c.start || p.start >= c.end), c.text);
});
