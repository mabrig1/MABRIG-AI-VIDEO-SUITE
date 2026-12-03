// Downloads and locates the optional offline AI components:
//  - whisper.cpp CLI (MIT) + ggml Whisper models   -> auto subtitles
//  - Robust Video Matting ONNX model (GPL-3 repo)   -> background removal (optional, user-downloaded)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from './ffmpeg.js';

export const WHISPER_MODELS = {
  tiny: { file: 'ggml-tiny.bin', size: '75 MB', note: 'Fastest, rough accuracy' },
  base: { file: 'ggml-base.bin', size: '142 MB', note: 'Good balance (recommended)' },
  small: { file: 'ggml-small.bin', size: '466 MB', note: 'Better accuracy, slower' },
  medium: { file: 'ggml-medium.bin', size: '1.5 GB', note: 'High accuracy, needs a strong PC' },
  'large-v3-turbo': { file: 'ggml-large-v3-turbo.bin', size: '1.6 GB', note: 'Best accuracy, needs a strong PC' },
};
const WHISPER_MODEL_URL = (f) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${f}`;
export const RVM_MODEL = {
  file: 'rvm_mobilenetv3_fp32.onnx',
  url: 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx',
  size: '15 MB',
};
// Ultra-Light-Fast-Generic-Face-Detector-1MB (MIT) — lets Shorts follow the speaker's face.
export const FACE_MODEL = {
  file: 'face_rfb320.onnx',
  url: 'https://raw.githubusercontent.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/master/models/onnx/version-RFB-320.onnx',
  size: '1.3 MB',
};

const dir = (...p) => { const d = path.join(config().dataDir, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
export const modelsDir = () => dir('models');
export const binDir = () => dir('bin');

export async function download(url, dest, { onProgress, signal } = {}) {
  const res = await fetch(url, { signal, redirect: 'follow', headers: { 'User-Agent': 'MabrigAIVideoSuite' } });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  const total = Number(res.headers.get('content-length') || 0);
  const part = dest + '.part';
  const out = fs.createWriteStream(part);
  let got = 0;
  try {
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (total) onProgress?.(got / total);
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    fs.renameSync(part, dest);
  } catch (e) {
    out.destroy();
    fs.rmSync(part, { force: true });
    throw e;
  }
  onProgress?.(1);
  return dest;
}

function findFile(root, names) {
  if (!fs.existsSync(root)) return null;
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) { const r = findFile(p, names); if (r) return r; }
    else if (names.includes(e.name.toLowerCase())) return p;
  }
  return null;
}

function onPath(cmd) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : null;
}

export function whisperBinary(custom) {
  if (custom && fs.existsSync(custom)) return custom;
  const local = findFile(path.join(binDir(), 'whisper'), ['whisper-cli.exe', 'whisper-cli', 'main.exe']);
  return local || onPath('whisper-cli') || null;
}
export const whisperModelPath = (size = 'base') => path.join(modelsDir(), WHISPER_MODELS[size]?.file || WHISPER_MODELS.base.file);
export const rvmModelPath = () => path.join(modelsDir(), RVM_MODEL.file);
export const faceModelPath = () => path.join(modelsDir(), FACE_MODEL.file);

export function status(custom = {}) {
  const models = {};
  for (const k of Object.keys(WHISPER_MODELS)) models[k] = fs.existsSync(whisperModelPath(k));
  return {
    whisper: whisperBinary(custom.whisper),
    whisperModels: models,
    rvm: fs.existsSync(rvmModelPath()),
    face: fs.existsSync(faceModelPath()),
    dataDir: config().dataDir,
  };
}

/** Install the official whisper.cpp Windows build from GitHub Releases. gpu=true picks the CUDA build. */
export async function installWhisper({ gpu = false, onProgress, signal } = {}) {
  if (process.platform !== 'win32') throw new Error('Automatic install is for Windows. On other systems install whisper.cpp and set its path in Settings.');
  const rel = await (await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest', { headers: { 'User-Agent': 'MabrigAIVideoSuite' }, signal })).json();
  const assets = rel.assets || [];
  const pick = (gpu && assets.find((a) => /cublas.*bin-x64\.zip$/i.test(a.name))) || assets.find((a) => /^whisper-bin-x64\.zip$/i.test(a.name));
  if (!pick) throw new Error('Could not find a Windows build in the latest whisper.cpp release.');
  const zip = path.join(binDir(), pick.name);
  await download(pick.browser_download_url, zip, { onProgress: (p) => onProgress?.(p * 0.9), signal });
  const { default: extract } = await import('extract-zip');
  const target = path.join(binDir(), 'whisper');
  fs.rmSync(target, { recursive: true, force: true });
  await extract(zip, { dir: target });
  fs.rmSync(zip, { force: true });
  onProgress?.(1);
  const bin = whisperBinary();
  if (!bin) throw new Error('whisper.cpp downloaded but whisper-cli.exe was not found inside the zip.');
  return bin;
}

export async function installWhisperModel(size = 'base', opts) {
  const m = WHISPER_MODELS[size];
  if (!m) throw new Error(`Unknown model ${size}`);
  return download(WHISPER_MODEL_URL(m.file), whisperModelPath(size), opts);
}

export async function installRvm(opts) {
  return download(RVM_MODEL.url, rvmModelPath(), opts);
}

export async function installFace(opts) {
  return download(FACE_MODEL.url, faceModelPath(), opts);
}
