import React, { useEffect, useRef, useState } from 'react';
import { LOOKS } from '@engine/looks.js';
import { KARAOKE_STYLES } from '@engine/karaoke.js';
import { fmt } from '@engine/timeline.js';
import { call, mediaUrl, baseName } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import { Field, Check, Sel } from './Inspector.jsx';

const LENGTHS = { quick: { name: '15–30 s', min: 15, max: 30 }, standard: { name: '25–60 s', min: 25, max: 60 }, long: { name: '45–90 s', min: 45, max: 90 } };
const LANGS = { auto: 'Auto-detect', en: 'English', yo: 'Yoruba', ha: 'Hausa', ig: 'Igbo*', fr: 'French', pt: 'Portuguese', sw: 'Swahili', es: 'Spanish' };
const FRAMING = { face: 'Follow the speaker’s face', center: 'Centre crop', blur: 'Fit with blurred background' };
export const SHORT_STYLE_DEFAULTS = { captions: 'fire', framing: 'face', hook: true, progress: true, jumpCuts: true, enhance: true, look: 'none', preset: 'high', gpu: false, useLogo: true };

const scoreClass = (s) => (s >= 80 ? 'hot' : s >= 60 ? 'warm' : 'cool');

// ======================= LEFT PANEL: source, settings, export =======================
export default function ShortsPanel() {
  const { project, shorts, setShorts, runJob, toast } = useApp();
  const [find, setFind] = useState({ count: 5, length: 'standard', language: 'auto', model: 'base', hashtags: '' });
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const style = { ...SHORT_STYLE_DEFAULTS, ...(shorts?.style || {}) };
  const setStyle = (k) => (v) => setShorts((s) => ({ ...(s || {}), style: { ...style, [k]: v } }));
  const refresh = () => call('models:status').then(setSt).catch(() => {});
  useEffect(() => { refresh(); }, []);

  const pick = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi'] }] });
    if (!f) return;
    const info = await call('media:probe', f);
    if (!info.hasAudio) return toast('That video has no sound, so there is no speech to find moments in.', 'error');
    setShorts((s) => ({ style: s?.style, file: f, info }));
  };
  const fromTimeline = async () => {
    const c = project.clips.find((x) => x.info?.hasVideo && x.info?.hasAudio && !x.info?.isImage);
    if (!c) return toast('Add a video with speech to the timeline first, or choose a file.');
    setShorts((s) => ({ style: s?.style, file: c.path, info: c.info }));
  };

  const go = async () => {
    setBusy(true);
    try {
      const L = LENGTHS[find.length];
      const tags = find.hashtags.split(/[\s,]+/).map((t) => t.replace(/^#/, '')).filter(Boolean);
      const key = `${find.language}|${find.model}`; // reuse the transcript only if it was made the same way
      const r = await runJob('Finding the best moments', 'job:findShorts', shorts.file, { count: find.count, minLen: L.min, maxLen: L.max, language: find.language, model: find.model, hashtags: tags, words: shorts.wordsKey === key ? shorts.words : undefined });
      setShorts((s) => ({ ...s, words: r.words, wordsKey: key, moments: r.moments, picked: Object.fromEntries(r.moments.map((m) => [m.id, true])), results: {} }));
      toast(r.moments.length ? `Found ${r.moments.length} moments — review them in the middle, then export.` : 'No suitable moments found. Try a shorter length.', r.moments.length ? 'success' : 'info');
    } catch { /* toasted */ } finally { setBusy(false); }
  };

  const chosen = (shorts?.moments || []).filter((m) => shorts.picked?.[m.id]);
  const exportAll = async () => {
    setBusy(true);
    try {
      const o = { ...style, watermark: style.useLogo && project.watermark?.path ? project.watermark : null };
      const r = await runJob(`Exporting ${chosen.length} Short${chosen.length > 1 ? 's' : ''}`, 'job:exportShorts', shorts.file, chosen, shorts.words, o);
      setShorts((s) => ({ ...s, outDir: r.outDir, results: { ...(s.results || {}), ...Object.fromEntries(r.results.map((x) => [x.id, x])) } }));
      const noFace = style.framing === 'face' && r.results.some((x) => !x.followedFace);
      toast(`${r.results.length} Shorts ready, each with a caption .txt for posting.${noFace ? ' (No face found in some — centred instead.)' : ''}`, 'success', { label: 'Open folder', fn: () => call('shell:open', r.outDir) });
    } catch { /* toasted */ } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="phead"><h2>Sermon → Shorts</h2><p className="muted small">One long video in, ready-to-post vertical Shorts out. Finds the strongest moments, follows the speaker, adds animated captions. Offline and free.</p></div>

      <div className="card">
        <h4>1 · Long video</h4>
        {shorts?.file
          ? <p className="small ellip" title={shorts.file}>🎬 <b>{baseName(shorts.file)}</b> <span className="muted">· {fmt(shorts.info?.duration || 0).slice(0, 8)}</span></p>
          : <p className="muted small">A sermon, teaching, podcast or live stream.</p>}
        <div className="row gap">
          <button className="primary" onClick={pick}><Icon n="folder" /> {shorts?.file ? 'Change' : 'Choose video'}</button>
          <button onClick={fromTimeline} disabled={!project.clips.length}>Use timeline clip</button>
        </div>
      </div>

      <div className="card">
        <h4>2 · Find moments</h4>
        <div className="grid2">
          <Field label="How many"><Sel value={String(find.count)} onChange={(v) => setFind({ ...find, count: +v })} options={{ 3: '3 Shorts', 5: '5 Shorts', 8: '8 Shorts', 10: '10 Shorts' }} /></Field>
          <Field label="Length"><Sel value={find.length} onChange={(v) => setFind({ ...find, length: v })} options={LENGTHS} /></Field>
          <Field label="Language"><Sel value={find.language} onChange={(v) => setFind({ ...find, language: v })} options={LANGS} /></Field>
          <Field label="Accuracy"><Sel value={find.model} onChange={(v) => setFind({ ...find, model: v })} options={{ tiny: 'Fast (tiny)', base: 'Good (base)', small: 'Better (small)', medium: 'Best (medium)' }} /></Field>
        </div>
        <Field label="Your hashtags" hint="Added to every Short's caption file."><input placeholder="e.g. StayOnFire MabrigKorie" value={find.hashtags} onChange={(e) => setFind({ ...find, hashtags: e.target.value })} /></Field>
        <button className="primary wide" disabled={!shorts?.file || busy} onClick={go}><Icon n="sparkle" /> {shorts?.moments ? 'Find again' : 'Find the best moments'}</button>
        {st && !st.whisper && <p className="small warn">First install Whisper in AI Tools → Setup (one click, free).</p>}
        {shorts?.words && <p className="muted small">Transcript ready ({shorts.words.length} words) — finding again is instant.</p>}
      </div>

      <div className="card">
        <h4>3 · Style</h4>
        <Field label="Captions"><Sel value={style.captions} onChange={setStyle('captions')} options={{ ...Object.fromEntries(Object.entries(KARAOKE_STYLES).map(([k, v]) => [k, v.name])), none: 'No captions' }} /></Field>
        <Field label="Framing"><Sel value={style.framing} onChange={setStyle('framing')} options={FRAMING} /></Field>
        {style.framing === 'face' && st && !st.face && (
          <div className="setup-row"><span className="small">Face tracker (1.3 MB, one-time)</span>
            <button disabled={busy} onClick={async () => { try { await runJob('Downloading face tracker', 'job:installFace'); toast('Face tracking ready', 'success'); } catch { /* toasted */ } refresh(); }}><Icon n="download" /> Get</button></div>
        )}
        <Check label="Hook title for the first 3 seconds" checked={style.hook} onChange={setStyle('hook')} />
        <Check label="Progress bar (keeps people watching)" checked={style.progress} onChange={setStyle('progress')} />
        <Check label="Remove pauses (jump cuts)" checked={style.jumpCuts} onChange={setStyle('jumpCuts')} />
        <Check label="Clean up voice" checked={style.enhance} onChange={setStyle('enhance')} />
        {project.watermark?.path && <Check label="Add my logo (from Project settings)" checked={style.useLogo} onChange={setStyle('useLogo')} />}
        <div className="grid2">
          <Field label="Look"><Sel value={style.look} onChange={setStyle('look')} options={LOOKS} /></Field>
          <Field label="Size"><Sel value={style.preset} onChange={setStyle('preset')} options={{ high: '1080×1920 HD', whatsapp: '720×1280 small' }} /></Field>
        </div>
        <Check label="NVIDIA GPU encoder (faster)" checked={style.gpu} onChange={setStyle('gpu')} />
      </div>

      <button className="primary wide big" disabled={!chosen.length || busy} onClick={exportAll}><Icon n="export" /> Export {chosen.length || ''} Short{chosen.length === 1 ? '' : 's'}</button>
      {shorts?.outDir && <button className="wide" onClick={() => call('shell:open', shorts.outDir)}><Icon n="folder" /> Open Shorts folder</button>}
      <p className="muted small">Saved to Videos\Mabrig Shorts, each with a .txt holding the title, caption and hashtags.</p>
    </div>
  );
}

// ======================= STAGE: review the moments =======================
function MomentCard({ m, file, picked, result, onToggle, onEdit, onOpen }) {
  const v = useRef(null);
  const [playing, setPlaying] = useState(false);
  const toggle = () => {
    const el = v.current;
    if (!el) return;
    if (playing) { el.pause(); setPlaying(false); return; }
    if (el.currentTime < m.start || el.currentTime >= m.end - 0.1) el.currentTime = m.start;
    el.play(); setPlaying(true);
  };
  const dur = m.end - m.start;
  return (
    <div className={`mcard ${picked ? 'on' : ''}`}>
      <div className="mvid" onClick={toggle}>
        <video ref={v} src={`${mediaUrl(file)}#t=${m.start}`} preload="metadata" muted={false} playsInline
          onTimeUpdate={(e) => { if (e.target.currentTime >= m.end) { e.target.pause(); e.target.currentTime = m.start; setPlaying(false); } }} />
        <span className={`score ${scoreClass(m.score)}`} title="Viral score: hook, message, energy and ending">{m.score}</span>
        <span className="mdur">{Math.round(dur)} s</span>
        {!playing && <span className="mplay"><Icon n="play" size={28} /></span>}
        <div className="mhook">{m.title}</div>
      </div>
      <div className="mbody">
        <label className="check"><input type="checkbox" checked={!!picked} onChange={onToggle} /> <b>Export</b> <span className="muted small">{fmt(m.start).slice(0, 8)} → {fmt(m.end).slice(0, 8)}</span></label>
        <input className="mtitle" value={m.title} onChange={(e) => onEdit({ title: e.target.value })} title="Hook title shown on screen and used as the file name" />
        <div className="chips">{m.reasons.map((r) => <span key={r} className="chip">{r}</span>)}</div>
        <p className="mtext">“{m.text.length > 150 ? m.text.slice(0, 150) + '…' : m.text}”</p>
        <input className="mtags" value={(m.hashtags || []).join(' ')} onChange={(e) => onEdit({ hashtags: e.target.value.split(/\s+/).filter(Boolean) })} />
        <div className="row gap">
          <button onClick={onOpen} title="Put this moment on the timeline to edit it by hand">Edit in timeline</button>
          {result && <><button className="primary" onClick={() => call('shell:open', result.out)}><Icon n="play" /> Play Short</button>
            <button className="link" onClick={() => call('shell:show', result.out)}>Show</button></>}
        </div>
      </div>
    </div>
  );
}

export function ShortsBoard() {
  const { shorts, setShorts, shortToTimeline } = useApp();
  if (!shorts?.moments) {
    return (
      <div className="shorts-empty">
        <div className="shero">
          <div className="phone"><i /><b>WHY DO <em>YOU</em></b></div>
          <div>
            <h2>Turn one sermon into a week of Shorts</h2>
            <ol>
              <li><b>Choose a long video</b> — a sermon, teaching or podcast.</li>
              <li><b>Find the best moments</b> — every word is transcribed offline, then each moment is scored on its hook, message, energy and ending.</li>
              <li><b>Export</b> — vertical 9:16 that follows the speaker’s face, word-by-word captions, a hook title, a progress bar and pauses removed. Each Short comes with its title, caption and hashtags ready to paste.</li>
            </ol>
            <p className="muted small">No uploads, no subscription, no watermark. It all runs on this PC.</p>
          </div>
        </div>
      </div>
    );
  }
  const edit = (id, patch) => setShorts((s) => ({ ...s, moments: s.moments.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  const allOn = shorts.moments.every((m) => shorts.picked?.[m.id]);
  return (
    <div className="shorts-board">
      <div className="row gap sbhead">
        <h3>{shorts.moments.length} moments found in {baseName(shorts.file)}</h3>
        <div className="spacer" />
        <button className="link" onClick={() => setShorts((s) => ({ ...s, picked: Object.fromEntries(s.moments.map((m) => [m.id, !allOn])) }))}>{allOn ? 'Select none' : 'Select all'}</button>
      </div>
      <div className="mgrid">
        {shorts.moments.map((m) => (
          <MomentCard key={m.id} m={m} file={shorts.file} picked={shorts.picked?.[m.id]} result={shorts.results?.[m.id]}
            onToggle={() => setShorts((s) => ({ ...s, picked: { ...s.picked, [m.id]: !s.picked?.[m.id] } }))}
            onEdit={(p) => edit(m.id, p)} onOpen={() => shortToTimeline(m)} />
        ))}
      </div>
    </div>
  );
}
