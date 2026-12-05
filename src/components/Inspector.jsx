import React, { useState } from 'react';
import { LOOKS, TRANSITIONS, ASPECTS, TEXT_STYLES } from '@engine/looks.js';
import { fmt, clipDuration } from '@engine/timeline.js';
import { call, baseName } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import AnimatedBackground from './AnimatedBackground.jsx';

export const Field = ({ label, children, hint }) => (
  <label className="field"><span>{label}</span>{children}{hint && <small className="muted">{hint}</small>}</label>
);
export const Num = ({ value, onChange, step = 0.1, min, max }) => (
  <input type="number" value={Number.isFinite(value) ? +(+value).toFixed(3) : ''} step={step} min={min} max={max} onChange={(e) => e.target.value !== '' && onChange(+e.target.value)} />
);
export const Slider = ({ value, onChange, min = 0, max = 1, step = 0.01, show = (v) => `${Math.round(v * 100)}%` }) => (
  <div className="slider"><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} /><span>{show(value)}</span></div>
);
export const Check = ({ label, checked, onChange }) => (
  <label className="check"><input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
);
export const Sel = ({ value, onChange, options, disabled }) => (
  <select disabled={disabled} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
    {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{typeof v === 'string' ? v : v.name || v.label}</option>)}
  </select>
);

export default function Inspector() {
  const { sel, project } = useApp();
  const item = sel && {
    clip: project.clips, text: project.texts, music: project.music, cue: project.subtitles.cues,
  }[sel.kind]?.find((x) => x.id === sel.id);
  if (!item) return <ProjectSettings />;
  return (
    <div className="insp">
      {sel.kind === 'clip' && <ClipProps c={item} />}
      {sel.kind === 'text' && <TextProps t={item} />}
      {sel.kind === 'music' && <MusicProps m={item} />}
      {sel.kind === 'cue' && <CueProps q={item} />}
    </div>
  );
}

function useEdit(kind, id) {
  const { update } = useApp();
  return (fn, record = true) => update((p) => {
    const arr = { clip: p.clips, text: p.texts, music: p.music, cue: p.subtitles.cues }[kind];
    const it = arr.find((x) => x.id === id);
    if (it) fn(it, p);
  }, record);
}

