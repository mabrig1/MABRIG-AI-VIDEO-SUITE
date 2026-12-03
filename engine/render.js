// Timeline -> FFmpeg filtergraph renderer.
import fs from 'node:fs';
import { filterPath, runFFmpeg, tmpFile } from './ffmpeg.js';
import { LOOKS, ASPECTS, EXPORT_PRESETS, TEXT_STYLES } from './looks.js';
import { voiceFilter } from './enhance.js';
import { buildAssDoc } from './subtitles.js';
import { clipDuration } from './timeline.js';

const r3 = (n) => Math.round(n * 1000) / 1000;

/** atempo only accepts 0.5..2, so chain it for larger changes. */
function atempoChain(speed) {
  const parts = [];
  let s = speed;
  while (s > 2) { parts.push('atempo=2'); s /= 2; }
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  if (Math.abs(s - 1) > 1e-3) parts.push(`atempo=${r3(s)}`);
  return parts;
}

function fitFilter(mode, W, H, bg, label, out) {
  if (mode === 'fill') return `[${label}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}[${out}]`;
  if (mode === 'fit')
    return `[${label}]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${bg}[${out}]`;
  // 'blur' — CapCut-style blurred background fill
  return [
    `[${label}]split=2[${out}b][${out}f]`,
    `[${out}b]scale=${Math.round(W / 4)}:${Math.round(H / 4)}:force_original_aspect_ratio=increase,crop=${Math.round(W / 4)}:${Math.round(H / 4)},boxblur=10:2,scale=${W}:${H},eq=brightness=-0.08[${out}bg]`,
    `[${out}f]scale=${W}:${H}:force_original_aspect_ratio=decrease[${out}fg]`,
    `[${out}bg][${out}fg]overlay=(W-w)/2:(H-h)/2[${out}]`,
  ].join(';');
}

