// Script Lock — compare what you actually said with the script you meant to say.
// Pure JavaScript (no Node imports) so the UI can re-compare instantly and the tests can run it.
//
//   words  = [{ text, start, end }]  word-level transcript, in source-file seconds
//   script = the correct text
//   align(script, words) -> marked-up script words + a list of issues with times and suggested actions
//
// Issue types: wrong (said a different word), missing (skipped), filler (um/uh),
// restart (repeated or cut-off words), extra (other added words), adlib (kept phrases like "Amen").
// Actions: regenerate / insert (fixed by the voice + lip-sync stage), cut (removed from the timeline), keep.

export const FILLERS = new Set(['uh', 'um', 'umm', 'uhm', 'uhh', 'er', 'erm', 'ah', 'ahh', 'hmm', 'mm', 'mhm', 'eh']);
export const DEFAULT_KEEP = 'amen, hallelujah, glory, praise the Lord, say amen';
export const ISSUE_TYPES = { wrong: 'Wrong word', missing: 'Skipped', filler: 'Filler', restart: 'Restart', extra: 'Extra', adlib: 'Ad-lib' };
export const ACTIONS_FOR = {
  wrong: ['regenerate', 'cut', 'keep'], missing: ['insert', 'keep'], filler: ['cut', 'keep'],
  restart: ['cut', 'keep'], extra: ['cut', 'keep'], adlib: ['keep', 'cut'],
};

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');

/** 12 -> ['twelve'], 316 -> ['three','hundred','sixteen'] */
export function numberWords(n) {
  if (n < 20) return [ONES[n]];
  if (n < 100) { const t = Math.floor(n / 10), o = n % 10; return [TENS[t], ...(o ? [ONES[o]] : [])]; }
  if (n < 1000) { const h = Math.floor(n / 100), r = n % 100; return [ONES[h], 'hundred', ...(r ? numberWords(r) : [])]; }
  if (n < 1e6) { const th = Math.floor(n / 1000), r = n % 1000; return [...numberWords(th), 'thousand', ...(r ? numberWords(r) : [])]; }
  return [String(n)];
}

const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
/** 3 -> ['third'], 21 -> ['twenty','first'], 40 -> ['fortieth'] */
export function ordinalWords(n) {
  const w = numberWords(n), last = w[w.length - 1];
  const o = ORD[last] || (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th');
  return [...w.slice(0, -1), o];
}

/** One displayed word -> comparable tokens. "God's," -> ['gods'], "3:16" -> ['three','sixteen'] */
export function normalize(word) {
  const w = String(word).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '');
  const out = [];
  for (const part of w.split(/[^\p{L}\p{N}]+/u)) {
    if (!part) continue;
    const ord = part.match(/^(\d+)(st|nd|rd|th)$/);
    if (ord) { out.push(...(ord[1].length <= 6 ? ordinalWords(Number(ord[1])) : [ord[1] + 'th'])); continue; }
    for (const piece of part.match(/\d+|\D+/g)) {
      if (/^\d+$/.test(piece)) out.push(...(piece.length <= 6 ? numberWords(Number(piece)) : [piece]));
      else out.push(piece);
    }
  }
  return out;
}

export const splitScript = (s = '') => String(s).trim().split(/\s+/).filter(Boolean);

function flatten(words) {
  const toks = [], owner = [];
  words.forEach((w, i) => normalize(w).forEach((t) => { toks.push(t); owner.push(i); }));
  return { toks, owner };
}

// ---- longest-matching-block diff (same algorithm as Python's difflib.SequenceMatcher, no junk heuristic) ----
function matchingBlocks(a, b) {
  const b2j = new Map();
  b.forEach((x, j) => { if (!b2j.has(x)) b2j.set(x, []); b2j.get(x).push(j); });
  const longest = (alo, ahi, blo, bhi) => {
    let bi = alo, bj = blo, bs = 0, j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const next = new Map();
      for (const j of b2j.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1;
        next.set(j, k);
        if (k > bs) { bi = i - k + 1; bj = j - k + 1; bs = k; }
      }
      j2len = next;
    }
    return [bi, bj, bs];
  };
  const blocks = [], queue = [[0, a.length, 0, b.length]];
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop();
    const [i, j, k] = longest(alo, ahi, blo, bhi);
    if (!k) continue;
    blocks.push([i, j, k]);
    if (alo < i && blo < j) queue.push([alo, i, blo, j]);
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
  }
  blocks.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const merged = [];
  for (const blk of blocks) {
    const l = merged[merged.length - 1];
    if (l && l[0] + l[2] === blk[0] && l[1] + l[2] === blk[1]) l[2] += blk[2];
    else merged.push([...blk]);
  }
  merged.push([a.length, b.length, 0]);
  return merged;
}

