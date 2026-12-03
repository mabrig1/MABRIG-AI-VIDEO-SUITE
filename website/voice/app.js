// Mabrig Voice: phone app (PWA). Voices and voice-overs are stored on the phone (IndexedDB).
// Speech is generated on Hugging Face's free ZeroGPU with Resemble AI's Chatterbox
// (the same model the Mabrig AI Video Suite runs offline on Windows).
import { cleanText, splitChunks, VOICE_PRESETS, VOICE_LANGUAGES, estimateSeconds } from './voice_text.js';

const SR = 24000;
const SPACES = {
  en: { host: 'https://resembleai-chatterbox.hf.space', build: (d) => [d.text, d.ref, d.ex, d.temp, d.seed, d.cfg, false] },
  multi: { host: 'https://resembleai-chatterbox-multilingual-tts.hf.space', build: (d) => [d.text, d.lang, d.ref, d.ex, d.temp, d.seed, d.cfg] },
};
const API = 'generate_tts_audio';
// Speech-to-speech converter (source: cloud/voice-convert-space in the suite repo). Override for a duplicate: localStorage 'mv-vcHost'.
const VC_HOST = (() => { try { return JSON.parse(localStorage.getItem('mv-vcHost')) || 'https://mabrig-mabrig-voice-convert.hf.space'; } catch { return 'https://mabrig-mabrig-voice-convert.hf.space'; } })();
const SCRIPTS = {
  narration: 'Every great story begins with a single step of faith. The morning was quiet, and the city had not yet woken up. I sat by the window with my notebook open, thinking about everything that had happened over the past year, the doors that closed, and the ones that opened when I least expected it.',
  teaching: 'Today I want us to look closely at something simple but powerful. Faith is not just a feeling; it is a decision. When you understand that, everything changes. Take a moment, open your notes, and let us walk through this together, one step at a time.',
  preaching: "The Lord is my shepherd; I shall not want. He maketh me to lie down in green pastures: he leadeth me beside the still waters. He restoreth my soul: he leadeth me in the paths of righteousness for his name's sake. Yea, though I walk through the valley of the shadow of death, I will fear no evil.",
};
const TEST_TEXT = { en: 'Hello, this is my cloned voice. Stay on fire, and never stop burning.', fr: 'Bonjour, ceci est ma voix clonée. Restez en feu, et ne cessez jamais de brûler.', es: 'Hola, esta es mi voz clonada. Mantente encendido y nunca dejes de arder.', pt: 'Olá, esta é a minha voz clonada. Permaneça em chamas e nunca pare de queimar.', sw: 'Habari, hii ni sauti yangu iliyonakiliwa. Endelea kuwaka moto, usiache kamwe.' };

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const showErr = (el, msg) => { el.textContent = msg || ''; el.style.display = msg ? 'block' : 'none'; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => (t.style.display = 'none'), 3500); }

// ------------------------------------------------------------------ storage
const dbp = new Promise((res, rej) => {
  const r = indexedDB.open('mabrig-voice', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('voices', { keyPath: 'id' }); r.result.createObjectStore('outputs', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (store, mode, fn) => {
  const db = await dbp;
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out?.result ?? out);
    t.onerror = () => rej(t.error);
  });
};
const all = (store) => tx(store, 'readonly', (s) => s.getAll()).then((a) => a.sort((x, y) => y.created - x.created));
const put = (store, v) => tx(store, 'readwrite', (s) => s.put(v));
const del = (store, id) => tx(store, 'readwrite', (s) => s.delete(id));
const settings = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('mv-' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('mv-' + k, JSON.stringify(v)); } catch { /* private mode */ } } };

// --------------------------------------------------------------------- audio
function encodeWav(samples, sr = SR) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0, o = 44; i < samples.length; i++, o += 2) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Decode any audio/video blob the browser understands into mono float32 at 24 kHz. */
async function decodeMono(blob) {
  const data = await blob.arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  let audio;
  try { audio = await new Promise((res, rej) => ctx.decodeAudioData(data.slice(0), res, rej)); }
  catch { throw new Error("This phone can't read that file. Try a different format (M4A, MP3 or WAV), or record instead."); }
  finally { ctx.close?.(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(audio.duration * SR)), SR);
  const src = off.createBufferSource();
  src.buffer = audio; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0).slice();
}

