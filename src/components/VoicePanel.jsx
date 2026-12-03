import React, { useEffect, useRef, useState } from 'react';
import { uid, fmt } from '@engine/timeline.js';
import { VOICE_PRESETS, VOICE_LANGUAGES, estimateSeconds } from '@engine/voice_text.js';
import { call, mediaUrl, baseName } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import { Field, Slider, Check, Sel } from './Inspector.jsx';

const Head = ({ title, sub }) => <div className="phead"><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div>;

const SCRIPTS = {
  narration: 'Every great story begins with a single step of faith. The morning was quiet, and the city had not yet woken up. I sat by the window with my notebook open, thinking about everything that had happened over the past year.',
  teaching: 'Today I want us to look closely at something simple but powerful. Faith is not just a feeling; it is a decision. When you understand that, everything changes. Let us walk through this together, one step at a time.',
  preaching: 'The Lord is my shepherd; I shall not want. He maketh me to lie down in green pastures: he leadeth me beside the still waters. He restoreth my soul: he leadeth me in the paths of righteousness for his name\'s sake.',
};
const TEST_TEXT = { en: 'Hello, this is my cloned voice. Stay on fire, and never stop burning.', fr: 'Bonjour, ceci est ma voix clonée. Restez en feu, et ne cessez jamais de brûler.', es: 'Hola, esta es mi voz clonada. Mantente encendido y nunca dejes de arder.', pt: 'Olá, esta é a minha voz clonada. Permaneça em chamas e nunca pare de queimar.', sw: 'Habari, hii ni sauti yangu iliyonakiliwa. Endelea kuwaka moto, usiache kamwe.' };

function encodeWav(samples, sr) {
  const buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0, o = 44; i < samples.length; i++, o += 2) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(buf);
}

/** Microphone recorder that produces an uncompressed WAV (best for cloning). */
function useRecorder(onDone) {
  const [state, setState] = useState({ on: false, secs: 0, level: 0 });
  const r = useRef(null);
  const stop = () => {
    const x = r.current;
    if (!x) return;
    r.current = null;
    clearInterval(x.tick); x.proc.disconnect(); x.src.disconnect(); x.stream.getTracks().forEach((t) => t.stop());
    const len = x.bufs.reduce((n, b) => n + b.length, 0);
    const pcm = new Float32Array(len); let o = 0; for (const b of x.bufs) { pcm.set(b, o); o += b.length; }
    const sr = x.ctx.sampleRate; x.ctx.close();
    setState({ on: false, secs: len / sr, level: 0 });
    onDone(encodeWav(pcm, sr), len / sr);
  };
  const start = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const bufs = [];
    proc.onaudioprocess = (e) => {
      const d = e.inputBuffer.getChannelData(0);
      bufs.push(new Float32Array(d));
      let s = 0; for (let i = 0; i < d.length; i += 8) s += d[i] * d[i];
      setState((x) => ({ ...x, level: Math.min(1, Math.sqrt(s / (d.length / 8)) * 4) }));
    };
    src.connect(proc); proc.connect(ctx.destination);
    const t0 = Date.now();
    const tick = setInterval(() => {
      const secs = (Date.now() - t0) / 1000;
      setState((x) => ({ ...x, secs }));
      if (secs >= 45) stop();
    }, 200);
    r.current = { stream, ctx, src, proc, bufs, tick };
    setState({ on: true, secs: 0, level: 0 });
  };
  useEffect(() => () => r.current && stop(), []); // eslint-disable-line
  return { ...state, start, stop };
}

function QualityBadge({ q }) {
  if (!q) return null;
  const c = q.score >= 80 ? 'ok' : q.score >= 55 ? 'warn' : 'bad';
  return <span className={`qbadge ${c}`}>{q.score >= 80 ? 'Great' : q.score >= 55 ? 'OK' : 'Weak'} · {q.seconds}s</span>;
}

