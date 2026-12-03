// Script Lock web app. Engine shared with the Windows suite (scriptlock.js is a copy of engine/scriptlock.js).
import { align, withActions, cutRanges, scriptCues, fixList, ISSUE_TYPES, ACTIONS_FOR, DEFAULT_KEEP } from './scriptlock.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (t) => { t = Math.max(0, t || 0); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage full or blocked */ } },
};
const ACT_LABEL = { regenerate: 'Regenerate', insert: 'Insert', cut: 'Cut', keep: 'Leave' };
const SR = 16000;

let file = null, words = null, actions = {}, result = null, issues = [], filter = 'all', cuts = [], timed = [], nowEl = null;
const video = $('video');

// ---------- remembered inputs ----------
$('script').value = store.get('sl.script', '');
$('keep').value = store.get('sl.keep', DEFAULT_KEEP);
$('model').value = store.get('sl.model', /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'tiny' : 'base');
$('lang').value = store.get('sl.lang', 'english');
if ('gpu' in navigator) $('gpuRow').classList.remove('hide');
$('script').addEventListener('input', () => { store.set('sl.script', $('script').value); refresh(); if (words) recompute(); });
$('keep').addEventListener('change', () => { store.set('sl.keep', $('keep').value); if (words) recompute(); });
['model', 'lang'].forEach((k) => $(k).addEventListener('change', () => store.set('sl.' + k, $(k).value)));

const wordCount = () => ($('script').value.trim() ? $('script').value.trim().split(/\s+/).length : 0);
function refresh() {
  $('wc').textContent = wordCount().toLocaleString() + ' words';
  const ready = file && wordCount() > 0;
  $('go').disabled = !ready;
  $('goHint').textContent = ready ? 'Runs on this device. The first check downloads the speech AI once.' : !file ? 'Add a recording first.' : 'Paste your script.';
}

// ---------- recording ----------
function setFile(f) {
  if (!f) return;
  file = f; words = null; actions = {};
  $('results').classList.add('hide');
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(f);
  $('fname').textContent = `${f.name} · ${(f.size / 1048576).toFixed(1)} MB`;
  $('pick').classList.add('hide'); $('player').classList.remove('hide');
  refresh();
  // same file as last time? bring back the previous check without listening again
  try {
    const last = JSON.parse(store.get('sl.lastWords', 'null'));
    if (last && last.name === f.name && last.size === f.size && last.words?.length && wordCount()) { words = last.words; recompute(); }
  } catch { /* ignore */ }
}
$('file').addEventListener('change', (e) => setFile(e.target.files[0]));
$('change').addEventListener('click', () => $('file').click());
const pick = $('pick');
['dragenter', 'dragover'].forEach((ev) => pick.addEventListener(ev, (e) => { e.preventDefault(); pick.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => pick.addEventListener(ev, (e) => { e.preventDefault(); pick.classList.remove('over'); }));
pick.addEventListener('drop', (e) => setFile(e.dataTransfer.files[0]));

// ---------- audio: decode the recording to 16 kHz mono ----------
async function decodeAudio(f) {
  const buf = await f.arrayBuffer();
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  let decoded;
  try { decoded = await ctx.decodeAudioData(buf); } finally { ctx.close?.(); }
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * SR)), SR);
  const src = off.createBufferSource();
  src.buffer = decoded; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

// ---------- check ----------
const progress = (p, msg) => { $('prog').classList.remove('hide'); $('fill').style.width = Math.round(p * 100) + '%'; $('stage').textContent = msg; };
const fail = (msg) => { $('err').textContent = msg; $('err').classList.remove('hide'); $('prog').classList.add('hide'); refresh(); };
let worker = null;

