// Mabrig AI Video Suite — Electron main process.
import { app, BrowserWindow, ipcMain, dialog, shell, protocol, desktopCapturer, Menu, safeStorage } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DEV = !!process.env.MABRIG_DEV;
const unpacked = (p) => p && p.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

if (process.env.MABRIG_USERDATA) app.setPath('userData', process.env.MABRIG_USERDATA);

protocol.registerSchemesAsPrivileged([
  { scheme: 'mabrig-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true } },
]);

// ---------- settings ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = {};
const loadSettings = () => { try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { settings = {}; } };
const saveSettings = () => fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));

function configureEngine() {
  let ffmpeg = settings.ffmpegPath, ffprobe = settings.ffprobePath;
  try { ffmpeg ||= unpacked(require('ffmpeg-static')); } catch { /* fall back to PATH */ }
  try { ffprobe ||= unpacked(require('ffprobe-static').path); } catch { /* fall back to PATH */ }
  E.configure({
    ffmpeg: ffmpeg || 'ffmpeg',
    ffprobe: ffprobe || 'ffprobe',
    dataDir: app.getPath('userData'),
    resourcesDir: app.isPackaged ? path.join(process.resourcesPath, 'resources') : path.join(ROOT, 'resources'),
  });
}

// ---------- local media protocol with byte-range support (for seeking) ----------
const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' };

function registerMediaProtocol() {
  protocol.handle('mabrig-media', async (req) => {
    const file = decodeURIComponent(new URL(req.url).pathname.slice(1));
    let stat;
    try { stat = fs.statSync(file); } catch { return new Response('Not found', { status: 404 }); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.get('range');
    if (range) {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      let start = m[1] ? Number(m[1]) : 0;
      let end = m[2] ? Number(m[2]) : stat.size - 1;
      if (!m[1] && m[2]) { start = stat.size - Number(m[2]); end = stat.size - 1; }
      end = Math.min(end, stat.size - 1);
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
        status: 206,
        headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) },
      });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), {
      headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'Accept-Ranges': 'bytes' },
    });
  });
}

// ---------- window ----------
let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 1100, minHeight: 700,
    backgroundColor: '#0c0a09', title: 'Mabrig AI Video Suite',
    icon: path.join(ROOT, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  if (DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(ROOT, 'dist', 'index.html'));
  // Automated smoke test: MABRIG_SHOT=out.png captures the window and quits.
  if (process.env.MABRIG_SHOT) {
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.error('[renderer]', msg); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.MABRIG_SHOT_JS) await win.webContents.executeJavaScript(process.env.MABRIG_SHOT_JS).catch((e) => console.error(e));
      await new Promise((r) => setTimeout(r, 1500));
      fs.writeFileSync(process.env.MABRIG_SHOT, (await win.webContents.capturePage()).toPNG());
      app.quit();
    }, Number(process.env.MABRIG_SHOT_WAIT || 3000)));
  }
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// API keys/tokens are stored encrypted with the Windows user account (DPAPI).
const secret = {
  put: (v) => (v && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : v || ''),
  get: (v) => (v?.startsWith('enc:') ? safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')) : v || ''),
};

// Live AI Guest call that is still open (ended on quit so it stops using Tavus minutes).
let liveConversation = null;

// ---------- jobs (long tasks with progress + cancel) ----------
const jobs = new Map();
function runJob(id, fn) {
  const ac = new AbortController();
  jobs.set(id, ac);
  const onProgress = (p, msg) => win?.webContents.send('job:progress', { id, p, msg });
  return fn({ onProgress, signal: ac.signal }).finally(() => jobs.delete(id));
}

const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
  try { return { ok: true, data: await fn(...args) }; }
  catch (e) { return { ok: false, error: e?.message || String(e) }; }
});

