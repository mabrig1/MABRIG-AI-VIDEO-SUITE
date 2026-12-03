import React, { useEffect, useRef, useState } from 'react';
import { LOOKS, TRANSITIONS, TEXT_STYLES } from '@engine/looks.js';
import { KARAOKE_STYLES } from '@engine/karaoke.js';
import { fmt, uid } from '@engine/timeline.js';
import { call, mediaUrl, baseName, stripExt } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import { Field, Num, Slider, Check, Sel } from './Inspector.jsx';

const Head = ({ title, sub }) => <div className="phead"><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div>;

// ======================= MEDIA =======================
export function MediaPanel() {
  const { project, importFiles, addToTimeline, update } = useApp();
  const lib = project.library || [];
  const pick = async () => importFiles(await call('dialog:open', {}));
  return (
    <div>
      <Head title="Media" sub="Videos, photos and audio. Drag onto the timeline or press +." />
      <button className="primary wide" onClick={pick}><Icon n="plus" /> Import media</button>
      <div className="libgrid">
        {lib.map((it) => (
          <div key={it.id} className="libitem" draggable onDragStart={(e) => e.dataTransfer.setData('mabrig/lib', JSON.stringify(it))} title={it.path}>
            <div className="thumb" style={{ backgroundImage: it.thumb ? `url("${mediaUrl(it.thumb)}")` : it.info.isImage ? `url("${mediaUrl(it.path)}")` : undefined }}>
              {it.info.type === 'audio' && <span className="aud">♪</span>}
              <em>{it.info.isImage ? 'IMG' : fmt(it.info.duration).slice(0, 5)}</em>
            </div>
            <div className="libname">{it.info.name}</div>
            <div className="libact">
              <button title="Add to timeline" onClick={() => addToTimeline(it)}><Icon n="plus" /></button>
              <button title="Remove from library" onClick={() => update((p) => { p.library = p.library.filter((x) => x.id !== it.id); })}><Icon n="trash" /></button>
            </div>
          </div>
        ))}
      </div>
      {!lib.length && <p className="muted small center">No media yet.</p>}
    </div>
  );
}