$('go').addEventListener('click', async () => {
  $('err').classList.add('hide'); $('go').disabled = true;
  progress(0.02, 'Reading the sound from your video…');
  let audio;
  try { audio = await decodeAudio(file); } catch (e) {
    return fail("Couldn't read the sound from this file. Try an MP4 or WebM, or export the audio as MP3 or WAV.\n" + (e?.message || ''));
  }
  if (audio.length < SR) return fail('This recording is shorter than a second.');
  worker ||= new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const t0 = Date.now();
  worker.onmessage = ({ data: m }) => {
    if (m.type === 'status') progress(0.04, m.msg);
    if (m.type === 'download') progress(0.04 + 0.26 * (m.loaded / m.total), `Downloading the speech AI (first time only): ${(m.loaded / 1048576).toFixed(0)} of ${(m.total / 1048576).toFixed(0)} MB`);
    if (m.type === 'progress') {
      const left = m.done ? ((Date.now() - t0) / m.done) * (m.total - m.done) / 1000 : 0;
      progress(0.3 + 0.7 * (m.done / m.total), `Listening: part ${Math.min(m.done + 1, m.total)} of ${m.total} · ${m.words} words heard${m.done && left > 5 ? ` · about ${Math.ceil(left / 60)} min left` : ''}`);
    }
    if (m.type === 'error') fail('The speech AI stopped: ' + m.message + '\nTry the Fast setting, or a shorter video.');
    if (m.type === 'done') {
      progress(1, 'Done');
      setTimeout(() => $('prog').classList.add('hide'), 700);
      if (!m.words.length) return fail('No speech was found in this recording.');
      words = m.words; actions = {};
      store.set('sl.lastWords', JSON.stringify({ name: file.name, size: file.size, words }));
      refresh(); recompute(); $('results').scrollIntoView({ behavior: 'smooth' });
    }
  };
  worker.onerror = (e) => fail('The speech AI could not start in this browser. ' + (e.message || 'Try Chrome, Edge or Safari.'));
  worker.postMessage({ type: 'run', audio, sr: SR, model: $('model').value, language: $('lang').value, gpu: $('gpu').checked }, [audio.buffer]);
});

// ---------- review ----------
function recompute() {
  result = align($('script').value, words, $('keep').value);
  issues = withActions(result.issues, actions);
  cuts = cutRanges(issues, words, { takeIn: 0, takeOut: video.duration || words[words.length - 1].end + 0.5 });
  timed = result.scriptWords.map((w, n) => ({ n, s: w.start, e: w.end })).filter((x) => x.s != null).sort((a, b) => a.s - b.s);
  $('results').classList.remove('hide');
  renderStats(); renderFilters(); renderIssues(); renderMarked();
}

function renderStats() {
  const s = result.stats, todo = issues.filter((i) => i.action !== 'keep').length;
  $('acc').innerHTML = `${esc(s.accuracy)}<small>%</small>`;
  $('accLine').textContent = `${s.matched.toLocaleString()} of ${s.scriptWords.toLocaleString()} words said right`;
  $('fixLine').textContent = todo ? `${todo} to fix · ${cuts.length ? `${cuts.reduce((a, r) => a + r.end - r.start, 0).toFixed(1)} s of stumbles to cut` : 'no stumbles to cut'}` : 'Clean take. Nothing to fix. Well preached!';
}