/** Clean a recording into a reference clip and grade it (same rules as the desktop app). */
function prepareReference(x) {
  let peakRaw = 0, clipped = 0;
  for (const s of x) { const a = Math.abs(s); if (a > peakRaw) peakRaw = a; if (a > 0.99) clipped++; }
  if (peakRaw < 1e-4) throw new Error('That recording is silent. Check the microphone and try again.');
  // 70 Hz high-pass (removes fan / generator rumble)
  const rc = 1 / (2 * Math.PI * 70), dt = 1 / SR, a = rc / (rc + dt);
  const y = new Float32Array(x.length);
  for (let i = 1; i < x.length; i++) y[i] = a * (y[i - 1] + x[i] - x[i - 1]);
  const frame = Math.round(0.02 * SR), n = Math.floor(y.length / frame);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) { let s = 0; for (let i = f * frame; i < (f + 1) * frame; i++) s += y[i] * y[i]; rms[f] = Math.sqrt(s / frame); }
  const db = [...rms].filter((r) => r > 1e-6).map((r) => 20 * Math.log10(r)).sort((p, q) => p - q);
  const pct = (p) => db[Math.min(db.length - 1, Math.floor(p / 100 * db.length))] ?? -90;
  const snr = db.length > 10 ? pct(90) - pct(3) : 60;
  const top = Math.max(...rms);
  const speechy = (f) => rms[f] > top * 10 ** (-40 / 20);
  let first = 0, last = n - 1;
  while (first < n && !speechy(first)) first++;
  while (last > first && !speechy(last)) last--;
  // shorten pauses longer than 0.45 s to 0.3 s
  const keep = [];
  for (let f = first; f <= last;) {
    if (speechy(f)) { keep.push(f++); continue; }
    let end = f;
    while (end <= last && !speechy(end)) end++;
    const run = end - f; // silent frames (20 ms each)
    for (let k = 0; k < run; k++) if (run <= 22 || k < 8 || k >= run - 7) keep.push(f + k);
    f = end;
  }
  const out = new Float32Array(Math.min(keep.length * frame, 20 * SR));
  let o = 0;
  for (const f of keep) { if (o + frame > out.length) break; out.set(y.subarray(f * frame, (f + 1) * frame), o); o += frame; }
  let pk = 0; for (let i = 0; i < o; i++) pk = Math.max(pk, Math.abs(out[i]));
  const g = pk > 0 ? 0.89 / pk : 1;
  for (let i = 0; i < o; i++) out[i] *= g;
  const clip = out.subarray(0, o);
  const seconds = o / SR;
  if (seconds < 5.5) throw new Error(`Only ${seconds.toFixed(1)} s of speech found. Record at least 6 seconds (10–20 s is best).`);
  const peakDb = 20 * Math.log10(peakRaw);
  const warnings = [];
  let score = 100;
  if (seconds < 9) { warnings.push('A little short — 10–20 seconds gives the most faithful clone.'); score -= 10; }
  if (peakDb < -26) { warnings.push('Very quiet. Hold the phone closer (about a hand-span away).'); score -= 20; }
  if (clipped / x.length > 0.001) { warnings.push('Some audio is distorted (too loud). Hold the phone a little further away.'); score -= 20; }
  if (snr < 30) { warnings.push('Background noise detected (fan, generator, traffic). A quieter room sounds cleaner.'); score -= 15; }
  return { wav: encodeWav(clip), quality: { seconds: +seconds.toFixed(1), snr: +snr.toFixed(1), score: Math.max(0, score), warnings } };
}