/** Build everything needed to render a project. Pure apart from writing small temp files. */
export function buildRender(project, { preset = 'high', gpu = false, out = 'out.mp4' } = {}) {
  const clips = (project.clips || []).filter((c) => c.path);
  if (!clips.length) throw new Error('The timeline is empty — add at least one clip.');
  const asp = ASPECTS[project.aspect] || ASPECTS['16:9'];
  const pr = EXPORT_PRESETS[preset] || EXPORT_PRESETS.high;
  const W = asp.w, H = asp.h;
  const fps = project.fps || 30;
  const bg = project.background || 'black';
  const inputs = [];
  const f = [];
  const temps = [];

  // ---- main track ----
  const durs = clips.map(clipDuration);
  clips.forEach((c, i) => {
    const D = durs[i];
    const isImg = c.info?.isImage;
    const ken = isImg && c.kenburns;
    if (isImg) {
      if (ken) inputs.push('-i', c.path);
      else inputs.push('-loop', '1', '-framerate', String(fps), '-t', String(r3(D)), '-i', c.path);
    } else {
      inputs.push('-ss', String(r3(c.in || 0)), '-t', String(r3((c.out - (c.in || 0)))), '-i', c.path);
    }
    const idx = inputs.filter((x) => x === '-i').length - 1;
    const sp = c.speed && c.speed !== 1 ? `,setpts=PTS/${c.speed}` : '';
    if (ken) {
      const frames = Math.round(D * fps);
      const dir = (c.kenburnsDir || 'in') === 'out';
      const z = dir ? `if(eq(on,0),1.25,max(zoom-${r3(0.25 / frames)},1))` : `min(zoom+${r3(0.25 / frames)},1.25)`;
      f.push(`[${idx}:v]scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${fps},setsar=1,format=yuv420p,trim=duration=${r3(D)},settb=AVTB[v${i}]`);
    } else {
      f.push(`[${idx}:v]setpts=PTS-STARTPTS${sp},format=yuv420p[v${i}raw]`);
      f.push(fitFilter(c.fit || project.fit || 'blur', W, H, bg, `v${i}raw`, `v${i}fit`));
      const look = c.look && LOOKS[c.look]?.ffmpeg ? `,${LOOKS[c.look].ffmpeg}` : '';
      f.push(`[v${i}fit]fps=${fps},setsar=1${look},tpad=stop_mode=clone:stop_duration=${r3(D)},trim=duration=${r3(D)},format=yuv420p,settb=AVTB[v${i}]`);
    }
    // audio
    if (c.info?.hasAudio && !isImg && !c.mute) {
      const chain = [`asetpts=PTS-STARTPTS`, ...atempoChain(c.speed || 1)];
      if ((c.volume ?? 1) !== 1) chain.push(`volume=${c.volume}`);
      if (c.enhance) chain.push(voiceFilter());
      chain.push('aformat=sample_rates=48000:channel_layouts=stereo', `apad`, `atrim=duration=${r3(D)}`, 'asetpts=PTS-STARTPTS');
      f.push(`[${idx}:a]${chain.join(',')}[a${i}]`);
    } else {
      f.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${r3(D)}[a${i}]`);
    }
  });

  // ---- join with transitions ----
  let vCur = 'v0', aCur = 'a0', total = durs[0];
  for (let i = 1; i < clips.length; i++) {
    const t = clips[i - 1].transition;
    const vo = `vj${i}`, ao = `aj${i}`;
    if (t && t.type && t.type !== 'none' && (t.duration || 0) > 0) {
      const td = r3(Math.min(t.duration, durs[i - 1] / 2, durs[i] / 2, total / 2));
      f.push(`[${vCur}][v${i}]xfade=transition=${t.type}:duration=${td}:offset=${r3(total - td)}[${vo}]`);
      f.push(`[${aCur}][a${i}]acrossfade=d=${td}[${ao}]`);
      total = total + durs[i] - td;
    } else {
      f.push(`[${vCur}][${aCur}][v${i}][a${i}]concat=n=2:v=1:a=1[${vo}][${ao}]`);
      total += durs[i];
    }
    vCur = vo; aCur = ao;
  }
  total = r3(total);

  // ---- global look + letterbox ----
  const post = [];
  const look = LOOKS[project.look] || LOOKS.none;
  if (look.ffmpeg) post.push(look.ffmpeg);
  if (project.letterbox || look.letterbox) {
    const bar = Math.round((H - W / 2.39) / 2);
    if (bar > 4) post.push(`drawbox=x=0:y=0:w=iw:h=${bar}:color=black:t=fill`, `drawbox=x=0:y=ih-${bar}:w=iw:h=${bar}:color=black:t=fill`);
  }
  if (project.fadeIn) post.push(`fade=t=in:st=0:d=${project.fadeIn}`);
  if (project.fadeOut) post.push(`fade=t=out:st=${r3(Math.max(0, total - project.fadeOut))}:d=${project.fadeOut}`);

  // ---- text overlays + subtitles: one ASS document rendered by libass ----
  const subs = project.subtitles;
  const cues = subs?.burn && subs.cues?.length ? subs.cues : [];
  const texts = (project.texts || []).filter((t) => t.text?.trim());
  if (cues.length || texts.length) {
    const ass = tmpFile('.ass');
    fs.writeFileSync(ass, buildAssDoc(W, H, { cues, subStyle: subs?.style, texts, textStyles: TEXT_STYLES, total }), 'utf8');
    temps.push(ass);
    const fontsDir = process.platform === 'win32' ? ':fontsdir=' + filterPath('C:/Windows/Fonts') : '';
    post.push(`subtitles=${filterPath(ass)}${fontsDir}`);
  }

  let vLast = vCur;
  if (post.length) { f.push(`[${vCur}]${post.join(',')}[vpost]`); vLast = 'vpost'; }

  // ---- watermark / logo ----
  const wm = project.watermark;
  if (wm?.path) {
    inputs.push('-loop', '1', '-i', wm.path);
    const wi = inputs.filter((x) => x === '-i').length - 1;
    const m = Math.round(Math.min(W, H) * 0.04);
    const pos = { tl: `${m}:${m}`, tr: `W-w-${m}:${m}`, bl: `${m}:H-h-${m}`, br: `W-w-${m}:H-h-${m}` }[wm.position || 'tr'];
    f.push(`[${wi}:v]scale=${Math.round(W * (wm.scale || 0.12))}:-1,format=rgba,colorchannelmixer=aa=${wm.opacity ?? 0.85}[wm]`);
    f.push(`[${vLast}][wm]overlay=${pos}:shortest=1[vwm]`);
    vLast = 'vwm';
  }

  // ---- final scale for export preset ----
  if (pr.scale !== 1) {
    const ow = Math.round((W * pr.scale) / 2) * 2, oh = Math.round((H * pr.scale) / 2) * 2;
    f.push(`[${vLast}]scale=${ow}:${oh}:flags=lanczos[vscaled]`);
    vLast = 'vscaled';
  }

  // ---- voice-overs (cloned voice) join the speech bus, so music ducks under them too ----
  let aLast = aCur;
  const tracks = (project.music || []).filter((m) => m.path);
  const voices = tracks.filter((m) => m.voice);
  const music = tracks.filter((m) => !m.voice);
  if (voices.length) {
    const vl = [];
    voices.forEach((m, k) => {
      const len = (m.out ?? m.info?.duration ?? total) - (m.in || 0);
      const len2 = Math.min(len, total - (m.start || 0));
      if (len2 <= 0) return;
      inputs.push('-ss', String(r3(m.in || 0)), '-t', String(r3(len2)), '-i', m.path);
      const mi = inputs.filter((x) => x === '-i').length - 1;
      const delay = Math.round((m.start || 0) * 1000);
      const ch = ['aformat=sample_rates=48000:channel_layouts=stereo', `volume=${m.volume ?? 1}`];
      if (delay) ch.push(`adelay=${delay}|${delay}`);
      f.push(`[${mi}:a]${ch.join(',')}[vo${k}]`);
      vl.push(`[vo${k}]`);
    });
    if (vl.length) {
      f.push(`[${aLast}]${vl.join('')}amix=inputs=${vl.length + 1}:duration=first:dropout_transition=0:normalize=0[speech]`);
      aLast = 'speech';
    }
  }

  // ---- music bed with auto-ducking ----
  if (music.length) {
    const labels = [];
    music.forEach((m, k) => {
      const len = (m.out ?? m.info?.duration ?? total) - (m.in || 0);
      inputs.push('-ss', String(r3(m.in || 0)), '-t', String(r3(Math.min(len, total - (m.start || 0)))), '-i', m.path);
      const mi = inputs.filter((x) => x === '-i').length - 1;
      const delay = Math.round((m.start || 0) * 1000);
      const len2 = Math.min(len, total - (m.start || 0));
      const ch = [`aformat=sample_rates=48000:channel_layouts=stereo`, `volume=${m.volume ?? 0.35}`];
      if (m.fadeIn) ch.push(`afade=t=in:st=0:d=${m.fadeIn}`);
      if (m.fadeOut) ch.push(`afade=t=out:st=${r3(Math.max(0, len2 - m.fadeOut))}:d=${m.fadeOut}`);
      if (delay) ch.push(`adelay=${delay}|${delay}`);
      f.push(`[${mi}:a]${ch.join(',')}[m${k}]`);
      labels.push(`[m${k}]`);
    });
    if (labels.length > 1) f.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0[mus]`);
    else f.push(`${labels[0]}anull[mus]`);
    if (music.some((m) => m.duck !== false)) {
      f.push(`[${aLast}]asplit=2[vox][voxsc]`);
      f.push(`[mus][voxsc]sidechaincompress=threshold=0.02:ratio=9:attack=15:release=450[musd]`);
      f.push(`[vox][musd]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix]`);
    } else {
      f.push(`[${aLast}][mus]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix]`);
    }
    aLast = 'amix';
  }
  if (project.normalize !== false) {
    f.push(`[${aLast}]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[afinal]`);
    aLast = 'afinal';
  }

  const script = tmpFile('.ffgraph');
  fs.writeFileSync(script, f.join(';\n'), 'utf8');
  temps.push(script);

  const venc = gpu
    ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', String(pr.crf), '-b:v', '0']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(pr.crf)];
  const args = [
    ...inputs,
    '-filter_complex_script', script,
    '-map', `[${vLast}]`, '-map', `[${aLast}]`,
    ...venc, '-pix_fmt', 'yuv420p', '-r', String(fps),
    '-c:a', 'aac', '-b:a', pr.audio, '-ar', '48000',
    '-t', String(total),
    '-movflags', '+faststart',
    out,
  ];
  return { args, duration: total, graph: f, temps, width: W, height: H };
}

export async function renderProject(project, out, opts = {}) {
  const job = buildRender(project, { ...opts, out });
  try {
    await runFFmpeg(job.args, { duration: job.duration, onProgress: opts.onProgress, signal: opts.signal });
  } finally {
    if (!opts.keepTemps) for (const t of job.temps) fs.rm(t, { force: true }, () => {});
  }
  return { out, duration: job.duration };
}

/** Quick low-res preview render of a time range (used for "Render preview"). */
export async function renderPreview(project, opts = {}) {
  const out = tmpFile('.mp4');
  await renderProject(project, out, { ...opts, preset: 'whatsapp' });
  return out;
}