function renderFilters() {
  const counts = {};
  issues.forEach((i) => { counts[i.type] = (counts[i.type] || 0) + 1; });
  if (filter !== 'all' && !counts[filter]) filter = 'all';
  $('filters').innerHTML = [['all', `All ${issues.length}`], ...Object.keys(ISSUE_TYPES).filter((t) => counts[t]).map((t) => [t, `${ISSUE_TYPES[t]} ${counts[t]}`])]
    .map(([k, l]) => `<button data-f="${k}" aria-pressed="${filter === k}">${esc(l)}</button>`).join('');
}
$('filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderFilters(); renderIssues(); } });

function renderIssues() {
  const list = issues.filter((i) => filter === 'all' || i.type === filter);
  $('issues').innerHTML = list.length ? list.map((i) => {
    const what = i.type === 'wrong' ? `<s>${esc(i.said)}</s> → <b>${esc(i.should)}</b>`
      : i.type === 'missing' ? `Skipped <b>${esc(i.should)}</b>`
        : i.action === 'cut' ? `<s>${esc(i.said)}</s>` : esc(i.said);
    const acts = ACTIONS_FOR[i.type].map((a) => `<button data-a="${a}" aria-pressed="${i.action === a}">${ACT_LABEL[a]}</button>`).join('');
    return `<div class="iss" data-key="${esc(i.key)}"><button class="t" data-play="${i.start}">${fmt(i.start)}</button>
      <div class="what"><span class="badge b-${i.type}">${ISSUE_TYPES[i.type]}</span>${what}<div class="acts">${acts}</div></div></div>`;
  }).join('') : '<p class="muted" style="text-align:center;padding:16px">No mistakes here. Well preached!</p>';
}
$('issues').addEventListener('click', (e) => {
  const p = e.target.closest('[data-play]');
  if (p) return play(+p.dataset.play);
  const a = e.target.closest('[data-a]');
  if (!a) return;
  actions[a.closest('.iss').dataset.key] = a.dataset.a;
  recompute();
});

function renderMarked() {
  const byAnchor = {};
  issues.forEach((i) => { if (!i.script.length || i.type === 'wrong') (byAnchor[i.anchor] ||= []).push(i); });
  const chip = (i) => (i.type === 'wrong'
    ? `<span class="was" data-play="${i.start}" title="What you said">${esc(i.said)}</span>`
    : `<span class="chip ${i.action === 'keep' ? 'keep' : 'cut'}" data-play="${i.start}" title="${esc(ISSUE_TYPES[i.type])}">${esc(i.said)}</span>`);
  const out = (byAnchor[-1] || []).map(chip);
  result.scriptWords.forEach((w, n) => {
    const iss = w.issue != null ? issues[w.issue] : null;
    const cls = ['w', iss && iss.action !== 'keep' && (iss.type === 'missing' ? 'miss' : 'bad')].filter(Boolean).join(' ');
    out.push(`<span class="${cls}" data-w="${n}"${w.start != null ? ` data-seek="${w.start}"` : ''}>${esc(w.text)}</span>`);
    (byAnchor[n] || []).forEach((i) => out.push(chip(i)));
  });
  $('marked').innerHTML = out.join(' ');
  nowEl = null;
}
$('marked').addEventListener('click', (e) => {
  const p = e.target.closest('[data-play]');
  if (p) return play(+p.dataset.play);
  const w = e.target.closest('[data-seek]');
  if (w) { video.currentTime = Math.max(0, +w.dataset.seek - 0.15); video.play().catch(() => {}); }
});

// play a mistake from a little before it, ignoring "play without stumbles" for that moment
let hearUntil = 0;
function play(t) {
  hearUntil = t + 2.5;
  video.currentTime = Math.max(0, t - 1);
  video.play().catch(() => {});
  video.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

video.addEventListener('timeupdate', () => {
  const t = video.currentTime;
  if ($('skip').checked && t > hearUntil) {
    const c = cuts.find((r) => t >= r.start && t < r.end - 0.02);
    if (c) { video.currentTime = c.end; return; }
  }
  if (!timed.length) return;
  let lo = 0, hi = timed.length - 1, hit = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (timed[m].s <= t) { hit = m; lo = m + 1; } else hi = m - 1; }
  const el = hit >= 0 && t <= timed[hit].e + 0.3 ? $('marked').querySelector(`[data-w="${timed[hit].n}"]`) : null;
  if (el !== nowEl) { nowEl?.classList.remove('now'); el?.classList.add('now'); nowEl = el; }
});

// ---------- exports ----------
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
const base = () => (file ? file.name.replace(/\.[^.]+$/, '') : 'take');
const srtTime = (t) => {
  const ms = Math.round(t * 1000), p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
$('exSrt').addEventListener('click', () => {
  const cues = scriptCues(result.scriptWords, issues, (t) => t);
  download(`${base()}.srt`, cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n'), 'text/plain');
});
$('exFix').addEventListener('click', () => {
  download(`${base()}.fixes.json`, JSON.stringify(fixList({ source: file?.name, take: { in: 0, out: video.duration || null }, script: $('script').value, result, issues }), null, 2), 'application/json');
});

refresh();