// ---------------------------------------------------- Hugging Face (Gradio API)
const hdr = (token, extra = {}) => ({ ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra });
function friendly(msg = '') {
  if (/quota|exceeded|GPU duration|ZeroGPU/i.test(msg)) return "You've used today's free GPU time on Hugging Face. Add a free Hugging Face token below for more, or try again later.";
  if (/401|unauthor|invalid.*token/i.test(msg)) return 'Hugging Face rejected the token. Create a "Read" token at huggingface.co/settings/tokens.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'No connection to the voice server. Check your internet and try again.';
  if (/sleeping|paused|building|503|starting/i.test(msg)) return 'The voice server is waking up. Try again in a minute.';
  return msg;
}
async function hfUpload(host, token, blob, signal, name = 'reference.wav') {
  const fd = new FormData();
  fd.append('files', blob, name);
  const r = await fetch(`${host}/gradio_api/upload`, { method: 'POST', headers: hdr(token), body: fd, signal });
  if (!r.ok) throw new Error(`Upload failed (${r.status})`);
  const [path] = await r.json();
  return { path, orig_name: name, meta: { _type: 'gradio.FileData' } };
}
async function hfCall(host, token, data, signal, onBeat, api = API) {
  const r = await fetch(`${host}/gradio_api/call/${api}`, { method: 'POST', signal, headers: hdr(token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ data }) });
  if (!r.ok) throw new Error(`${r.status} ${await r.text().catch(() => '')}`);
  const { event_id: id } = await r.json();
  const s = await fetch(`${host}/gradio_api/call/${api}/${id}`, { signal, headers: hdr(token) });
  if (!s.ok || !s.body) throw new Error(`${s.status}`);
  const reader = s.body.getReader();
  const dec = new TextDecoder();
  let buf = '', event = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith('event:')) { event = line.slice(6).trim(); onBeat?.(event); }
      else if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (event === 'complete') return JSON.parse(payload);
        if (event === 'error') throw new Error(payload && payload !== 'null' ? payload : 'The voice server returned an error (often: free GPU time used up).');
      }
    }
  }
  throw new Error('The connection closed before the audio was ready.');
}
async function hfFetchAudio(host, token, fd, signal) {
  const url = fd?.url || (fd?.path ? `${host}/gradio_api/file=${fd.path}` : null);
  if (!url) throw new Error('The voice server returned no audio.');
  const r = await fetch(url, { headers: hdr(token), signal });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  return decodeMono(await r.blob());
}

// ------------------------------------------------------------------------ UI
let VOICES = [];
let deferredInstall = null;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;

function openTab(t) {
  if (!['speak', 'voices', 'library'].includes(t)) t = 'speak';
  $$('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  $$('main > section').forEach((s) => s.classList.toggle('on', s.id === t));
  if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
  if (t === 'library') renderOutputs();
  window.scrollTo(0, 0);
}
$$('nav.tabs button').forEach((b) => (b.onclick = () => openTab(b.dataset.tab)));
document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) openTab(g.dataset.go); });

// ---------- install (Android: native prompt; iPhone: Add to Home Screen steps) ----------
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('#installBtn').style.display = 'inline-flex'; });
window.addEventListener('appinstalled', () => { $('#installBtn').style.display = 'none'; toast('Installed! Open Mabrig Voice from your home screen.'); });
if (isIOS && !standalone) $('#installBtn').style.display = 'inline-flex';
$('#installBtn').onclick = async () => {
  if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('#installBtn').style.display = 'none'; }
  else if (isIOS) $('#iosSheet').classList.add('on');
};
$('#iosClose').onclick = () => $('#iosSheet').classList.remove('on');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
if (new URLSearchParams(location.search).has('install') && isIOS && !standalone) setTimeout(() => $('#iosSheet').classList.add('on'), 600);

// ---------- voices ----------
let SRC = 'rec', recorded = null;
$$('#srcSeg button').forEach((b) => (b.onclick = () => {
  SRC = b.dataset.src;
  $$('#srcSeg button').forEach((x) => x.classList.toggle('on', x === b));
  $('#recBox').classList.toggle('hidden', SRC !== 'rec');
  $('#fileBox').classList.toggle('hidden', SRC !== 'file');
  updatePreview();
}));
$('#scriptSel').onchange = () => ($('#scriptText').textContent = SCRIPTS[$('#scriptSel').value]);
$('#scriptText').textContent = SCRIPTS.narration;
$('#upFile').onchange = updatePreview;
function updatePreview() {
  const blob = SRC === 'rec' ? recorded : $('#upFile').files[0];
  const a = $('#preview');
  if (blob) { a.src = URL.createObjectURL(blob); a.classList.remove('hidden'); } else { a.removeAttribute('src'); a.classList.add('hidden'); }
}

