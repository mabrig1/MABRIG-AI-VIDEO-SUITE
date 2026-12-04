import React, { useEffect, useState } from 'react';
import { ROLES, LAYOUTS, LANGUAGES, CAMERAS } from '@engine/live.js';
import { call } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import { Field, Sel } from './Inspector.jsx';
import LiveStudio from './LiveStudio.jsx';

const DEFAULT_SHOW = {
  hostName: '', showName: 'Mabrig Live', roleId: 'cyber', guestName: ROLES.cyber.guest, role: ROLES.cyber.role,
  topic: ROLES.cyber.topic, notes: '', minutes: 5, language: 'en', layout: 'side', greeting: '', faceId: '', camera: 'iphone',
};

export default function LivePanel() {
  const { toast } = useApp();
  const [hasKey, setHasKey] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [editKey, setEditKey] = useState(false);
  const [faces, setFaces] = useState([]);
  const [loadingFaces, setLoadingFaces] = useState(false);
  const [show, setShow] = useState(DEFAULT_SHOW);
  const [studio, setStudio] = useState(false);
  const set = (k) => (v) => setShow((s) => ({ ...s, [k]: v }));

  const loadFaces = async () => {
    setLoadingFaces(true);
    try {
      const f = await call('live:faces');
      setFaces(f);
      setShow((s) => (s.faceId && f.some((x) => x.id === s.faceId) ? s : { ...s, faceId: f[0]?.id || '' }));
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoadingFaces(false); }
  };

  useEffect(() => {
    call('live:get').then((r) => {
      setHasKey(r.hasKey);
      if (r.show) setShow((s) => ({ ...s, ...r.show }));
      if (r.hasKey) loadFaces(); else setEditKey(true);
    }).catch(() => {});
  }, []); // eslint-disable-line

  const saveKey = async () => {
    try {
      const r = await call('live:setKey', keyInput);
      setHasKey(true); setEditKey(false); setKeyInput('');
      toast(`Tavus connected · ${r.faces} AI faces available`, 'success');
      loadFaces();
    } catch (e) { toast(e.message, 'error'); }
  };

  const pickRole = (id) => {
    const r = ROLES[id];
    setShow((s) => ({ ...s, roleId: id, ...(id === 'custom' ? {} : { guestName: r.guest, role: r.role, topic: r.topic }) }));
  };

  const face = faces.find((f) => f.id === show.faceId);
  const models = [...new Set(faces.map((f) => f.model).filter(Boolean))];
  const goLive = () => {
    if (!show.hostName.trim()) return toast('Type your name (it appears on screen and the AI uses it).');
    if (!show.faceId) return toast('Pick an AI guest face.');
    if (!show.role.trim()) return toast('Describe who the AI guest is.');
    call('live:saveShow', show).catch(() => {});
    setStudio(true);
  };

  return (
    <div>
      <div className="phead">
        <h2>Live AI Guest</h2>
        <p className="muted small">Talk live, face to face, with an AI guest and record the whole conversation as a show: split-screen, names on screen, straight onto your timeline.</p>
      </div>

      <div className="card">
        <div className="row"><b className="small">Tavus account</b><div className="spacer" />
          {hasKey && !editKey && <span className="small ok"><span className="status-dot ready" />Connected</span>}
        </div>
        {(!hasKey || editKey) ? <>
          <p className="muted small">The AI guest runs on Tavus's real-time video AI. Create a free account at <button className="link small" onClick={() => call('shell:url', 'https://platform.tavus.io')}>platform.tavus.io</button>, open <b>API Keys</b>, and paste your key here. The free plan includes a small number of live minutes each month; more minutes need a paid Tavus plan.</p>
          <input type="password" placeholder="Tavus API key" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
          <div className="row gap end">
            {hasKey && <button onClick={() => setEditKey(false)}>Cancel</button>}
            <button className="primary" disabled={!keyInput.trim()} onClick={saveKey}>Connect</button>
          </div>
        </> : <div className="row gap">
          <button className="link small" onClick={() => setEditKey(true)}>Change key</button>
          <button className="link small" onClick={async () => { await call('live:forgetKey'); setHasKey(false); setFaces([]); setEditKey(true); }}>Disconnect</button>
        </div>}
      </div>

      {hasKey && !editKey && <>
        <h4>AI guest</h4>
        <div className="row"><span className="small muted">{loadingFaces ? 'Loading faces…' : `${faces.length} faces`}{models.length ? ` · models: ${models.join(', ')}` : ''}</span><div className="spacer" /><button className="link small" onClick={loadFaces}>Refresh</button></div>
        <div className="facegrid">
          {faces.map((f) => (
            <button key={f.id} className={`face ${show.faceId === f.id ? 'on' : ''}`} onClick={() => set('faceId')(f.id)} title={`${f.name} · ${f.model || 'model n/a'}`}>
              {f.thumb ? <video src={f.thumb} muted loop playsInline preload="metadata" onMouseEnter={(e) => e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} /> : <div className="noface">👤</div>}
              <span className="ellip">{f.name}</span>
              {f.model && <em className={/griffin/i.test(f.model) ? 'griffin' : ''}>{f.model}</em>}
            </button>
          ))}
        </div>
        <p className="muted small">Griffin, Tavus's most lifelike model, isn't in their public API yet. When Tavus opens it up, Griffin faces should appear in this list with their model name.</p>

        <h4>Who is the guest?</h4>
        <div className="chips">
          {Object.entries(ROLES).map(([id, r]) => <button key={id} className={show.roleId === id ? 'on' : ''} onClick={() => pickRole(id)}>{r.name}</button>)}
        </div>
        <div className="grid2">
          <Field label="Your name (on screen)"><input value={show.hostName} placeholder="e.g. Mabrig Korie" onChange={(e) => set('hostName')(e.target.value)} /></Field>
          <Field label="Guest name (on screen)"><input value={show.guestName} onChange={(e) => set('guestName')(e.target.value)} /></Field>
        </div>
        <Field label="Guest is…" hint="Who the AI plays. It always admits it's an AI if asked.">
          <textarea rows={3} value={show.role} onChange={(e) => { set('role')(e.target.value); set('roleId')('custom'); }} />
        </Field>

        <h4>The show</h4>
        <Field label="Show name"><input value={show.showName} onChange={(e) => set('showName')(e.target.value)} /></Field>
        <Field label="Topic (shown on screen)"><input value={show.topic} onChange={(e) => set('topic')(e.target.value)} /></Field>
        <Field label="Briefing notes (optional)" hint="Paste today's headlines or your research. The AI doesn't browse the web, so recent news it should discuss goes here.">
          <textarea rows={5} value={show.notes} placeholder="e.g. paste 3–5 news headlines about this week's cyber attacks, with a line on each" onChange={(e) => set('notes')(e.target.value)} />
        </Field>
        <Field label="Guest's opening line (optional)"><input value={show.greeting} placeholder="Leave empty and the AI greets you itself" onChange={(e) => set('greeting')(e.target.value)} /></Field>
        <div className="grid2">
          <Field label="Max length (minutes)"><input type="number" min={1} max={30} value={show.minutes} onChange={(e) => set('minutes')(Math.max(1, Math.min(30, +e.target.value || 1)))} /></Field>
          <Field label="Language"><Sel value={show.language} onChange={set('language')} options={LANGUAGES} /></Field>
        </div>
        <Field label="Recording layout"><Sel value={show.layout} onChange={set('layout')} options={LAYOUTS} /></Field>
        <Field label="Your camera & mic"><Sel value={show.camera} onChange={set('camera')} options={CAMERAS} /></Field>
        {show.camera === 'iphone'
          ? <p className="muted small">📱 When you go live, a QR code appears. Scan it with the iPhone camera and it joins as your camera and mic, with the AI guest on its screen. This PC only records, so it needs no webcam, mic or speakers. Both need internet.</p>
          : <p className="muted small">Wear headphones so the AI's voice doesn't echo into your mic.</p>}
        <p className="muted small">The call ends by itself at the max length, so a forgotten call can't use up your Tavus minutes.</p>
        <button className="primary wide" disabled={!face} onClick={goLive}><Icon n="live" /> Go live with {show.guestName || 'the AI guest'}</button>
      </>}

      {studio && <LiveStudio show={show} face={face} onClose={() => setStudio(false)} />}
    </div>
  );
}