export function opcodes(a, b) {
  const ops = [];
  let i = 0, j = 0;
  for (const [ai, bj, size] of matchingBlocks(a, b)) {
    const tag = i < ai && j < bj ? 'replace' : i < ai ? 'delete' : j < bj ? 'insert' : null;
    if (tag) ops.push([tag, i, ai, j, bj]);
    i = ai + size; j = bj + size;
    if (size) ops.push(['equal', ai, i, bj, j]);
  }
  return ops;
}

// ---- anchored alignment (v2) ----
// The greedy longest-block diff above can lock a spoken passage onto the wrong copy when the script
// repeats itself (refrains, a verse read twice), leaving a long run of correct speech marked "extra".
// v2 first pins words that occur exactly once on both sides (patience diff), keeps the longest run of
// them that is in order, and aligns each gap between pins with an exact edit-distance DP. A filler is
// never treated as a substitute for a script word, so "um" next to a skipped word stays a filler.
const DP_CELLS = 4e6;
const COST_INDEL = 2, COST_SUB = 3, COST_SUB_FILLER = 5;

function uniqueAnchors(a, b, alo, ahi, blo, bhi) {
  const ca = new Map(), cb = new Map();
  for (let i = alo; i < ahi; i++) { const e = ca.get(a[i]); ca.set(a[i], e ? [e[0] + 1, i] : [1, i]); }
  for (let j = blo; j < bhi; j++) { const e = cb.get(b[j]); cb.set(b[j], e ? [e[0] + 1, j] : [1, j]); }
  const pairs = [];
  for (const [t, [n, i]] of ca) { if (n !== 1 || FILLERS.has(t)) continue; const e = cb.get(t); if (e && e[0] === 1) pairs.push([i, e[1]]); }
  pairs.sort((x, y) => x[0] - y[0]);
  // longest increasing subsequence on b-index (patience sorting)
  const tails = [], prev = new Array(pairs.length).fill(-1), tailIdx = [];
  pairs.forEach(([, j], k) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < j) lo = m + 1; else hi = m; }
    tails[lo] = j; tailIdx[lo] = k; prev[k] = lo > 0 ? tailIdx[lo - 1] : -1;
  });
  const out = [];
  for (let k = tailIdx[tails.length - 1] ?? -1; k >= 0; k = prev[k]) out.push(pairs[k]);
  return out.reverse();
}

/** Exact edit-distance alignment of a[alo:ahi] with b[blo:bhi]. Pushes steps ['e'|'s'|'d'|'i', i, j]. */
function dpAlign(a, b, alo, ahi, blo, bhi, steps) {
  const n = ahi - alo, m = bhi - blo;
  const dir = new Uint8Array((n + 1) * (m + 1)); // 0 diag, 1 up (delete a), 2 left (insert b)
  let row = new Int32Array(m + 1), cur = new Int32Array(m + 1);
  for (let j = 0; j <= m; j++) { row[j] = j * COST_INDEL; dir[j] = 2; }
  for (let i = 1; i <= n; i++) {
    cur[0] = i * COST_INDEL; dir[i * (m + 1)] = 1;
    const ai = a[alo + i - 1];
    for (let j = 1; j <= m; j++) {
      const bj = b[blo + j - 1];
      const sub = ai === bj ? 0 : FILLERS.has(bj) ? COST_SUB_FILLER : COST_SUB;
      let best = row[j - 1] + sub, d = 0;
      const up = row[j] + COST_INDEL, left = cur[j - 1] + COST_INDEL;
      if (up < best) { best = up; d = 1; }
      if (left < best) { best = left; d = 2; }
      cur[j] = best; dir[i * (m + 1) + j] = d;
    }
    [row, cur] = [cur, row];
  }
  const rev = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const d = i === 0 ? 2 : j === 0 ? 1 : dir[i * (m + 1) + j];
    if (d === 0) { rev.push([a[alo + i - 1] === b[blo + j - 1] ? 'e' : 's', alo + i - 1, blo + j - 1]); i--; j--; }
    else if (d === 1) { rev.push(['d', alo + i - 1, -1]); i--; }
    else { rev.push(['i', -1, blo + j - 1]); j--; }
  }
  for (let k = rev.length - 1; k >= 0; k--) steps.push(rev[k]);
}