let rec = null;
$('#recBtn').onclick = async () => {
  showErr($('#vErr'), '');
  if (rec) return stopRec();
  if (!navigator.mediaDevices?.getUserMedia) return showErr($('#vErr'), 'This browser cannot use the microphone. Use Upload with a voice note instead.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const bufs = [];
    proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      bufs.push(new Float32Array(d));
      let s = 0; for (let i = 0; i < d.length; i += 8) s += d[i] * d[i];
      $('#level').style.width = Math.min(100, Math.sqrt(s / (d.length / 8)) * 400) + '%';
    };
    src.connect(proc); proc.connect(ctx.destination);
    const t0 = Date.now();
    const tick = setInterval(() => { const s = (Date.now() - t0) / 1000; $('#recTime').textContent = fmt(s); if (s >= 45) stopRec(); }, 200);
    rec = { stream, ctx, src, proc, bufs, tick };
    $('#recBtn').textContent = '■ Stop';
    $('#recHint').textContent = 'Recording… read naturally, then tap Stop (15–20 s is ideal).';
  } catch (e) { showErr($('#vErr'), `Couldn't use the microphone: ${e.message}. Allow microphone access, or use Upload.`); }
};
function stopRec() {
  const { stream, ctx, src, proc, bufs, tick } = rec; rec = null;
  clearInterval(tick); proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop());
  const len = bufs.reduce((n, b) => n + b.length, 0);
  const pcm = new Float32Array(len); let o = 0; for (const b of bufs) { pcm.set(b, o); o += b.length; }
  const sr = ctx.sampleRate; ctx.close();
  recorded = encodeWav(pcm, sr);
  $('#recBtn').textContent = '● Record again';
  $('#level').style.width = '0';
  const secs = len / sr;
  $('#recHint').textContent = secs < 8 ? `Only ${Math.round(secs)} s — try again and read a little longer.` : `Got ${Math.round(secs)} s. Listen back, then create the voice.`;
  updatePreview();
}

$('#createBtn').onclick = async () => {
  const err = $('#vErr'); showErr(err, '');
  const blob = SRC === 'rec' ? recorded : $('#upFile').files[0];
  const name = $('#vName').value.trim();
  if (!blob) return showErr(err, SRC === 'rec' ? 'Record yourself first.' : 'Choose a file first.');
  if (!name) return showErr(err, 'Give the voice a name.');
  if (!$('#consent').checked) return showErr(err, 'Please tick the confirmation box.');
  if (VOICES.some((v) => v.name.toLowerCase() === name.toLowerCase())) return showErr(err, `You already have a voice called "${name}".`);
  const btn = $('#createBtn'); btn.disabled = true; btn.textContent = 'Analysing…';
  try {
    const { wav, quality } = prepareReference(await decodeMono(blob));
    const owner = document.querySelector('input[name=owner]:checked').value;
    const v = { id: uid(), name, created: Date.now(), wav, quality, consent: { confirmed: true, owner, at: Date.now() } };
    await put('voices', v);
    settings.set('voice', v.id);
    recorded = null; $('#upFile').value = ''; $('#vName').value = ''; $('#consent').checked = false; $('#recTime').textContent = '0:00';
    $('#recBtn').textContent = '● Record'; $('#recHint').textContent = ''; updatePreview();
    await loadVoices();
    toast(`Voice "${name}" created`);
    openTab('speak');
  } catch (e) { showErr(err, e.message); }
  finally { btn.disabled = false; btn.textContent = 'Create voice'; }
};