export default function VoicePanel() {
  const { project, update, time, runJob, toast, importFiles, sel } = useApp();
  const [mode, setMode] = useState('script'); // 'script' | 'convert'
  const [src, setSrc] = useState(null);       // recording to convert: { path, info }
  const [replaceVideo, setReplaceVideo] = useState(true);
  const [cfg, setCfg] = useState(null);
  const [voices, setVoices] = useState([]);
  const [voiceId, setVoiceId] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hfToken, setHfToken] = useState('');
  const [result, setResult] = useState(null);
  const [o, setO] = useState({ text: '', title: '', model: 'standard', language: 'fr', preset: 'natural', ...VOICE_PRESETS.natural, scripture: true, addToTimeline: true });
  const set = (k) => (v) => setO((x) => ({ ...x, [k]: v, ...(['exaggeration', 'cfg', 'temperature', 'pause'].includes(k) ? { preset: null } : {}) }));

  const refresh = async () => {
    const [c, v] = await Promise.all([call('voice:settings'), call('voice:list')]);
    setCfg(c); setVoices(v);
    setVoiceId((cur) => (v.some((x) => x.id === cur) ? cur : v[0]?.id || ''));
    if (!v.length) setCreating(true);
  };
  useEffect(() => { refresh().catch((e) => toast(e.message, 'error')); }, []); // eslint-disable-line

  const provider = cfg?.provider || 'hf';
  const local = cfg?.local;
  const setProvider = async (p) => { await call('voice:setProvider', p); refresh(); };
  const model = provider === 'hf' && o.model === 'turbo' ? 'standard' : o.model;

  const installLocal = async () => {
    setBusy(true);
    try {
      await runJob('Installing the offline voice engine', 'job:voiceInstall');
      toast('Offline voice engine installed. The voice model (~2 GB) downloads on first use.', 'success');
      await call('voice:setProvider', 'local');
    } catch { /* toasted */ } finally { setBusy(false); refresh(); }
  };
  const connectHf = async () => {
    try {
      const who = await call('gen:setHF', hfToken);
      setHfToken('');
      toast(`Connected to Hugging Face as ${who.name}`, 'success');
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  const speak = async (text, title, { test = false } = {}) => {
    if (!voiceId) return toast('Create a voice first.');
    if (!text.trim()) return toast('Type or paste the script you want spoken.');
    setBusy(true);
    try {
      const r = await runJob(test ? 'Voice test' : `Voice-over: ${title || 'script'}`, 'job:voiceSpeak', {
        provider, voiceId, text, title, model, language: o.language,
        exaggeration: o.exaggeration, cfg: o.cfg, temperature: o.temperature, pause: o.pause, scripture: o.scripture,
      });
      setResult(r);
      if (r.warning) toast(r.warning, 'error');
      if (!test && o.addToTimeline) await addToTimeline(r);
      else toast(`Voice-over ready (${fmt(r.seconds).slice(0, 5)})`, 'success', { label: 'Show file', fn: () => call('shell:show', r.path) });
    } catch { /* toasted */ } finally { setBusy(false); }
  };

  const setSource = async (f, recorded = false) => {
    try {
      const info = await call('media:probe', f);
      if (!info.hasAudio) return toast('That file has no audio to convert.', 'error');
      setSrc({ path: f, info, recorded });
    } catch (e) { toast(e.message, 'error'); }
  };
  const srcRec = useRecorder(async (wav) => {
    try { setSource(await call('voice:saveRecording', wav), true); } catch (e) { toast(e.message, 'error'); }
  });
  const pickSource = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Audio or video', extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'amr', 'mp4', 'mov', 'mkv', 'webm', 'avi'] }] });
    if (f) setSource(f);
  };
  const selectedItem = sel?.kind === 'clip' ? project.clips.find((c) => c.id === sel.id)
    : sel?.kind === 'music' ? project.music.find((m) => m.id === sel.id) : null;

  const convert = async () => {
    if (!voiceId) return toast('Create a voice first.');
    if (!src) return toast('Choose, record or select the recording to convert.');
    setBusy(true);
    try {
      const r = await runJob(`Convert to ${voice?.name || 'my voice'}`, 'job:voiceConvert', {
        provider, voiceId, source: src.path, title: o.title || (src.recorded ? 'My recording' : ''), replaceVideo: src.info.type === 'video' && replaceVideo,
      });
      setResult(r);
      if (r.warning) toast(r.warning, 'error');
      if (r.video) await importFiles([r.video]);
      if (o.addToTimeline) await addToTimeline(r);
      else toast(`Converted (${fmt(r.seconds).slice(0, 5)})${r.video ? ' — the re-voiced video is in Media' : ''}`, 'success',
        { label: 'Show file', fn: () => call('shell:show', r.video || r.path) });
    } catch { /* toasted */ } finally { setBusy(false); }
  };

  const addToTimeline = async (r) => {
    const [item] = await importFiles([r.path]);
    const info = item?.info || (await call('media:probe', r.path));
    update((d) => d.music.push({ id: uid(), path: r.path, info, start: +time.toFixed(2), in: 0, out: info.duration, volume: 1, voice: true, duck: false, fadeIn: 0, fadeOut: 0 }));
    toast(project.clips.length ? `Voice-over added at ${fmt(time).slice(0, 5)} — music ducks under it automatically.` : 'Voice-over added. Add videos or photos to the timeline — it plays over them.', 'success',
      { label: 'Show file', fn: () => call('shell:show', r.path) });
  };

  const fromCaptions = () => {
    const cues = project.subtitles?.cues || [];
    if (!cues.length) return toast('No captions yet. Generate them in the Captions tab, or type a script.');
    set('text')(cues.map((c) => c.text.trim()).join(' '));
  };
  const importTxt = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Text', extensions: ['txt', 'md'] }] });
    if (!f) return;
    const text = await call('voice:readText', f);
    setO((x) => ({ ...x, text, title: x.title || baseName(f).replace(/\.[^.]+$/, '') }));
  };

  const voice = voices.find((v) => v.id === voiceId);
  const est = estimateSeconds(o.text);
  const cpuOnly = provider === 'local' && local && !local.gpu;

  return (
    <div className="voicepanel">
      <Head title="Voice cloning" sub="Clone your voice once, then type any script and get a voice-over in your own voice." />

      {/* ---------------- engine ---------------- */}
      <div className="card">
        <h4>⚙️ Where the AI runs</h4>
        <div className="seg">
          <button className={provider === 'local' ? 'on' : ''} onClick={() => setProvider('local')}>💻 This PC</button>
          <button className={provider === 'hf' ? 'on' : ''} onClick={() => setProvider('hf')}>☁️ Cloud GPU</button>
        </div>
        {provider === 'local' && local && (!local.installed ? <>
          <p className="muted small">Offline and unlimited. One-time download: about {local.gpu ? '3 GB (NVIDIA GPU found)' : '1 GB (no NVIDIA GPU, so the fast Turbo model is used)'}, plus the 2 GB voice model on first use.</p>
          <button className="primary wide" disabled={busy || !local.supported} onClick={installLocal}><Icon n="download" /> Install offline voice engine</button>
        </> : <div className="setup-row"><span>Offline engine · {local.gpu ? 'NVIDIA GPU' : 'CPU'}</span><b className="ok">Ready</b></div>)}
        {provider === 'hf' && cfg && <>
          <p className="muted small">Runs on Hugging Face's free ZeroGPU with Resemble AI's Chatterbox. No install, a few minutes of GPU per day.</p>
          {cfg.hf.hasToken
            ? <div className="setup-row"><span>Hugging Face</span><b className="ok">{cfg.hf.user?.name || 'Connected'}{cfg.hf.user?.pro ? ' · PRO' : ''}</b></div>
            : <div className="row gap"><input type="password" placeholder="Optional: HF token for more daily time" value={hfToken} onChange={(e) => setHfToken(e.target.value)} /><button disabled={!hfToken.trim()} onClick={connectHf}>Connect</button></div>}
        </>}
      </div>

      {/* ---------------- voices ---------------- */}
      <div className="card">
        <div className="row"><h4 style={{ flex: 1 }}>🎙 My voices</h4>{!creating && <button className="link" onClick={() => setCreating(true)}><Icon n="plus" /> New voice</button>}</div>
        {voices.map((v) => (
          <div key={v.id} className={`voicerow ${v.id === voiceId ? 'on' : ''}`} onClick={() => setVoiceId(v.id)}>
            <div className="row">
              <input type="radio" readOnly checked={v.id === voiceId} />
              <b className="ellip" style={{ flex: 1 }}>{v.name}</b>
              <QualityBadge q={v.quality} />
              <button className="link" title="Delete voice" onClick={async (e) => { e.stopPropagation(); if (confirm(`Delete the voice "${v.name}"?`)) { await call('voice:delete', v.id); refresh(); } }}><Icon n="trash" /></button>
            </div>
            {v.id === voiceId && <>
              <audio controls preload="none" src={`${mediaUrl(v.reference)}?v=${v.updated || v.created}`} />
              {v.quality?.warnings?.map((w) => <p key={w} className="warn small">⚠ {w}</p>)}
            </>}
          </div>
        ))}
        {creating && <NewVoice existing={voices} onCancel={voices.length ? () => setCreating(false) : null}
          onCreated={async (v) => { setCreating(false); await refresh(); setVoiceId(v.id); toast(`Voice "${v.name}" created`, 'success'); }} />}
      </div>

      {/* ---------------- script ---------------- */}
      <div className="card">
        <div className="seg" style={{ marginTop: 0 }}>
          <button className={mode === 'script' ? 'on' : ''} onClick={() => setMode('script')}>✍️ Script</button>
          <button className={mode === 'convert' ? 'on' : ''} onClick={() => setMode('convert')}>🎧 Convert recording</button>
        </div>
        {mode === 'convert' ? <>
          <p className="muted small">Upload any recording (a rough take, a voice note, a sermon clip or a video) and get it back in <b>{voice?.name || 'your cloned voice'}</b>, with the same words, timing and emotion.</p>
          <div className="row gap">
            <button className="small" onClick={pickSource}><Icon n="folder" /> Upload audio / video</button>
            <button className={`small ${srcRec.on ? 'danger' : ''}`} onClick={() => (srcRec.on ? srcRec.stop() : srcRec.start().catch((e) => toast(`Microphone: ${e.message}`, 'error')))}>
              {srcRec.on ? `■ Stop · ${Math.floor(srcRec.secs)}s` : '● Record'}
            </button>
            {selectedItem && <button className="small" onClick={() => setSource(selectedItem.path)} title="Use the clip selected on the timeline"><Icon n="film" /> Selected clip</button>}
          </div>
          {srcRec.on && <div className="meter" style={{ margin: '8px 0' }}><i style={{ width: `${srcRec.level * 100}%` }} /></div>}
          {src && !srcRec.on && <div className="voiceresult">
            <div className="row gap"><b className="ellip" style={{ flex: 1 }}>{src.recorded ? '🎙 New recording' : baseName(src.path)}</b><span className="muted small">{fmt(src.info.duration).slice(0, 5)} · {src.info.type}</span></div>
            {src.info.type !== 'video' && <audio controls preload="none" src={mediaUrl(src.path)} />}
            {src.info.duration > 600 && <p className="warn small">⚠ Long recording: about {Math.ceil(src.info.duration / 20)} parts. {provider === 'hf' ? 'The free cloud converter is slow for long files; “This PC” is faster.' : ''}</p>}
          </div>}
          <Field label="Title (file name)"><input value={o.title} onChange={(e) => set('title')(e.target.value)} placeholder="e.g. Sunday clip in my voice" /></Field>
          {src?.info.type === 'video' && <Check label="Also make a copy of the video with the new voice" checked={replaceVideo} onChange={setReplaceVideo} />}
          <Check label="Add the new audio to the timeline at the playhead" checked={o.addToTimeline} onChange={set('addToTimeline')} />
          <button className="primary wide" style={{ justifyContent: 'center' }} disabled={busy || !voice || !src || srcRec.on} onClick={convert}>🎧 Convert to {voice?.name || 'my voice'}</button>
          <p className="muted small">Tip: the clearer the recording, the better. One speaker, no music behind it. Long files are split at pauses automatically.</p>
        </> : <>
        <div className="row gap" style={{ marginBottom: 6 }}>
          <button className="small" onClick={fromCaptions} title="Use the captions on your timeline as the script"><Icon n="cc" /> From captions</button>
          <button className="small" onClick={importTxt}><Icon n="folder" /> Import .txt</button>
        </div>
        <textarea className="script" rows={8} value={o.text} onChange={(e) => set('text')(e.target.value)}
          placeholder="Paste a sermon, devotional, ad or video script. John 3:16 is read as “John chapter 3, verse 16”." />
        <p className="muted small">{o.text.length.toLocaleString()} characters · about {fmt(est).slice(0, 5)} of speech</p>
        <Field label="Title (file name)"><input value={o.title} onChange={(e) => set('title')(e.target.value)} placeholder="e.g. Sunday promo" /></Field>
        <div className={model === 'multilingual' ? 'grid2' : ''}>
          <Field label="Model"><Sel value={model} onChange={set('model')} options={provider === 'local'
            ? { standard: 'Standard (best)', turbo: 'Turbo (fast)', multilingual: 'Multilingual' }
            : { standard: 'Standard (English)', multilingual: 'Multilingual' }} /></Field>
          {model === 'multilingual' && <Field label="Language"><Sel value={o.language} onChange={set('language')} options={VOICE_LANGUAGES} /></Field>}
        </div>
        {cpuOnly && model === 'standard' && <p className="muted small">No NVIDIA GPU: Turbo is much faster on this PC.</p>}

        <Field label="Delivery style">
          <div className="chips">
            {Object.entries(VOICE_PRESETS).map(([k, p]) => (
              <button key={k} className={o.preset === k ? 'on' : ''} onClick={() => setO((x) => ({ ...x, ...p, preset: k }))}>{p.name}</button>
            ))}
          </div>
        </Field>
        {model !== 'turbo' && <>
          <Field label="Expressiveness"><Slider value={o.exaggeration} min={0.25} max={1.5} step={0.05} show={(v) => v.toFixed(2)} onChange={set('exaggeration')} /></Field>
          <Field label="Pace (lower = slower, more deliberate)"><Slider value={o.cfg} min={0.2} max={1} step={0.05} show={(v) => v.toFixed(2)} onChange={set('cfg')} /></Field>
        </>}
        <Field label="Variation (lower = steadier)"><Slider value={o.temperature} min={0.3} max={1.3} step={0.05} show={(v) => v.toFixed(2)} onChange={set('temperature')} /></Field>
        <Field label="Pause between sentences"><Slider value={o.pause} min={0} max={1200} step={50} show={(v) => `${v} ms`} onChange={set('pause')} /></Field>
        <Check label="Read scripture references naturally" checked={o.scripture} onChange={set('scripture')} />
        <Check label="Add to the timeline at the playhead" checked={o.addToTimeline} onChange={set('addToTimeline')} />

        <div className="row gap">
          <button disabled={busy || !voice} onClick={() => speak(TEST_TEXT[model === 'multilingual' ? o.language : 'en'] || TEST_TEXT.en, 'Voice test', { test: true })}><Icon n="play" /> Test</button>
          <button className="primary" style={{ flex: 1, justifyContent: 'center' }} disabled={busy || !voice || !o.text.trim()} onClick={() => speak(o.text, o.title)}>🔥 Generate voice-over</button>
        </div>
        </>}
        {result && <div className="voiceresult">
          <audio controls src={mediaUrl(result.path)} />
          <div className="row gap">
            <span className="muted small" style={{ flex: 1 }}>{fmt(result.seconds).slice(0, 5)} · {result.voice}{result.partial ? ` · ${result.done}/${result.chunks || result.parts} parts` : ''}</span>
            {result.video && <button className="small" onClick={() => call('shell:show', result.video)}><Icon n="film" /> Video</button>}
            <button className="small" onClick={() => addToTimeline(result)}><Icon n="plus" /> Timeline</button>
            <button className="small" onClick={() => call('shell:show', result.mp3 || result.path)}><Icon n="folder" /> File</button>
          </div>
        </div>}
      </div>
      <p className="muted small">Only clone your own voice or a voice whose owner has given permission. Chatterbox adds an inaudible watermark to every file it makes.</p>
    </div>
  );
}

