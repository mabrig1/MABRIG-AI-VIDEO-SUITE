// Verse Check: finds the Bible references a preacher speaks, checks what they read aloud against the
// verse text word by word, and makes timed scripture cards for the video.
// Pure JavaScript (no Node imports), shared with the browser app at website/scriptlock/.
//
//   refs    = findReferences(words)                 words = [{ text, start, end }] from speech recognition
//   results = checkQuotes(refs, words, bible)       bible = { lookup(book, chapter, verse) -> text | null }
//   cards   = scriptureCards(results)               timeline text items (style 'scripture')
import { normalize, alignOpcodes, FILLERS } from './scriptlock.js';

// ---- books ----------------------------------------------------------------------------------
// [name, spoken forms (normalised tokens joined by spaces), chapter count, ambiguous as an ordinary word?]
const BOOK_TABLE = [
  ['Genesis', ['genesis', 'gen'], 50], ['Exodus', ['exodus', 'exod'], 40], ['Leviticus', ['leviticus', 'lev'], 27],
  ['Numbers', ['numbers'], 36, true], ['Deuteronomy', ['deuteronomy', 'deut'], 34], ['Joshua', ['joshua', 'josh'], 24],
  ['Judges', ['judges'], 21, true], ['Ruth', ['ruth'], 4, true], ['1 Samuel', ['samuel', 'sam'], 31], ['2 Samuel', ['samuel', 'sam'], 24],
  ['1 Kings', ['kings'], 22], ['2 Kings', ['kings'], 25], ['1 Chronicles', ['chronicles', 'chron'], 29], ['2 Chronicles', ['chronicles', 'chron'], 36],
  ['Ezra', ['ezra'], 10], ['Nehemiah', ['nehemiah', 'neh'], 13], ['Esther', ['esther'], 10], ['Job', ['job'], 42, true],
  ['Psalms', ['psalms', 'psalm', 'ps', 'psa'], 150], ['Proverbs', ['proverbs', 'proverb', 'prov'], 31], ['Ecclesiastes', ['ecclesiastes', 'eccl', 'eccles'], 12],
  ['Song of Solomon', ['song of solomon', 'song of songs', 'songs of solomon'], 8], ['Isaiah', ['isaiah', 'isa'], 66], ['Jeremiah', ['jeremiah', 'jer'], 52],
  ['Lamentations', ['lamentations', 'lam'], 5], ['Ezekiel', ['ezekiel', 'ezek'], 48], ['Daniel', ['daniel', 'dan'], 12], ['Hosea', ['hosea', 'hos'], 14],
  ['Joel', ['joel'], 3, true], ['Amos', ['amos'], 9, true], ['Obadiah', ['obadiah', 'obad'], 1], ['Jonah', ['jonah'], 4], ['Micah', ['micah', 'mic'], 7],
  ['Nahum', ['nahum', 'nah'], 3], ['Habakkuk', ['habakkuk', 'hab'], 3], ['Zephaniah', ['zephaniah', 'zeph'], 3], ['Haggai', ['haggai', 'hag'], 2],
  ['Zechariah', ['zechariah', 'zech'], 14], ['Malachi', ['malachi', 'mal'], 4],
  ['Matthew', ['matthew', 'matt', 'mathew'], 28], ['Mark', ['mark'], 16, true], ['Luke', ['luke'], 24, true], ['John', ['john'], 21, true],
  ['Acts', ['acts', 'acts of the apostles'], 28, true], ['Romans', ['romans', 'rom'], 16], ['1 Corinthians', ['corinthians', 'cor'], 16], ['2 Corinthians', ['corinthians', 'cor'], 13],
  ['Galatians', ['galatians', 'gal'], 6], ['Ephesians', ['ephesians', 'eph'], 6], ['Philippians', ['philippians', 'phil'], 4], ['Colossians', ['colossians', 'col'], 4],
  ['1 Thessalonians', ['thessalonians', 'thess'], 5], ['2 Thessalonians', ['thessalonians', 'thess'], 3], ['1 Timothy', ['timothy', 'tim'], 6], ['2 Timothy', ['timothy', 'tim'], 4],
  ['Titus', ['titus'], 3, true], ['Philemon', ['philemon', 'philem'], 1], ['Hebrews', ['hebrews', 'heb'], 13], ['James', ['james'], 5, true],
  ['1 Peter', ['peter', 'pet'], 5, true], ['2 Peter', ['peter', 'pet'], 3, true], ['1 John', ['john'], 5, true], ['2 John', ['john'], 1, true], ['3 John', ['john'], 1, true],
  ['Jude', ['jude'], 1, true], ['Revelation', ['revelation', 'revelations', 'rev'], 22],
];
export const BOOKS = BOOK_TABLE.map(([name, forms, chapters, ambiguous]) => ({ name, forms, chapters, ambiguous: !!ambiguous, number: /^\d/.test(name) ? +name[0] : 0 }));
const bookByName = new Map(BOOKS.map((b) => [b.name, b]));
// spoken form (tokens) -> books sharing it ("corinthians" -> 1 and 2 Corinthians)
const FORMS = new Map();
for (const b of BOOKS) for (const f of b.forms) { const k = f.split(' '); const key = k.join(' '); if (!FORMS.has(key)) FORMS.set(key, { toks: k, books: [] }); FORMS.get(key).books.push(b); }
const FORM_LIST = [...FORMS.values()].sort((x, y) => y.toks.length - x.toks.length);

