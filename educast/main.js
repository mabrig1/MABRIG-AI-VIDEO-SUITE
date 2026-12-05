'use strict';
/*
 * Mabrig EduCast — main process
 * - lists screens/windows, hands the chosen source to getDisplayMedia
 * - streams cursor position (normalised to the chosen display) to the renderer
 * - forwards global clicks / key presses (uiohook-napi) for ripples + keystroke overlay
 * - while recording, the main window shrinks into an always-on-top "mini recorder"
 *   (live preview + controls). It stays visible and on the taskbar, and is hidden
 *   from the capture itself.
 * - writes recording chunks to disk and finalises them with ffmpeg into a
 *   universal MP4 (H.264 High / yuv420p / constant frame rate / AAC)
 * - phone camera link: a small HTTPS page the phone opens (iPhone Safari/Chrome,
 *   older Android Chrome) that streams its camera to the app over Wi-Fi (WebRTC)
 */
const {
  app, BrowserWindow, ipcMain, desktopCapturer, screen, session,
  globalShortcut, dialog, shell
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const https = require('https');
const os = require('os');
const crypto = require('crypto');

// Keep rendering + timers at full speed while the main window is hidden during recording.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// Use real LAN addresses for the phone camera link (instead of hidden mDNS names
// that some phones and routers cannot resolve).
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

const APP_NAME = 'Mabrig EduCast';
app.setName(APP_NAME);

// ---------- optional native helpers ----------
let ffmpegPath = null;
try {
  ffmpegPath = require('ffmpeg-static');
  if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');
  if (ffmpegPath && !fs.existsSync(ffmpegPath)) ffmpegPath = null;
} catch { ffmpegPath = null; }

let hook = null;
const keyNames = {};
try {
  const m = require('uiohook-napi');
  hook = m.uIOhook;
  for (const [name, code] of Object.entries(m.UiohookKey)) {
    if (!(code in keyNames)) keyNames[code] = name;
  }
} catch (e) {
  console.warn('[EduCast] uiohook-napi not available — click & keystroke overlays disabled.', e.message);
  hook = null;
}

// ---------- state ----------
let mainWin = null;
let mini = null;            // saved window state while in mini-recorder mode
let sourceCache = new Map();
let selected = { id: null, displayId: null, systemAudio: true, type: 'screen' };
let cursorTimer = null;
let hookRunning = false;
let rec = { file: null, stream: null, ext: 'webm' };

function safeSend(win, ch, data) {
  try {
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(ch, data);
  } catch { /* window is closing */ }
}
const sendMain = (ch, data) => safeSend(mainWin, ch, data);

function defaultOutDir() {
  return path.join(app.getPath('videos'), 'Mabrig EduCast');
}

function selectedDisplay() {
  const displays = screen.getAllDisplays();
  if (selected.displayId) {
    const d = displays.find(x => String(x.id) === String(selected.displayId));
    if (d) return d;
  }
  return screen.getPrimaryDisplay();
}

// ---------- windows ----------
function createMain() {
  mainWin = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1150, minHeight: 720,
    backgroundColor: '#0b0b10', title: APP_NAME, autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false
    }
  });
  // Keep our own UI out of the screen capture (Windows 10 2004+ / macOS).
  mainWin.setContentProtection(true);
  mainWin.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.on('close', () => stopCursor());
  // Never let the recorder window be minimised mid-recording: a minimised
  // window can stop painting on Windows, which freezes the recording.
  mainWin.on('minimize', () => {
    if (mini) setImmediate(() => { if (mainWin) { mainWin.restore(); mainWin.showInactive(); } });
  });
  mainWin.on('closed', () => { mainWin = null; });
}

