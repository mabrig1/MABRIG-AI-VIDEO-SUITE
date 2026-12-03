import React, { useEffect, useState } from 'react';
import { call, mediaUrl, baseName } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import { Field, Num, Slider, Check, Sel } from './Inspector.jsx';

const GUIDE = 'https://github.com/mabrig1/MABRIG-AI-VIDEO-SUITE/blob/main/gpu-worker/README.md';
const QUALITY = { draft: { name: 'Draft (fastest)', steps: 15 }, standard: { name: 'Standard', steps: 25 }, high: { name: 'High (slowest)', steps: 40 } };
const IDEAS = [
  'Cinematic aerial shot over a misty mountain at sunrise, golden rays breaking through clouds, slow camera push, epic and peaceful',
  'A worship crowd with raised hands in a dark auditorium, warm stage lights and soft haze, slow motion, emotional, cinematic',
  'An old leather Bible open on a wooden table, candlelight flickering, dust in the light beam, slow dolly in, 35mm film look',
  'Flames rising and swirling in slow motion against a black background, sparks and embers, dramatic lighting',
];

const fmtMin = (s) => (s == null ? null : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

export default function GeneratePanel() {
  const { project, runJob, toast, importFiles, addToTimeline } = useApp();
  const [worker, setWorker] = useState({ url: '', token: '' });
  const [health, setHealth] = useState(null);
  const [checking, setChecking] = useState(false);
  const [editConn, setEditConn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState('worker'); // 'worker' | 'hf'
  const [hf, setHf] = useState({ hasToken: false, user: null, token: '' });
  const [editHf, setEditHf] = useState(false);
  const [o, setO] = useState({
    mode: 't2v', prompt: '', scenesText: '', imagePath: null, seconds: 10,
    resolution: '480p', aspect: project.aspect in { '16:9': 1, '9:16': 1, '1:1': 1, '4:5': 1 } ? project.aspect : '16:9',
    quality: 'standard', seed: -1, continuity: true, addToTimeline: true,
  });
  const set = (k) => (v) => setO((x) => ({ ...x, [k]: v }));

  const check = async (url = worker.url) => {
    if (!url) return;
    setChecking(true);
    try { setHealth(await call('gen:health', url)); }
    catch (e) { setHealth({ state: 'offline', detail: e.message }); }
    finally { setChecking(false); }
  };
  useEffect(() => {
    call('gen:getHF').then((h) => { setHf((x) => ({ ...x, ...h })); setProvider(h.provider || 'worker'); if (!h.hasToken) setEditHf(true); }).catch(() => {});
    call('gen:getWorker').then((w) => { setWorker(w); if (w.url) check(w.url); else setEditConn(true); }).catch(() => {});
  }, []); // eslint-disable-line

  const save = async () => {
    await call('gen:setWorker', worker.url.trim(), worker.token.trim());
    setEditConn(false);
    check(worker.url.trim());
  };

  const chooseProvider = (p) => { setProvider(p); call('gen:setProvider', p).catch(() => {}); };
  const saveHf = async () => {
    try {
      const who = await call('gen:setHF', hf.token);
      setHf({ hasToken: true, user: who, token: '' });
      setEditHf(false);
      toast(`Connected to Hugging Face as ${who.name}${who.pro ? ' (PRO)' : ''}`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  };

  const pickImage = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (f) set('imagePath')(f);
  };
  const libImages = (project.library || []).filter((l) => l.info?.isImage);

  const scenes = o.scenesText.split('\n').map((s) => s.trim()).filter(Boolean);
  const steps = QUALITY[o.quality].steps;
  const segs = Math.ceil(o.seconds / 5);
  const isHF = provider === 'hf';
  const turbo = !isHF && health?.turbo;
  const stepsUsed = turbo ? { draft: 3, standard: 4, high: 8 }[o.quality] : steps;
  const est = isHF ? segs * 60 : health?.sec_per_step ? segs * stepsUsed * health.sec_per_step : null;
  const maxSec = isHF ? 60 : health?.max_seconds || 60;
  const ready = isHF ? hf.hasToken : health?.state === 'ready';

  const generate = async () => {
    if (!o.prompt.trim() && !scenes.length) return toast('Describe the video you want first.');
    if (o.mode === 'i2v' && !o.imagePath) return toast('Choose a start image.');
    setBusy(true);
    try {
      const common = { mode: o.mode, prompt: o.prompt, scenes, imagePath: o.imagePath, seconds: o.seconds, resolution: o.resolution, aspect: o.aspect, seed: Number(o.seed), continuity: o.continuity };
      const label = `AI ${o.mode === 'i2v' ? 'image' : 'text'}-to-video (${o.seconds}s${isHF ? ', Hugging Face' : ''})`;
      const r = isHF
        ? await runJob(label, 'job:generateHF', common)
        : await runJob(label, 'job:generate', { ...common, steps: stepsUsed, guidance: turbo ? 0 : 5 });
      if (r.shots && r.shots < r.requestedShots) toast(`Hugging Face quota ran out — saved the first ${r.shots} of ${r.requestedShots} shots.`, 'error');
      const [item] = await importFiles([r.path]);
      if (item && o.addToTimeline) addToTimeline(item, { keepAspect: true });
      toast(`AI video ready: ${baseName(r.path)}`, 'success', { label: 'Show', fn: () => call('shell:show', r.path) });
    } catch { /* toast shown by runJob */ } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="phead"><h2>AI Generate</h2><p className="muted small">Text-to-video and image-to-video up to {maxSec} s on free cloud GPUs (Wan 2.2).</p></div>

      <div className="seg">
        <button className={!isHF ? 'on' : ''} onClick={() => chooseProvider('worker')}>⚡ GPU worker</button>
        <button className={isHF ? 'on' : ''} onClick={() => chooseProvider('hf')}>🤗 Hugging Face</button>
      </div>

      {isHF && <div className="card">
        <div className="row"><h4 style={{ margin: 0 }}>Hugging Face ZeroGPU</h4><div className="spacer" />
          <button className="link small" onClick={() => setEditHf((v) => !v)}>{editHf ? 'Close' : 'Change'}</button></div>
        {hf.user && <p className="small" style={{ margin: '6px 0' }}><span className="status-dot ready" />Signed in as <b>{hf.user.name}</b>{hf.user.pro ? ' · PRO (≈25 GPU-min/day)' : ' · free (a few GPU-minutes a day)'}</p>}
        {editHf && <>
          <Field label="Access token" hint="huggingface.co → Settings → Access Tokens → New token (type: Read)">
            <input type="password" placeholder="hf_…" value={hf.token} onChange={(e) => setHf({ ...hf, token: e.target.value })} />
          </Field>
          <div className="row gap">
            <button className="primary" disabled={!hf.token} onClick={saveHf}>Connect</button>
            <button onClick={() => call('shell:url', 'https://huggingface.co/settings/tokens')}>Get a token</button>
          </div>
        </>}
        <p className="muted small">Runs on public Wan 2.2 Spaces with your own free GPU minutes. A free account covers roughly 10–25 seconds of video a day; PRO covers about 60 seconds or more.</p>
      </div>}

      {!isHF && <div className="card">
        <div className="row">
          <h4 style={{ margin: 0 }}>GPU worker</h4><div className="spacer" />
          <button className="link small" onClick={() => setEditConn((v) => !v)}>{editConn ? 'Close' : 'Change'}</button>
        </div>
        {health && (
          <p className="small" style={{ margin: '6px 0' }}>
            <span className={`status-dot ${health.state === 'ready' ? 'ready' : health.state === 'loading' ? 'loading' : 'error'}`} />
            {health.state === 'ready' ? `Connected · ${health.gpu}` : health.state === 'loading' ? `Starting up… ${health.detail}` : health.detail || 'Offline'}
            {health.mock && ' · TEST MODE'}
          </p>
        )}
        {editConn && <>
          <Field label="Worker URL"><input placeholder="https://xxxx.trycloudflare.com" value={worker.url} onChange={(e) => setWorker({ ...worker, url: e.target.value })} /></Field>
          <Field label="Access token"><input type="password" value={worker.token} onChange={(e) => setWorker({ ...worker, token: e.target.value })} /></Field>
          <div className="row gap">
            <button className="primary" onClick={save} disabled={!worker.url}>Connect</button>
            <button onClick={() => call('shell:url', GUIDE)}>How to get a free GPU</button>
          </div>
        </>}
        {!editConn && <div className="row gap">
          <button onClick={() => check()} disabled={checking || !worker.url}>{checking ? 'Checking…' : 'Refresh status'}</button>
          <button className="link" onClick={() => call('shell:url', GUIDE)}>Setup guide</button>
        </div>}
      </div>}

      <div className="seg">
        <button className={o.mode === 't2v' ? 'on' : ''} onClick={() => set('mode')('t2v')}>✍️ Text → Video</button>
        <button className={o.mode === 'i2v' ? 'on' : ''} onClick={() => set('mode')('i2v')}>🖼 Image → Video</button>
      </div>

      {o.mode === 'i2v' && <>
        <div className="startimg" onClick={pickImage} style={o.imagePath ? { backgroundImage: `url("${mediaUrl(o.imagePath)}")` } : undefined}>
          {!o.imagePath && <span><Icon n="plus" /> Choose start image</span>}
        </div>
        {libImages.length > 0 && <Field label="…or from your media"><Sel value={o.imagePath || ''} onChange={(v) => set('imagePath')(v || null)}
          options={{ '': '—', ...Object.fromEntries(libImages.map((l) => [l.path, l.info.name])) }} /></Field>}
      </>}

      <Field label={o.mode === 'i2v' ? 'How should it move?' : 'Describe the video'}>
        <textarea rows={4} value={o.prompt} placeholder="Subject, action, setting, lighting, camera movement, style…" onChange={(e) => set('prompt')(e.target.value)} />
      </Field>
      {!o.prompt && o.mode === 't2v' && <div className="row gap">{IDEAS.map((t, i) => <button key={i} className="small" onClick={() => set('prompt')(t)}>Idea {i + 1}</button>)}</div>}

      <Field label="Scene list (optional, one line per 5-second shot)" hint="For a 60 s story write up to 12 lines. Each continues from the last frame of the previous one.">
        <textarea rows={3} value={o.scenesText} placeholder={'the camera rises above the clouds\nsunlight bursts through\na dove flies toward the light'} onChange={(e) => set('scenesText')(e.target.value)} />
      </Field>

      <Field label="Length"><Slider value={o.seconds} min={5} max={maxSec} step={5} show={(v) => `${v} s`} onChange={set('seconds')} /></Field>
      <div className="grid2">
        <Field label="Resolution"><Sel value={o.resolution} onChange={set('resolution')} options={{ '480p': '480p (faster)', '720p': '720p HD' }} /></Field>
        <Field label="Shape"><Sel value={o.aspect} onChange={set('aspect')} options={{ '16:9': '16:9 YouTube', '9:16': '9:16 Shorts/Reels', '1:1': '1:1 Square', '4:5': '4:5 Portrait' }} /></Field>
        {!isHF && <Field label="Quality"><Sel value={o.quality} onChange={set('quality')} options={QUALITY} /></Field>}
        <Field label="Seed (-1 = random)"><Num value={o.seed} step={1} onChange={set('seed')} /></Field>
      </div>
      <Check label="Smooth continuity between shots" checked={o.continuity} onChange={set('continuity')} />
      <Check label="Add to timeline when finished" checked={o.addToTimeline} onChange={set('addToTimeline')} />

      <div className="estimate">
        {segs} shot{segs > 1 ? 's' : ''}{!isHF && <> × {stepsUsed} steps{turbo ? ' (Turbo)' : ''}</>}
        {est ? <> · estimated <b>{fmtMin(est)}</b>{isHF ? ' of GPU time' : <> on {health.gpu}</>}</> : <> · time estimate appears after the first shot</>}
        {o.resolution === '720p' && <><br />720p takes about 2–3× longer than 480p.</>}
      </div>
      <button className="primary wide" disabled={busy || !ready} onClick={generate}><Icon n="gen" /> {busy ? 'Generating…' : `Generate ${o.seconds}s video`}</button>
      {!ready && <p className="muted small center">{isHF ? 'Add your Hugging Face token above.' : 'Connect a GPU worker above to start generating.'}</p>}
      <p className="muted small">Videos are saved in Videos\Mabrig AI Generated. Wan makes silent video, so add music or a voice-over in the editor.</p>
    </div>
  );
}