function ClipProps({ c }) {
  const { autoCutClip, duplicateSelected, deleteSelected, project } = useApp();
  const edit = useEdit('clip', c.id);
  const [busy, setBusy] = useState(false);
  const isImg = c.info?.isImage;
  const isLast = project.clips[project.clips.length - 1]?.id === c.id;
  const wrap = async (fn) => { setBusy(true); try { await fn(); } catch { /* toasted */ } finally { setBusy(false); } };
  return (
    <>
      <h3>{isImg ? 'Image' : 'Video'} clip</h3>
      <p className="muted small ellip" title={c.path}>{baseName(c.path)} · {c.info?.width}×{c.info?.height}</p>
      <div className="grid2">
        <Field label={isImg ? 'Start' : 'In (s)'}><Num value={c.in} onChange={(v) => edit((x) => { x.in = Math.max(0, Math.min(v, x.out - 0.1)); })} /></Field>
        <Field label={isImg ? 'Length (s)' : 'Out (s)'}><Num value={c.out} onChange={(v) => edit((x) => { x.out = Math.max(x.in + 0.1, isImg ? v : Math.min(v, x.info.duration)); })} /></Field>
      </div>
      <p className="muted small">On timeline: {fmt(clipDuration(c))}</p>
      {!isImg && <>
        <Field label="Speed"><Sel value={String(c.speed || 1)} onChange={(v) => edit((x) => { x.speed = +v; })} options={{ 0.25: '0.25× (slow-mo)', 0.5: '0.5×', 0.75: '0.75×', 1: '1× normal', 1.25: '1.25×', 1.5: '1.5×', 2: '2×', 3: '3×', 4: '4× (timelapse)' }} /></Field>
        <Field label="Volume"><Slider value={c.volume ?? 1} max={2} onChange={(v) => edit((x) => { x.volume = v; }, false)} /></Field>
        <Check label="Mute clip audio" checked={c.mute} onChange={(v) => edit((x) => { x.mute = v; })} />
        <Check label="🎙 Enhance voice (AI noise removal + studio EQ)" checked={c.enhance} onChange={(v) => edit((x) => { x.enhance = v; })} />
      </>}
      {isImg && <>
        <Check label="Ken Burns motion" checked={c.kenburns} onChange={(v) => edit((x) => { x.kenburns = v; })} />
        {c.kenburns && <Field label="Direction"><Sel value={c.kenburnsDir || 'in'} onChange={(v) => edit((x) => { x.kenburnsDir = v; })} options={{ in: 'Slow zoom in', out: 'Slow zoom out' }} /></Field>}
      </>}
      <Field label="Framing"><Sel value={c.fit || ''} onChange={(v) => edit((x) => { x.fit = v || undefined; })} options={{ '': 'Project default', blur: 'Fit + blurred background', fit: 'Fit (bars)', fill: 'Fill (crop to frame)' }} /></Field>
      <Field label="Look for this clip"><Sel value={c.look || 'none'} onChange={(v) => edit((x) => { x.look = v === 'none' ? undefined : v; })} options={LOOKS} /></Field>
      {!isLast && <div className="grid2">
        <Field label="Transition to next"><Sel value={c.transition?.type || 'none'} onChange={(v) => edit((x) => { x.transition = v === 'none' ? null : { type: v, duration: x.transition?.duration || 0.6 }; })} options={TRANSITIONS} /></Field>
        <Field label="Length (s)"><Num value={c.transition?.duration ?? 0.6} step={0.1} min={0.1} onChange={(v) => edit((x) => { if (x.transition) x.transition.duration = v; })} /></Field>
      </div>}

      {!isImg && <>
        <h4>AI on this clip</h4>
        <button disabled={busy || !c.info?.hasAudio} onClick={() => wrap(() => autoCutClip(c.id))}><Icon n="scissors" /> Auto-cut silences</button>
        <BackgroundControls key={c.id} c={c} disabled={busy} initialMode="blur" />
      </>}
      <div className="row gap">
        <button onClick={duplicateSelected}><Icon n="copy" /> Duplicate</button>
        <button className="danger" onClick={deleteSelected}><Icon n="trash" /> Delete</button>
      </div>
    </>
  );
}


export function BackgroundControls({c,disabled=false,initialMode='template'}) {
  const {removeBgClip,toast}=useApp();
  const [bg,setBg]=useState(initialMode);
  const [customPath,setCustomPath]=useState('');
  const [customColor,setCustomColor]=useState('#000000');
  const [working,setWorking]=useState(false);
  const busy=disabled||working;
  const wrap=async fn=>{setWorking(true);try{await fn();}catch{/* job error is shown by app */}finally{setWorking(false);}};
  return <div>
        <Field label="Background removal">
          <Sel disabled={busy} value={bg} onChange={v=>{if(!busy){setBg(v);setCustomPath('');}}} options={{ blur:'Blur the background',green:'Green screen',color:'Solid colour',transparent:'Transparent (.webm file)',image:'Custom image',video:'Custom animation or video',template:'Animated studio templates' }} />
        </Field>
        {bg==='template'?<AnimatedBackground key={c.id} clip={c} disabled={busy} onApply={background=>wrap(()=>removeBgClip(c.id,background))}/>:<>
          {bg==='color'&&<Field label="Background colour"><input type="color" value={customColor} onChange={e=>setCustomColor(e.target.value)}/></Field>}
          {(bg==='image'||bg==='video')&&<>
            <button disabled={busy} onClick={async()=>{try{const [p]=await call('dialog:open',{multi:false,filters:[{name:bg==='image'?'Images':'Videos',extensions:bg==='image'?['png','jpg','jpeg','webp','bmp']:['mp4','mov','mkv','webm','avi','m4v']}]});if(p)setCustomPath(p);}catch(e){toast(e.message,'error');}}}>Choose replacement file</button>
            <p className="muted small ellip" title={customPath}>{customPath?baseName(customPath):'No file selected'}</p>
          </>}
          <button disabled={busy||((bg==='image'||bg==='video')&&!customPath)} onClick={()=>wrap(()=>removeBgClip(c.id,{type:bg,color:customColor,image:bg==='image'?customPath:undefined,video:bg==='video'?customPath:undefined}))}><Icon n="wand" /> {bg==='image'||bg==='video'?'Remove & replace':'Remove background'}</button>
        </>}
  </div>;
}

