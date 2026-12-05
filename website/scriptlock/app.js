// Script Lock web app. Engine shared with the Windows suite (scriptlock.js is a copy of engine/scriptlock.js).
import * as Kit from './sermonkit.js';
import { align, withActions, cutRanges, scriptCues, fixList, ISSUE_TYPES, ACTIONS_FOR, DEFAULT_KEEP } from './scriptlock.js';
import { findReferences, checkQuotes, scriptureCards, createBible, parseVersePerLine, kjvFileName, summary as verseSummary } from './versecheck.js';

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
  const ready = !!file;
  $('go').disabled = !ready;
  $('go').textContent = wordCount() ? '🔒 Check my delivery' : '📖 Check my scripture';
  $('goHint').textContent = !file ? 'Add a recording first.' : wordCount() ? 'Runs on this device. The first check downloads the speech AI once.' : 'No script: Verse Check only. Paste a script to check every word too.';
}

// ---------- recording ----------
function setFile(f) {
  if (!f) return;
  file = f; words = null; actions = {}; verses = []; cards = []; verseFor = null;
  $('results').classList.add('hide'); $('verseCard').classList.add('hide'); $('kitCard').classList.add('hide'); kit = null;
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(f);
  $('fname').textContent = `${f.name} · ${(f.size / 1048576).toFixed(1)} MB`;
  $('pick').classList.add('hide'); $('player').classList.remove('hide');
  refresh();
  // same file as last time? bring back the previous check without listening again
  try {
    const last = JSON.parse(store.get('sl.lastWords', 'null'));
    if (last && last.name === f.name && last.size === f.size && last.words?.length) { words = last.words; recompute(); }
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
      refresh(); recompute(); (wordCount() ? $('results') : $('verseCard')).scrollIntoView({ behavior: 'smooth' });
    }
  };
  worker.onerror = (e) => fail('The speech AI could not start in this browser. ' + (e.message || 'Try Chrome, Edge or Safari.'));
  worker.postMessage({ type: 'run', audio, sr: SR, model: $('model').value, language: $('lang').value, gpu: $('gpu').checked }, [audio.buffer]);
});

// ---------- review ----------
let verseFor = null;
function recompute() {
  if (words !== verseFor) { verseFor = words; runVerseCheck(); runToolkit(); }
  if (!wordCount()) { $('results').classList.add('hide'); result = null; issues = []; cuts = []; timed = []; return; }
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
  showCard(t);
  privacyMute(t);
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

// ---------- Verse Check ----------
const KJV_BASE = 'https://raw.githubusercontent.com/aruljohn/Bible-kjv/master/';
const BIBLE_CACHE = 'mabrig-bible-v1';
let verses = [], cards = [], bible = null, verseRun = 0;
$('bible').value = store.get('sl.bible', 'kjv');
$('bibleName').value = store.get('sl.bibleName', '');
const syncBibleRow = () => $('bibleFileRow').classList.toggle('hide', $('bible').value !== 'file');
syncBibleRow();
$('bible').addEventListener('change', () => { store.set('sl.bible', $('bible').value); syncBibleRow(); bible = null; if (words) runVerseCheck(); });
$('bibleName').addEventListener('change', () => { store.set('sl.bibleName', $('bibleName').value); bible = null; if (words) runVerseCheck(); });

async function cacheGet(key) { try { const c = await caches.open(BIBLE_CACHE); const r = await c.match(key); return r ? r.json() : null; } catch { return null; } }
async function cachePut(key, data) { try { const c = await caches.open(BIBLE_CACHE); await c.put(key, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })); } catch { /* private mode */ } }

// imported Bible files: JSON (one book, a map of books, or an array of books) or verse-per-line text
$('bibleFile').addEventListener('change', async (e) => {
  const books = {};
  for (const f of e.target.files) {
    const text = await f.text();
    try {
      if (/\.json$/i.test(f.name)) {
        const j = JSON.parse(text);
        const list = Array.isArray(j) ? j : j.chapters ? [j] : Object.values(j);
        list.forEach((b) => { books[b.book || b.name] = b; });
      } else Object.assign(books, parseVersePerLine(text));
    } catch (err) { $('bibleInfo').textContent = `Couldn't read ${f.name}: ${err.message}`; return; }
  }
  await cachePut('/my-bible.json', books);
  $('bibleInfo').textContent = `${Object.keys(books).length} books imported. They stay in this browser.`;
  bible = null; if (words) runVerseCheck();
});