function enterMini() {
  if (!mainWin || mini) return;
  mini = {
    bounds: mainWin.getNormalBounds(),
    maximized: mainWin.isMaximized(),
    minSize: mainWin.getMinimumSize()
  };
  if (mainWin.isMaximized()) mainWin.unmaximize();
  if (mainWin.isMinimized()) mainWin.restore();
  const wa = selectedDisplay().workArea;
  const w = 500, h = 360, m = 16;
  mainWin.setMinimumSize(380, 280);
  mainWin.setBounds({ x: wa.x + wa.width - w - m, y: wa.y + wa.height - h - m, width: w, height: h });
  mainWin.setAlwaysOnTop(true, 'floating');
  mainWin.setMinimizable(false);
  mainWin.show();
}

function exitMini() {
  if (!mainWin || !mini) return;
  const st = mini;
  mini = null;
  mainWin.setAlwaysOnTop(false);
  mainWin.setMinimizable(true);
  mainWin.setMinimumSize(st.minSize[0], st.minSize[1]);
  mainWin.setBounds(st.bounds);
  if (st.maximized) mainWin.maximize();
  mainWin.show();
  mainWin.focus();
}

// ---------- cursor + input hooks ----------
function pointInOwnWindow(p) {
  if (!mainWin || mainWin.isDestroyed() || !mini) return false;
  const b = mainWin.getBounds();
  return p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
}

function startCursor() {
  stopCursor(false);
  cursorTimer = setInterval(() => {
    const p = screen.getCursorScreenPoint();
    const b = selectedDisplay().bounds;
    sendMain('cursor', { x: (p.x - b.x) / b.width, y: (p.y - b.y) / b.height });
  }, 16);
  startHook();
}

function stopCursor(alsoHook = true) {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = null;
  if (alsoHook) stopHook();
}

function startHook() {
  if (!hook || hookRunning) return;
  try {
    hook.removeAllListeners('mousedown');
    hook.removeAllListeners('keydown');
    hook.on('mousedown', e => {
      if (pointInOwnWindow(screen.getCursorScreenPoint())) return; // clicks on our own controls
      sendMain('input:click', { button: e.button });
    });
    // Key events are only used for the on-screen shortcut overlay. Nothing is stored.
    hook.on('keydown', e => {
      sendMain('input:key', {
        name: keyNames[e.keycode] || ('Key' + e.keycode),
        ctrl: !!e.ctrlKey, alt: !!e.altKey, shift: !!e.shiftKey, meta: !!e.metaKey
      });
    });
    hook.start();
    hookRunning = true;
  } catch (e) {
    console.warn('[EduCast] could not start input hook', e);
  }
}

function stopHook() {
  if (!hook || !hookRunning) return;
  try { hook.stop(); } catch { /* ignore */ }
  hookRunning = false;
}

// ---------- ffmpeg ----------
function runFfmpeg(args, durationSec) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', ...args], { windowsHide: true });
    let tail = '';
    p.stderr.on('data', d => {
      const s = d.toString();
      tail = (tail + s).slice(-4000);
      if (!durationSec) {
        const dm = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
        if (dm) durationSec = (+dm[1]) * 3600 + (+dm[2]) * 60 + parseFloat(dm[3]);
      }
      const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
      if (m && durationSec > 0) {
        const t = (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
        sendMain('export:progress', Math.min(1, t / durationSec));
      }
    });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg failed:\n' + tail)));
  });
}

// The most widely playable MP4 there is: H.264 High (x264 picks the level),
// 4:2:0 TV-range BT.709 colour, constant frame rate, AAC-LC stereo, index at
// the front. Plays in Windows Media Player, Films & TV, VLC, QuickTime, phones,
// smart TVs, WhatsApp, and every editor.
function universalArgs(src, out, fps) {
  return [
    '-y', '-i', src,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    ...(fps ? ['-r', String(fps)] : []), '-fps_mode', 'cfr', '-g', String((fps || 30) * 2),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', '-brand', 'mp42',
    out
  ];
}

function uniquePath(p) {
  if (!fs.existsSync(p)) return p;
  const { dir, name, ext } = path.parse(p);
  for (let i = 2; i < 1000; i++) {
    const q = path.join(dir, `${name} ${i}${ext}`);
    if (!fs.existsSync(q)) return q;
  }
  return p;
}