function TextProps({ t }) {
  const edit = useEdit('text', t.id);
  const { deleteSelected } = useApp();
  const st = TEXT_STYLES[t.style] || TEXT_STYLES.title;
  return (
    <>
      <h3>Text</h3>
      <textarea rows={3} value={t.text} onChange={(e) => edit((x) => { x.text = e.target.value; }, false)} onBlur={() => edit(() => {})} />
      <div className="grid2">
        <Field label="Style"><Sel value={t.style} onChange={(v) => edit((x) => { x.style = v; x.size = undefined; x.color = undefined; x.box = undefined; x.boxColor = undefined; })} options={TEXT_STYLES} /></Field>
        <Field label="Position"><Sel value={t.position || 'center'} onChange={(v) => edit((x) => { x.position = v; })} options={{ center: 'Center', top: 'Top', bottom: 'Bottom', lower: 'Lower third' }} /></Field>
        <Field label="Size"><Num value={t.size || st.size} step={2} onChange={(v) => edit((x) => { x.size = v; })} /></Field>
        <Field label="Colour"><input type="color" value={t.color || st.color} onChange={(e) => edit((x) => { x.color = e.target.value; }, false)} /></Field>
        <Field label="Start (s)"><Num value={t.start} onChange={(v) => edit((x) => { x.start = Math.max(0, v); })} /></Field>
        <Field label="End (s)"><Num value={t.end} onChange={(v) => edit((x) => { x.end = Math.max(x.start + 0.2, v); })} /></Field>
      </div>
      <Check label="Background box" checked={t.box ?? st.box} onChange={(v) => edit((x) => { x.box = v; })} />
      {(t.box ?? st.box) && <Field label="Box colour"><input type="color" value={t.boxColor || st.boxColor || '#000000'} onChange={(e) => edit((x) => { x.boxColor = e.target.value; }, false)} /></Field>}
      <Field label="Animation"><Sel value={t.animation || 'fade'} onChange={(v) => edit((x) => { x.animation = v; })} options={{ fade: 'Fade in/out', pop: 'Pop in', none: 'None' }} /></Field>
      <button className="danger" onClick={deleteSelected}><Icon n="trash" /> Delete text</button>
    </>
  );
}

function MusicProps({ m }) {
  const edit = useEdit('music', m.id);
  const { deleteSelected } = useApp();
  return (
    <>
      <h3>{m.voice ? 'Voice-over' : 'Music'}</h3>
      <p className="muted small ellip">{m.info?.name}</p>
      <Field label="Volume"><Slider value={m.volume ?? 0.35} max={m.voice ? 2 : 1} onChange={(v) => edit((x) => { x.volume = v; }, false)} /></Field>
      {m.voice
        ? <p className="muted small">Background music automatically ducks under this voice-over.</p>
        : <Check label="Auto-duck under speech" checked={m.duck !== false} onChange={(v) => edit((x) => { x.duck = v; })} />}
      <div className="grid2">
        <Field label="Starts at (s)"><Num value={m.start || 0} onChange={(v) => edit((x) => { x.start = Math.max(0, v); })} /></Field>
        <Field label="Song from (s)"><Num value={m.in || 0} onChange={(v) => edit((x) => { x.in = Math.max(0, Math.min(v, x.out - 1)); })} /></Field>
        <Field label="Fade in (s)"><Num value={m.fadeIn || 0} onChange={(v) => edit((x) => { x.fadeIn = Math.max(0, v); })} /></Field>
        <Field label="Fade out (s)"><Num value={m.fadeOut || 0} onChange={(v) => edit((x) => { x.fadeOut = Math.max(0, v); })} /></Field>
      </div>
      <button className="danger" onClick={deleteSelected}><Icon n="trash" /> Remove {m.voice ? 'voice-over' : 'music'}</button>
    </>
  );
}