// ======================= TEXT =======================
export function TextPanel() {
  const { update, time, setSel } = useApp();
  const add = (style, text) => {
    const id = uid();
    const pos = { lower: 'lower', caption: 'bottom', scripture: 'center', title: 'center', hook: 'top' }[style];
    update((p) => p.texts.push({ id, text, style, position: pos, start: +time.toFixed(2), end: +(time + 4).toFixed(2), animation: style === 'lower' || style === 'hook' ? 'pop' : 'fade' }));
    setSel({ kind: 'text', id });
  };
  const samples = { title: 'STAY ON FIRE', lower: 'Speaker Name\nTitle / Church', caption: 'Your caption here', scripture: '"For God so loved the world…"\nJohn 3:16', hook: 'Watch this before you pray again' };
  return (
    <div>
      <Head title="Text" sub="Adds at the playhead. Edit in the right panel; drag on the timeline." />
      <div className="stylegrid">
        {Object.entries(TEXT_STYLES).map(([k, s]) => (
          <button key={k} className={`stylecard font-${s.font}`} onClick={() => add(k, samples[k])}>
            <span style={{ color: s.color, background: s.box ? s.boxColor : 'transparent' }}>{s.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ======================= MUSIC =======================
export function AudioPanel() {
  const { project, importFiles, addToTimeline, setSel } = useApp();
  const pick = async () => {
    const items = await importFiles(await call('dialog:open', { filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'] }] }));
    items.forEach((i) => addToTimeline(i));
  };
  return (
    <div>
      <Head title="Music & audio" sub="Background music auto-ducks under speech when you export." />
      <button className="primary wide" onClick={pick}><Icon n="plus" /> Add music file</button>
      {project.music.map((m) => (
        <div key={m.id} className="listrow" onClick={() => setSel({ kind: 'music', id: m.id })}>
          <span>♪ {m.info?.name}</span><span className="muted small">at {fmt(m.start)}</span>
        </div>
      ))}
      <p className="muted small">Tip: use only music you own or have a licence for.</p>
    </div>
  );
}

// ======================= CAPTIONS =======================
const LANGS = { auto: 'Auto-detect', en: 'English', yo: 'Yoruba', ha: 'Hausa', ig: 'Igbo*', fr: 'French', es: 'Spanish', pt: 'Portuguese', de: 'German', sw: 'Swahili', ar: 'Arabic', zh: 'Chinese' };
export function CaptionsPanel() {
  const { project, update, generateCaptions, setSel, setTime, toast } = useApp();
  const [o, setO] = useState({ model: 'base', language: 'auto', translate: false, maxLen: 42 });
  const [busy, setBusy] = useState(false);
  const st = project.subtitles.style || {};
  const setStyle = (k) => (v) => update((p) => { p.subtitles.style = { ...p.subtitles.style, [k]: v }; });
  const go = async () => { setBusy(true); try { await generateCaptions(o); } catch { /* toasted */ } finally { setBusy(false); } };
  const exportSrt = async () => {
    const f = await call('dialog:save', { defaultPath: `${project.name}.srt`, filters: [{ name: 'Subtitles', extensions: ['srt'] }] });
    if (f) { await call('subs:writeSrt', f, project.subtitles.cues); toast('Captions saved as SRT', 'success'); }
  };
  const importSrt = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Subtitles', extensions: ['srt'] }] });
    if (f) { const cues = await call('subs:readSrt', f); update((p) => { p.subtitles.cues = cues.map((c) => ({ ...c, id: uid() })); }); }
  };
  return (
    <div>
      <Head title="Auto captions" sub="Offline speech-to-text with Whisper. Nothing leaves your PC." />
      <div className="grid2">
        <Field label="Language"><Sel value={o.language} onChange={(v) => setO({ ...o, language: v })} options={LANGS} /></Field>
        <Field label="AI model"><Sel value={o.model} onChange={(v) => setO({ ...o, model: v })} options={{ tiny: 'Tiny (fast)', base: 'Base', small: 'Small', medium: 'Medium', 'large-v3-turbo': 'Large v3 Turbo' }} /></Field>
      </div>
      <Field label="Max characters per caption"><Num value={o.maxLen} step={2} min={10} onChange={(v) => setO({ ...o, maxLen: v })} /></Field>
      <Check label="Translate speech to English" checked={o.translate} onChange={(v) => setO({ ...o, translate: v })} />
      <button className="primary wide" disabled={busy || !project.clips.length} onClick={go}><Icon n="cc" /> {busy ? 'Transcribing…' : 'Generate captions'}</button>
      <p className="muted small">First time? Install Whisper in AI Tools → Setup. *Igbo support in Whisper is limited — review the text.</p>

      <h4>Caption style</h4>
      <div className="grid2">
        <Field label="Size"><Num value={st.size || 56} step={2} onChange={setStyle('size')} /></Field>
        <Field label="Colour"><input type="color" value={st.color || '#FFFFFF'} onChange={(e) => setStyle('color')(e.target.value)} /></Field>
      </div>
      <Field label="Word-by-word animation" hint={st.karaoke ? 'Each spoken word lights up. Captions you retype fall back to plain text.' : 'Shorts-style captions: the spoken word lights up and pops.'}>
        <Sel value={st.karaoke || ''} onChange={(v) => setStyle('karaoke')(v || null)} options={{ '': 'Off (classic captions)', ...Object.fromEntries(Object.entries(KARAOKE_STYLES).map(([k, v]) => [k, v.name])) }} />
      </Field>
      {!st.karaoke && <>
        <Check label="Background box" checked={st.box !== false} onChange={setStyle('box')} />
        <Check label="UPPERCASE (social style)" checked={st.uppercase} onChange={setStyle('uppercase')} />
      </>}
      <Check label="Burn captions into video" checked={project.subtitles.burn} onChange={(v) => update((p) => { p.subtitles.burn = v; })} />
      <div className="row gap">
        <button onClick={importSrt}>Import .srt</button>
        <button onClick={exportSrt} disabled={!project.subtitles.cues.length}>Export .srt</button>
        <button className="danger" disabled={!project.subtitles.cues.length} onClick={() => confirm('Delete all captions?') && update((p) => { p.subtitles.cues = []; })}>Clear</button>
      </div>
      <div className="cuelist">
        {project.subtitles.cues.map((q) => (
          <div key={q.id} className="cue-row">
            <button className="link small" onClick={() => { setTime(q.start); setSel({ kind: 'cue', id: q.id }); }}>{fmt(q.start)}</button>
            <input value={q.text} onChange={(e) => update((p) => { const c = p.subtitles.cues.find((x) => x.id === q.id); c.text = e.target.value; }, false)} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ======================= LOOKS =======================
export function LooksPanel() {
  const { project, update, sel } = useApp();
  const thumb = project.clips[0]?.thumbUrl ? mediaUrl(project.clips[0].thumbUrl) : null;
  const [tr, setTr] = useState({ type: 'fade', duration: 0.6 });
  return (
    <div>
      <Head title="Cinematic looks" sub="Applied to the whole video. Per-clip looks are in the right panel." />
      <div className="lookgrid">
        {Object.entries(LOOKS).map(([k, l]) => (
          <button key={k} className={`look ${project.look === k ? 'on' : ''}`} onClick={() => update((p) => { p.look = k; })}>
            <div className="lthumb" style={{ backgroundImage: thumb ? `url("${thumb}")` : undefined, filter: l.css }} />
            <span>{l.name}</span>
          </button>
        ))}
      </div>
      <h4>Transitions</h4>
      <div className="grid2">
        <Field label="Type"><Sel value={tr.type} onChange={(v) => setTr({ ...tr, type: v })} options={TRANSITIONS} /></Field>
        <Field label="Length (s)"><Num value={tr.duration} onChange={(v) => setTr({ ...tr, duration: v })} /></Field>
      </div>
      <div className="row gap">
        <button onClick={() => update((p) => p.clips.forEach((c, i) => { if (i < p.clips.length - 1) c.transition = tr.type === 'none' ? null : { ...tr }; }))}>Apply to all cuts</button>
        <button disabled={sel?.kind !== 'clip'} onClick={() => update((p) => { const c = p.clips.find((x) => x.id === sel.id); if (c) c.transition = tr.type === 'none' ? null : { ...tr }; })}>Selected clip</button>
      </div>
      <h4>Opening & ending</h4>
      <div className="row gap">
        <button onClick={() => update((p) => { p.fadeIn = 1; p.fadeOut = 1.5; })}>Fade from/to black</button>
        <button onClick={() => update((p) => { p.letterbox = !p.letterbox; })}>{project.letterbox ? 'Remove' : 'Add'} letterbox</button>
      </div>
    </div>
  );
}

// ======================= AI TOOLS =======================
export function AIPanel() {
  const { project, update, autoCutAll, runJob, toast } = useApp();
  const [st, setSt] = useState(null);
  const [cut, setCut] = useState({ threshold: -35, minSilence: 0.45, margin: 0.12 });
  const [busy, setBusy] = useState(false);
  const refresh = () => call('models:status').then(setSt).catch(() => {});
  useEffect(() => { refresh(); }, []);
  const wrap = async (fn) => { setBusy(true); try { await fn(); } catch { /* toasted */ } finally { setBusy(false); refresh(); } };
  const allEnhanced = project.clips.length && project.clips.every((c) => c.enhance || !c.info?.hasAudio);
  const setWhisperPath = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'whisper-cli', extensions: ['exe', '*'] }] });
    if (f) { await call('settings:set', { whisperPath: f }); refresh(); }
  };
  return (
    <div>
      <Head title="AI tools" sub="All AI runs locally on your PC — free, private, offline." />

      <div className="card">
        <h4>✂️ Auto-edit (remove silences)</h4>
        <p className="muted small">Cuts pauses and dead air from every clip with speech. Undo with Ctrl+Z.</p>
        <Field label="Silence level"><Slider value={cut.threshold} min={-60} max={-20} step={1} show={(v) => `${v} dB`} onChange={(v) => setCut({ ...cut, threshold: v })} /></Field>
        <Field label="Shortest pause to cut"><Slider value={cut.minSilence} min={0.2} max={2} step={0.05} show={(v) => `${v.toFixed(2)} s`} onChange={(v) => setCut({ ...cut, minSilence: v })} /></Field>
        <Field label="Breathing room"><Slider value={cut.margin} min={0} max={0.5} step={0.02} show={(v) => `${v.toFixed(2)} s`} onChange={(v) => setCut({ ...cut, margin: v })} /></Field>
        <button className="primary wide" disabled={busy || !project.clips.length} onClick={() => wrap(() => autoCutAll(cut))}>Auto-cut whole timeline</button>
      </div>

      <div className="card">
        <h4>🎙 Voice enhancer</h4>
        <p className="muted small">RNNoise AI noise removal + EQ + compression on every clip at export.</p>
        <button className="wide" disabled={!project.clips.length} onClick={() => update((p) => p.clips.forEach((c) => { c.enhance = !allEnhanced; }))}>{allEnhanced ? 'Turn off for all clips' : 'Enhance all clips'}</button>
      </div>

      <div className="card">
        <h4>🧍 Background removal</h4>
        <p className="muted small">Select a clip on the timeline, then use “Remove BG” in the right panel.</p>
      </div>

      <div className="card">
        <h4>⚙️ Setup (one-time downloads)</h4>
        {!st ? <p className="muted small">Checking…</p> : <>
          <div className="setup-row"><span>Whisper engine</span>{st.whisper ? <b className="ok">Installed</b> : <span className="row gap">
            <button disabled={busy} onClick={() => wrap(() => runJob('Installing Whisper', 'job:installWhisper', {}))}>Install</button>
            <button disabled={busy} title="For NVIDIA GPUs" onClick={() => wrap(() => runJob('Installing Whisper (GPU)', 'job:installWhisper', { gpu: true }))}>NVIDIA</button>
            <button className="link" onClick={setWhisperPath}>Locate…</button></span>}</div>
          {Object.entries(st.whisperModels).map(([k, has]) => (
            <div key={k} className="setup-row"><span>Whisper {k}</span>{has ? <b className="ok">Ready</b> : <button disabled={busy} onClick={() => wrap(() => runJob(`Downloading Whisper ${k}`, 'job:installWhisperModel', k))}><Icon n="download" /> Get</button>}</div>
          ))}
          <div className="setup-row"><span>Face tracker for Shorts (1.3 MB)</span>{st.face ? <b className="ok">Ready</b> : <button disabled={busy} onClick={() => wrap(async () => { await runJob('Downloading face tracker', 'job:installFace'); toast('Face tracking ready', 'success'); })}><Icon n="download" /> Get</button>}</div>
          <div className="setup-row"><span>Background-removal model (15 MB)</span>{st.rvm ? <b className="ok">Ready</b> : <button disabled={busy} onClick={() => wrap(async () => { await runJob('Downloading background model', 'job:installRvm'); toast('Background removal ready', 'success'); })}><Icon n="download" /> Get</button>}</div>
          <p className="muted small">Saved in {st.dataDir}</p>
        </>}
      </div>
    </div>
  );
}

// ======================= RECORD =======================
export function RecordPanel() {
  const { importFiles, addToTimeline, toast } = useApp();
  const [sources, setSources] = useState([]);
  const [src, setSrc] = useState(null);
  const [opt, setOpt] = useState({ mic: true, system: true, cam: false, camOnly: false });
  const [state, setState] = useState('idle'); // idle | countdown | rec | saving
  const [secs, setSecs] = useState(0);
  const rec = useRef(null);
  const live = useRef(null);
  const load = () => call('rec:sources').then((s) => { setSources(s); if (!src && s[0]) setSrc(s[0].id); }).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []); // eslint-disable-line

  const start = async () => {
    const streams = [];
    try {
      let video;
      const audioTracks = [];
      if (!opt.camOnly) {
        const scr = await navigator.mediaDevices.getUserMedia({
          audio: opt.system && src?.startsWith('screen') ? { mandatory: { chromeMediaSource: 'desktop' } } : false,
          video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 } },
        });
        streams.push(scr);
        audioTracks.push(...scr.getAudioTracks());
        video = scr;
      }
      const cam = opt.cam || opt.camOnly ? await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } }) : null;
      if (cam) streams.push(cam);
      if (opt.mic) {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        streams.push(mic);
        audioTracks.push(...mic.getAudioTracks());
      }
      // compose screen + webcam bubble on a canvas
      let vTrack;
      let stopDraw = () => {};
      if (cam && video) {
        const sv = Object.assign(document.createElement('video'), { srcObject: video, muted: true });
        const cv = Object.assign(document.createElement('video'), { srcObject: cam, muted: true });
        await Promise.all([sv.play(), cv.play()]);
        const c = Object.assign(document.createElement('canvas'), { width: 1920, height: 1080 });
        const g = c.getContext('2d');
        let on = true;
        const draw = () => {
          if (!on) return;
          g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080);
          const r = Math.min(1920 / sv.videoWidth, 1080 / sv.videoHeight) || 1;
          g.drawImage(sv, (1920 - sv.videoWidth * r) / 2, (1080 - sv.videoHeight * r) / 2, sv.videoWidth * r, sv.videoHeight * r);
          const d = 300, x = 1920 - d - 40, y = 1080 - d - 40;
          g.save(); g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); g.clip();
          const cr = Math.max(d / cv.videoWidth, d / cv.videoHeight) || 1;
          g.drawImage(cv, x + (d - cv.videoWidth * cr) / 2, y + (d - cv.videoHeight * cr) / 2, cv.videoWidth * cr, cv.videoHeight * cr);
          g.restore();
          g.lineWidth = 6; g.strokeStyle = '#f97316'; g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); g.stroke();
          requestAnimationFrame(draw);
        };
        draw();
        stopDraw = () => { on = false; };
        vTrack = c.captureStream(30).getVideoTracks()[0];
      } else vTrack = (video || cam).getVideoTracks()[0];

      // mix audio sources
      let aTrack = null;
      if (audioTracks.length) {
        const ac = new AudioContext();
        const dest = ac.createMediaStreamDestination();
        audioTracks.forEach((t) => ac.createMediaStreamSource(new MediaStream([t])).connect(dest));
        aTrack = dest.stream.getAudioTracks()[0];
        streams.push({ getTracks: () => [], close: () => ac.close() });
      }
      const out = new MediaStream([vTrack, ...(aTrack ? [aTrack] : [])]);
      if (live.current) { live.current.srcObject = new MediaStream([vTrack]); live.current.play().catch(() => {}); }

      setState('countdown');
      for (let i = 3; i > 0; i--) { setSecs(i); await new Promise((r) => setTimeout(r, 800)); }
      const chunks = [];
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
      const mr = new MediaRecorder(out, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stopDraw();
        streams.forEach((s) => { s.getTracks().forEach((t) => t.stop()); s.close?.(); });
        setState('saving');
        try {
          const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
          const name = `Recording ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;
          const file = await call('rec:save', buf, name);
          const [item] = await importFiles([file]);
          if (item) addToTimeline(item);
          toast(`Saved to Videos\\Mabrig Recordings and added to the timeline`, 'success', { label: 'Show', fn: () => call('shell:show', file) });
        } catch (e) { toast(e.message, 'error'); }
        setState('idle');
      };
      mr.start(1000);
      rec.current = { mr, t0: Date.now() };
      setState('rec');
      setSecs(0);
    } catch (e) {
      streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      toast(`Could not start recording: ${e.message}`, 'error');
      setState('idle');
    }
  };
  useEffect(() => {
    if (state !== 'rec') return;
    const i = setInterval(() => setSecs(Math.floor((Date.now() - rec.current.t0) / 1000)), 500);
    return () => clearInterval(i);
  }, [state]);

  return (
    <div>
      <Head title="Record" sub="Screen, window or webcam — with mic and system sound." />
      <Check label="Webcam only (no screen)" checked={opt.camOnly} onChange={(v) => setOpt({ ...opt, camOnly: v })} />
      {!opt.camOnly && <>
        <div className="row"><b className="small">Capture</b><div className="spacer" /><button className="link small" onClick={load}>Refresh</button></div>
        <div className="srcgrid">
          {sources.map((s) => (
            <button key={s.id} className={`src ${src === s.id ? 'on' : ''}`} onClick={() => setSrc(s.id)} title={s.name}>
              <img src={s.thumb} alt="" /><span>{s.name}</span>
            </button>
          ))}
        </div>
        <Check label="Webcam bubble (picture-in-picture)" checked={opt.cam} onChange={(v) => setOpt({ ...opt, cam: v })} />
        <Check label="System sound (screens only)" checked={opt.system} onChange={(v) => setOpt({ ...opt, system: v })} />
      </>}
      <Check label="Microphone" checked={opt.mic} onChange={(v) => setOpt({ ...opt, mic: v })} />
      <video ref={live} className="livepreview" muted playsInline style={{ display: state === 'idle' ? 'none' : 'block' }} />
      {state === 'idle' && <button className="primary wide rec" onClick={start}>● Start recording</button>}
      {state === 'countdown' && <div className="bigcount">{secs}</div>}
      {state === 'rec' && <button className="danger wide rec" onClick={() => rec.current?.mr.stop()}>■ Stop · {fmt(secs).slice(0, 5)}</button>}
      {state === 'saving' && <p className="center">Saving & converting to MP4…</p>}
    </div>
  );
}

// ======================= QUICK CUT (lossless) & FILE TOOLS =======================
export function ToolsPanel() {
  const { runJob, toast, importFiles } = useApp();
  const [file, setFile] = useState(null);
  const [mark, setMark] = useState({ in: 0, out: null });
  const [segs, setSegs] = useState([]);
  const [accurate, setAccurate] = useState(false);
  const [dur, setDur] = useState(0);
  const v = useRef(null);
  const open = async () => {
    const [f] = await call('dialog:open', { multi: false });
    if (!f) return;
    setFile(f); setSegs([]); setMark({ in: 0, out: null });
  };
  const now = () => v.current?.currentTime || 0;
  const addSeg = () => {
    const out = mark.out ?? now();
    if (out - mark.in < 0.1) return toast('Set an Out point after the In point.');
    setSegs([...segs, { start: +mark.in.toFixed(3), end: +out.toFixed(3) }]);
    setMark({ in: out, out: null });
  };
  const done = (files) => toast(`Saved ${files.length} file(s)`, 'success', { label: 'Show', fn: () => call('shell:show', files[0]) });
  const exportSegs = async (mode) => {
    try { done(await runJob('Lossless cut', 'job:lossless', file, segs, { mode, accurate })); } catch { /* toasted */ }
  };
  const fileOp = async (label, ch, suffix, ext, extra) => {
    if (!file) return;
    const out = await call('dialog:save', { defaultPath: `${stripExt(file)}${suffix}.${ext}` });
    if (!out) return;
    try { await runJob(label, ch, file, out, ...(extra ? [extra] : [])); done([out]); } catch { /* toasted */ }
  };
  return (
    <div>
      <Head title="Quick Cut & file tools" sub="Instant lossless trimming — no re-encode, no quality loss." />
      <button className="primary wide" onClick={open}><Icon n="folder" /> {file ? 'Open another file' : 'Open a video'}</button>
      {file && <>
        <p className="muted small ellip">{baseName(file)}</p>
        <video ref={v} className="qc-video" src={mediaUrl(file)} controls onLoadedMetadata={(e) => setDur(e.target.duration)} />
        <div className="row gap">
          <button onClick={() => setMark({ ...mark, in: now() })}>[ In {fmt(mark.in).slice(0, 8)}</button>
          <button onClick={() => setMark({ ...mark, out: now() })}>Out {mark.out != null ? fmt(mark.out).slice(0, 8) : '--'} ]</button>
          <button className="primary" onClick={addSeg}><Icon n="plus" /> Keep</button>
        </div>
        <div className="segbar">{segs.map((s, i) => <i key={i} style={{ left: `${(s.start / dur) * 100}%`, width: `${((s.end - s.start) / dur) * 100}%` }} />)}</div>
        {segs.map((s, i) => (
          <div key={i} className="listrow"><span>#{i + 1} {fmt(s.start)} → {fmt(s.end)}</span><button className="link" onClick={() => setSegs(segs.filter((_, k) => k !== i))}>✕</button></div>
        ))}
        <Check label="Frame-accurate (re-encode at near-lossless quality)" checked={accurate} onChange={setAccurate} />
        <div className="row gap">
          <button disabled={!segs.length} onClick={() => exportSegs('separate')}>Export separately</button>
          <button disabled={!segs.length} onClick={() => exportSegs('merge')}>Export merged</button>
        </div>
        <h4>File tools</h4>
        <div className="toolgrid">
          <button onClick={() => fileOp('Enhancing voice', 'job:enhance', '-clean-voice', 'mp4')}>🎙 Clean voice</button>
          <button onClick={() => fileOp('Extracting audio', 'job:extractAudio', '-audio', 'mp3')}>🎵 Extract MP3</button>
          <button onClick={() => fileOp('Compressing', 'job:compress', '-whatsapp', 'mp4', { height: 720, crf: 28 })}>📱 Compress for WhatsApp</button>
          <button onClick={() => fileOp('Converting', 'job:convert', '-converted', 'mp4')}>🔁 Convert to MP4</button>
          <button onClick={() => importFiles([file])}>➕ Add to media</button>
        </div>
      </>}
    </div>
  );
}
