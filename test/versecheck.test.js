// Verse Check: reference detection, quote checking against the verse text, scripture cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as V from '../engine/versecheck.js';

const kjv = JSON.parse(fs.readFileSync(new URL('./fixtures/kjv-sample.json', import.meta.url), 'utf8'));
const bible = V.createBible(kjv, { translation: 'KJV' });
const W = (s, t0 = 0) => s.split(/\s+/).filter(Boolean).map((text, i) => ({ text, start: t0 + i * 0.4, end: t0 + i * 0.4 + 0.3 }));
const labels = (s) => V.findReferences(W(s)).map(V.refLabel);

test('spoken numbers', () => {
  const toks = 'one hundred nineteen one hundred five'.split(' ');
  assert.deepEqual(V.readNumber(toks, 0), { value: 119, len: 3 });
  assert.deepEqual(V.readNumber(toks, 3), { value: 105, len: 3 });
  assert.deepEqual(V.readNumber('twenty three'.split(' '), 0), { value: 23, len: 2 });
  assert.deepEqual(V.readNumber('three sixteen'.split(' '), 0), { value: 3, len: 1 });
});

test('finds references written as digits or spoken as words', () => {
  assert.deepEqual(labels('Turn with me to John 3:16 this morning'), ['John 3:16']);
  assert.deepEqual(labels('open to first Corinthians chapter thirteen verses four to seven'), ['1 Corinthians 13:4-7']);
  assert.deepEqual(labels('Psalm 23 says it'), ['Psalm 23']);
  assert.deepEqual(labels('the book of James chapter one verse five'), ['James 1:5']);
  assert.deepEqual(labels('Isaiah forty verse thirty one'), ['Isaiah 40:31']);
  assert.deepEqual(labels('read Psalm 119:105 aloud'), ['Psalm 119:105']);
  assert.deepEqual(labels('2 Timothy 3 16 all scripture'), ['2 Timothy 3:16']);
  assert.deepEqual(labels('Jude twenty four now unto him'), ['Jude 1:24']);
  assert.deepEqual(labels('Romans 8:28 and then Romans 12:2'), ['Romans 8:28', 'Romans 12:2']);
});

test('ordinary words that are also book names are not references', () => {
  assert.deepEqual(labels('I want to mark two things today'), []);
  assert.deepEqual(labels('then John went home'), []);
  assert.deepEqual(labels('the numbers forty and fifty'), []);
  assert.deepEqual(labels('Genesis 51 does not exist'), []); // Genesis has 50 chapters
});

test('an exact reading is marked exact, with its timing', () => {
  const words = W('Turn with me to John 3:16 For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life. Amen.');
  const [r] = V.checkQuotes(V.findReferences(words), words, bible);
  assert.equal(r.status, 'exact', JSON.stringify(r.differences));
  assert.equal(r.accuracy, 100);
  assert.equal(r.coverage, 100);
  assert.ok(r.quoteStart > r.start && r.quoteEnd > r.quoteStart);
});

test('a misquote is found word by word', () => {
  // "only begotten Son" said as "one and only Son", "perish" said as "die"
  const words = W('John 3:16 says For God so loved the world, that he gave his one and only Son, that whosoever believeth in him should not die, but have everlasting life.');
  const [r] = V.checkQuotes(V.findReferences(words), words, bible);
  assert.equal(r.status, 'misquoted');
  const diffs = r.differences.map((d) => `${d.type}: ${d.said} | ${d.should}`);
  assert.ok(diffs.some((d) => d.includes('perish')), diffs.join('\n'));
  assert.ok(diffs.some((d) => d.includes('begotten')), diffs.join('\n'));
  assert.ok(r.accuracy > 80 && r.accuracy < 100, String(r.accuracy));
});

test('reading only part of a verse is not a misquote, and an "um" is ignored', () => {
  const words = W('Romans 8:28 And we know that all things um work together for good to them that love God');
  const [r] = V.checkQuotes(V.findReferences(words), words, bible);
  assert.equal(r.status, 'exact', JSON.stringify(r.differences));
  assert.ok(r.coverage < 70, String(r.coverage));
});

test('a quote said before its reference is still found', () => {
  const words = W('they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint. That is Isaiah 40:31');
  const [r] = V.checkQuotes(V.findReferences(words), words, bible);
  assert.equal(r.status, 'exact', JSON.stringify(r.differences));
  assert.ok(r.quoteStart < r.start);
});

test('a verse that is only cited, not read, is "cited"; a verse not in the Bible file is "unknown"', () => {
  const words = W('as Paul says in Romans 8:28 God is at work, and in Romans 12:2 too');
  const res = V.checkQuotes(V.findReferences(words), words, bible);
  assert.deepEqual(res.map((r) => r.status), ['cited', 'unknown']);
  assert.deepEqual(V.summary(res), { references: 2, exact: 0, misquoted: 0, paraphrased: 0, cited: 1, unknown: 1 });
});

test('a reading from another translation is "paraphrased", not a list of errors', () => {
  // NIV-style wording of 1 Corinthians 13:4 against KJV text
  const words = W('First Corinthians 13:4 Love is patient, love is kind. It does not envy, it does not boast, it is not proud.');
  const [r] = V.checkQuotes(V.findReferences(words), words, bible);
  assert.ok(['paraphrased', 'cited'].includes(r.status), r.status);
});

test('scripture cards show the verse as written, timed to the reading, never overlapping', () => {
  const words = W('John 3:16 For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life. Then Psalm 23 and Romans 8:28 And we know that all things work together for good');
  const res = V.checkQuotes(V.findReferences(words), words, bible);
  const cards = V.scriptureCards(res);
  assert.ok(cards.length >= 3);
  assert.ok(cards[0].text.includes('only begotten Son') && cards[0].text.includes('— John 3:16 (KJV)'));
  assert.equal(cards[0].style, 'scripture');
  for (let i = 0; i + 1 < cards.length; i++) assert.ok(cards[i].end <= cards[i + 1].start + 1e-9, JSON.stringify(cards));
  assert.ok(cards.every((c) => c.end > c.start));
});

test('verse-per-line Bible files can be imported', () => {
  const books = V.parseVersePerLine('John 3:16 For God so loved the world.\nJohn 3:17 For God sent not his Son.\n1 John 4:8 God is love.\nPsalms 23:1 The LORD is my shepherd; I shall not want.');
  const b = V.createBible(books, { translation: 'MINE' });
  assert.equal(b.lookup('John', 3, 17), 'For God sent not his Son.');
  assert.equal(b.lookup('1 John', 4, 8), 'God is love.');
  assert.equal(b.lookup('Psalms', 23, 1), 'The LORD is my shepherd; I shall not want.');
  assert.equal(V.kjvFileName('1 Corinthians'), '1Corinthians.json');
});

test('the website copy of the engine matches engine/versecheck.js', () => {
  const a = fs.readFileSync(new URL('../engine/versecheck.js', import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('../website/scriptlock/versecheck.js', import.meta.url), 'utf8');
  assert.equal(b, a, 'website/scriptlock/versecheck.js is out of date: copy engine/versecheck.js over it');
});
