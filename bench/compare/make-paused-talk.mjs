// Build a talk with known pauses: 2-4 s chunks of the sample's audio separated by silences of 0.2-2.0 s.
// Ground truth: every pause >= 0.5 s should be cut; speech must be kept.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const [src, out, nChunks = '40'] = process.argv.slice(2);
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const parts = [], truth = []; let t = 0, srcPos = 0;
for (let i = 0; i < Number(nChunks); i++) {
  const len = +(2 + rnd() * 2).toFixed(2);
  if (srcPos + len > 39) srcPos = 0;
  parts.push(`[0:a]atrim=${srcPos}:${srcPos + len},asetpts=PTS-STARTPTS[s${i}]`);
  truth.push({ type: 'speech', start: t, end: t + len }); t += len; srcPos += len;
  const gap = +(0.2 + rnd() * 1.8).toFixed(2);
  parts.push(`anoisesrc=r=44100:a=0.004:c=pink:d=${gap}[g${i}]`);
  truth.push({ type: 'pause', start: t, end: t + gap }); t += gap;
}
const labels = truth.map((_, k) => (k % 2 ? `[g${(k - 1) / 2}]` : `[s${k / 2}]`)).join('');
const fc = parts.join(';') + `;${labels}concat=n=${truth.length}:v=0:a=1[a]`;
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-f', 'lavfi', '-i', 'color=c=gray:s=640x360:r=25', '-filter_complex', fc,
  '-map', '1:v', '-map', '[a]', '-ac', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', out]);
fs.writeFileSync(out + '.truth.json', JSON.stringify(truth));
console.log(out, t.toFixed(1), 's');