function alignRange(a, b, alo, ahi, blo, bhi, steps) {
  if (alo >= ahi && blo >= bhi) return;
  if ((ahi - alo + 1) * (bhi - blo + 1) <= DP_CELLS) return dpAlign(a, b, alo, ahi, blo, bhi, steps);
  const anchors = uniqueAnchors(a, b, alo, ahi, blo, bhi);
  if (!anchors.length) {
    // nothing unique to pin: fall back to the longest-block diff for this stretch
    for (const [tag, i1, i2, j1, j2] of opcodes(a.slice(alo, ahi), b.slice(blo, bhi))) {
      if (tag === 'equal') for (let k = 0; k < i2 - i1; k++) steps.push(['e', alo + i1 + k, blo + j1 + k]);
      else {
        for (let k = 0; k < Math.min(i2 - i1, j2 - j1); k++) steps.push(['s', alo + i1 + k, blo + j1 + k]);
        for (let k = j2 - j1; k < i2 - i1; k++) steps.push(['d', alo + i1 + k, -1]);
        for (let k = i2 - i1; k < j2 - j1; k++) steps.push(['i', -1, blo + j1 + k]);
      }
    }
    return;
  }
  let pa = alo, pb = blo;
  for (const [i, j] of anchors) {
    alignRange(a, b, pa, i, pb, j, steps);
    steps.push(['e', i, j]);
    pa = i + 1; pb = j + 1;
  }
  alignRange(a, b, pa, ahi, pb, bhi, steps);
}

/** Opcodes in the same shape as opcodes(), from the anchored alignment. Runs of one kind become one opcode. */
export function alignOpcodes(a, b) {
  const steps = [];
  alignRange(a, b, 0, a.length, 0, b.length, steps);
  const tagOf = { e: 'equal', s: 'replace', d: 'delete', i: 'insert' };
  const ops = [];
  let i = 0, j = 0;
  for (const [k] of steps) {
    const tag = tagOf[k];
    const di = k === 'i' ? 0 : 1, dj = k === 'd' ? 0 : 1;
    const last = ops[ops.length - 1];
    if (last && last[0] === tag) { last[2] += di; last[4] += dj; }
    else ops.push([tag, i, i + di, j, j + dj]);
    i += di; j += dj;
  }
  return ops;
}

const phraseTokens = (keep) => String(keep ?? DEFAULT_KEEP).split(/[,\n]/)
  .map((p) => splitScript(p).flatMap(normalize)).filter((t) => t.length);

function isKeep(tokens, keep) {
  let i = 0;
  const sorted = [...keep].sort((x, y) => y.length - x.length);
  while (i < tokens.length) {
    const p = sorted.find((ph) => ph.every((t, k) => tokens[i + k] === t));
    if (!p) return false;
    i += p.length;
  }
  return tokens.length > 0;
}

function isRestart(extra, before, after) {
  const n = extra.length;
  if (!n) return false;
  const same = (x, y) => x.length === y.length && x.every((t, k) => t === y[k]);
  if (same(before.slice(-n), extra) || same(after.slice(0, n), extra)) return true;
  // stumble like "shep- shepherd": every token is the start of an upcoming script word
  return after.length > 0 && extra.every((e) => after.slice(0, n + 2).some((a) => a.startsWith(e)));
}

/**
 * @param {string} script  the correct text
 * @param {Array<{text:string,start:number,end:number}>} words  what was said, in time order
 * @param {string} [keep]  comma-separated phrases that are fine to add (ad-libs)
 * @param {{method?: 'anchored'|'greedy'}} [opts]  'anchored' (default) or the v1 'greedy' longest-block diff
 */