const PREFIX = { first: 1, one: 1, second: 2, two: 2, third: 3, three: 3 };

// ---- spoken numbers -------------------------------------------------------------------------
const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** Read one number from spoken tokens at i: "one hundred nineteen" -> 119. Stops where the next word starts a new number. */
export function readNumber(toks, i) {
  let k = i, val = 0, seen = false;
  const isNum = (t) => ONES[t] != null || TEENS[t] != null || TENS[t] != null;
  if (ONES[toks[k]] != null && toks[k + 1] === 'hundred') {
    val = ONES[toks[k]] * 100; k += 2; seen = true;
    if (toks[k] === 'and' && isNum(toks[k + 1])) k++;
  }
  if (TEENS[toks[k]] != null) { val += TEENS[toks[k]]; k++; seen = true; }
  else if (TENS[toks[k]] != null) {
    val += TENS[toks[k]]; k++; seen = true;
    if (ONES[toks[k]] != null && ONES[toks[k]] > 0) { val += ONES[toks[k]]; k++; }
  } else if (ONES[toks[k]] != null) { val += ONES[toks[k]]; k++; seen = true; }
  return seen ? { value: val, len: k - i } : null;
}

const CHAPTER = new Set(['chapter', 'chapters', 'chap']);
const VERSE = new Set(['verse', 'verses', 'versus', 'vs', 'v']);
const RANGE = new Set(['to', 'through', 'thru', 'till', 'until', 'dash']);
const LINK = new Set(['and', 'colon', 'at', 'from', 'starting']);

function flatten(words) {
  const toks = [], owner = [];
  words.forEach((w, i) => normalize(w.text).forEach((t) => { toks.push(t); owner.push(i); }));
  return { toks, owner };
}

/**
 * Find spoken references such as "John 3:16", "John chapter three verse sixteen",
 * "first Corinthians thirteen four to seven" or "Psalm twenty three".
 * Returns [{ book, chapter, verse, verseEnd, start, end, said, wordFrom, wordTo }] in time order.
 */