const badge = (q) => { const c = q.score >= 80 ? 'good' : q.score >= 55 ? 'mid' : 'low'; return `<span class="badge ${c}">${q.score >= 80 ? 'Great' : q.score >= 55 ? 'OK' : 'Weak'} · ${q.seconds}s</span>`; };
async function loadVoices() {
  VOICES = await all('voices');
  const cur = settings.get('voice');
  $('#voiceList').innerHTML = VOICES.length ? VOICES.map((v) => `
    <div class="voice ${v.id === cur ? 'on' : ''}">
      <div class="row"><span class="name">${esc(v.name)}</span>${badge(v.quality)}<button class="link" data-del="${v.id}">Delete</button></div>
      <audio controls preload="none" data-play="${v.id}"></audio>
      ${v.quality.warnings.map((w) => `<p class="warn">⚠ ${esc(w)}</p>`).join('')}
    </div>`).join('') : '<p class="muted">None yet. Record one above.</p>';
  $$('[data-play]').forEach((a) => { const v = VOICES.find((x) => x.id === a.dataset.play); a.src = URL.createObjectURL(v.wav); });
  $$('[data-del]').forEach((b) => (b.onclick = async () => {
    const v = VOICES.find((x) => x.id === b.dataset.del);
    if (confirm(`Delete the voice "${v.name}"?`)) { await del('voices', v.id); loadVoices(); }
  }));
  $('#voiceSel').innerHTML = VOICES.map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('');
  if (VOICES.some((v) => v.id === cur)) $('#voiceSel').value = cur;
  $('#noVoice').classList.toggle('hidden', VOICES.length > 0);
  $('#speakCard').classList.toggle('hidden', VOICES.length === 0);
}
$('#voiceSel').onchange = () => settings.set('voice', $('#voiceSel').value);