function registerIpc() {
  const MEDIA = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];
  handle('dialog:open', async (opts = {}) => {
    const r = await dialog.showOpenDialog(win, {
      properties: opts.multi === false ? ['openFile'] : ['openFile', 'multiSelections'],
      filters: opts.filters || [{ name: 'Media', extensions: MEDIA }, { name: 'All files', extensions: ['*'] }],
    });
    return r.canceled ? [] : r.filePaths;
  });
  handle('dialog:save', async (opts = {}) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: opts.defaultPath, filters: opts.filters });
    return r.canceled ? null : r.filePath;
  });
  handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  handle('media:probe', (p) => E.probe(p));
  handle('media:thumb', (p, at) => E.thumbnail(p, at));
  handle('media:speech', (p, o) => E.detectSpeech(p, o));

  handle('job:cancel', (id) => { jobs.get(id)?.abort(); return true; });
  handle('job:render', (id, project, out, o = {}) => runJob(id, (j) => E.renderProject(project, out, { ...o, ...j })));
  handle('job:preview', (id, project) => runJob(id, (j) => E.renderPreview(project, j)));
  handle('job:transcribe', (id, file, o = {}) => runJob(id, (j) => E.transcribe(file, { ...o, whisperPath: settings.whisperPath, ...j })));
  handle('job:transcribeWords', (id, file, o = {}) => runJob(id, (j) => E.transcribeWords(file, { ...o, whisperPath: settings.whisperPath, ...j })));
  handle('job:enhance', (id, input, out, o = {}) => runJob(id, (j) => E.enhanceFile(input, out, { ...o, ...j })));
  handle('job:removebg', (id, input, out, o = {}) => runJob(id, (j) => E.removeBackground(input, out, { ...o, ...j })));
  // Fixed-rate frame sequence: no wall-clock recording jitter or paid video API.
  handle('job:template', (id, name, frames) => runJob(id, async (j) => {
    if (!/^[a-z]{1,24}$/.test(name) || !Array.isArray(frames) || frames.length !== 144 ||
      frames.some(f => !(f instanceof Uint8Array) || f.byteLength === 0 || f.byteLength > 2_000_000) ||
      frames.reduce((n,f)=>n+f.byteLength,0)>100_000_000) throw new Error('Invalid background animation frames.');
    const dir = E.tmpFile('-frames');
    const destination = path.join(app.getPath('videos'), 'Mabrig Backgrounds');
    fs.mkdirSync(destination, { recursive: true });
    fs.mkdirSync(dir, { recursive: true });
    const output = path.join(destination, 'mabrig-' + name + '-' + path.basename(E.tmpFile('.mp4')));
    try {
      for (let i=0;i<frames.length;i++) {
        if(j.signal?.aborted) throw new Error('Cancelled');
        fs.writeFileSync(path.join(dir,'frame-'+String(i).padStart(4,'0')+'.jpg'),Buffer.from(frames[i]));
      }
      await E.runFFmpeg(['-framerate','24','-i',path.join(dir,'frame-%04d.jpg'),'-frames:v','144','-an','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',output],{...j,duration:6});
      return output;
    } catch(e) {
      fs.rmSync(output,{force:true});throw e;
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  }));
  handle('job:lossless', (id, file, segs, o = {}) => runJob(id, (j) => E.losslessExport(file, segs, { ...o, ...j })));
  handle('job:extractAudio', (id, file, out) => runJob(id, (j) => E.extractAudio(file, out, j)));
  handle('job:compress', (id, file, out, o = {}) => runJob(id, (j) => E.compress(file, out, { ...o, ...j })));
  handle('job:convert', (id, input, out) => runJob(id, async (j) => {
    const info = await E.probe(input).catch(() => ({ duration: 0 }));
    await E.runFFmpeg(['-i', input, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], { duration: info.duration, ...j });
    return out;
  }));

  handle('models:status', () => E.models.status({ whisper: settings.whisperPath }));
  handle('models:list', () => ({ whisper: E.models.WHISPER_MODELS, rvm: E.models.RVM_MODEL }));
  handle('job:installWhisper', (id, o = {}) => runJob(id, (j) => E.models.installWhisper({ ...o, ...j })));
  handle('job:installWhisperModel', (id, size) => runJob(id, (j) => E.models.installWhisperModel(size, j)));
  handle('job:installRvm', (id) => runJob(id, (j) => E.models.installRvm(j)));

  // ---- AI video generation on a cloud GPU worker ----
  handle('gen:getWorker', () => ({ url: settings.genUrl || '', token: secret.get(settings.genToken), hasToken: !!settings.genToken }));
  handle('gen:setWorker', (url, token) => { settings.genUrl = url; settings.genToken = secret.put(token); saveSettings(); return true; });
  handle('gen:health', (url) => E.gen.workerHealth(url || settings.genUrl));
  handle('job:generate', (id, req) => runJob(id, (j) => E.gen.generateVideo(
    { url: settings.genUrl, token: secret.get(settings.genToken), ...req },
    { ...j, outDir: path.join(app.getPath('videos'), 'Mabrig AI Generated') },
  )));

  handle('gen:getHF', () => ({ hasToken: !!settings.hfToken, user: settings.hfUser || null, spaces: settings.hfSpaces || {}, provider: settings.genProvider || 'worker' }));
  handle('gen:setHF', async (token) => {
    const who = await E.hf.hfWhoAmI(token.trim());
    settings.hfToken = secret.put(token.trim()); settings.hfUser = who; saveSettings();
    return who;
  });
  handle('gen:setProvider', (p) => { settings.genProvider = p; saveSettings(); return p; });
  handle('gen:setHFSpaces', (sp) => { settings.hfSpaces = sp; saveSettings(); return sp; });
  handle('job:generateHF', (id, req) => runJob(id, (j) => E.hf.generateVideoHF(
    { hfToken: secret.get(settings.hfToken), spaces: settings.hfSpaces, ...req },
    { ...j, outDir: path.join(app.getPath('videos'), 'Mabrig AI Generated') },
  )));

  // ---- voice cloning (Chatterbox on this PC, or free Hugging Face GPUs) ----
  const voiceOut = () => path.join(app.getPath('videos'), 'Mabrig Voice-overs');
  handle('voice:list', () => E.voice.listVoices());
  handle('voice:create', (o) => E.voice.createVoice(o));
  handle('voice:replace', (id, src) => E.voice.replaceSample(id, src));
  handle('voice:rename', (id, name) => E.voice.renameVoice(id, name));
  handle('voice:delete', (id) => E.voice.deleteVoice(id));
  handle('voice:saveRecording', (bytes) => {
    const f = E.tmpFile('.wav');
    fs.writeFileSync(f, Buffer.from(bytes));
    return f;
  });
  handle('voice:readText', (file) => {
    if (fs.statSync(file).size > 2_000_000) throw new Error('That text file is too large (over 2 MB).');
    return fs.readFileSync(file, 'utf8');
  });
  handle('voice:settings', () => ({
    provider: settings.voiceProvider || (E.voice.local.installed() ? 'local' : 'hf'),
    hf: { hasToken: !!settings.hfToken, user: settings.hfUser || null },
    local: E.voice.local.status(),
    outDir: voiceOut(),
  }));
  handle('voice:setProvider', (p) => { settings.voiceProvider = p === 'local' ? 'local' : 'hf'; saveSettings(); return settings.voiceProvider; });
  handle('voice:uninstallLocal', () => E.voice.local.uninstall());
  handle('job:voiceInstall', (id) => runJob(id, (j) => E.voice.local.install(j)));
  handle('job:voiceSpeak', (id, req) => runJob(id, (j) => E.voice.speak(
    { ...req, hfToken: secret.get(settings.hfToken) },
    { ...j, outDir: voiceOut() },
  )));

  // ---- Live AI Guest (Tavus real-time video; the user's own API key) ----
  handle('live:get', () => ({ hasKey: !!settings.tavusKey, show: settings.liveShow || null }));
  handle('live:setKey', async (key) => {
    const k = (key || '').trim();
    const r = await E.live.checkKey(k);
    settings.tavusKey = secret.put(k); saveSettings();
    return r;
  });
  handle('live:forgetKey', () => { delete settings.tavusKey; delete settings.livePals; saveSettings(); return true; });
  handle('live:faces', () => E.live.listFaces(secret.get(settings.tavusKey)));
  handle('live:saveShow', (show) => { settings.liveShow = show; saveSettings(); return true; });
  handle('live:start', async (show) => {
    const key = secret.get(settings.tavusKey);
    if (liveConversation) await E.live.endConversation(key, liveConversation).catch(() => {});
    const r = await E.live.startConversation(key, show, { pals: settings.livePals || {} });
    settings.livePals = { ...(settings.livePals || {}), [r.palKey]: r.palId };
    settings.liveShow = show;
    saveSettings();
    liveConversation = r.conversationId;
    return r;
  });
  handle('live:end', async (id) => {
    const target = id || liveConversation;
    if (target === liveConversation) liveConversation = null;
    return E.live.endConversation(secret.get(settings.tavusKey), target);
  });

  handle('subs:writeSrt', (file, cues) => { fs.writeFileSync(file, E.toSrt(cues), 'utf8'); return file; });
  handle('subs:readSrt', (file) => E.parseSrt(fs.readFileSync(file, 'utf8')));
  handle('scriptlock:saveFixes', (file, data) => { fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); return file; });

  handle('project:save', (file, project) => { fs.writeFileSync(file, JSON.stringify(project, null, 2), 'utf8'); return file; });
  handle('project:load', (file) => JSON.parse(fs.readFileSync(file, 'utf8')));
  handle('project:autosave', (project) => { fs.writeFileSync(path.join(app.getPath('userData'), 'autosave.mabrig'), JSON.stringify(project)); return true; });
  handle('project:restore', () => {
    const f = path.join(app.getPath('userData'), 'autosave.mabrig');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  });

  handle('settings:get', () => ({ ...settings, engine: E.config() }));
  handle('settings:set', (patch) => { Object.assign(settings, patch); saveSettings(); configureEngine(); return settings; });

  handle('rec:sources', async () => {
    const s = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } });
    return s.map((x) => ({ id: x.id, name: x.name, thumb: x.thumbnail.toDataURL() }));
  });
  handle('rec:save', async (bytes, name) => {
    const dir = path.join(app.getPath('videos'), 'Mabrig Recordings');
    fs.mkdirSync(dir, { recursive: true });
    const webm = path.join(dir, `${name}.webm`);
    fs.writeFileSync(webm, Buffer.from(bytes));
    const mp4 = webm.replace(/\.webm$/, '.mp4');
    await E.runFFmpeg(['-i', webm, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4]);
    fs.rmSync(webm, { force: true });
    return mp4;
  });

  handle('shell:show', (p) => shell.showItemInFolder(p));
  handle('shell:open', (p) => shell.openPath(p));
  handle('shell:url', (u) => shell.openExternal(u));
  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, videos: app.getPath('videos'), userData: app.getPath('userData') }));
}

app.whenReady().then(() => {
  loadSettings();
  configureEngine();
  registerMediaProtocol();
  registerIpc();
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('will-quit', () => E.voice.local.stop());
let endingLive = false;
app.on('before-quit', (e) => {
  if (!liveConversation || endingLive) return;
  e.preventDefault();
  endingLive = true;
  const id = liveConversation;
  liveConversation = null;
  let key = '';
  try { key = secret.get(settings.tavusKey); } catch { /* quit anyway */ }
  Promise.race([E.live.endConversation(key, id).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]).finally(() => app.quit());
});
