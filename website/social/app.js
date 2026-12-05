// Mabrig Social web app. Engine: ./engine (a copy of engine/social, checked by a test).
import {
  PLATFORMS, PLATFORM_IDS, adapt, measure, compliance, EngagementModel, hourOfWeek, schedule,
  PublishQueue, webhookPublisher, blueskyPublisher, mastodonPublisher, createWorkspace, runAgent, offlineClient,
} from './engine/index.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = -new Date().getTimezoneOffset();
const KEY = 'mabrigSocial.v1';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DEFAULTS = {
  brand: { name: 'Mabrig Korie Ministries', voice: 'warm, bold, full of faith', audience: 'believers and seekers, 18–45', pillars: ['teaching', 'stories', 'behind the scenes'], banned: [], cta: 'Share this with someone who needs it.' },
  platforms: ['instagram', 'tiktok', 'youtube_shorts', 'facebook', 'x', 'linkedin'],
  rules: { minGapHours: 3, maxPerDay: 2 },
  amodel: 'claude-opus-5-5', akey: '', hook: '', bsh: '', bsp: '', mi: '', mt: '',
  queue: [], model: null, seq: 0, history: [],
};
let state = load();
let model = state.model ? EngagementModel.fromJSON(state.model) : new EngagementModel();
let media = null; // metadata of the file attached in Compose

function load() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULTS }; }
}
function save() { state.model = model.toJSON(); localStorage.setItem(KEY, JSON.stringify(state)); renderQueue(); }
const rules = () => ({ ...state.rules, tzOffsetMin: TZ });

// ---- Tabs ----
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach((x) => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('main > section').forEach((s) => { s.hidden = s.id !== `tab-${b.dataset.tab}`; });
  if (b.dataset.tab === 'insights') renderHeat();
}));

// ---- Agent ----
let abort = null;
$('run').addEventListener('click', async () => {
  const log = $('log');
  log.innerHTML = '';
  const line = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; log.append(d); log.scrollTop = log.scrollHeight; };
  let client;
  if ($('engine').value === 'claude') {
    if (!state.akey) { line('err', 'Add your Claude API key under Brand & accounts first.'); return; }
    line('muted', 'Loading the Anthropic SDK…');
    const { default: Anthropic } = await import('https://esm.sh/@anthropic-ai/sdk@1.17.0');
    client = new Anthropic({ apiKey: state.akey, dangerouslyAllowBrowser: true });
  } else client = offlineClient();
  const ws = createWorkspace({ brand: state.brand, platforms: state.platforms, model, rules: rules(), start: new Date(), media: media ? { v1: media } : {}, history: state.history });
  ws.seq = state.seq;
  ws.scheduled = state.queue.filter((q) => q.status !== 'published').map((q) => ({ draft: q.draft, platform: q.platform, at: q.at }));
  const before = ws.scheduled.length;
  abort = new AbortController();
  $('run').disabled = true; $('stop').hidden = false; $('runstat').textContent = 'Working…';
  const t0 = performance.now();
  try {
    const r = await runAgent({
      client, goal: $('goal').value, workspace: ws, model: state.amodel, signal: abort.signal,
      onEvent: (e) => {
        if (e.type === 'text') line('say', e.text);
        if (e.type === 'tool') line('tool', `→ ${e.name}${e.input?.text ? `: “${e.input.text.split('\n')[0].slice(0, 80)}”` : ''}`);
        if (e.type === 'error') line('err', `✗ ${e.name}: ${e.error}`);
        if (e.type === 'result' && e.name === 'save_draft') {
          const errs = Object.entries(e.output.variants).filter(([, v]) => v.errors).map(([p]) => PLATFORMS[p].name);
          line('muted', `  ${e.output.draft_id}: ${errs.length ? `needs fixing for ${errs.join(', ')}` : 'fits every platform'}${e.output.brand_issues.length ? ` · ${e.output.brand_issues.join(' ')}` : ''}`);
        }
      },
    });
    for (const s of ws.scheduled.slice(before)) {
      state.queue.push({ id: `${s.draft}:${s.platform}`, draft: s.draft, platform: s.platform, at: s.at, parts: s.variant.parts, title: s.variant.title || '', pillar: s.pillar, status: 'awaiting_approval', media: media?.name || '' });
    }
    state.seq = ws.seq;
    save();
    const tok = r.usage.input_tokens + r.usage.output_tokens ? ` · ${r.usage.input_tokens + r.usage.cache_read_input_tokens} in / ${r.usage.output_tokens} out tokens` : '';
    $('runstat').textContent = `${r.status} · ${r.turns} turns · ${r.toolCalls} tool calls · ${((performance.now() - t0) / 1000).toFixed(1)} s${tok}`;
    if (r.status === 'refused') line('err', r.text);
  } catch (e) {
    line('err', e.message || String(e));
    $('runstat').textContent = 'Stopped with an error.';
  } finally {
    $('run').disabled = false; $('stop').hidden = true; abort = null;
  }
});
$('stop').addEventListener('click', () => abort?.abort());