export function findReferences(words = []) {
  const { toks, owner } = flatten(words);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    let k = i, prefix = 0;
    if (PREFIX[toks[k]] && !/^\d/.test(toks[k])) { prefix = PREFIX[toks[k]]; k++; }
    const form = FORM_LIST.find((f) => f.toks.every((t, n) => toks[k + n] === t));
    if (!form) continue;
    const candidates = form.books.filter((b) => (prefix ? b.number === prefix : b.number <= 1));
    const book = candidates[0] || null;
    if (!book) continue;
    k += form.toks.length;
    const hasChapterWord = CHAPTER.has(toks[k]);
    if (hasChapterWord) k++;
    const ch = readNumber(toks, k);
    if (!ch || ch.value < 1 || (ch.value > book.chapters && book.chapters !== 1)) continue;
    k += ch.len;
    let verse = null, verseEnd = null, hasVerseWord = false;
    let v = k;
    while (LINK.has(toks[v])) v++;
    if (VERSE.has(toks[v])) { hasVerseWord = true; v++; }
    const vs = readNumber(toks, v);
    if (vs && vs.value >= 1 && vs.value <= 176) {
      verse = vs.value; k = v + vs.len;
      let r = k;
      if (RANGE.has(toks[r]) || (toks[r] === 'and' && readNumber(toks, r + 1))) {
        r++;
        if (VERSE.has(toks[r])) r++;
        const ve = readNumber(toks, r);
        if (ve && ve.value > verse && ve.value - verse <= 30) { verseEnd = ve.value; k = r + ve.len; }
      }
    }
    // one-chapter books are cited by verse: "Jude twenty four" means Jude 1:24
    if (book.chapters === 1 && verse == null && ch.value > 1) { verse = ch.value; ch.value = 1; }
    // a bare "Mark two" or "John five" in ordinary speech is not a reference
    if (book.ambiguous && !prefix && verse == null && !hasChapterWord) continue;
    if (book.ambiguous && !prefix && verse != null && !hasChapterWord && !hasVerseWord && words[owner[i]] && !/^[A-Z]/.test(String(words[owner[i]].text).trim())) continue;
    const wFrom = owner[i], wTo = owner[k - 1];
    out.push({
      book: book.name, chapter: ch.value, verse, verseEnd,
      start: Number(words[wFrom].start) || 0, end: Number(words[wTo].end) || 0,
      said: words.slice(wFrom, wTo + 1).map((w) => w.text).join(' '), wordFrom: wFrom, wordTo: wTo, tokFrom: i, tokTo: k,
    });
    i = k - 1;
  }
  return out;
}

export const refLabel = (r) => `${r.book === 'Psalms' ? 'Psalm' : r.book} ${r.chapter}${r.verse != null ? `:${r.verse}${r.verseEnd ? `-${r.verseEnd}` : ''}` : ''}`;

// ---- Bible text sources ---------------------------------------------------------------------
/** A Bible from per-book JSON in the { book, chapters: [{ chapter, verses: [{ verse, text }] }] } shape. */
export function createBible(books = {}, { translation = 'KJV' } = {}) {
  const data = new Map();
  const add = (json) => {
    const name = String(json.book || json.name || '').trim();
    const b = bookByName.get(name) || BOOKS.find((x) => x.name.replace(/\s/g, '').toLowerCase() === name.replace(/\s/g, '').toLowerCase());
    if (!b) throw new Error(`Unknown book "${name}"`);
    const chapters = new Map();
    for (const c of json.chapters || []) chapters.set(Number(c.chapter), new Map((c.verses || []).map((v) => [Number(v.verse), String(v.text)])));
    data.set(b.name, chapters);
  };
  Object.values(books).forEach(add);
  return {
    translation, add, has: (book) => data.has(book),
    lookup(book, chapter, verse) { return data.get(book)?.get(chapter)?.get(verse) ?? null; },
    chapterLength(book, chapter) { return data.get(book)?.get(chapter)?.size ?? 0; },
  };
}

/** Verse-per-line text ("John 3:16 For God so loved…" or "JHN 3:16 …") -> per-book JSON for createBible. */
export function parseVersePerLine(text) {
  const books = {};
  const code = new Map(BOOKS.map((b) => [b.name.replace(/\s/g, '').slice(0, 3).toUpperCase(), b.name]));
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*((?:[123]\s?)?[A-Za-z][A-Za-z ]*?)\s+(\d+):(\d+)\s+(.+)$/);
    if (!m) continue;
    const raw = m[1].replace(/\s+/g, ' ').trim();
    const b = bookByName.get(raw) || BOOKS.find((x) => x.name.replace(/\s/g, '').toLowerCase() === raw.replace(/\s/g, '').toLowerCase()) || bookByName.get(code.get(raw.replace(/\s/g, '').toUpperCase()));
    if (!b) continue;
    const bk = (books[b.name] ||= { book: b.name, chapters: [] });
    let ch = bk.chapters.find((c) => c.chapter === m[2]);
    if (!ch) bk.chapters.push((ch = { chapter: m[2], verses: [] }));
    ch.verses.push({ verse: m[3], text: m[4].trim() });
  }
  return books;
}

