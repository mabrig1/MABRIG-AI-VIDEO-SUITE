// Offline auto-subtitles with whisper.cpp, plus SRT/ASS helpers.
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { runFFmpeg, probe, tmpFile } from './ffmpeg.js';
import { whisperBinary, whisperModelPath } from './models.js';
import { KARAOKE_STYLES, cueWordsMatch } from './karaoke.js';

const pad = (n, l = 2) => String(n).padStart(l, '0');
export function srtTime(t) {
  const ms = Math.round(t * 1000);
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}
const assTime = (t) => {
  const cs = Math.round(t * 100);
  return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
};
const parseTime = (s) => {
  const m = s.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000 : 0;
};

export function parseSrt(text) {
  return text.replace(/\r/g, '').split(/\n\s*\n/).map((block) => {
    const lines = block.trim().split('\n');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) return null;
    const [a, b] = lines[ti].split('-->');
    return { start: parseTime(a), end: parseTime(b), text: lines.slice(ti + 1).join('\n').trim() };
  }).filter((c) => c && c.text);
}

export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');

/** ASS colour: &HAABBGGRR (AA: 00 = opaque) */
const assColor = (hex = '#FFFFFF', alpha = 0) => {
  const h = hex.replace('#', '').padEnd(6, '0');
  return `&H${pad(alpha.toString(16).toUpperCase())}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
};

const ASS_FORMAT = 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding';
const FONT_NAMES = { bold: ['Arial', -1], regular: ['Arial', 0], serif: ['Georgia', -1] };
const escAss = (t) => t.replace(/\\/g, '\\\\').replace(/{/g, '\\{').replace(/}/g, '\\}').replace(/\r?\n/g, '\\N');

/** Inline override colour, e.g. {\c&H4FD5FF&} */
const inlineColor = (hex = '#FFFFFF') => {
  const h = hex.replace('#', '').padEnd(6, '0');
  return `&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase();
};

function styleLine(name, { font = 'Arial', bold = -1, size, color = '#FFFFFF', boxed = false, boxColor = '#000000', boxAlpha = 0x40, shadow = 0, align = 2, mL = 0, mR = 0, mV = 0, outlineW }) {
  const outline = outlineW ?? (boxed ? Math.round(size * 0.22) : Math.max(2, Math.round(size / 16)));
  return `Style: ${name},${font},${size},${assColor(color)},${assColor('#FFD54F')},${assColor(boxed ? boxColor : '#000000', boxed ? boxAlpha : 0x20)},${assColor('#000000', 0x70)},${bold},0,0,0,100,100,0,0,${boxed ? 3 : 1},${outline},${shadow},${align},${mL},${mR},${mV},1`;
}

// ---------- word-by-word ("karaoke") captions ----------

/** One ASS event per spoken word: the whole line is shown, the current word is highlighted. */
function karaokeEvents(cue, look, styleName, k) {
  const words = cue.words.filter((w) => w.text.trim());
  const show = (t) => escAss(look.uppercase ? t.toUpperCase() : t);
  const active = inlineColor(look.active);
  const pop = Math.round((look.pop || 1.1) * 100);
  const box = look.activeBox ? `\\3c${inlineColor(look.activeBox)}\\bord${Math.max(6, Math.round(16 * k))}` : '';
  const ev = [];
  words.forEach((w, i) => {
    const start = i === 0 ? Math.min(cue.start, w.start) : w.start;
    const end = i < words.length - 1 ? words[i + 1].start : Math.max(cue.end, w.end);
    if (end - start < 0.01) return;
    const line = words.map((x, j) => (j === i
      ? `{\\c${active}${box}\\fscx100\\fscy100\\t(0,90,\\fscx${pop}\\fscy${pop})}${show(x.text.trim())}{\\r}`
      : show(x.text.trim()))).join(' ');
    ev.push(`Dialogue: 1,${assTime(start)},${assTime(end)},${styleName},,0,0,0,,${line}`);
  });
  return ev;
}

/**
 * Build one ASS document holding text overlays and/or subtitles. Rendered by
 * libass inside FFmpeg, so no font-file paths are needed and it works the same
 * on every FFmpeg build.
 * subStyle.karaoke = 'fire' | 'green' | 'box' | 'clean' turns on word-by-word animation
 * for cues that carry word timings (cue.words).
 */