// ---------- speak ----------
for (const [k, n] of Object.entries(VOICE_LANGUAGES)) $('#lang').add(new Option(n, k));
$('#lang').value = settings.get('lang', 'en');
$('#lang').onchange = () => settings.set('lang', $('#lang').value);
const SL = { ex: ['exaggeration', (v) => (+v).toFixed(2)], cfg: ['cfg', (v) => (+v).toFixed(2)], temp: ['temperature', (v) => (+v).toFixed(2)], pause: ['pause', (v) => `${v} ms`] };
for (const [id, [, f]] of Object.entries(SL)) $('#' + id).oninput = () => { $(`#${id}V`).textContent = f($('#' + id).value); $$('#presets button').forEach((b) => b.classList.remove('on')); };
$('#presets').innerHTML = Object.entries(VOICE_PRESETS).map(([k, p]) => `<button data-p="${k}">${p.name}</button>`).join('');
function applyPreset(k) {
  const p = VOICE_PRESETS[k];
  for (const [id, [key, f]] of Object.entries(SL)) { $('#' + id).value = p[key]; $(`#${id}V`).textContent = f(p[key]); }
  $$('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.p === k));
}
$$('#presets button').forEach((b) => (b.onclick = () => applyPreset(b.dataset.p)));
applyPreset('natural');
$('#text').value = settings.get('draft', '');
const stats = () => { const t = $('#text').value; $('#stats').textContent = `${t.length.toLocaleString()} characters · about ${fmt(estimateSeconds(t))} of speech`; };
$('#text').oninput = () => { stats(); settings.set('draft', $('#text').value); };
stats();
$('#txtFile').onchange = async (e) => { const f = e.target.files[0]; if (f) { $('#text').value = await f.text(); stats(); } e.target.value = ''; };
$('#hfToken').value = settings.get('hf', '');
const tokenState = () => ($('#tokenState').textContent = settings.get('hf', '') ? '✓ Token saved on this phone.' : 'No token: using the free anonymous allowance.');
tokenState();
$('#saveToken').onclick = () => { settings.set('hf', $('#hfToken').value.trim()); tokenState(); toast('Saved'); };

let controller = null;
$('#cancelBtn').onclick = () => controller?.abort();
$('#testBtn').onclick = () => speak(TEST_TEXT[$('#lang').value] || TEST_TEXT.en, 'Voice test');
$('#genBtn').onclick = () => speak($('#text').value, null);

async function speak(raw, title) {
  const err = $('#genErr'); showErr(err, '');
  const v = VOICES.find((x) => x.id === $('#voiceSel').value);
  if (!v) return openTab('voices');
  if (!raw.trim()) return showErr(err, 'Type or paste your script first.');
  if (raw.length > 20000) return showErr(err, 'That script is long for the free phone GPU. Keep it under 20,000 characters (about 15 minutes), or use the Windows app.');
  const lang = $('#lang').value;
  const spec = lang === 'en' ? SPACES.en : SPACES.multi;
  const token = settings.get('hf', '');
  const s = { ex: +$('#ex').value, cfg: +$('#cfg').value, temp: +$('#temp').value, pause: +$('#pause').value };
  const chunks = splitChunks(cleanText(raw, { scripture: $('#scripture').checked }), 280);
  controller = new AbortController();
  const { signal } = controller;
  $('#genBtn').disabled = $('#testBtn').disabled = true;
  $('#job').classList.remove('hidden'); $('#result').innerHTML = '';
  const prog = (p, msg) => { $('#bar').style.width = `${Math.round(p * 100)}%`; $('#jobMsg').textContent = msg; };
  const parts = [];
  let warning = null;
  try {
    prog(0.02, 'Connecting to the free GPU…');
    const ref = await hfUpload(spec.host, token, v.wav, signal);
    for (let i = 0; i < chunks.length; i++) {
      prog(i / chunks.length, `Part ${i + 1} of ${chunks.length}…`);
      try {
        const out = await hfCall(spec.host, token, spec.build({ text: chunks[i].text, ref, lang, ex: s.ex, temp: s.temp, cfg: s.cfg, seed: 0 }), signal,
          (ev) => ev === 'heartbeat' && prog(i / chunks.length, `Part ${i + 1} of ${chunks.length}: waiting for a free GPU…`));
        parts.push({ audio: await hfFetchAudio(spec.host, token, Array.isArray(out) ? out[0] : out, signal), paraEnd: chunks[i].para_end });
      } catch (e) {
        if (signal.aborted || !parts.length) throw e;
        warning = `Stopped after part ${parts.length} of ${chunks.length}: ${friendly(e.message)}`;
        break;
      }
    }
    prog(0.98, 'Joining…');
    const audio = join(parts, s.pause);
    const item = {
      id: uid(), created: Date.now(), voiceName: v.name, seconds: audio.length / SR, partial: !!warning,
      title: title || raw.trim().split('\n')[0].replace(/^#+\s*/, '').slice(0, 50) || 'Voice-over', blob: encodeWav(audio),
    };
    await put('outputs', item);
    prog(1, 'Done');
    $('#result').innerHTML = outHtml(item, true);
    bindOut($('#result'), [item]);
    $('#result audio')?.play().catch(() => {});
    if (warning) showErr(err, warning);
  } catch (e) {
    showErr(err, signal.aborted ? 'Cancelled.' : friendly(e.message));
  } finally {
    $('#job').classList.add('hidden');
    $('#genBtn').disabled = $('#testBtn').disabled = false;
    controller = null;
  }
}

function join(parts, pauseMs) {
  const pads = parts.map((p, i) => (i === parts.length - 1 ? 0 : Math.round(SR * pauseMs / 1000 * (p.paraEnd ? 2.4 : 1))));
  const len = parts.reduce((n, p, i) => n + p.audio.length + pads[i], 0);
  const out = new Float32Array(len);
  let o = 0;
  parts.forEach((p, i) => { out.set(p.audio, o); o += p.audio.length + pads[i]; });
  // level to about -18 dBFS RMS, never above -0.5 dBFS peak
  let ss = 0, pk = 0; for (const x of out) { ss += x * x; pk = Math.max(pk, Math.abs(x)); }
  const rms = Math.sqrt(ss / Math.max(1, out.length));
  const g = Math.min(rms > 0 ? 0.126 / rms : 1, pk > 0 ? 0.944 / pk : 1);
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return out;
}

// ---------- convert a recording into the cloned voice ----------
let cvAudio = null, cvName = '', cvRec = null;
$$('#modeSeg button').forEach((b) => (b.onclick = () => {
  $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b));
  $('#scriptMode').classList.toggle('hidden', b.dataset.mode !== 'script');
  $('#convertMode').classList.toggle('hidden', b.dataset.mode !== 'convert');
  showErr($('#genErr'), '');
}));
async function setConvertSource(blob, name) {
  showErr($('#genErr'), '');
  $('#cvInfo').textContent = 'Reading the recording…';
  try {
    const audio = await decodeMono(blob);
    const secs = audio.length / SR;
    if (secs < 1) throw new Error('That recording is too short.');
    if (secs > 600) throw new Error('That recording is over 10 minutes. Trim it, or use the Windows app for long files.');
    cvAudio = audio; cvName = name;
    $('#cvInfo').textContent = `${name} · ${fmt(secs)} · about ${Math.ceil(secs / 20)} part${secs > 20 ? 's' : ''}`;
    $('#cvPreview').src = URL.createObjectURL(blob); $('#cvPreview').classList.remove('hidden');
    $('#cvBtn').disabled = false;
  } catch (e) { cvAudio = null; $('#cvBtn').disabled = true; $('#cvInfo').textContent = ''; showErr($('#genErr'), e.message); }
}
$('#cvFile').onchange = (e) => { const f = e.target.files[0]; if (f) setConvertSource(f, f.name.replace(/\.[^.]+$/, '')); e.target.value = ''; };
$('#cvRec').onclick = async () => {
  if (cvRec) {
    const { stream, ctx, src, proc, bufs, tick } = cvRec; cvRec = null;
    clearInterval(tick); proc.disconnect(); src.disconnect(); stream.getTracks().forEach((t) => t.stop());
    const len = bufs.reduce((n, b) => n + b.length, 0);
    const pcm = new Float32Array(len); let o = 0; for (const b of bufs) { pcm.set(b, o); o += b.length; }
    const sr = ctx.sampleRate; ctx.close();
    $('#cvRec').textContent = '● Record'; $('#cvRecBar').classList.add('hidden');
    return setConvertSource(encodeWav(pcm, sr), 'My recording');
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const bufs = [];
    proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      bufs.push(new Float32Array(d));
      let q = 0; for (let i = 0; i < d.length; i += 8) q += d[i] * d[i];
      $('#cvLevel').style.width = Math.min(100, Math.sqrt(q / (d.length / 8)) * 400) + '%';
    };
    src.connect(proc); proc.connect(ctx.destination);
    const t0 = Date.now();
    const tick = setInterval(() => { const t = (Date.now() - t0) / 1000; $('#cvTime').textContent = fmt(t); if (t >= 600) $('#cvRec').click(); }, 200);
    cvRec = { stream, ctx, src, proc, bufs, tick };
    $('#cvRec').textContent = '■ Stop'; $('#cvRecBar').classList.remove('hidden');
  } catch (e) { showErr($('#genErr'), `Couldn't use the microphone: ${e.message}`); }
};

