// Offline voice engine on this PC: a small Python server (resources/voice-engine/server.py)
// running Chatterbox. One click installs everything with `uv` (Astral, MIT/Apache):
// Python 3.11, PyTorch (CUDA build when an NVIDIA GPU is present) and chatterbox-tts.
// The server only listens on 127.0.0.1 and requires a random per-session token.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { config } from './ffmpeg.js';
import { download } from './models.js';

const SETUP_VERSION = 'v1';
const TORCH = ['torch==2.6.0', 'torchaudio==2.6.0'];

const root = () => { const d = path.join(config().dataDir, 'voice-engine'); fs.mkdirSync(d, { recursive: true }); return d; };
const scriptDir = () => path.join(config().resourcesDir, 'voice-engine');
const stampFile = () => path.join(root(), `setup-complete-${SETUP_VERSION}.json`);
const venvPython = () => process.env.MABRIG_VOICE_PYTHON
  || (process.platform === 'win32' ? path.join(root(), 'venv', 'Scripts', 'python.exe') : path.join(root(), 'venv', 'bin', 'python'));

function uvEnv() {
  return {
    ...process.env,
    UV_PYTHON_INSTALL_DIR: path.join(root(), 'python'),
    UV_CACHE_DIR: path.join(root(), 'cache'),
    UV_PYTHON_PREFERENCE: 'only-managed',
    UV_LINK_MODE: 'copy',
    UV_HTTP_TIMEOUT: '300',
    HF_HOME: path.join(root(), 'models'),
    PYTHONUTF8: '1',
  };
}

export function hasNvidiaGpu() {
  if (process.platform === 'darwin') return false;
  try { return spawnSync('nvidia-smi', ['-L'], { windowsHide: true, timeout: 8000 }).status === 0; } catch { return false; }
}

export function installed() {
  if (process.env.MABRIG_VOICE_PYTHON) return true;
  return fs.existsSync(stampFile()) && fs.existsSync(venvPython());
}

let engine = null; // { proc, url, token, port }
let starting = null;

export function status() {
  let setup = null;
  try { setup = JSON.parse(fs.readFileSync(stampFile(), 'utf8')); } catch { /* not installed */ }
  return {
    supported: ['win32', 'linux', 'darwin'].includes(process.platform),
    installed: installed(), setup, running: !!engine, url: engine?.url || null,
    gpu: setup?.gpu ?? hasNvidiaGpu(), dir: root(),
  };
}

// ------------------------------------------------------------------ install
function uvAsset() {
  const a = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  if (process.platform === 'win32') return { name: `uv-${a}-pc-windows-msvc.zip`, zip: true };
  if (process.platform === 'darwin') return { name: `uv-${a}-apple-darwin.tar.gz` };
  return { name: `uv-${a}-unknown-linux-gnu.tar.gz` };
}

function findBin(dir, name) {
  if (!fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findBin(p, name); if (r) return r; } else if (e.name === name) return p;
  }
  return null;
}

async function getUv({ onProgress, signal }) {
  const exe = process.platform === 'win32' ? 'uv.exe' : 'uv';
  const dir = path.join(root(), 'uv');
  const have = findBin(dir, exe);
  if (have) return have;
  fs.mkdirSync(dir, { recursive: true });
  const { name, zip } = uvAsset();
  const file = path.join(dir, name);
  await download(`https://github.com/astral-sh/uv/releases/latest/download/${name}`, file, { onProgress, signal });
  if (zip) {
    const { default: extract } = await import('extract-zip');
    await extract(file, { dir });
  } else {
    const r = spawnSync('tar', ['-xzf', file, '-C', dir]);
    if (r.status !== 0) throw new Error('Could not unpack uv (is `tar` installed?)');
  }
  fs.rmSync(file, { force: true });
  const bin = findBin(dir, exe);
  if (!bin) throw new Error('uv was downloaded but its program was not found.');
  if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
  return bin;
}

function run(cmd, args, { onLine, signal, env } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env: env || uvEnv(), windowsHide: true });
    let tail = '';
    const feed = (d) => {
      const s = d.toString();
      tail = (tail + s).slice(-4000);
      for (const line of s.split(/[\r\n]+/)) if (line.trim()) onLine?.(line.trim().slice(0, 140));
    };
    p.stdout.on('data', feed);
    p.stderr.on('data', feed);
    const abort = () => p.kill();
    signal?.addEventListener('abort', abort, { once: true });
    p.on('error', (e) => reject(new Error(`Could not run ${path.basename(cmd)}: ${e.message}`)));
    p.on('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) return reject(new Error('Cancelled'));
      if (code === 0) resolve(tail);
      else reject(new Error(`${path.basename(cmd)} ${args[0]} failed:\n${tail.split('\n').slice(-8).join('\n')}`));
    });
  });
}