export function buildAssDoc(W, H, { cues = [], subStyle = {}, texts = [], textStyles = {}, total = 0 } = {}) {
  const k = Math.min(W, H) / 1080;
  const styles = [];
  const events = [];
  if (cues.length) {
    const look = subStyle.karaoke ? KARAOKE_STYLES[subStyle.karaoke] || KARAOKE_STYLES.fire : null;
    const size = Math.round((subStyle.size || (look ? 72 : 56)) * k);
    const mV = Math.round(H * (subStyle.marginV ?? (W < H ? 0.22 : 0.07)));
    styles.push(styleLine('Sub', { size, color: subStyle.color || '#FFFFFF', boxed: subStyle.box !== false, boxColor: subStyle.boxColor || '#000000',
      shadow: subStyle.box === false ? 1 : 0, align: 2, mL: Math.round(W * 0.06), mR: Math.round(W * 0.06), mV }));
    if (look) {
      // heavy outline + shadow instead of a box: the social-media caption look
      styles.push(styleLine('Kar', { size, color: look.color, boxed: false, shadow: Math.max(1, Math.round(3 * k)), align: 2,
        mL: Math.round(W * 0.07), mR: Math.round(W * 0.07), mV, outlineW: Math.max(3, Math.round(size / 11)) }));
    }
    for (const c of cues) {
      if (look && cueWordsMatch(c)) { events.push(...karaokeEvents(c, look, 'Kar', k)); continue; }
      const txt = (subStyle.uppercase || look?.uppercase) ? c.text.toUpperCase() : c.text;
      events.push(`Dialogue: 1,${assTime(c.start)},${assTime(c.end)},${look ? 'Kar' : 'Sub'},,0,0,0,,${escAss(txt)}`);
    }
  }
  texts.filter((t) => t.text?.trim()).forEach((t, i) => {
    const st = textStyles[t.style] || Object.values(textStyles)[0] || {};
    const [font, bold] = FONT_NAMES[st.font] || FONT_NAMES.bold;
    const size = Math.round((t.size || st.size || 80) * k);
    const name = `T${i}`;
    styles.push(styleLine(name, { font, bold, size, color: t.color || st.color, boxed: t.box ?? st.box, boxColor: t.boxColor || st.boxColor, boxAlpha: 0x20, shadow: st.shadow ? Math.max(1, Math.round(3 * k)) : 0, align: 5 }));
    const pos = {
      top: [8, W / 2, H * 0.08], bottom: [2, W / 2, H * 0.9], lower: [1, W * 0.06, H * 0.86], center: [5, W / 2, H / 2],
    }[t.position || 'center'] || [5, W / 2, H / 2];
    const s = t.start || 0, e = t.end ?? total;
    const fd = Math.round(Math.min(400, ((e - s) * 1000) / 3));
    const anim = t.animation === 'none' ? '' : t.animation === 'pop' ? `\\fscx70\\fscy70\\t(0,250,\\fscx100\\fscy100)\\fad(${fd},${fd})` : `\\fad(${fd},${fd})`;
    events.push(`Dialogue: 2,${assTime(s)},${assTime(e)},${name},,0,0,0,,{\\an${pos[0]}\\pos(${Math.round(pos[1])},${Math.round(pos[2])})${anim}}${escAss(t.text)}`);
  });
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
${ASS_FORMAT}
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}

/** Subtitles-only ASS (used for "Export captions as .ass"). */
export const buildAss = (cues, W, H, style = {}) => buildAssDoc(W, H, { cues, subStyle: style });

const JUNK = /^\[(BLANK_AUDIO|MUSIC|Music|music|SOUND|Applause|APPLAUSE|Laughter|LAUGHTER|inaudible|INAUDIBLE)\]$|^\(.*\)$|^\*.*\*$/;

/**
 * Clean whisper.cpp's one-word-per-cue output (-ml 1 -sow): drop junk tokens,
 * glue stray punctuation onto the previous word and keep times monotonic.
 * @returns {Array<{start:number,end:number,text:string}>}
 */
export function cleanWords(raw) {
  const out = [];
  for (const c of raw) {
    const text = c.text.replace(/\s+/g, ' ').trim();
    if (!text || JUNK.test(text)) continue;
    if (/^[^\p{L}\p{N}]+$/u.test(text) && out.length) { out[out.length - 1].text += text; out[out.length - 1].end = Math.max(out[out.length - 1].end, c.end); continue; }
    const prev = out[out.length - 1];
    let start = Math.max(c.start, prev ? prev.end : 0);
    let end = Math.max(c.end, start + 0.08);
    out.push({ start: +start.toFixed(3), end: +end.toFixed(3), text });
  }
  return out;
}

/**
 * Group timed words into caption lines. Breaks at sentence ends, pauses,
 * a character limit or a word limit. Each cue keeps its words for karaoke.
 */
