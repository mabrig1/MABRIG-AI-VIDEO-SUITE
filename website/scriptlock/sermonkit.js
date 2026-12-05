// Sermon Toolkit: seven offline tools that work from a word-timed transcript ({ text, start, end }[]).
//   findClips        – Shorts/Reels-ready moments, scored and non-overlapping
//   chapters         – YouTube chapters + description, from topic shifts and scripture references
//   deliveryReport   – pace, fillers, long pauses and crutch phrases, minute by minute
//   privacyScan      – spoken phone numbers, emails, card numbers, addresses and prayer-request names, with mute ranges
//   accessibleCaptions / checkCaptions – captions built to reading-speed and line-length limits
//   studyGuide       – Markdown sermon notes with scripture, key lines and discussion questions
//   provenance       – AI-disclosure label and an edit manifest for the finished video
// Pure JS, no network. The same file runs in Node (engine/) and the browser (website/scriptlock/).
import { findReferences, refLabel } from './versecheck.js';

// ---------- helpers ----------
const tok = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9@.]+/g, ' ').replace(/(^\.+|\.+$)/g, '').trim();
const clean = (s) => tok(s).replace(/\./g, '');
export const fmtTime = (t) => {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'er', 'erm', 'ah', 'hmm', 'mm']);
const STOP = new Set(('a an the and or but so of to in on at for with by from as is are was were be been being it its this that these those i you he she we they me him her us them my your his our their ' +
  'not no do does did have has had will would can could shall should may might must just very really then there here what which who whom whose when where why how all any some ' +
  'into out up down over about than too also if because while again once only own same other such more most much many lets let im youre dont thats its weve ive id ill ' +
  'say says said go going gonna get got know like see one two three okay oh yes yeah um uh amen church today come came thing things way want').split(' '));
const isFiller = (w) => FILLERS.has(clean(w.text));