async function loadBible(needed) {
  if ($('bible').value === 'file') {
    const books = (await cacheGet('/my-bible.json')) || {};
    return createBible(books, { translation: ($('bibleName').value || 'my Bible').trim() });
  }
  bible ||= createBible({}, { translation: 'KJV' });
  const missing = needed.filter((b) => !bible.has(b));
  await Promise.all(missing.map(async (b) => {
    const key = '/kjv/' + kjvFileName(b);
    let json = await cacheGet(key);
    if (!json) {
      const r = await fetch(KJV_BASE + encodeURIComponent(kjvFileName(b)));
      if (!r.ok) throw new Error(`${b}: ${r.status}`);
      json = await r.json();
      await cachePut(key, json);
    }
    bible.add(json);
  }));
  return bible;
}

async function runVerseCheck() {
  const run = ++verseRun;
  const refs = findReferences(words || []);
  $('verseCard').classList.remove('hide');
  if (!refs.length) {
    verses = []; cards = []; renderVerses();
    return;
  }
  $('vNote').textContent = 'Looking up the verses…';
  let b;
  try { b = await loadBible([...new Set(refs.map((r) => r.book))]); }
  catch (e) { $('vNote').textContent = `Couldn't load the Bible text (${e.message}). Check your connection; books already looked up work offline.`; b = bible || createBible({}); }
  if (run !== verseRun) return;
  verses = checkQuotes(refs, words, b);
  cards = scriptureCards(verses);
  renderVerses();
  renderDesc();
}

const STATUS = { exact: 'Exact', misquoted: 'Misquoted', paraphrased: 'Paraphrased', cited: 'Cited', unknown: 'Not found' };
function renderVerses() {
  const s = verseSummary(verses);
  const read = s.exact + s.misquoted;
  $('vScore').innerHTML = `${s.references}<small> ref${s.references === 1 ? '' : 's'}</small>`;
  $('vLine').textContent = !s.references ? 'No Bible references heard.' : s.misquoted ? `${s.misquoted} misquoted · ${s.exact} read exactly` : read ? `All ${read} verses you read are word-perfect.` : 'Verses cited, none read aloud.';
  $('vSub').textContent = s.references ? [s.paraphrased && `${s.paraphrased} paraphrased or another translation`, s.cited && `${s.cited} cited only`, s.unknown && `${s.unknown} not in this Bible`].filter(Boolean).join(' · ') : 'Say a reference such as “John 3:16” or “Romans chapter eight verse twenty-eight”.';
  if (!$('vNote').textContent.startsWith("Couldn't")) $('vNote').textContent = verses.length ? `Bible: ${verses.find((v) => v.translation)?.translation || ''}. A misquote can also be a speech-recognition slip: tap the time to listen.` : '';
  $('vList').innerHTML = verses.map((v, n) => {
    const diffs = v.differences.length ? `<ul>${v.differences.map((d) => `<li><button class="t" data-play="${d.start}" style="min-height:0;padding:0 4px">${fmt(d.start)}</button> ${d.type === 'changed' ? `said <s>${esc(d.said)}</s> → <b>${esc(d.should)}</b>` : d.type === 'left out' ? `left out <b>${esc(d.should)}</b>` : `added <s>${esc(d.said)}</s>`}</li>`).join('')}</ul>` : '';
    const extra = v.status === 'exact' || v.status === 'misquoted' ? ` · ${v.accuracy}% of the words${v.coverage < 95 ? ` · read ${Math.round(v.coverage)}% of the passage` : ''}` : '';
    return `<div class="vref"><button class="t" data-play="${v.start}">${fmt(v.start)}</button><div class="what">
      <span class="badge b-${v.status}">${STATUS[v.status]}</span><b>${esc(v.label)}</b><span class="muted small">${extra}</span>
      ${v.text ? `<div class="txt">${esc(v.text)}</div>` : ''}${diffs}</div></div>`;
  }).join('');
}
$('vList').addEventListener('click', (e) => { const p = e.target.closest('[data-play]'); if (p) play(+p.dataset.play); });