// ---- Compose ----
function master() {
  return { text: $('mtext').value, hashtags: $('mtags').value.split(',').map((s) => s.trim()).filter(Boolean), link: $('mlink').value.trim(), media: media ? [{ ...media, alt: $('malt').value }] : [] };
}
function renderPreviews() {
  const m = master();
  const box = $('previews');
  if (!m.text.trim()) { box.innerHTML = '<p class="muted">Start typing to see every platform.</p>'; $('mcheck').innerHTML = ''; return; }
  box.innerHTML = state.platforms.map((p) => {
    const a = adapt(m, p);
    return `<div class="pv"><h4>${esc(PLATFORMS[p].name)} <span class="count">${a.parts.map((x) => `${measure(p, x)}/${PLATFORMS[p].limit}`).join(' · ')}</span></h4>
      ${a.title ? `<div class="muted small">Title: ${esc(a.title)}</div>` : ''}
      ${a.parts.map((x) => `<div class="post">${esc(x)}</div>`).join('')}
      ${a.errors.map((x) => `<div class="e">${esc(x)}</div>`).join('')}${a.warnings.map((x) => `<div class="w">${esc(x)}</div>`).join('')}</div>`;
  }).join('');
  $('mcheck').innerHTML = compliance(m.text, state.brand, m.media).map((x) => `<div class="w">${esc(x)}</div>`).join('');
}
['mtext', 'mtags', 'mlink', 'malt'].forEach((id) => $(id).addEventListener('input', renderPreviews));
$('mfile').addEventListener('change', () => {
  const f = $('mfile').files[0];
  media = null; $('mmeta').textContent = ''; $('altwrap').hidden = true;
  if (!f) return renderPreviews();
  const url = URL.createObjectURL(f);
  if (f.type.startsWith('video/')) {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      media = { type: 'video', duration: v.duration, width: v.videoWidth, height: v.videoHeight, name: f.name };
      $('mmeta').textContent = `${f.name}: ${Math.round(v.duration)} s, ${v.videoWidth}×${v.videoHeight}`;
      URL.revokeObjectURL(url); renderPreviews();
    };
    v.src = url;
  } else {
    const img = new Image();
    img.onload = () => {
      media = { type: 'image', width: img.naturalWidth, height: img.naturalHeight, name: f.name };
      $('mmeta').textContent = `${f.name}: ${img.naturalWidth}×${img.naturalHeight}`;
      $('altwrap').hidden = false; URL.revokeObjectURL(url); renderPreviews();
    };
    img.src = url;
  }
});
$('addq').addEventListener('click', () => {
  const m = master();
  if (!m.text.trim()) return;
  const draft = `d${++state.seq}`;
  const posts = []; const blocked = [];
  const variants = {};
  for (const p of state.platforms) { variants[p] = adapt(m, p); (variants[p].errors.length ? blocked : posts).push(p); }
  const res = schedule(posts.map((p) => ({ id: p, platform: p })), model, { start: new Date(), horizonDays: 14, rules: rules(), explore: true, exclude: state.queue.filter((q) => q.status !== 'published') });
  for (const a of res.assignments) state.queue.push({ id: `${draft}:${a.platform}`, draft, platform: a.platform, at: a.at.toISOString(), parts: variants[a.platform].parts, title: variants[a.platform].title || '', status: 'awaiting_approval', media: media?.name || '' });
  save();
  $('mcheck').innerHTML = `<div class="w">Scheduled on ${res.assignments.length} platforms${blocked.length ? `. Not scheduled (fix first): ${esc(blocked.map((p) => PLATFORMS[p].name).join(', '))}` : ''}. Approve them in the Queue.</div>`;
});