/** Split words into sentences at . ? ! or a pause of `gap` seconds. */
export function sentences(words, { gap = 0.8 } = {}) {
  const out = []; let cur = [];
  words.forEach((w, i) => {
    cur.push(i);
    const next = words[i + 1];
    if (/[.?!]["”’)]*$/.test(w.text) || !next || next.start - w.end >= gap) { out.push(cur); cur = []; }
  });
  return out.map((idx) => ({ from: idx[0], to: idx[idx.length - 1], start: words[idx[0]].start, end: words[idx[idx.length - 1]].end, text: idx.map((i) => words[i].text).join(' ') }));
}

// ---------- 1. Clip Finder ----------
const HOOK = /^(what|why|how|who|imagine|listen|here'?s|let me|never|stop|you|if you|there is|the truth|nobody|everybody|god)/i;
const STRONG = new Set('god jesus christ lord spirit love never always fire power faith hope grace free freedom change today now must believe heaven victory heal healed healing pray prayer purpose destiny breakthrough truth life death fear peace joy strength promise blessed glory kingdom miracle forgive forgiven'.split(' '));

/** Find the best short-form moments. Returns [{ start, end, duration, score, title, text, reasons }] sorted by score. */
export function findClips(words, { min = 15, max = 60, count = 5, refs = null, avoid = null } = {}) {
  if (!words?.length) return [];
  const sents = sentences(words);
  refs = refs ?? findReferences(words);
  avoid = avoid ?? privacyScan(words); // never suggest a clip that contains someone's phone number or name
  const cands = [];
  for (let a = 0; a < sents.length; a++) {
    for (let b = a; b < sents.length; b++) {
      const start = sents[a].start, end = sents[b].end, dur = end - start;
      if (dur > max) break;
      if (dur < min) continue;
      if (avoid.some((p) => p.start < end && p.end > start)) continue;
      const ws = words.slice(sents[a].from, sents[b].to + 1);
      const toks = ws.map((w) => clean(w.text));
      const reasons = [];
      let score = 0;
      const first = sents[a].text;
      if (HOOK.test(first) || /\?$/.test(first.trim())) { score += 2; reasons.push('opens with a hook'); }
      if (/\b\d+\b/.test(first.replace(/\d+:\d+(-\d+)?/g, '')) || /\b(three|four|five|seven|ten) (things|ways|keys|steps)\b/i.test(first)) { score += 1; reasons.push('promises a number'); }
      const ref = refs.find((r) => r.start >= start - 0.01 && r.start <= end);
      if (ref) { score += 2; reasons.push(`quotes ${refLabel(ref)}`); }
      const strong = toks.filter((t) => STRONG.has(t)).length / toks.length;
      score += Math.min(3, strong * 30); if (strong > 0.04) reasons.push('strong words');
      const you = toks.filter((t) => t === 'you' || t === 'your').length / toks.length;
      score += Math.min(2, you * 25); if (you > 0.04) reasons.push('speaks to "you"');
      const wpm = (toks.length / dur) * 60;
      if (wpm >= 130 && wpm <= 200) score += 1; else if (wpm < 100) score -= 1;
      const fill = ws.filter(isFiller).length; score -= fill * 0.75;
      const excl = ws.filter((w) => /!$/.test(w.text)).length; score += Math.min(1.5, excl * 0.5);
      if (/[.!?]["”’)]*$/.test(sents[b].text.trim())) score += 0.5;
      score += Math.min(1, (dur - min) / (max - min)) * 0.3; // slight preference for fuller clips
      cands.push({ start, end, duration: +dur.toFixed(2), score: +score.toFixed(2), text: ws.map((w) => w.text).join(' '), reasons, refLabel: ref ? refLabel(ref) : null,
        title: first.replace(/\s+/g, ' ').trim().slice(0, 70).replace(/\s\S*$/, (m) => (first.length > 70 ? '…' : m)) });
    }
  }
  cands.sort((x, y) => y.score - x.score || x.start - y.start);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= count) break;
    if (picked.every((p) => c.end <= p.start || c.start >= p.end)) picked.push(c);
  }
  return picked;
}

/** FFmpeg command that cuts a clip as a 1080x1920 vertical video. */
export function clipCommand(input, clip, n = 1, { vertical = true } = {}) {
  const vf = vertical ? ' -vf "crop=ih*9/16:ih,scale=1080:1920"' : '';
  return `ffmpeg -ss ${clip.start.toFixed(2)} -to ${clip.end.toFixed(2)} -i "${input}"${vf} -c:v libx264 -crf 20 -c:a aac -b:a 160k "clip${n}.mp4"`;
}

// ---------- 2. Auto Chapters ----------
const contentWords = (ws) => ws.map((w) => clean(w.text)).filter((t) => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t));
function bag(ts) { const m = new Map(); ts.forEach((t) => m.set(t, (m.get(t) || 0) + 1)); return m; }
function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  a.forEach((v, k) => { na += v * v; if (b.has(k)) dot += v * b.get(k); });
  b.forEach((v) => { nb += v * v; });
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/** YouTube-style chapters. Returns [{ start, title }] (first at 0:00), or [] when the video is too short for 3 chapters. */
export function chapters(words, { minLen = 60, maxChapters = 12, refs = null, window = 45 } = {}) {
  if (!words?.length) return [];
  const total = words[words.length - 1].end;
  if (total < 3 * Math.max(10, Math.min(minLen, 30))) return [];
  minLen = Math.min(minLen, total / 3);
  const sents = sentences(words);
  refs = refs ?? findReferences(words);
  const bounds = [];
  for (let i = 1; i < sents.length; i++) {
    const t = sents[i].start;
    if (t < minLen || total - t < minLen) continue;
    const before = bag(contentWords(words.filter((w) => w.start >= t - window && w.start < t)));
    const after = bag(contentWords(words.filter((w) => w.start >= t && w.start < t + window)));
    let s = 1 - cosine(before, after);
    s += Math.min(1, (t - sents[i - 1].end) / 2) * 0.5; // a long pause often marks a new point
    if (refs.some((r) => r.start >= t && r.start < t + 15)) s += 0.4; // a new scripture often opens a section
    if (/^(first|second|third|fourth|fifth|finally|number|point|now|so let|let us|in closing|lastly)\b/i.test(sents[i].text)) s += 0.4;
    bounds.push({ t, s });
  }
  bounds.sort((a, b) => b.s - a.s);
  const want = Math.max(2, Math.min(maxChapters - 1, Math.round(total / 240)));
  const cuts = [];
  for (const b of bounds) {
    if (cuts.length >= want) break;
    if (cuts.every((c) => Math.abs(c - b.t) >= minLen)) cuts.push(b.t);
  }
  if (cuts.length < 2) return [];
  cuts.sort((a, b) => a - b);
  const starts = [0, ...cuts], ends = [...cuts, total + 1];
  const docs = starts.map((s, k) => contentWords(words.filter((w) => w.start >= s && w.start < ends[k])));
  const df = new Map(); docs.forEach((d) => new Set(d).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  return starts.map((s, k) => {
    const ref = refs.find((r) => r.start >= s && r.start < Math.min(ends[k], s + 40));
    const tf = bag(docs[k]);
    const top = [...tf].map(([t, n]) => [t, n * Math.log(1 + starts.length / df.get(t))]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t);
    let title = top.length ? titleCase(top.join(' & ')) : `Part ${k + 1}`;
    if (ref) title = `${refLabel(ref)}${top.length ? `: ${titleCase(top[0])}` : ''}`;
    if (k === 0 && !ref) title = `Introduction${top.length ? `: ${titleCase(top[0])}` : ''}`;
    return { start: s, title };
  });
}

/** A YouTube description: chapters, then the scriptures read. */
export function youtubeDescription({ title = '', chapters: ch = [], verses = [] } = {}) {
  const lines = [];
  if (title) lines.push(title, '');
  if (ch.length) { lines.push('Chapters'); ch.forEach((c) => lines.push(`${fmtTime(c.start)} ${c.title}`)); lines.push(''); }
  const read = verses.filter((v) => v.status !== 'unknown');
  if (read.length) { lines.push('Scriptures'); [...new Set(read.map((v) => v.label))].forEach((l) => lines.push(`• ${l}`)); lines.push(''); }
  lines.push('Edited offline with Mabrig AI Video Suite.');
  return lines.join('\n');
}

// ---------- 3. Delivery Coach ----------
export function deliveryReport(words, { longPause = 1.5 } = {}) {
  if (!words?.length) return null;
  const start = words[0].start, end = words[words.length - 1].end, minutes = Math.max((end - start) / 60, 1 / 60);
  const spoken = words.filter((w) => !isFiller(w));
  const fillers = words.filter(isFiller);
  const perMinute = [];
  for (let m = 0; m * 60 < end; m++) perMinute.push({ minute: m, wpm: words.filter((w) => !isFiller(w) && w.start >= m * 60 && w.start < (m + 1) * 60).length });
  const last = perMinute[perMinute.length - 1];
  if (last && end - last.minute * 60 < 30 && perMinute.length > 1) perMinute.pop(); // a short tail is not a minute
  const pauses = [];
  for (let i = 1; i < words.length; i++) { const g = words[i].start - words[i - 1].end; if (g >= longPause) pauses.push({ start: words[i - 1].end, end: words[i].start, seconds: +g.toFixed(1) }); }
  const toks = words.map((w) => clean(w.text)).filter(Boolean);
  const grams = new Map();
  for (const n of [2, 3]) for (let i = 0; i + n <= toks.length; i++) {
    const g = toks.slice(i, i + n); if (g.every((t) => STOP.has(t) || FILLERS.has(t)) && !/you know|i mean|kind of|sort of|you see|praise god|can i get/.test(g.join(' '))) continue;
    const k = g.join(' '); grams.set(k, (grams.get(k) || 0) + 1);
  }
  const CRUTCH = /^(you know|i mean|kind of|sort of|you see|praise god|can i get|amen amen|right right|like i said)$/;
  const crutches = [...grams].filter(([k, n]) => CRUTCH.test(k) && n >= 2).map(([phrase, count]) => ({ phrase, count })).sort((a, b) => b.count - a.count);
  const wpm = Math.round(spoken.length / minutes);
  const rates = perMinute.map((p) => p.wpm).filter((v) => v > 0);
  const mean = rates.reduce((a, b) => a + b, 0) / (rates.length || 1);
  const sd = Math.sqrt(rates.reduce((a, b) => a + (b - mean) ** 2, 0) / (rates.length || 1));
  const fillerPerMin = +(fillers.length / minutes).toFixed(1);
  const tips = [];
  if (wpm > 185) tips.push(`You spoke at ${wpm} words a minute. Above about 180, listeners and captions struggle: slow down on key lines.`);
  else if (wpm < 110) tips.push(`You spoke at ${wpm} words a minute. That is slow for video; tighter pauses will hold attention.`);
  else tips.push(`Good pace: ${wpm} words a minute (comfortable range is 120–180).`);
  if (fillerPerMin > 3) tips.push(`${fillers.length} fillers (${fillerPerMin} a minute). Try a silent pause instead of "um".`);
  if (crutches.length) tips.push(`Repeated phrase: "${crutches[0].phrase}" ×${crutches[0].count}.`);
  if (pauses.length) tips.push(`${pauses.length} pause${pauses.length > 1 ? 's' : ''} over ${longPause} s; Auto-edit can tighten them.`);
  if (rates.length >= 3 && sd < 8) tips.push('Your pace hardly changes. Vary it: slow for weight, faster for energy.');
  return { minutes: +minutes.toFixed(1), words: spoken.length, wpm, fillers: fillers.length, fillerPerMin, pauses, perMinute, crutches, paceVariation: Math.round(sd), tips };
}

// ---------- 4. Privacy Guard ----------
const DIGIT = { zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', double: 'x2', triple: 'x3' };
const STREET = /^(street|st|road|rd|avenue|ave|close|crescent|lane|drive|way|estate|boulevard|layout|junction)$/;
const TITLE = /^(brother|sister|mama|papa|pastor|deacon|deaconess|elder|mr|mrs|miss|dr|aunty|auntie|uncle|baba|iya|bro|sis)$/i;

/** Personal details said out loud. Returns [{ type, start, end, said }]. Types: phone, card, email, address, name. */
export function privacyScan(words) {
  const out = [];
  const t = words.map((w) => clean(w.text));
  // digit runs (phones, cards, accounts)
  for (let i = 0; i < words.length;) {
    let j = i, digits = '';
    while (j < words.length) {
      const k = t[j].replace(/ /g, '');
      if (/^\d+$/.test(k)) digits += k;
      else if (DIGIT[k] && (k !== 'oh' && k !== 'o' || digits.length || /^\d$/.test(DIGIT[t[j + 1]] || ''))) {
        const d = DIGIT[k];
        if (d === 'x2' || d === 'x3') { const n = DIGIT[t[j + 1]]; if (!n || n.startsWith('x')) break; digits += n.repeat(d === 'x2' ? 2 : 3); j++; }
        else digits += d;
      } else if (k === '' && digits) { /* punctuation only */ } else break;
      j++;
    }
    if (digits.length >= 7 && j > i) {
      out.push({ type: digits.length >= 13 ? 'card' : 'phone', start: words[i].start, end: words[j - 1].end, said: words.slice(i, j).map((w) => w.text).join(' ') });
      i = j;
    } else i++;
  }
  // emails: written, or spoken "name at gmail dot com"
  for (let i = 0; i < words.length; i++) {
    if (/\S+@\S+\.\S+/.test(words[i].text)) { out.push({ type: 'email', start: words[i].start, end: words[i].end, said: words[i].text }); continue; }
    if (t[i] === 'at' && i > 0 && i + 3 < words.length + 1) {
      const dot = t.indexOf('dot', i + 2);
      if (dot > i + 1 && dot <= i + 4 && /^(com|org|net|ng|co|uk|edu|gh|io)$/.test(t[dot + 1] || '')) {
        out.push({ type: 'email', start: words[i - 1].start, end: words[dot + 1].end, said: words.slice(i - 1, dot + 2).map((w) => w.text).join(' ') });
      }
    }
  }
  // addresses: a house number, up to 3 name words, then a street word
  for (let i = 0; i < words.length; i++) {
    if (!(/^\d{1,4}$/.test(t[i]) || (DIGIT[t[i]] && t[i] !== 'oh' && t[i] !== 'o'))) continue;
    for (let j = i + 2; j <= i + 4 && j < words.length; j++) {
      if (STREET.test(t[j])) { out.push({ type: 'address', start: words[i].start, end: words[j].end, said: words.slice(i, j + 1).map((w) => w.text).join(' ') }); break; }
    }
  }
  // names in prayer requests: "pray for (Sister) Grace Adeyemi"
  for (let i = 0; i < words.length; i++) {
    const two = `${t[i]} ${t[i + 1] || ''}`;
    if (!/^(pray for|praying for|prayed for|remember|lift up)$/.test(two)) continue;
    let j = i + 2;
    if (TITLE.test(clean(words[j]?.text || ''))) j++;
    const from = j;
    while (j < words.length && j < from + 3 && /^[A-Z][a-zA-Z’'-]+[,.]?$/.test(words[j].text) && !/^(God|Jesus|Lord|Christ|Him|His|I)$/.test(words[j].text.replace(/[,.]$/, ''))) j++;
    if (j > from) {
      const s = TITLE.test(clean(words[from - 1]?.text || '')) ? from - 1 : from;
      out.push({ type: 'name', start: words[s].start, end: words[j - 1].end, said: words.slice(s, j).map((w) => w.text).join(' ') });
    }
  }
  return out.sort((a, b) => a.start - b.start).filter((x, k, arr) => !arr.slice(0, k).some((y) => y.start <= x.start && y.end >= x.end));
}

/** Mute ranges (padded) and an FFmpeg audio filter that silences them. */
export function muteRanges(found, { pad = 0.1 } = {}) {
  const r = found.map((f) => ({ start: Math.max(0, f.start - pad), end: f.end + pad })).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const x of r) { const l = merged[merged.length - 1]; if (l && x.start <= l.end) l.end = Math.max(l.end, x.end); else merged.push({ ...x }); }
  return merged;
}
export const muteFilter = (ranges) => (ranges.length ? ranges.map((r) => `volume=enable='between(t,${r.start.toFixed(2)},${r.end.toFixed(2)})':volume=0`).join(',') : 'anull');

// ---------- 5. Accessible Captions ----------
export const CAPTION_RULES = { maxChars: 42, maxLines: 2, maxCps: 17, minDur: 1, maxDur: 6, gap: 0.08 };

/** Build captions from timed words that respect line length, reading speed and duration. */
export function accessibleCaptions(words, rules = {}) {
  const R = { ...CAPTION_RULES, ...rules };
  const ws = words.filter((w) => !isFiller(w));
  const cues = [];
  let cur = [];
  const textOf = (arr) => arr.map((w) => w.text).join(' ');
  const flush = () => { if (cur.length) cues.push({ start: cur[0].start, end: cur[cur.length - 1].end, words: cur }); cur = []; };
  ws.forEach((w, i) => {
    if (cur.length) {
      const cand = [...cur, w], txt = textOf(cand), dur = w.end - cur[0].start;
      const tooLong = (txt.length > R.maxChars && !wrap(txt, R.maxChars).includes('\n')) || dur > R.maxDur;
      const pause = w.start - cur[cur.length - 1].end > 0.7;
      const sentEnd = /[.?!]["”’)]*$/.test(cur[cur.length - 1].text) && textOf(cur).length > R.maxChars * 0.6;
      if (tooLong || pause || sentEnd) flush();
    }
    cur.push(w);
    if (i === ws.length - 1) flush();
  });
  // timing: stretch short cues into the gap that follows, never overlapping the next
  cues.forEach((c, k) => {
    const next = cues[k + 1];
    const need = Math.max(R.minDur, textOf(c.words).length / R.maxCps);
    const limit = next ? next.start - R.gap : c.end + 2;
    if (c.end - c.start < need) c.end = Math.min(c.start + need, Math.max(c.end, limit));
  });
  return cues.map((c) => ({ start: +c.start.toFixed(3), end: +c.end.toFixed(3), text: wrap(textOf(c.words), R.maxChars) }));
}
function wrap(text, max) {
  if (text.length <= max) return text;
  // break near the middle at a space, preferring after punctuation
  const mid = text.length / 2; let best = -1, bestCost = Infinity;
  for (let i = 1; i < text.length; i++) if (text[i] === ' ') {
    const a = i, b = text.length - i - 1;
    if (a > max || b > max) continue;
    const cost = Math.abs(i - mid) - (/[,;:.]/.test(text[i - 1]) ? 6 : 0);
    if (cost < bestCost) { bestCost = cost; best = i; }
  }
  return best > 0 ? `${text.slice(0, best)}\n${text.slice(best + 1)}` : text;
}

/** Check any captions against the rules. Returns { cues, passed, issues: [{ n, start, problem }] }. */
export function checkCaptions(cues, rules = {}) {
  const R = { ...CAPTION_RULES, ...rules };
  const issues = [];
  cues.forEach((c, n) => {
    const lines = String(c.text).split('\n'), chars = lines.join(' ').length, dur = c.end - c.start;
    if (lines.length > R.maxLines) issues.push({ n, start: c.start, problem: `${lines.length} lines (max ${R.maxLines})` });
    const long = Math.max(...lines.map((l) => l.length)); if (long > R.maxChars) issues.push({ n, start: c.start, problem: `line of ${long} characters (max ${R.maxChars})` });
    if (dur > 0 && chars / dur > R.maxCps + 0.01) issues.push({ n, start: c.start, problem: `${(chars / dur).toFixed(0)} characters a second (max ${R.maxCps})` });
    if (dur < R.minDur - 0.01) issues.push({ n, start: c.start, problem: `on screen ${dur.toFixed(1)} s (min ${R.minDur})` });
    if (dur > R.maxDur + 0.01) issues.push({ n, start: c.start, problem: `on screen ${dur.toFixed(1)} s (max ${R.maxDur})` });
    if (cues[n + 1] && c.end > cues[n + 1].start + 1e-6) issues.push({ n, start: c.start, problem: 'overlaps the next caption' });
  });
  const bad = new Set(issues.map((i) => i.n));
  return { cues: cues.length, passed: cues.length ? +(100 * (cues.length - bad.size) / cues.length).toFixed(1) : 100, issues };
}

/** Plain captions the way most tools make them: fixed groups of N words, no reading-speed rules (for comparison). */
export function naiveCaptions(words, n = 10) {
  const out = [];
  for (let i = 0; i < words.length; i += n) { const g = words.slice(i, i + n); out.push({ start: g[0].start, end: g[g.length - 1].end, text: g.map((w) => w.text).join(' ') }); }
  return out;
}

// ---------- 6. Study Guide ----------
export function studyGuide({ title = 'Sermon notes', words = [], chapters: ch = [], verses = [], clips = [], date = '' } = {}) {
  const L = [`# ${title}`, ''];
  if (date) L.push(`*${date}*`, '');
  const read = verses.filter((v) => v.text && v.status !== 'unknown');
  if (ch.length) { L.push('## Outline', ''); ch.forEach((c) => L.push(`- **${fmtTime(c.start)}** ${c.title}`)); L.push(''); }
  if (read.length) {
    L.push('## Scriptures', '');
    const seen = new Set();
    read.forEach((v) => { if (seen.has(v.label)) return; seen.add(v.label); L.push(`**${v.label}** (${v.translation || 'KJV'})`, '', `> ${v.text.replace(/\n/g, ' ')}`, ''); });
  }
  // short lines (one or two sentences), never ones with personal details
  const key = (clips.length ? clips : findClips(words, { min: 3, max: 14, count: 5 })).map((c) => c.text.replace(/\s+/g, ' ').trim());
  if (key.length) { L.push('## Key lines', ''); key.forEach((k) => L.push(`- "${k}"`)); L.push(''); }
  L.push('## For discussion', '');
  const qs = [];
  read.slice(0, 2).forEach((v) => qs.push(`Read ${v.label} together. What does it say about God, and what does it ask of us?`));
  const kw = ch.slice(1, 3).map((c) => c.title.replace(/^.*?:\s*/, ''));
  kw.forEach((k) => qs.push(`The message spoke about "${k}". Where do you see that in your own week?`));
  if (key[0]) qs.push(`Which line stayed with you most, and why? (e.g. "${key[0].slice(0, 90)}${key[0].length > 90 ? '…' : ''}")`);
  qs.push('What is one thing you will do differently because of this message?', 'How can this group pray for you this week?');
  qs.forEach((q, i) => L.push(`${i + 1}. ${q}`));
  L.push('', '---', '*Made offline with Mabrig AI Video Suite. Check quotations against your Bible.*');
  return L.join('\n');
}

// ---------- 7. AI disclosure & provenance ----------
/**
 * A manifest of how the video was made, and a plain disclosure label.
 * steps: [{ tool, model?, ai: boolean, generative?: boolean, detail? }]
 * generated: [{ start, end, kind: 'voice'|'face'|'image'|'music', detail? }] — synthetic media in the output
 */
export function provenance({ source = {}, steps = [], generated = [], edits = {}, app = 'Mabrig AI Video Suite', created = new Date().toISOString() } = {}) {
  const synthetic = generated.length > 0 || steps.some((s) => s.generative);
  const kinds = [...new Set(generated.map((g) => g.kind))];
  const label = synthetic
    ? `AI disclosure: this video contains AI-generated ${kinds.length ? kinds.join(' and ') : 'content'}${generated.length ? ` (${generated.map((g) => `${fmtTime(g.start)}–${fmtTime(g.end)}`).join(', ')})` : ''}. Edited with ${app}.`
    : `AI disclosure: real recording. AI was used only to ${[...new Set(steps.filter((s) => s.ai).map((s) => s.detail || s.tool.toLowerCase()))].join(', ') || 'assist editing'}; no voice, face or scene was generated. Edited with ${app}.`;
  const manifest = {
    '@context': 'https://mabrigkorie.org/provenance/v1', app, created,
    source: { name: source.name ?? null, bytes: source.size ?? null, sha256: source.sha256 ?? null, duration: source.duration ?? null },
    syntheticMedia: synthetic, generated, steps, edits,
    processing: 'on-device', uploaded: false, label,
    note: 'Self-declared record for platform AI-content labels (e.g. YouTube "altered or synthetic content", EU AI Act Article 50). Not a cryptographic C2PA signature.',
  };
  return { label, manifest };
}

/** SHA-256 hex of an ArrayBuffer / Uint8Array (Web Crypto, also in Node 20+). */
export async function sha256(buf) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