function CueProps({ q }) {
  const edit = useEdit('cue', q.id);
  const { deleteSelected } = useApp();
  return (
    <>
      <h3>Caption</h3>
      <textarea rows={3} value={q.text} onChange={(e) => edit((x) => { x.text = e.target.value; }, false)} onBlur={() => edit(() => {})} />
      <div className="grid2">
        <Field label="Start (s)"><Num value={q.start} onChange={(v) => edit((x) => { x.start = Math.max(0, v); })} /></Field>
        <Field label="End (s)"><Num value={q.end} onChange={(v) => edit((x) => { x.end = Math.max(x.start + 0.2, v); })} /></Field>
      </div>
      <button className="danger" onClick={deleteSelected}><Icon n="trash" /> Delete caption</button>
    </>
  );
}

function ProjectSettings() {
  const { project, update } = useApp();
  const set = (k, record = true) => (v) => update((p) => { p[k] = v; }, record);
  const pickLogo = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (f) update((p) => { p.watermark = { path: f, position: 'tr', opacity: 0.85, scale: 0.12 }; });
  };
  return (
    <div className="insp">
      <h3>Project</h3>
      <p className="muted small">Select a clip, text or music block to edit it.</p>
      <Field label="Format"><Sel value={project.aspect} onChange={set('aspect')} options={ASPECTS} /></Field>
      <div className="grid2">
        <Field label="Frame rate"><Sel value={String(project.fps)} onChange={(v) => update((p) => { p.fps = +v; })} options={{ 24: '24 fps (film)', 25: '25 fps', 30: '30 fps', 60: '60 fps' }} /></Field>
        <Field label="Framing"><Sel value={project.fit} onChange={set('fit')} options={{ blur: 'Blur fill', fit: 'Fit (bars)', fill: 'Fill (crop)' }} /></Field>
      </div>
      <Field label="Cinematic look"><Sel value={project.look} onChange={set('look')} options={LOOKS} /></Field>
      <Check label="Cinema letterbox (2.39:1 bars)" checked={project.letterbox} onChange={set('letterbox')} />
      <div className="grid2">
        <Field label="Fade in (s)"><Num value={project.fadeIn || 0} onChange={set('fadeIn')} /></Field>
        <Field label="Fade out (s)"><Num value={project.fadeOut || 0} onChange={set('fadeOut')} /></Field>
      </div>
      <Check label="Loudness normalise for social (-14 LUFS)" checked={project.normalize !== false} onChange={set('normalize')} />
      <h4>Logo / watermark</h4>
      {project.watermark?.path ? <>
        <p className="muted small ellip">{baseName(project.watermark.path)}</p>
        <div className="grid2">
          <Field label="Corner"><Sel value={project.watermark.position} onChange={(v) => update((p) => { p.watermark.position = v; })} options={{ tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' }} /></Field>
          <Field label="Size"><Slider value={project.watermark.scale || 0.12} min={0.04} max={0.4} onChange={(v) => update((p) => { p.watermark.scale = v; }, false)} /></Field>
        </div>
        <Field label="Opacity"><Slider value={project.watermark.opacity ?? 0.85} onChange={(v) => update((p) => { p.watermark.opacity = v; }, false)} /></Field>
        <button onClick={() => update((p) => { p.watermark = null; })}>Remove logo</button>
      </> : <button onClick={pickLogo}><Icon n="plus" /> Add logo (PNG)</button>}
    </div>
  );
}