export function align(script, words = [], keep = DEFAULT_KEEP, { method = 'anchored' } = {}) {
  const keepToks = phraseTokens(keep);
  const sWords = splitScript(script);
  const { toks: sT, owner: sO } = flatten(sWords);
  const pWords = words.map((w) => String(w.text || '').trim());
  const { toks: pT, owner: pO } = flatten(pWords);
  const ops = method === 'greedy' ? opcodes(sT, pT) : alignOpcodes(sT, pT);

  const sMatch = new Array(sT.length).fill(null);
  for (const [tag, i1, i2, j1] of ops) if (tag === 'equal') for (let d = 0; d < i2 - i1; d++) sMatch[i1 + d] = j1 + d;
  const pTime = (j) => { const w = words[pO[j]]; return [Number(w.start) || 0, Number(w.end) || 0]; };

  // raw issues, one per non-equal opcode
  const raw = [];
  for (const [tag, i1, i2, j1, j2] of ops) {
    if (tag === 'equal') continue;
    const s = [...new Set(sO.slice(i1, i2))], p = [...new Set(pO.slice(j1, j2))];
    let start, end;
    if (p.length) {
      start = Math.min(...p.map((i) => Number(words[i].start) || 0));
      end = Math.max(...p.map((i) => Number(words[i].end) || 0));
    } else {
      start = j1 > 0 ? pTime(j1 - 1)[1] : pT.length ? pTime(0)[0] : 0;
      end = Math.max(start, j1 < pT.length ? pTime(j1)[0] : start);
    }
    raw.push({ s, p, start, end, i1, i2 });
  }
  // merge issues that share a displayed word (e.g. "3:16" said as "three fifteen")
  const merged = [];
  for (const it of raw) {
    const m = merged[merged.length - 1];
    if (m && (it.s.some((x) => m.s.includes(x)) || it.p.some((x) => m.p.includes(x)))) {
      m.s = [...new Set([...m.s, ...it.s])].sort((x, y) => x - y);
      m.p = [...new Set([...m.p, ...it.p])].sort((x, y) => x - y);
      m.start = Math.min(m.start, it.start); m.end = Math.max(m.end, it.end); m.i2 = it.i2;
    } else merged.push({ ...it });
  }

  const r3 = (n) => Math.round(n * 1000) / 1000;
  const issues = merged.map((it, id) => {
    const saidToks = it.p.flatMap((i) => normalize(pWords[i]));
    const core = saidToks.filter((t) => !FILLERS.has(t));
    let type, action;
    if (it.s.length && it.p.length) [type, action] = ['wrong', 'regenerate'];
    else if (it.s.length) [type, action] = ['missing', 'insert'];
    else if (saidToks.length && !core.length) [type, action] = ['filler', 'cut'];
    else if (isKeep(core, keepToks)) [type, action] = ['adlib', 'keep'];
    else if (isRestart(core, sT.slice(Math.max(0, it.i1 - 12), it.i1), sT.slice(it.i2, it.i2 + 12))) [type, action] = ['restart', 'cut'];
    else [type, action] = ['extra', 'cut'];
    const anchor = it.s.length ? it.s[0] - 1 : it.i1 > 0 ? sO[it.i1 - 1] : -1;
    return {
      id, key: `${type}@${r3(it.start)}`, type, action, anchor, start: r3(it.start), end: r3(it.end),
      script: it.s, spoken: it.p, should: it.s.map((i) => sWords[i]).join(' '), said: it.p.map((i) => pWords[i]).join(' '),
    };
  });

  const wordIssue = new Map();
  issues.forEach((iss) => iss.script.forEach((i) => wordIssue.set(i, iss.id)));
  const scriptWords = sWords.map((text, i) => ({ text, issue: wordIssue.get(i) ?? null, start: null, end: null }));
  sO.forEach((owner, k) => {
    const j = sMatch[k];
    if (j == null) return;
    const [st, en] = pTime(j);
    const o = scriptWords[owner];
    o.start = o.start == null ? st : Math.min(o.start, st);
    o.end = o.end == null ? en : Math.max(o.end, en);
  });
  for (const o of scriptWords) {
    if (o.issue == null) continue;
    o.start ??= issues[o.issue].start;
    o.end ??= issues[o.issue].end;
  }
  const matched = scriptWords.filter((w) => w.issue == null).length;
  return {
    scriptWords, issues,
    stats: { scriptWords: sWords.length, spokenWords: words.length, matched, accuracy: sWords.length ? Math.round((1000 * matched) / sWords.length) / 10 : 0 },
  };
}

/** Apply the user's chosen actions (saved by issue key) on top of the suggestions. */
export const withActions = (issues, chosen = {}) => issues.map((i) => ({ ...i, action: chosen[i.key] ?? i.action }));

/**
 * Source-file time ranges to remove for issues marked "cut". Each range also swallows the
 * pause that follows the mistake (up to 0.8 s) so the restart joins cleanly.
 * Pass the take's in/out so a mistake at the very start or end leaves no sliver behind.
 */