/** File name of a book in the public-domain KJV per-book JSON collection. */
export const kjvFileName = (book) => `${book.replace(/\s/g, '')}.json`;

/** The verse text for a reference (a range is joined), or null when the Bible has no such verse. */
export function referenceText(bible, r, { maxVerses = 8 } = {}) {
  if (r.verse == null) {
    const n = bible.chapterLength(r.book, r.chapter);
    if (!n || n > maxVerses) return null;
    return Array.from({ length: n }, (_, i) => bible.lookup(r.book, r.chapter, i + 1)).join(' ');
  }
  const last = Math.min(r.verseEnd ?? r.verse, r.verse + maxVerses - 1);
  const parts = [];
  for (let v = r.verse; v <= last; v++) { const t = bible.lookup(r.book, r.chapter, v); if (t == null) return parts.length ? parts.join(' ') : null; parts.push(t); }
  return parts.join(' ');
}

// ---- quote check ----------------------------------------------------------------------------
// Smith-Waterman local alignment: the best-matching stretch of speech for the verse.
function localSpan(verse, toks, lo, hi) {
  const m = verse.length, n = hi - lo;
  if (!m || n <= 0) return null;
  const H = new Int32Array((m + 1) * (n + 1));
  let best = 0, bi = 0, bj = 0;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const t = toks[lo + j - 1];
      const s = verse[i - 1] === t ? 2 : FILLERS.has(t) ? 0 : -1;
      const h = Math.max(0, H[(i - 1) * (n + 1) + j - 1] + s, H[(i - 1) * (n + 1) + j] - 1, H[i * (n + 1) + j - 1] - (FILLERS.has(t) ? 0 : 1));
      H[i * (n + 1) + j] = h;
      if (h > best) { best = h; bi = i; bj = j; }
    }
  }
  if (!best) return null;
  let i = bi, j = bj;
  while (i > 0 && j > 0 && H[i * (n + 1) + j] > 0) {
    const t = toks[lo + j - 1];
    const h = H[i * (n + 1) + j];
    if (h === H[(i - 1) * (n + 1) + j - 1] + (verse[i - 1] === t ? 2 : FILLERS.has(t) ? 0 : -1)) { i--; j--; }
    else if (h === H[(i - 1) * (n + 1) + j] - 1) i--;
    else j--;
  }
  return { score: best, from: lo + j, to: lo + bj };
}

/**
 * Check what was read aloud against the verse.
 * status: 'exact' | 'misquoted' | 'paraphrased' (under 60% of words match, often another translation) | 'cited' (reference only, not read)
 */
export function checkQuote(r, words, verseText, flat = flatten(words)) {
  const { toks, owner } = flat;
  const verseWords = String(verseText).split(/\s+/).filter(Boolean);
  const vt = [], vo = [];
  verseWords.forEach((w, i) => normalize(w).forEach((t) => { vt.push(t); vo.push(i); }));
  const after = localSpan(vt, toks, r.tokTo, Math.min(toks.length, r.tokTo + vt.length * 2 + 25));
  const before = localSpan(vt, toks, Math.max(0, r.tokFrom - Math.round(vt.length * 1.6) - 10), r.tokFrom);
  const span = [after, before].filter(Boolean).sort((a, b) => b.score - a.score)[0];
  const base = { ...r, label: refLabel(r), text: verseText, verseWords: verseWords.length };
  const minMatch = Math.max(3, Math.ceil(vt.length * 0.3));
  if (!span || span.score / 2 < minMatch) return { ...base, status: 'cited', coverage: 0, accuracy: null, differences: [] };

  const said = toks.slice(span.from, span.to);
  const ops = alignOpcodes(vt, said);
  const matched = new Array(vt.length).fill(false);
  for (const [tag, i1, i2] of ops) if (tag === 'equal') for (let i = i1; i < i2; i++) matched[i] = true;
  const first = matched.indexOf(true), last = matched.lastIndexOf(true);
  const covered = last - first + 1;
  const differences = [];
  let matchedIn = 0, extra = 0;
  for (let i = first; i <= last; i++) if (matched[i]) matchedIn++;
  const time = (j) => words[owner[span.from + j]];
  for (const [tag, i1, i2, j1, j2] of ops) {
    if (tag === 'equal') continue;
    // words of the verse before the first or after the last matched word were simply not read: a partial reading, not a misquote
    if (tag === 'delete' && (i2 <= first || i1 > last)) continue;
    if (tag === 'insert') extra += j2 - j1;
    const should = [...new Set(vo.slice(i1, i2))].map((i) => verseWords[i]).join(' ');
    const saidWords = [...new Set(owner.slice(span.from + j1, span.from + j2))].map((i) => words[i].text).join(' ');
    const core = toks.slice(span.from + j1, span.from + j2).filter((t) => !FILLERS.has(t));
    if (tag === 'insert' && !core.length) continue; // an "um" in the middle of a verse is not a misquote
    const type = tag === 'replace' ? 'changed' : tag === 'delete' ? 'left out' : 'added';
    const at = j1 < j2 ? time(j1) : j1 > 0 ? time(j1 - 1) : time(0);
    const endW = j2 > j1 ? time(j2 - 1) : at;
    differences.push({ type, said: saidWords, should, start: Number(at.start) || 0, end: Number(endW.end) || 0 });
  }
  const accuracy = Math.round((1000 * matchedIn) / Math.max(1, covered + extra)) / 10;
  const coverage = Math.round((1000 * covered) / vt.length) / 10;
  const status = accuracy < 60 ? 'paraphrased' : differences.length ? 'misquoted' : 'exact';
  return {
    ...base, status, accuracy, coverage, differences,
    quoteStart: Number(words[owner[span.from]].start) || 0, quoteEnd: Number(words[owner[span.to - 1]].end) || 0,
  };
}

