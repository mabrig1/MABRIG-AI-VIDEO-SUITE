// Mabrig Social: turn one master post into a correct post for every platform.
// Counts characters the way each network does, budgets hashtags, splits threads at
// sentence boundaries, shortens single posts without cutting a word or the link,
// and checks the media against each platform's limits.
import { PLATFORMS } from './platforms.js';

const URL_RE = /https?:\/\/[^\s]*[^\s.,!?;:)"'”’]/g; // trailing punctuation isn't part of the link
const TAG_RE = /(^|\s)#([\p{L}\p{N}_]+)/gu;
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;

function graphemes(s) {
  if (!seg) return [...s].length;
  let n = 0;
  for (const _ of seg.segment(s)) n++;
  return n;
}

// X weights: code points in these ranges count 1, everything else (CJK, emoji) counts 2.
function xWeight(cp) {
  return cp <= 4351 || (cp >= 8192 && cp <= 8205) || (cp >= 8208 && cp <= 8223) || (cp >= 8242 && cp <= 8247) ? 1 : 2;
}

const ASTRAL = /[\uD800-\uDFFF]/;
const PICTO = /\p{Extended_Pictographic}/u;
const NON_ASCII = /[^\x00-\x7F]/;

/** Length of text as the platform counts it. */
export function measure(platform, text) {
  const p = PLATFORMS[platform];
  if (!p) throw new Error(`Unknown platform: ${platform}`);
  let t = text;
  let extra = 0;
  if (p.linkCost && t.includes('://')) {
    t = t.replace(URL_RE, () => { extra += p.linkCost; return ''; });
  }
  if (!NON_ASCII.test(t)) return t.length + extra; // fast path: plain ASCII counts 1 everywhere
  if (p.count === 'graphemes') return graphemes(t) + extra;
  if (p.count === 'x') {
    let n = 0;
    if (seg && PICTO.test(t)) {
      for (const { segment } of seg.segment(t)) n += segment.length > 1 && PICTO.test(segment) ? 2 : xWeight(segment.codePointAt(0));
    } else for (const ch of t) n += xWeight(ch.codePointAt(0));
    return n + extra;
  }
  return ASTRAL.test(t) ? [...t].length + extra : t.length + extra;
}

export function extractHashtags(text) {
  const tags = [];
  for (const m of text.matchAll(TAG_RE)) if (!tags.includes(m[2])) tags.push(m[2]);
  return tags;
}

export function stripHashtags(text) {
  return text.replace(TAG_RE, '$1').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
}

