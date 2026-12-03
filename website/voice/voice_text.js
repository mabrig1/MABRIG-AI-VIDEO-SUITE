// Text preparation for voice cloning (pure JS, no Node imports, so the phone app
// at website/voice/ can import the same file).
// - cleans Markdown, URLs and symbols so they read well aloud
// - reads Bible references naturally: "1 Cor 13:4-7 (KJV)" -> "First Corinthians chapter 13, verses 4 to 7, K J V"
// - splits long scripts into sentence-aligned chunks the model can read (max ~300 chars per call)

const BOOKS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth', 'Samuel', 'Kings', 'Chronicles',
  'Ezra', 'Nehemiah', 'Esther', 'Job', 'Psalms', 'Psalm', 'Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Song of Songs',
  'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos', 'Obadiah', 'Jonah', 'Micah', 'Nahum',
  'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah', 'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans',
  'Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', 'Thessalonians', 'Timothy', 'Titus', 'Philemon',
  'Hebrews', 'James', 'Peter', 'Jude', 'Revelation',
];
const ABBR = {
  Gen: 'Genesis', Ex: 'Exodus', Exod: 'Exodus', Lev: 'Leviticus', Deut: 'Deuteronomy', Josh: 'Joshua', Ps: 'Psalm', Psa: 'Psalm',
  Prov: 'Proverbs', Eccl: 'Ecclesiastes', Isa: 'Isaiah', Jer: 'Jeremiah', Ezek: 'Ezekiel', Dan: 'Daniel', Hos: 'Hosea',
  Mic: 'Micah', Hab: 'Habakkuk', Zech: 'Zechariah', Mal: 'Malachi', Matt: 'Matthew', Mt: 'Matthew', Mk: 'Mark', Lk: 'Luke',
  Jn: 'John', Rom: 'Romans', Cor: 'Corinthians', Gal: 'Galatians', Eph: 'Ephesians', Phil: 'Philippians', Col: 'Colossians',
  Thess: 'Thessalonians', Tim: 'Timothy', Heb: 'Hebrews', Jas: 'James', Pet: 'Peter', Rev: 'Revelation',
};
const ORD = { 1: 'First', 2: 'Second', 3: 'Third', I: 'First', II: 'Second', III: 'Third' };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NAMES = [...new Set([...BOOKS, ...Object.keys(ABBR)])].sort((a, b) => b.length - a.length).map(esc).join('|');
const SCRIPTURE = new RegExp(
  String.raw`\b(?:(1|2|3|I{1,3})\s*)?(${NAMES})\.?\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?(?:\s*\((KJV|NKJV|NIV|ESV|AMP|NLT|NASB|MSG)\))?`,
  'g',
);

export function speakScripture(text) {
  return text.replace(SCRIPTURE, (_m, num, book, ch, v1, v2, ver) => {
    const b = ABBR[book] || book;
    const pre = num ? `${ORD[num] || num} ` : '';
    const verses = v2 ? `verses ${v1} to ${v2}` : `verse ${v1}`;
    return `${pre}${b} chapter ${ch}, ${verses}${ver ? ', ' + ver.split('').join(' ') : ''}`;
  });
}

export function cleanText(text = '', { scripture = true } = {}) {
  let t = String(text).replace(/\r\n?/g, '\n');
  t = t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/—/g, ', ').replace(/…/g, '...');
  t = t.replace(/^\s{0,3}#{1,6}\s*/gm, '');                    // markdown headings
  t = t.replace(/(\*\*|__|\*|_|`)(.+?)\1/g, '$2');              // bold / italics / code
  t = t.replace(/^\s*[-*•]\s+/gm, '');                     // bullets
  t = t.replace(/https?:\/\/(?:www\.)?([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)(?:\/\S*?)?(?=[.,;:!?)]*(?:\s|$))/g,
    (_m, host) => host.replace(/\./g, ' dot '));                // URLs -> "mabrigkorie dot org"
  t = t.replace(/&/g, ' and ');
  if (scripture) t = speakScripture(t);
  t = t.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

const SENT = /(?<=[.!?])["')\]]*\s+(?=["'([]?[A-Z0-9À-ɏͰ-ϿЀ-ӿ])/;

function splitLong(sentence, max) {
  if (sentence.length <= max) return [sentence];
  const pieces = [];
  for (const piece of sentence.split(/(?<=[,;:])\s+/)) {
    if (piece.length <= max) { pieces.push(piece); continue; }
    let buf = '';
    for (const w of piece.split(/\s+/)) {
      if (buf && buf.length + w.length + 1 > max) { pieces.push(buf); buf = w; } else buf = buf ? `${buf} ${w}` : w;
    }
    if (buf) pieces.push(buf);
  }
  const out = [];
  let cur = '';
  for (const p of pieces) {
    if (cur && cur.length + p.length + 1 > max) { out.push(cur); cur = p; } else cur = cur ? `${cur} ${p}` : p;
  }
  if (cur) out.push(cur);
  return out;
}

/** Split into chunks of whole sentences. para_end marks the last chunk of a paragraph (longer pause after it). */
export function splitChunks(text, max = 260) {
  const chunks = [];
  for (const para of text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    const flat = para.replace(/\s*\n\s*/g, ' ');
    const sentences = flat.split(SENT).flatMap((s) => splitLong(s.trim(), max)).filter(Boolean);
    const list = [];
    let cur = '';
    for (const s of sentences) {
      if (cur && cur.length + s.length + 1 > max) { list.push(cur); cur = s; } else cur = cur ? `${cur} ${s}` : s;
    }
    if (cur) list.push(cur);
    list.forEach((c, i) => chunks.push({ text: c, para_end: i === list.length - 1 }));
  }
  return chunks;
}

/** Delivery presets shared by the desktop app and the phone app. */
export const VOICE_PRESETS = {
  teaching: { name: 'Calm teaching', exaggeration: 0.35, cfg: 0.5, temperature: 0.7, pause: 300 },
  natural: { name: 'Natural', exaggeration: 0.5, cfg: 0.5, temperature: 0.8, pause: 250 },
  narration: { name: 'Audiobook', exaggeration: 0.4, cfg: 0.45, temperature: 0.7, pause: 350 },
  preaching: { name: 'Fiery preaching', exaggeration: 0.85, cfg: 0.3, temperature: 0.85, pause: 400 },
};

export const VOICE_LANGUAGES = {
  en: 'English', fr: 'French', es: 'Spanish', pt: 'Portuguese', sw: 'Swahili', ar: 'Arabic', de: 'German', it: 'Italian',
  nl: 'Dutch', hi: 'Hindi', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', tr: 'Turkish', pl: 'Polish',
  he: 'Hebrew', el: 'Greek', da: 'Danish', fi: 'Finnish', no: 'Norwegian', sv: 'Swedish', ms: 'Malay',
};

/** Rough spoken length: about 150 words per minute. */
export const estimateSeconds = (text = '') => (text.trim() ? text.trim().split(/\s+/).length / 150 * 60 : 0);