/** Split at the quietest moment between 8 and 20 s into each part (natural pauses). */
function splitAtPauses(x) {
  const frame = Math.round(0.02 * SR), n = Math.floor(x.length / frame);
  const rms = new Float32Array(n);
  for (let f = 0; f < n; f++) { let q = 0; for (let i = f * frame; i < (f + 1) * frame; i++) q += x[i] * x[i]; rms[f] = q; }
  const MIN = 400, MAX = 1000; // frames (8 s, 20 s)
  const parts = [];
  let start = 0;
  while (n - start > MAX) {
    let best = start + MAX, score = Infinity;
    for (let f = start + MIN; f <= start + MAX; f++) {
      let q = 0; for (let k = -6; k < 6; k++) q += rms[f + k] || 0;
      if (q <= score) { score = q; best = f; }
    }
    parts.push(x.subarray(start * frame, best * frame));
    start = best;
  }
  parts.push(x.subarray(start * frame));
  return parts;
}

$('#cvBtn').onclick = async () => {
  const err = $('#genErr'); showErr(err, '');
  const v = VOICES.find((x) => x.id === $('#voiceSel').value);
  if (!v) return openTab('voices');
  if (!cvAudio) return showErr(err, 'Upload or record the recording to convert first.');
  const token = settings.get('hf', '');
  const parts = splitAtPauses(cvAudio);
  controller = new AbortController();
  const { signal } = controller;
  $('#cvBtn').disabled = $('#genBtn').disabled = $('#testBtn').disabled = true;
  $('#job').classList.remove('hidden'); $('#result').innerHTML = '';
  const prog = (p, msg) => { $('#bar').style.width = `${Math.round(p * 100)}%`; $('#jobMsg').textContent = msg; };
  const out = [];
  let warning = null;
  try {
    prog(0.02, 'Connecting to the voice converter…');
    const ref = await hfUpload(VC_HOST, token, v.wav, signal).catch((e) => {
      throw new Error(/404|Failed to fetch|Load failed|NetworkError/i.test(e.message)
        ? "The voice converter isn't reachable right now. Check your internet, or try again in a few minutes."
        : e.message);
    });
    for (let i = 0; i < parts.length; i++) {
      prog(0.03 + i / parts.length * 0.93, `Converting part ${i + 1} of ${parts.length}…`);
      try {
        const source = await hfUpload(VC_HOST, token, encodeWav(parts[i]), signal, `part-${i + 1}.wav`);
        const res = await hfCall(VC_HOST, token, [source, ref], signal,
          (ev) => ev === 'heartbeat' && prog(0.03 + i / parts.length * 0.93, `Part ${i + 1} of ${parts.length}: the converter is busy or waking up…`), 'convert');
        out.push({ audio: await hfFetchAudio(VC_HOST, token, Array.isArray(res) ? res[0] : res, signal), paraEnd: false });
      } catch (e) {
        if (signal.aborted || !out.length) throw e;
        warning = `Stopped after part ${out.length} of ${parts.length}: ${friendly(e.message)}`;
        break;
      }
    }
    prog(0.98, 'Joining…');
    const audio = join(out, 0);
    const item = { id: uid(), created: Date.now(), voiceName: v.name, seconds: audio.length / SR, partial: !!warning,
      title: `${cvName} (${v.name})`.slice(0, 60), blob: encodeWav(audio) };
    await put('outputs', item);
    prog(1, 'Done');
    $('#result').innerHTML = outHtml(item, true);
    bindOut($('#result'), [item]);
    $('#result audio')?.play().catch(() => {});
    if (warning) showErr(err, warning);
  } catch (e) {
    showErr(err, signal.aborted ? 'Cancelled.' : friendly(e.message).replace('The voice server returned an error (often: free GPU time used up).', 'The voice converter returned an error. Try a clearer or shorter recording, or try again in a minute.'));
  } finally {
    $('#job').classList.add('hidden');
    $('#cvBtn').disabled = !cvAudio; $('#genBtn').disabled = $('#testBtn').disabled = false;
    controller = null;
  }
};