export function cutRanges(issues, words, { takeIn = null, takeOut = null } = {}) {
  const ranges = [];
  for (const iss of issues) {
    if (iss.action !== 'cut' || !iss.spoken.length) continue;
    const a = Math.min(...iss.spoken), b = Math.max(...iss.spoken);
    const start = Number(words[a].start), end = Number(words[b].end);
    const prevEnd = a > 0 ? Number(words[a - 1].end) : start - 0.2;
    const nextStart = b < words.length - 1 ? Number(words[b + 1].start) : end + 0.2;
    // a mistake at the very start or end of the take also takes the silence before/after it
    const cs = a === 0 && takeIn != null ? Math.min(takeIn, start) : Math.min(start, Math.max(start - 0.04, prevEnd + 0.02));
    const ce = b === words.length - 1 && takeOut != null ? Math.max(takeOut, end) : Math.max(end + 0.02, Math.min(nextStart - 0.08, end + 0.8));
    ranges.push({ start: cs, end: Math.max(cs, ce) });
  }
  ranges.sort((x, y) => x.start - y.start);
  const out = [];
  for (const r of ranges) {
    const l = out[out.length - 1];
    if (l && r.start <= l.end + 0.01) l.end = Math.max(l.end, r.end);
    else out.push({ ...r });
  }
  return out.map((r) => ({ start: Math.round(r.start * 1000) / 1000, end: Math.round(r.end * 1000) / 1000 }));
}

/**
 * Remove source-time ranges from every timeline clip that plays `path`, splitting clips as needed.
 * Returns a new clips array. Running it twice with the same ranges changes nothing.
 */
export function subtractRanges(clips, path, ranges, makeId = () => Math.random().toString(36).slice(2, 10)) {
  const out = [];
  for (const c of clips) {
    const cin = c.in || 0, cout = c.out ?? c.info?.duration ?? cin;
    const hits = c.path === path ? ranges.filter((r) => r.end > cin && r.start < cout) : [];
    if (!hits.length) { out.push(c); continue; }
    const pieces = [];
    let pos = cin;
    for (const r of hits) {
      if (r.start > pos) pieces.push([pos, r.start]);
      pos = Math.max(pos, r.end);
    }
    if (pos < cout) pieces.push([pos, cout]);
    const kept = pieces.filter(([a, b]) => b - a >= 0.08);
    kept.forEach(([a, b], k) => out.push({ ...c, id: k === 0 ? c.id : makeId(), in: a, out: b, transition: k === kept.length - 1 ? c.transition ?? null : null }));
  }
  return out;
}

/** Timeline time where source time `t` of `path` plays, or null if that moment is not on the timeline. */
export function sourceToTimeline(clips, items, path, t) {
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (c.path !== path) continue;
    const cin = c.in || 0, cout = c.out ?? cin;
    if (t >= cin - 1e-3 && t <= cout + 1e-3) return items[i].start + (Math.min(Math.max(t, cin), cout) - cin) / (c.speed || 1);
  }
  return null;
}

/**
 * Captions that use the script's exact words, timed to the delivery.
 * mapTime(sourceSeconds) -> timeline seconds or null (cut). Words fixed by "cut" are left out.
 */
export function scriptCues(scriptWords, issues, mapTime, { maxWords = 7, maxDur = 3.2 } = {}) {
  const timed = [];
  for (const w of scriptWords) {
    const iss = w.issue != null ? issues[w.issue] : null;
    if (iss && iss.action === 'cut') continue;
    if (w.start == null) continue;
    const s = mapTime(w.start), e = mapTime(w.end);
    if (s == null && e == null) continue;
    timed.push({ text: w.text, start: s ?? e, end: Math.max(e ?? s, s ?? e) });
  }
  const cues = [];
  let cur = [];
  const flush = () => { if (cur.length) cues.push(cur); cur = []; };
  timed.forEach((w, i) => {
    if (cur.length && w.start - cur[cur.length - 1].end > 0.8) flush();
    cur.push(w);
    const next = timed[i + 1];
    if (!next || cur.length >= maxWords || w.end - cur[0].start > maxDur || /[.!?;:]["”')\]]?$/.test(w.text)) flush();
  });
  flush();
  return cues.map((c, i) => {
    const start = c[0].start;
    let end = Math.max(c[c.length - 1].end, start + 0.6);
    if (cues[i + 1]) end = Math.min(end, cues[i + 1][0].start);
    return { start: Math.round(start * 1000) / 1000, end: Math.round(Math.max(end, start + 0.2) * 1000) / 1000, text: c.map((w) => w.text).join(' ') };
  });
}

/** The fix list handed to the voice + lip-sync stage. */
export function fixList({ source, take, script, result, issues }) {
  return {
    tool: 'Mabrig Script Lock', version: 1, source, take, accuracy: result.stats.accuracy, script,
    fixes: issues.filter((i) => i.action !== 'keep').map(({ id, type, action, start, end, said, should }) => ({ id, type, action, start, end, said, should_say: should })),
  };
}