function showCard(t) {
  const c = $('showCards').checked ? cards.find((k) => t >= k.start && t < k.end) : null;
  const html = c ? (() => { const [body, ...ref] = c.text.split('\n'); return `${esc(body)}<small>${esc(ref.join(' '))}</small>`; })() : '';
  if ($('cardOv').innerHTML !== html) $('cardOv').innerHTML = html;
  $('cardOv').classList.toggle('hide', !c);
}
$('showCards').addEventListener('change', () => showCard(video.currentTime));

$('exCards').addEventListener('click', () => {
  download(`${base()}.scripture.srt`, cards.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n'), 'text/plain');
});
$('exVerses').addEventListener('click', () => {
  download(`${base()}.verses.json`, JSON.stringify({ tool: 'Mabrig Verse Check', version: 1, source: file?.name, summary: verseSummary(verses),
    verses: verses.map(({ label, status, accuracy, coverage, start, end, said, text, translation, differences, quoteStart, quoteEnd }) => ({ label, status, accuracy, coverage, start, end, said, text, translation, quoteStart, quoteEnd, differences })) }, null, 2), 'application/json');
});



// ---------- Sermon Toolkit ----------
let kit = null, kitMuted = false;
function runToolkit() {
  if (!words?.length) { $('kitCard').classList.add('hide'); kit = null; return; }
  const refs = findReferences(words);
  kit = {
    clips: Kit.findClips(words, { refs, avoid: Kit.privacyScan(words) }),
    chapters: Kit.chapters(words, { refs }),
    delivery: Kit.deliveryReport(words),
    privacy: Kit.privacyScan(words),
    captions: Kit.accessibleCaptions(words),
  };
  kit.mutes = Kit.muteRanges(kit.privacy);
  $('kitCard').classList.remove('hide');
  renderKit(); renderDesc();
}
function renderKit() {
  const { clips, delivery: d, privacy, captions } = kit;
  $('kClipsK').textContent = clips.length ? `${clips.length} found` : 'none yet';
  $('kClips').innerHTML = clips.length ? clips.map((c, i) => `<div class="vref"><button class="t" data-play="${c.start}">${fmt(c.start)}</button><div><b>Clip ${i + 1}</b> · ${Math.round(c.duration)} s · ${esc(c.reasons.join(', ') || 'complete thought')}<div class="txt">${esc(c.title)}</div></div></div>`).join('')
    : '<p class="muted small">No 15–60 s moment stood out. Longer recordings give better clips.</p>';
  $('kPaceK').textContent = d ? `${d.wpm} words/min · ${d.fillers} fillers` : '';
  const max = Math.max(1, ...(d?.perMinute || []).map((p) => p.wpm));
  $('kBars').innerHTML = (d?.perMinute || []).map((p) => `<i class="${p.wpm > 185 ? 'hi' : p.wpm && p.wpm < 110 ? 'lo' : ''}" style="height:${Math.round(100 * p.wpm / max)}%" title="Minute ${p.minute + 1}: ${p.wpm} words"></i>`).join('');
  $('kTips').innerHTML = (d?.tips || []).map((t) => `<li>${esc(t)}</li>`).join('');
  $('kPrivK').textContent = privacy.length ? `${privacy.length} to check` : 'nothing found';
  const TYPE = { phone: 'Phone number', card: 'Card number', email: 'Email', address: 'Address', name: 'Name (prayer request)' };
  $('kPriv').innerHTML = privacy.length ? privacy.map((f) => `<div class="vref"><button class="t" data-play="${f.start}">${fmt(f.start)}</button><div><b>${TYPE[f.type]}</b><div class="txt">“${esc(f.said)}”</div></div></div>`).join('')
    : '<p class="muted small">No personal details found. Still listen to prayer-request segments before posting.</p>';
  const chk = Kit.checkCaptions(captions), naive = Kit.checkCaptions(Kit.naiveCaptions(words, 10));
  $('kCapK').textContent = `${chk.passed}% pass`;
  $('kCap').textContent = `${captions.length} captions, max 42 characters a line, 2 lines, 17 characters a second. ${chk.passed}% meet every rule (plain 10-word captions: ${naive.passed}%). Fillers are left out.`;
  renderLabel();
}
function renderDesc() {
  if (!kit) return;
  $('kChapK').textContent = kit.chapters.length ? `${kit.chapters.length} chapters` : 'needs 3+ min';
  $('kDesc').value = Kit.youtubeDescription({ title: base(), chapters: kit.chapters, verses });
}
function provenanceData(sha) {
  const steps = [
    { tool: 'Transcribe', ai: true, model: `Whisper ${$('model').value} (on device)`, detail: 'transcribe speech' },
    ...(verses.length ? [{ tool: 'Verse Check', ai: false, detail: 'check scripture quotes' }] : []),
    ...(result ? [{ tool: 'Script Lock', ai: false, detail: 'compare the take with the script' }] : []),
    ...(cuts.length ? [{ tool: 'Cut stumbles', ai: false, detail: `${cuts.length} cuts` }] : []),
    ...(kit?.mutes.length ? [{ tool: 'Privacy mute', ai: false, detail: `${kit.mutes.length} muted ranges` }] : []),
  ];
  return Kit.provenance({ source: { name: file?.name, size: file?.size, sha256: sha, duration: video.duration || null }, steps,
    edits: { cuts: cuts.map(({ start, end }) => ({ start, end })), muted: kit?.mutes || [], captions: 'script-exact or accessible captions' } });
}
function renderLabel() { $('kLabel').textContent = provenanceData(null).label; }
function privacyMute(t) {
  const on = !!kit && $('muteSafe').checked && kit.mutes.some((r) => t >= r.start && t < r.end);
  if (on !== kitMuted) { video.muted = on; kitMuted = on; }
}
const copy = async (text, btn) => { try { await navigator.clipboard.writeText(text); const o = btn.textContent; btn.textContent = '✅ Copied'; setTimeout(() => { btn.textContent = o; }, 1500); } catch { download(`${base()}.txt`, text, 'text/plain'); } };
['kClips', 'kPriv'].forEach((id) => $(id).addEventListener('click', (e) => { const p = e.target.closest('[data-play]'); if (p) play(+p.dataset.play); }));
$('exClips').addEventListener('click', () => download(`${base()}.clips.txt`, ['# Vertical 1080x1920 clips. Run in the folder with your video (needs FFmpeg).', ...kit.clips.map((c, i) => `# Clip ${i + 1} (${Math.round(c.duration)} s): ${c.title}\n${Kit.clipCommand(file?.name || 'video.mp4', c, i + 1)}`)].join('\n\n'), 'text/plain'));
$('exClipsJson').addEventListener('click', () => download(`${base()}.clips.json`, JSON.stringify({ tool: 'Mabrig Clip Finder', source: file?.name, clips: kit.clips }, null, 2), 'application/json'));
$('cpDesc').addEventListener('click', (e) => copy($('kDesc').value, e.currentTarget));
$('exMute').addEventListener('click', () => download(`${base()}.privacy.txt`, `# Mutes ${kit.mutes.length} range(s) with personal details.\n${kit.privacy.map((f) => `# ${fmt(f.start)} ${f.type}: ${f.said}`).join('\n')}\nffmpeg -i "${file?.name || 'video.mp4'}" -af "${Kit.muteFilter(kit.mutes)}" -c:v copy "${base()}.private.mp4"\n`, 'text/plain'));
$('muteSafe').addEventListener('change', () => privacyMute(video.currentTime));
$('exCap').addEventListener('click', () => download(`${base()}.accessible.srt`, kit.captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n'), 'text/plain'));
const guide = () => Kit.studyGuide({ title: base(), words, chapters: kit.chapters, verses, date: new Date().toLocaleDateString() });
$('exGuide').addEventListener('click', () => download(`${base()}.study-guide.md`, guide(), 'text/markdown'));
$('cpGuide').addEventListener('click', (e) => copy(guide(), e.currentTarget));
$('cpLabel').addEventListener('click', (e) => copy($('kLabel').textContent, e.currentTarget));
$('exProv').addEventListener('click', async (e) => {
  const btn = e.currentTarget, o = btn.textContent; btn.textContent = '⏳ Fingerprinting…';
  let sha = null; try { if (file) sha = await Kit.sha256(await file.arrayBuffer()); } catch { /* very large file */ }
  btn.textContent = o;
  download(`${base()}.provenance.json`, JSON.stringify(provenanceData(sha).manifest, null, 2), 'application/json');
});


refresh();