/** Look up and check every reference. References the Bible doesn't hold come back with status 'unknown'. */
export function checkQuotes(refs, words, bible) {
  const flat = flatten(words);
  return refs.map((r) => {
    const text = referenceText(bible, r);
    if (text == null) return { ...r, label: refLabel(r), status: 'unknown', differences: [] };
    return { ...checkQuote(r, words, text, flat), translation: bible.translation };
  });
}

/**
 * Timed scripture cards for the timeline / burned-in text. The card shows the verse as written, so viewers
 * read the exact words even when the delivery slipped. Long passages are shown one verse-sized card at a time.
 */
export function scriptureCards(results, { maxChars = 220, minSeconds = 4, maxSeconds = 14, style = 'scripture', position = 'center', translation } = {}) {
  const cards = [];
  for (const r of results) {
    if (!r.text || r.status === 'unknown') continue;
    const tag = `— ${r.label}${(translation || r.translation) ? ` (${translation || r.translation})` : ''}`;
    // split into readable chunks at sentence/clause ends
    const chunks = [];
    let cur = '';
    for (const w of r.text.split(/\s+/)) {
      if (cur && (cur + ' ' + w).length > maxChars) { chunks.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) chunks.push(cur);
    const read = r.quoteStart != null && r.status !== 'cited';
    const t0 = read ? Math.min(r.start, r.quoteStart) : r.start;
    const total = read ? Math.max(minSeconds, r.quoteEnd - t0 + 0.8) : Math.min(maxSeconds, Math.max(minSeconds, r.text.split(/\s+/).length / 2.6 + 1.5));
    const share = chunks.map((c) => c.length / r.text.length);
    let t = t0;
    chunks.forEach((c, i) => {
      const d = Math.min(maxSeconds, Math.max(minSeconds * (chunks.length > 1 ? 0.6 : 1), total * share[i]));
      cards.push({ text: `${c}\n${tag}`, start: Math.round(t * 1000) / 1000, end: Math.round((t + d) * 1000) / 1000, style, position, ref: r.label });
      t += d;
    });
  }
  // never overlap: a card ends where the next one starts
  cards.sort((a, b) => a.start - b.start);
  for (let i = 0; i + 1 < cards.length; i++) if (cards[i].end > cards[i + 1].start) cards[i].end = Math.max(cards[i].start + 1, cards[i + 1].start);
  return cards;
}

/** A plain report for the review list and the JSON export. */
export function summary(results) {
  const count = (s) => results.filter((r) => r.status === s).length;
  return { references: results.length, exact: count('exact'), misquoted: count('misquoted'), paraphrased: count('paraphrased'), cited: count('cited'), unknown: count('unknown') };
}