// ---------- library ----------
const fileName = (o) => `${o.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'Mabrig voice'}.wav`;
const outHtml = (o, fresh = false) => `
  <div class="out" data-id="${o.id}">
    ${fresh ? '<h3>✅ Ready</h3>' : ''}
    <div class="row"><b class="grow">${esc(o.title)}</b><span class="muted small">${fmt(o.seconds)} · ${esc(o.voiceName)}${o.partial ? ' · partial' : ''}</span></div>
    <audio controls preload="none"></audio>
    <div class="row"><button class="primary grow" data-share>📤 Share</button><button data-dl>⬇ Download</button><button class="link" data-rm>Delete</button></div>
  </div>`;
function bindOut(root, items) {
  root.querySelectorAll('.out').forEach((el) => {
    const o = items.find((x) => x.id === el.dataset.id);
    const url = URL.createObjectURL(o.blob);
    el.querySelector('audio').src = url;
    el.querySelector('[data-dl]').onclick = () => { const a = Object.assign(document.createElement('a'), { href: url, download: fileName(o) }); a.click(); };
    el.querySelector('[data-share]').onclick = async () => {
      const file = new File([o.blob], fileName(o), { type: 'audio/wav' });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: o.title }); } catch { /* user closed the share sheet */ }
      } else { el.querySelector('[data-dl]').click(); toast('Sharing isn’t supported here, so it was downloaded instead.'); }
    };
    el.querySelector('[data-rm]').onclick = async () => { if (confirm('Delete this voice-over?')) { await del('outputs', o.id); el.remove(); } };
  });
}
async function renderOutputs() {
  const items = await all('outputs');
  $('#outList').innerHTML = items.length ? items.map((o) => outHtml(o)).join('') : '<p class="muted">Nothing yet. Make one in Speak.</p>';
  bindOut($('#outList'), items);
}

// ---------- start ----------
loadVoices().then(() => openTab(location.hash.slice(1) || (VOICES.length ? 'speak' : 'voices')));
window.addEventListener('hashchange', () => openTab(location.hash.slice(1)));
