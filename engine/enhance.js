// Voice enhancement: RNNoise neural denoise (via FFmpeg's arnndn filter, BSD model
// bundled in resources/models/std.rnnn) + broadcast EQ, compression and loudness.
import fs from 'node:fs';
import path from 'node:path';
import { config, filterPath, runFFmpeg, probe } from './ffmpeg.js';

export function rnnoiseModel() {
  const p = path.join(config().resourcesDir, 'models', 'std.rnnn');
  return fs.existsSync(p) ? p : null;
}

/** Audio filter chain for "Enhance Voice". strength: 'light' | 'studio' | 'max' */
export function voiceFilter(strength = 'studio') {
  const model = rnnoiseModel();
  const denoise = model ? `arnndn=m=${filterPath(model)}:mix=${strength === 'light' ? 0.7 : 1}` : 'afftdn=nf=-25';
  const chain = [
    'highpass=f=80',
    denoise,
    strength === 'max' ? 'afftdn=nf=-30' : null,
    'equalizer=f=200:t=q:w=1:g=-2', // reduce boominess
    'equalizer=f=3500:t=q:w=1.2:g=3', // presence / clarity
    'acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=2',
    'alimiter=limit=0.95',
  ];
  return chain.filter(Boolean).join(',');
}

/** Standalone tool: write a new file with enhanced voice (video stream copied untouched). */
export async function enhanceFile(input, output, { strength = 'studio', loudness = -14, onProgress, signal } = {}) {
  const info = await probe(input);
  if (!info.hasAudio) throw new Error('This file has no audio track to enhance.');
  const af = `${voiceFilter(strength)},loudnorm=I=${loudness}:TP=-1.5:LRA=11,aresample=48000`;
  const args = ['-i', input, '-map', '0:v?', '-map', '0:a:0', '-c:v', 'copy', '-af', af, '-c:a', 'aac', '-b:a', '192k'];
  if (!info.hasVideo) args.splice(args.indexOf('-c:v'), 2);
  await runFFmpeg([...args, output], { duration: info.duration, onProgress, signal });
  return output;
}