// ---------- phone camera link ----------
let phoneSrv = null;
let phoneInfo = null;
const pendingAnswers = new Map();

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.')) continue;
      let score = /^192\.168\./.test(a.address) ? 3 : /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address) ? 2 : 1;
      if (/vmware|virtualbox|vethernet|hyper-v|docker|wsl|tailscale|zerotier|vpn|bluetooth/i.test(name)) score -= 3;
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

async function phoneCredentials() {
  const file = path.join(app.getPath('userData'), 'phone-link.json');
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (c.key && c.cert && c.token && c.until > Date.now()) return c;
  } catch { /* create below */ }
  const selfsigned = require('selfsigned');
  const pems = await selfsigned.generate(
    [{ name: 'commonName', value: 'Mabrig EduCast Phone Camera' }],
    { days: 825, keySize: 2048, algorithm: 'sha256' }
  );
  const c = {
    key: pems.private, cert: pems.cert,
    token: crypto.randomBytes(9).toString('base64url'),
    until: Date.now() + 800 * 864e5
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(c));
  return c;
}

const PHONE_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/phone.js': ['phone.js', 'application/javascript; charset=utf-8']
};

function handlePhone(req, res, token) {
  const u = new URL(req.url, 'https://phone.local');
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };
  if (req.method === 'GET' && PHONE_FILES[u.pathname]) {
    const [f, type] = PHONE_FILES[u.pathname];
    fs.readFile(path.join(__dirname, 'renderer', 'phone', f), (err, data) => err ? send(500, 'missing', 'text/plain') : send(200, data, type));
    return;
  }
  if (req.method === 'POST' && (u.pathname === '/offer' || u.pathname === '/bye')) {
    if (u.searchParams.get('k') !== token) return send(403, JSON.stringify({ error: 'This link is out of date. Scan the QR code in EduCast again.' }));
    let body = '';
    req.on('data', c => { body += c; if (body.length > 300000) req.destroy(); });
    req.on('end', () => {
      if (u.pathname === '/bye') { sendMain('phone:bye'); return send(200, '{}'); }
      let msg;
      try { msg = JSON.parse(body); } catch { return send(400, JSON.stringify({ error: 'bad request' })); }
      if (!mainWin) return send(503, JSON.stringify({ error: 'EduCast is not open' }));
      const id = crypto.randomBytes(6).toString('hex');
      const timer = setTimeout(() => {
        if (pendingAnswers.delete(id)) send(504, JSON.stringify({ error: 'EduCast did not answer. Is the app open?' }));
      }, 20000);
      pendingAnswers.set(id, ans => { clearTimeout(timer); send(ans.error ? 500 : 200, JSON.stringify(ans)); });
      sendMain('phone:offer', { id, type: msg.type, sdp: msg.sdp, label: String(msg.label || 'Phone').slice(0, 60) });
    });
    return;
  }
  send(404, 'not found', 'text/plain');
}

function listenOn(srv, port) {
  return new Promise((resolve, reject) => {
    const onErr = e => { srv.removeListener('listening', onOk); reject(e); };
    const onOk = () => { srv.removeListener('error', onErr); resolve(srv.address().port); };
    srv.once('error', onErr);
    srv.once('listening', onOk);
    srv.listen(port, '0.0.0.0');
  });
}

let phoneStarting = null;
// Several callers may ask at once (both camera slots, the Connect button): share one start.
function startPhoneServer() {
  if (!phoneStarting) phoneStarting = startPhoneServerOnce().catch(e => { phoneStarting = null; throw e; });
  return phoneStarting.then(() => {
    phoneInfo.urls = lanAddresses().map(a => `https://${a.address}:${phoneInfo.port}/?k=${phoneInfo.token}`);
    return phoneInfo;
  });
}