function sentences(text) {
  // Keeps the end punctuation and paragraph breaks with the sentence before them.
  // Links are protected first so a dot inside a URL never ends a sentence.
  const links = [];
  const safe = text.replace(URL_RE, (u) => `\u0001${links.push(u) - 1}\u0002`);
  const out = [];
  const re = /[^.!?\n]+(?:[.!?]+["'”’)]*|\n+|$)\s*/g;
  for (const m of safe.matchAll(re)) if (m[0].trim()) out.push(m[0].replace(/\u0001(\d+)\u0002/g, (_, i) => links[+i]));
  return out;
}

function hardSplit(platform, s, limit) {
  const words = s.split(/(\s+)/);
  const parts = [];
  let cur = '';
  for (const w of words) {
    if (measure(platform, w) > limit) { // one "word" longer than a post: cut it by characters
      for (const ch of w) {
        if (measure(platform, cur + ch) > limit) { parts.push(cur.trim()); cur = ''; }
        cur += ch;
      }
    } else if (measure(platform, cur + w) > limit && cur.trim()) { parts.push(cur.trim()); cur = w.trimStart(); } else cur += w;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** Split text into thread posts at sentence boundaries, numbered "1/3" when more than one. */
export function splitThread(platform, text, limit = PLATFORMS[platform].limit) {
  if (measure(platform, text) <= limit) return [text.trim()];
  const reserve = 6; // " 10/12"
  const room = limit - reserve;
  const parts = [];
  let cur = '';
  let len = 0; // running length; counts trailing spaces, so it errs on the safe side
  for (const s of sentences(text)) {
    const n = measure(platform, s);
    const pieces = n - (s.length - s.trimEnd().length) > room ? hardSplit(platform, s, room) : [s];
    for (const piece of pieces) {
      const m = pieces.length === 1 ? n : measure(platform, piece);
      if (len + m > room && cur.trim()) { parts.push(cur.trim()); cur = piece; len = m; } else { cur += piece; len += m; }
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.map((p, i) => `${p} ${i + 1}/${parts.length}`);
}

/** Shorten to fit, ending on a sentence (or word) boundary, keeping the first link. */
export function shorten(platform, text, limit) {
  if (measure(platform, text) <= limit) return text;
  const link = (text.match(URL_RE) || [])[0];
  const body = link ? text.replace(link, '').replace(/[ \t]{2,}/g, ' ').trim() : text;
  const tail = link ? ` ${link}` : '';
  const budget = limit - measure(platform, tail) - 1;
  let out = '';
  let len = 0;
  for (const s of sentences(body)) {
    const n = measure(platform, s);
    if (len + n - (s.length - s.trimEnd().length) > budget) break;
    out += s; len += n;
  }
  if (!out.trim()) {
    for (const w of body.split(/(\s+)/)) {
      if (measure(platform, out + w) > budget - 1) break;
      out += w;
    }
    out = out.trim() + '…';
  }
  return (out.trim() + tail).trim();
}

const ASPECT_TOL = 0.04;
function aspectOk(w, h, list) {
  const r = w / h;
  return list.some((a) => { const [x, y] = a.split(':').map(Number); return Math.abs(r - x / y) / (x / y) <= ASPECT_TOL; });
}

/** Check media ({type:'video'|'image', width, height, duration, alt}) against platform rules. */
export function validateMedia(platform, media = []) {
  const p = PLATFORMS[platform];
  const errors = [];
  const warnings = [];
  if (p.needsMedia && !media.length) errors.push(`${p.name} needs a photo or video.`);
  if (p.needsVideo && media.length && !media.some((m) => m.type === 'video')) errors.push(`${p.name} needs a video.`);
  if (media.length > p.maxMedia) errors.push(`${p.name} takes at most ${p.maxMedia} media files (got ${media.length}).`);
  for (const m of media) {
    if (m.type === 'video') {
      if (m.duration > p.video.maxSec) errors.push(`${p.name} videos can be up to ${p.video.maxSec}s (this one is ${Math.round(m.duration)}s).`);
      if (m.width && m.height && !aspectOk(m.width, m.height, p.video.aspects)) warnings.push(`${p.name} prefers ${p.video.aspects.join(' or ')}; this video is ${m.width}×${m.height}.`);
    } else if (m.type === 'image' && !m.alt) warnings.push('Add alt text to images so people using screen readers can follow.');
  }
  return { errors, warnings };
}

/**
 * Adapt a master post to one platform.
 * master: { text, hashtags?: string[], link?: string, title?: string, media?: [] }
 * returns { platform, parts: string[], title?, hashtags, errors, warnings }
 */
export function adapt(master, platform) {
  const p = PLATFORMS[platform];
  if (!p) throw new Error(`Unknown platform: ${platform}`);
  const warnings = [];
  const errors = [];
  const tags = [...new Set([...(master.hashtags || []).map((t) => t.replace(/^#/, '')), ...extractHashtags(master.text)])];
  const wantTags = Math.min(p.maxHashtags, p.idealHashtags ?? p.maxHashtags);
  const useTags = tags.slice(0, wantTags);
  if (tags.length > useTags.length) warnings.push(useTags.length ? `Kept the first ${useTags.length} hashtags for ${p.name}.` : `${p.name} doesn't use hashtags; they were removed.`);
  let body = stripHashtags(master.text);
  if (master.link && !body.includes(master.link)) body += p.linksClickable === false ? '\n\nLink in bio.' : `\n\n${master.link}`;
  else if (p.linksClickable === false && URL_RE.test(body)) {
    body = body.replace(URL_RE, '(link in bio)');
    warnings.push(`Links aren't clickable on ${p.name}; replaced with "link in bio".`);
  }
  URL_RE.lastIndex = 0;
  const tagLine = useTags.length ? useTags.map((t) => `#${t}`).join(' ') : '';
  let parts;
  if (p.thread) {
    // Hashtags never get a post of their own: they ride on the last post or are dropped.
    parts = splitThread(platform, body);
    if (tagLine) {
      const withTags = splitThread(platform, `${body}\n\n${tagLine}`);
      if (withTags.length === parts.length) parts = withTags;
      else if (measure(platform, `${parts.at(-1)} ${tagLine}`) <= p.limit) parts[parts.length - 1] += ` ${tagLine}`;
      else warnings.push(`No room for hashtags on ${p.name}; they were left off.`);
    }
  } else {
    const room = p.limit - (tagLine ? measure(platform, tagLine) + 2 : 0);
    const short = shorten(platform, body, room);
    if (short !== body) warnings.push(`Shortened to fit ${p.name}'s ${p.limit}-character limit.`);
    parts = [tagLine ? `${short}\n\n${tagLine}` : short];
    if (p.idealLength && measure(platform, short) > p.idealLength) warnings.push(`Posts under ${p.idealLength} characters usually do better on ${p.name}.`);
  }
  for (const part of parts) if (measure(platform, part) > p.limit) errors.push(`A ${p.name} post is over ${p.limit} characters.`);
  const out = { platform, parts, hashtags: useTags, errors, warnings };
  if (p.titleLimit) {
    const title = master.title || stripHashtags(master.text).split(/[.!?\n]/)[0];
    out.title = shorten(platform, title, p.titleLimit);
  }
  const m = validateMedia(platform, master.media);
  out.errors.push(...m.errors);
  out.warnings.push(...m.warnings);
  return out;
}

export function adaptAll(master, platforms) {
  return Object.fromEntries(platforms.map((pl) => [pl, adapt(master, pl)]));
}

/** What naive cross-posting (the same text everywhere) would get wrong. */
export function naiveErrors(master, platform) {
  const p = PLATFORMS[platform];
  const errs = [];
  const text = master.link && !master.text.includes(master.link) ? `${master.text}\n\n${master.link}` : master.text;
  if (measure(platform, text) > p.limit) errs.push('too long');
  if (extractHashtags(text).length > p.maxHashtags) errs.push('too many hashtags');
  errs.push(...validateMedia(platform, master.media).errors);
  return errs;
}