function NewVoice({ existing, onCreated, onCancel }) {
  const { toast } = useApp();
  const [src, setSrc] = useState('record');
  const [script, setScript] = useState('narration');
  const [file, setFile] = useState(null); // path
  const [secs, setSecs] = useState(0);
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('self');
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const rec = useRecorder(async (wav, s) => {
    try { setFile(await call('voice:saveRecording', wav)); setSecs(s); } catch (e) { toast(e.message, 'error'); }
  });
  const pick = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Audio or video', extensions: ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'mp4', 'mov', 'mkv', 'webm'] }] });
    if (f) { setFile(f); setSecs(0); }
  };
  const create = async () => {
    if (!file) return toast(src === 'record' ? 'Record yourself first.' : 'Choose a file first.');
    if (!name.trim()) return toast('Give the voice a name.');
    if (!consent) return toast('Please tick the confirmation box.');
    setSaving(true);
    try { onCreated(await call('voice:create', { name, source: file, consent, owner })); }
    catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  };
  return (
    <div className="newvoice">
      <p className="muted small">10–20 seconds of you speaking alone, in a quiet room. Make separate voices for different styles (e.g. teaching and preaching).</p>
      <div className="seg">
        <button className={src === 'record' ? 'on' : ''} onClick={() => { setSrc('record'); setFile(null); }}>● Record</button>
        <button className={src === 'file' ? 'on' : ''} onClick={() => { setSrc('file'); setFile(null); }}>📁 From a file</button>
      </div>
      {src === 'record' ? <>
        <Sel value={script} onChange={setScript} options={{ narration: 'Script: book narration', teaching: 'Script: teaching', preaching: 'Script: Psalm 23 (KJV)' }} />
        <div className="readscript">{SCRIPTS[script]}</div>
        <div className="row gap">
          <button className={rec.on ? 'danger' : 'primary'} onClick={() => (rec.on ? rec.stop() : rec.start().catch((e) => toast(`Microphone: ${e.message}`, 'error')))}>
            {rec.on ? `■ Stop · ${Math.floor(rec.secs)}s` : file ? '● Record again' : '● Start recording'}
          </button>
          <div className="meter"><i style={{ width: `${rec.level * 100}%` }} /></div>
        </div>
        {file && !rec.on && <p className="muted small">{secs < 8 ? `Only ${Math.round(secs)} s — read a little longer for a better clone.` : `Recorded ${Math.round(secs)} s. Listen back below.`}</p>}
      </> : <>
        <button className="wide" onClick={pick}><Icon n="folder" /> {file ? baseName(file) : 'Choose audio or video…'}</button>
        <p className="muted small">A clip from a sermon video works if there's no music behind your voice.</p>
      </>}
      {file && !rec.on && <audio controls src={mediaUrl(file)} />}
      <Field label="Voice name"><input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mabrig – Teaching" /></Field>
      <label className="check"><input type="radio" checked={owner === 'self'} onChange={() => setOwner('self')} /> This is my own voice</label>
      <label className="check"><input type="radio" checked={owner !== 'self'} onChange={() => setOwner('permission')} /> Someone else's voice, with their permission</label>
      <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I confirm the above and won't use this voice to deceive anyone.</label>
      <div className="row gap">
        <button className="primary" style={{ flex: 1, justifyContent: 'center' }} disabled={saving || rec.on} onClick={create}>{saving ? 'Analysing…' : 'Create voice'}</button>
        {onCancel && <button onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}