// ---- Queue ----
function renderQueue() {
  const rows = [...state.queue].sort((a, b) => a.at.localeCompare(b.at));
  $('qcount').textContent = rows.filter((r) => r.status === 'awaiting_approval').length || '';
  $('qbody').innerHTML = rows.length ? rows.map((q) => `<tr>
    <td>${esc(new Date(q.at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td>
    <td>${esc(PLATFORMS[q.platform]?.name || q.platform)}</td>
    <td>${q.title ? `<b>${esc(q.title)}</b><br>` : ''}${esc(q.parts[0].length > 220 ? `${q.parts[0].slice(0, 220)}…` : q.parts[0])}${q.parts.length > 1 ? ` <span class="muted">(+${q.parts.length - 1} in thread)</span>` : ''}${q.media ? `<div class="muted small">Media: ${esc(q.media)}</div>` : ''}${q.error ? `<div class="e">${esc(q.error)}</div>` : ''}</td>
    <td><span class="status ${esc(q.status)}">${esc(q.status.replace('_', ' '))}</span></td>
    <td class="row">${q.status === 'awaiting_approval' ? `<button data-a="approve" data-id="${esc(q.id)}">Approve</button>` : ''}${q.status !== 'published' ? `<button data-a="del" data-id="${esc(q.id)}">Remove</button>` : ''}</td></tr>`).join('') : '<tr><td colspan="5" class="muted">The queue is empty. Ask the agent for a plan or compose a post.</td></tr>';
}
$('qbody').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const i = state.queue.findIndex((q) => q.id === b.dataset.id);
  if (i < 0) return;
  if (b.dataset.a === 'approve') state.queue[i].status = 'approved'; else state.queue.splice(i, 1);
  save();
});
$('approveall').addEventListener('click', () => { state.queue.forEach((q) => { if (q.status === 'awaiting_approval') q.status = 'approved'; }); save(); });
$('clearq').addEventListener('click', () => { if (confirm('Remove every post from the queue?')) { state.queue = []; save(); } });

let publishing = null;
$('publish').addEventListener('click', async () => {
  if (publishing) { publishing.stop = true; $('publish').textContent = 'Publish approved posts when due'; return; }
  const publishers = {};
  if (state.hook) publishers['*'] = webhookPublisher(state.hook);
  if (state.bsh && state.bsp) publishers.bluesky = blueskyPublisher(state.bsh, state.bsp);
  if (state.mi && state.mt) publishers.mastodon = mastodonPublisher(state.mi, state.mt);
  if (!Object.keys(publishers).length) { $('pubstat').textContent = 'Set up a webhook, Bluesky or Mastodon under Brand & accounts first.'; return; }
  const q = new PublishQueue({ publishers });
  const byKey = new Map();
  for (const item of state.queue.filter((x) => x.status === 'approved')) {
    const key = `mabrig-${item.id}-${item.at}`;
    byKey.set(key, item);
    q.enqueue({ platform: item.platform, content: { parts: item.parts, title: item.title, media: item.media }, at: item.at, key, meta: { id: item.id } });
  }
  q.on((ev) => {
    const item = byKey.get(ev.job.key); if (!item) return;
    if (ev.type === 'published') { item.status = 'published'; item.error = ''; state.history.push({ platform: item.platform, at: item.at, pillar: item.pillar }); }
    if (ev.type === 'failed') { item.status = 'failed'; item.error = ev.error.message; }
    if (ev.type === 'retry') item.error = `Retrying: ${ev.error.message}`;
    save();
  });
  publishing = { stop: false };
  $('publish').textContent = 'Stop publishing';
  $('pubstat').textContent = `Publishing ${byKey.size} approved posts as they come due. Keep this tab open.`;
  while (!publishing.stop && q.pending().length) {
    const wait = await q.tick();
    if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 15000)));
  }
  $('pubstat').textContent = publishing.stop ? 'Publishing stopped.' : `Done: ${q.done.length} published, ${q.dead.length} failed.`;
  publishing = null; $('publish').textContent = 'Publish approved posts when due';
});