/**
 * Install the offline voice engine (one time). About 3 GB with an NVIDIA GPU, 1 GB without,
 * plus the ~2 GB voice model, downloaded on first use.
 */
export async function install({ onProgress, signal, gpu = hasNvidiaGpu() } = {}) {
  if (!status().supported) throw new Error('The offline voice engine is not available on this system. Use Hugging Face instead.');
  const step = (p) => (line) => onProgress?.(p, line);
  onProgress?.(0.01, 'Downloading the installer tool (uv)…');
  const uv = await getUv({ onProgress: (p) => onProgress?.(0.01 + p * 0.04, 'Downloading the installer tool (uv)…'), signal });

  onProgress?.(0.06, 'Getting Python 3.11…');
  await run(uv, ['python', 'install', '3.11'], { onLine: step(0.08), signal });

  onProgress?.(0.12, 'Creating the voice engine environment…');
  const venv = path.join(root(), 'venv');
  await run(uv, ['venv', '--clear', '--python', '3.11', venv], { onLine: step(0.13), signal });
  const py = process.platform === 'win32' ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python');

  const index = process.platform === 'darwin' ? null : `https://download.pytorch.org/whl/${gpu ? 'cu124' : 'cpu'}`;
  onProgress?.(0.15, gpu ? 'Installing PyTorch for your NVIDIA GPU (about 2.5 GB)…' : 'Installing PyTorch (CPU)…');
  await run(uv, ['pip', 'install', '--python', py, ...TORCH, ...(index ? ['--index-url', index] : [])], { onLine: step(0.4), signal });

  onProgress?.(0.6, 'Installing the Chatterbox voice libraries…');
  const lock = path.join(scriptDir(), process.platform === 'win32' ? 'requirements-windows-lock.txt' : 'requirements.txt');
  await run(uv, ['pip', 'install', '--python', py, '-r', lock], { onLine: step(0.8), signal });

  if (gpu && index) {
    const ok = spawnSync(py, ['-c', 'import torch,sys; sys.exit(0 if torch.cuda.is_available() else 1)'], { windowsHide: true }).status === 0;
    if (!ok) {
      onProgress?.(0.9, 'Re-installing the GPU build of PyTorch…');
      await run(uv, ['pip', 'install', '--python', py, '--reinstall-package', 'torch', '--reinstall-package', 'torchaudio', ...TORCH, '--index-url', index], { signal });
    }
  }
  fs.writeFileSync(stampFile(), JSON.stringify({ at: Date.now(), gpu, platform: process.platform }));
  onProgress?.(1, 'Voice engine installed');
  return status();
}

export function uninstall() {
  stop();
  fs.rmSync(root(), { recursive: true, force: true });
  return true;
}

// -------------------------------------------------------------------- run
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function health() {
  if (!engine) return null;
  try {
    const r = await fetch(`${engine.url}/health`, { headers: { 'X-Mabrig-Token': engine.token }, signal: AbortSignal.timeout(4000) });
    return r.ok ? r.json() : null;
  } catch { return null; }
}

/** Start the engine if needed. Returns { url, token }. */
export async function start({ onProgress } = {}) {
  if (engine && (await health())) return engine;
  if (starting) return starting;
  if (!installed()) throw new Error('The offline voice engine is not installed yet. Click “Install” in the Voice tab, or switch to Hugging Face.');
  starting = (async () => {
    stop();
    const port = await freePort();
    const token = crypto.randomBytes(18).toString('hex');
    const log = fs.openSync(path.join(root(), 'engine.log'), 'a');
    const proc = spawn(venvPython(), [path.join(scriptDir(), 'server.py'), '--port', String(port)], {
      env: { ...uvEnv(), MABRIG_VOICE_TOKEN: token }, windowsHide: true, stdio: ['ignore', log, log],
    });
    engine = { proc, url: `http://127.0.0.1:${port}`, token, port };
    proc.on('exit', () => { if (engine?.proc === proc) engine = null; });
    onProgress?.('Starting the voice engine…');
    for (let i = 0; i < 120; i++) {
      if (!engine) throw new Error(`The voice engine stopped while starting. See ${path.join(root(), 'engine.log')}`);
      if (await health()) return engine;
      await sleep(500);
    }
    stop();
    throw new Error('The voice engine did not start within a minute. Try “Repair” in the Voice tab.');
  })();
  try { return await starting; } finally { starting = null; }
}

export function stop() {
  if (engine?.proc && !engine.proc.killed) engine.proc.kill();
  engine = null;
}
