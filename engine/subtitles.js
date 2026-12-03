// Offline auto-subtitles with whisper.cpp, plus SRT/ASS helpers.
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { runFFmpeg, probe, tmpFile } from './ffmpeg.js';
import { whisperBinary, whisperModelPath } from './models.js';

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

function styleLine(name, { font = 'Arial', bold = -1, size, color = '#FFFFFF', boxed = false, boxColor = '#000000', boxAlpha = 0x40, shadow = 0, align = 2, mL = 0, mR = 0, mV = 0 }) {
  const outline = boxed ? Math.round(size * 0.22) : Math.max(2, Math.round(size / 16));
  return `Style: ${name},${font},${size},${assColor(color)},${assColor('#FFD54F')},${assColor(boxed ? boxColor : '#000000', boxed ? boxAlpha : 0x20)},${assColor('#000000', 0x70)},${bold},0,0,0,100,100,0,0,${boxed ? 3 : 1},${outline},${shadow},${align},${mL},${mR},${mV},1`;
}

/**
 * Build one ASS document holding text overlays and/or subtitles. Rendered by
 * libass inside FFmpeg, so no font-file paths are needed and it works the same
 * on every FFmpeg build.
 */
export function buildAssDoc(W, H, { cues = [], subStyle = {}, texts = [], textStyles = {}, total = 0 } = {}) {
  const k = Math.min(W, H) / 1080;
  const styles = [];
  const events = [];
  if (cues.length) {
    const size = Math.round((subStyle.size || 56) * k);
    styles.push(styleLine('Sub', { size, color: subStyle.color || '#FFFFFF', boxed: subStyle.box !== false, boxColor: subStyle.boxColor || '#000000',
      shadow: subStyle.box === false ? 1 : 0, align: 2, mL: Math.round(W * 0.06), mR: Math.round(W * 0.06), mV: Math.round(H * (W < H ? 0.22 : 0.07)) }));
    for (const c of cues) {
      const txt = subStyle.uppercase ? c.text.toUpperCase() : c.text;
      events.push(`Dialogue: 1,${assTime(c.start)},${assTime(c.end)},Sub,,0,0,0,,${escAss(txt)}`);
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

/**
 * Transcribe a media file to subtitle cues entirely offline.
 * @param {object} o  { model:'base', language:'auto', translate:false, maxLen:42, whisperPath, onProgress, signal }
 */
export async function transcribe(file, o = {}) {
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
  const cues = parseSrt(fs.readFileSync(srtPath, 'utf8'))
    .map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() }))
    .filter((c) => c.text && !/^\[(BLANK_AUDIO|MUSIC|Music|music)\]$/.test(c.text) && !/^\(.*\)$/.test(c.text));
  fs.rmSync(wav, { force: true });
  fs.rmSync(srtPath, { force: true });
  o.onProgress?.(1);
  return cues;
}

/** Map cues from a source clip's own time to timeline time, using the clip layout. */
export function cuesToTimeline(cues, clip, clipStart) {
  const sp = clip.speed || 1;
  return cues
    .map((c) => ({ ...c, start: clipStart + (c.start) / sp, end: clipStart + (c.end) / sp }))
    .filter((c) => c.end > c.start);
}

// A prompt full of "um"s nudges Whisper to write down fillers, repeats and restarts
// instead of quietly tidying them up, which Script Lock needs to see.
export const VERBATIM_PROMPT = "Umm, let me think like, hmm... Okay, here's what I'm, like, thinking.";

/**
 * Word-by-word transcript for Script Lock: [{ text, start, end }] in source-file seconds.
 * Uses whisper.cpp's one-word-per-segment mode (-ml 1 -sow).
 * @param {object} o  { model, language, verbatim:true, in, out, whisperPath, onProgress, signal }
 */
export async function transcribeWords(file, o = {}) {
  const cues = await transcribe(file, { ...o, translate: false, maxLen: 1, prompt: o.verbatim === false ? o.prompt : VERBATIM_PROMPT });
  const off = o.in || 0;
  const words = [];
  for (const c of cues) {
    const parts = c.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
    const step = (c.end - c.start) / Math.max(1, parts.length);
    parts.forEach((w, k) => words.push({
      text: w,
      start: Math.round((off + c.start + k * step) * 1000) / 1000,
      end: Math.round((off + c.start + (k + 1) * step) * 1000) / 1000,
    }));
  }
  return words;
}