function download(name, type, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => `\\${c}`);
$('ics').addEventListener('click', () => {
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = state.queue.map((q) => `BEGIN:VEVENT\r\nUID:${q.id}-${stamp(q.at)}@mabrig-social\r\nDTSTAMP:${stamp(Date.now())}\r\nDTSTART:${stamp(q.at)}\r\nDURATION:PT15M\r\nSUMMARY:${icsText(`${PLATFORMS[q.platform].name}: ${q.parts[0].split('\n')[0].slice(0, 60)}`)}\r\nDESCRIPTION:${icsText(q.parts.join('\n\n'))}\r\nEND:VEVENT`).join('\r\n');
  download('mabrig-social.ics', 'text/calendar', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mabrig//Social//EN\r\n${ev}\r\nEND:VCALENDAR\r\n`);
});
$('csv').addEventListener('click', () => {
  const cell = (s) => `"${String(s).replace(/"/g, '""')}"`;
  download('mabrig-social.csv', 'text/csv', ['datetime,platform,status,title,text', ...state.queue.map((q) => [q.at, q.platform, q.status, q.title, q.parts.join('\n\n')].map(cell).join(','))].join('\n'));
});

// ---- Insights ----
$('hplat').innerHTML = PLATFORM_IDS.map((p) => `<option value="${p}">${esc(PLATFORMS[p].name)}</option>`).join('');
$('hplat').addEventListener('change', renderHeat);
function renderHeat() {
  const p = $('hplat').value;
  const vals = []; let mx = 0;
  for (let how = 0; how < 168; how++) { const v = model.mean(p, how); vals.push(v); mx = Math.max(mx, v); }
  // Rows are local days and hours; the model's hours are local too (rules carry the offset).
  let html = '<div class="heat"><div class="lab"></div>' + [...Array(24).keys()].map((h) => `<div class="lab">${h % 3 ? '' : h}</div>`).join('');
  for (let d = 0; d < 7; d++) {
    html += `<div class="lab">${DAYS[d]}</div>`;
    for (let h = 0; h < 24; h++) { const v = vals[d * 24 + h] / mx; html += `<div title="${DAYS[d]} ${h}:00" style="background:rgba(249,115,22,${(0.08 + 0.92 * v).toFixed(2)})"></div>`; }
  }
  $('heat').innerHTML = html + '</div>';
  const n = model.posts(p);
  const s = model.shift(p);
  $('shift').textContent = n ? `${n} results learned. Your audience's day runs ${s.hours === 0 ? 'on the usual clock' : `${Math.abs(s.hours)} h ${s.hours > 0 ? 'earlier' : 'later'} than the usual curve`} (${Math.round(s.confidence * 100)}% sure).` : 'No results yet: showing the typical curve for this platform.';
}
$('results').addEventListener('change', async () => {
  const f = $('results').files[0]; if (!f) return;
  const lines = (await f.text()).split(/\r?\n/).filter(Boolean);
  const head = lines[0].toLowerCase().split(',').map((s) => s.trim());
  const col = (n) => head.indexOf(n);
  let ok = 0; let bad = 0;
  for (const l of lines.slice(1)) {
    const c = l.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    const p = c[col('platform')]?.toLowerCase().replace(/\s+/g, '_');
    const d = new Date(c[col('datetime')]);
    const eng = +c[col('engagements')]; const reach = +(c[col('reach')] || 0);
    if (!PLATFORMS[p] || isNaN(d) || !Number.isFinite(eng)) { bad++; continue; }
    model.observe(p, hourOfWeek(d, TZ), reach > 0 ? (eng / reach) * 100 : eng);
    ok++;
  }
  save(); renderHeat();
  $('learnstat').textContent = `Learned from ${ok} posts${bad ? `, skipped ${bad} rows it couldn't read` : ''}.`;
});
$('resetmodel').addEventListener('click', () => { if (confirm('Forget everything learned about your audience?')) { model = new EngagementModel(); save(); renderHeat(); } });

// ---- Settings ----
const F = { bname: ['brand', 'name'], bvoice: ['brand', 'voice'], baud: ['brand', 'audience'], bcta: ['brand', 'cta'] };
function renderSettings() {
  for (const [id, [a, b]] of Object.entries(F)) $(id).value = state[a][b] || '';
  $('bpillars').value = state.brand.pillars.join(', ');
  $('bbanned').value = state.brand.banned.join(', ');
  $('rgap').value = state.rules.minGapHours; $('rmax').value = state.rules.maxPerDay;
  for (const id of ['akey', 'amodel', 'hook', 'bsh', 'bsp', 'mi', 'mt']) $(id).value = state[id] || '';
  $('plats').innerHTML = PLATFORM_IDS.map((p) => `<label><input type="checkbox" value="${p}" ${state.platforms.includes(p) ? 'checked' : ''}/> ${esc(PLATFORMS[p].name)}</label>`).join('');
}
$('save').addEventListener('click', () => {
  for (const [id, [a, b]] of Object.entries(F)) state[a][b] = $(id).value.trim();
  const list = (id) => $(id).value.split(',').map((s) => s.trim()).filter(Boolean);
  state.brand.pillars = list('bpillars').length ? list('bpillars') : DEFAULTS.brand.pillars;
  state.brand.banned = list('bbanned');
  state.rules = { minGapHours: Math.max(1, +$('rgap').value || 3), maxPerDay: Math.max(1, +$('rmax').value || 2) };
  for (const id of ['akey', 'amodel', 'hook', 'bsh', 'bsp', 'mi', 'mt']) state[id] = $(id).value.trim();
  state.platforms = [...document.querySelectorAll('#plats input:checked')].map((i) => i.value);
  if (!state.platforms.length) state.platforms = DEFAULTS.platforms;
  save(); renderPreviews();
  $('savestat').textContent = 'Saved.'; setTimeout(() => { $('savestat').textContent = ''; }, 2000);
});

renderSettings(); renderQueue(); renderPreviews();