async function startPhoneServerOnce() {
  if (phoneSrv) {
    phoneInfo.urls = lanAddresses().map(a => `https://${a.address}:${phoneInfo.port}/?k=${phoneInfo.token}`);
    return phoneInfo;
  }
  const c = await phoneCredentials();
  const srv = https.createServer({ key: c.key, cert: c.cert }, (req, res) => handlePhone(req, res, c.token));
  let port;
  try { port = await listenOn(srv, 47900); } catch { port = await listenOn(srv, 0); }
  phoneSrv = srv;
  const urls = lanAddresses().map(a => `https://${a.address}:${port}/?k=${c.token}`);
  let qr = null;
  try { if (urls[0]) qr = await require('qrcode').toDataURL(urls[0], { margin: 1, width: 360 }); } catch { /* ignore */ }
  phoneInfo = { port, token: c.token, urls, qr };
  return phoneInfo;
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('app:info', () => ({
    platform: process.platform,
    hooks: !!hook,
    ffmpeg: !!ffmpegPath,
    outDir: defaultOutDir(),
    version: app.getVersion()
  }));

  ipcMain.handle('sources:list', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 384, height: 216 },
      fetchWindowIcons: false
    });
    sourceCache = new Map(sources.map(s => [s.id, s]));
    return sources
      .filter(s => !s.name.includes(APP_NAME))
      .map(s => ({
        id: s.id,
        name: s.name,
        type: s.id.startsWith('screen') ? 'screen' : 'window',
        displayId: s.display_id || null,
        thumbnail: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL()
      }));
  });

  ipcMain.handle('sources:select', (_e, o) => {
    const s = sourceCache.get(o.id);
    selected = {
      id: o.id,
      systemAudio: !!o.systemAudio,
      displayId: s ? s.display_id : null,
      type: o.id && o.id.startsWith('screen') ? 'screen' : 'window'
    };
    return true;
  });

  ipcMain.on('cursor:start', () => startCursor());
  ipcMain.on('cursor:stop', () => stopCursor());

  ipcMain.on('win:recording', () => enterMini());
  ipcMain.on('win:normal', () => exitMini());

  ipcMain.handle('rec:begin', (_e, o) => {
    const dir = path.join(app.getPath('temp'), 'mabrig-educast');
    fs.mkdirSync(dir, { recursive: true });
    rec.ext = o.ext === 'mp4' ? 'mp4' : 'webm';
    rec.file = path.join(dir, `rec-${Date.now()}.${rec.ext}`);
    rec.stream = fs.createWriteStream(rec.file);
    return rec.file;
  });

  ipcMain.handle('rec:chunk', (_e, buf) => new Promise((resolve, reject) => {
    if (!rec.stream) return resolve(false);
    rec.stream.write(Buffer.from(buf), err => err ? reject(err) : resolve(true));
  }));

  ipcMain.handle('rec:end', async (_e, o) => {
    if (!rec.stream) throw new Error('No recording in progress');
    await new Promise(r => rec.stream.end(r));
    rec.stream = null;
    const src = rec.file;
    const dir = (o && o.outDir) || defaultOutDir();
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const base = `EduCast ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const wantMp4 = !o || o.format !== 'original';
    const dur = (o && o.durationSec) || 0;
    const fps = (o && o.fps) || 0;
    let out;
    let note = '';

    try {
      if (!ffmpegPath) {
        out = path.join(dir, `${base}.${rec.ext}`);
        fs.copyFileSync(src, out);
        note = 'ffmpeg not found — saved the raw recording.';
      } else if (wantMp4) {
        // Always re-encode: Chromium's own MP4 can carry Opus audio, full-range
        // colour and a variable frame rate, which older players refuse to open.
        out = uniquePath(path.join(dir, `${base}.mp4`));
        await runFfmpeg(universalArgs(src, out, fps), dur);
      } else if (rec.ext === 'mp4') {
        out = path.join(dir, `${base}.mp4`);
        await runFfmpeg(['-y', '-i', src, '-c', 'copy', '-movflags', '+faststart', out], dur);
      } else {
        // Remux WebM so the file has a proper duration + seek index.
        out = path.join(dir, `${base}.webm`);
        await runFfmpeg(['-y', '-i', src, '-c', 'copy', out], dur);
      }
    } catch (err) {
      console.error(err);
      out = path.join(dir, `${base} (raw).${rec.ext}`);
      fs.copyFileSync(src, out);
      note = 'Conversion failed — saved the raw recording instead.';
    }
    fs.unlink(src, () => {});
    sendMain('export:progress', 1);
    return { file: out, note };
  });

  ipcMain.handle('rec:abort', async () => {
    if (rec.stream) await new Promise(r => rec.stream.end(r));
    rec.stream = null;
    if (rec.file) fs.unlink(rec.file, () => {});
    return true;
  });

  // Convert videos recorded earlier (or anywhere else) into the universal MP4.
  ipcMain.handle('convert:pick', async () => {
    if (!ffmpegPath) throw new Error('ffmpeg is missing from this build');
    const r = await dialog.showOpenDialog(mainWin, {
      title: 'Choose videos to make playable everywhere',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v', 'flv', 'wmv', 'ts'] }]
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('convert:run', async (_e, file) => {
    const { dir, name } = path.parse(file);
    const out = uniquePath(path.join(dir, `${name} (compatible).mp4`));
    sendMain('export:progress', 0.01);
    await runFfmpeg(universalArgs(file, out, 0), 0);
    sendMain('export:progress', 1);
    return out;
  });

  // Phone camera link
  ipcMain.handle('phone:start', () => startPhoneServer());
  ipcMain.on('phone:answer', (_e, ans) => {
    const fn = ans && pendingAnswers.get(ans.id);
    if (fn) { pendingAnswers.delete(ans.id); fn(ans); }
  });

  ipcMain.handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(mainWin, {
      title: 'Choose where recordings are saved',
      properties: ['openDirectory', 'createDirectory']
    });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('shell:open', (_e, p) => shell.openPath(p));
  ipcMain.handle('shell:reveal', (_e, p) => { shell.showItemInFolder(p); return true; });
}

// ---------- global hotkeys ----------
const HOTKEYS = {
  'CommandOrControl+Alt+R': 'toggle-record',
  'CommandOrControl+Alt+P': 'pause',
  'CommandOrControl+Alt+Z': 'zoom-toggle',
  'CommandOrControl+Alt+=': 'zoom-in',
  'CommandOrControl+Alt+-': 'zoom-out',
  'CommandOrControl+Alt+S': 'spotlight',
  'CommandOrControl+Alt+L': 'lens',
  'CommandOrControl+Alt+1': 'scene-screen',
  'CommandOrControl+Alt+2': 'scene-cam1',
  'CommandOrControl+Alt+3': 'scene-cam2',
  'CommandOrControl+Alt+4': 'scene-split'
};

function registerHotkeys() {
  for (const [acc, cmd] of Object.entries(HOTKEYS)) {
    try {
      if (!globalShortcut.register(acc, () => sendMain('cmd', cmd))) {
        console.warn('[EduCast] hotkey in use by another app:', acc);
      }
    } catch (e) { console.warn('[EduCast] bad hotkey', acc, e.message); }
  }
}

// ---------- app lifecycle ----------
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'display-capture', 'mediaKeySystem'].includes(permission));
  });

  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    const src = sourceCache.get(selected.id);
    if (!src) return callback({});
    const res = { video: src };
    if (selected.systemAudio && process.platform === 'win32') res.audio = 'loopback';
    callback(res);
  });

  registerIpc();
  registerHotkeys();
  createMain();

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMain(); });
});

app.on('before-quit', () => {
  stopCursor();
  if (phoneSrv) { try { phoneSrv.close(); } catch { /* ignore */ } }
});
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopCursor();
});

app.on('window-all-closed', () => app.quit());