export function wordsToCues(words, { maxChars = 42, maxWords = 0, gap = 0.6 } = {}) {
  const cues = [];
  let cur = null;
  const flush = () => { if (cur?.words.length) cues.push({ start: cur.words[0].start, end: cur.words[cur.words.length - 1].end, text: cur.words.map((w) => w.text).join(' '), words: cur.words }); cur = null; };
  for (const w of words) {
    if (cur) {
      const last = cur.words[cur.words.length - 1];
      const len = cur.words.reduce((a, x) => a + x.text.length + 1, 0) + w.text.length;
      if (w.start - last.end > gap || len > maxChars || (maxWords && cur.words.length >= maxWords) || /[.!?]["')\]]?$/.test(last.text)) flush();
    }
    if (!cur) cur = { words: [] };
    cur.words.push({ ...w });
  }
  flush();
  return cues;
}

const wordsRelative = async (file, o) => cleanWords(await transcribe(file, { ...o, maxLen: 1, wordTimes: false, _raw: true }));

/**
 * Transcribe to timed words (one entry per spoken word), entirely offline.
 * Times are in source-file seconds (o.in is added back). Same options as transcribe().
 */
export async function transcribeWords(file, o = {}) {
  const off = o.in || 0;
  return (await wordsRelative(file, o)).map((w) => ({ ...w, start: +(w.start + off).toFixed(3), end: +(w.end + off).toFixed(3) }));
}

/**
 * Transcribe a media file to subtitle cues entirely offline.
 * @param {object} o  { model:'base', language:'auto', translate:false, maxLen:42, wordTimes:false, whisperPath, onProgress, signal }
 *   wordTimes: true → every cue also carries .words (for word-by-word animated captions)
 */
export async function transcribe(file, o = {}) {
  if (o.wordTimes && !o._raw) {
    return wordsToCues(await wordsRelative(file, o), { maxChars: o.maxLen || 42, maxWords: o.maxWords || 0 });
  }
  const bin = whisperBinary(o.whisperPath);
  if (!bin) throw new Error('whisper.cpp is not installed yet. Open AI Tools → Setup to install it (one click, free).');
  const model = whisperModelPath(o.model || 'base');
  if (!fs.existsSync(model)) throw new Error(`Whisper model "${o.model || 'base'}" is not downloaded yet. Open AI Tools → Setup.`);
  const info = await probe(file);
  if (!info.hasAudio) throw new Error('This clip has no audio to transcribe.');

  // 1) Extract 16 kHz mono WAV (what Whisper expects)
  const wav = tmpFile('.wav');
  const start = o.in || 0, len = (o.out ?? info.duration) - start;
  await runFFmpeg(['-ss', String(start), '-t', String(len), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav],
    { duration: len, onProgress: (p) => o.onProgress?.(p * 0.1), signal: o.signal });

  // 2) Run whisper.cpp
  const base = wav.replace(/\.wav$/, '');
  const threads = Math.max(2, Math.min(8, os.cpus().length - 1));
  const args = ['-m', model, '-f', wav, '-of', base, '-osrt', '-pp', '-t', String(threads), '-l', o.language || 'auto'];
  if (o.translate) args.push('-tr');
  if (o.maxLen) args.push('-ml', String(o.maxLen), '-sow');
  if (o.prompt) args.push('--prompt', o.prompt);
  await new Promise((resolve, reject) => {
    const p = spawn(bin, args, { windowsHide: true });
    let err = '';
    const onData = (d) => {
      const s = d.toString();
      err = (err + s).slice(-4000);
      const m = [...s.matchAll(/progress\s*=\s*(\d+)%/g)].pop();
      if (m) o.onProgress?.(0.1 + (Number(m[1]) / 100) * 0.88);
    };
    p.stderr.on('data', onData);
    p.stdout.on('data', onData);
    const abort = () => p.kill('SIGKILL');
    o.signal?.addEventListener('abort', abort, { once: true });
    p.on('error', (e) => reject(new Error(`Could not start whisper.cpp: ${e.message}`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(o.signal?.aborted ? 'Cancelled' : `whisper.cpp failed:\n${err.slice(-1500)}`))));
  });

  const srtPath = base + '.srt';
  const parsed = parseSrt(fs.readFileSync(srtPath, 'utf8'));
  fs.rmSync(wav, { force: true });
  fs.rmSync(srtPath, { force: true });
  o.onProgress?.(1);
  if (o._raw) return parsed; // times relative to o.in, like the normal cues
  return parsed
    .map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }))
    .filter((c) => c.text && !JUNK.test(c.text));
}

/** Map cues from a source clip's own time to timeline time, using the clip layout. */
export function cuesToTimeline(cues, clip, clipStart) {
  const sp = clip.speed || 1;
  return cues
    .map((c) => ({ ...c, start: clipStart + (c.start) / sp, end: clipStart + (c.end) / sp }))
    .filter((c) => c.end > c.start);
}
