// Script Lock: preach with fire, then let the script keep the words exact.
// 1) Check a take against the correct script (offline Whisper, word by word)
// 2) Review every wrong, skipped and extra word, and choose what to do with each
// 3) Cut stumbles from the timeline, make captions from the exact script, save the fix list
import React, { useEffect, useMemo, useState } from 'react';
import { align, withActions, cutRanges, subtractRanges, sourceToTimeline, scriptCues, fixList, ISSUE_TYPES, ACTIONS_FOR, DEFAULT_KEEP } from '@engine/scriptlock.js';
import { fmt, uid, locate } from '@engine/timeline.js';
import { call, stripExt } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';
import { Field, Sel, Check } from './Inspector.jsx';

const ACT_LABEL = { regenerate: 'Regenerate', insert: 'Insert', cut: 'Cut', keep: 'Leave' };
const LANGS = { en: 'English', auto: 'Auto-detect', yo: 'Yoruba', ha: 'Hausa', ig: 'Igbo*', fr: 'French', es: 'Spanish', pt: 'Portuguese', sw: 'Swahili' };
const MODELS = { base: 'Base', small: 'Small (better)', medium: 'Medium (best on a strong PC)', 'large-v3-turbo': 'Large v3 Turbo', tiny: 'Tiny (rough)' };
const pref = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

export default function ScriptLockPanel() {
  const { project, update, runJob, toast, time, setTime, setPlaying, sel, lay } = useApp();
  const sl = project.scriptLock || {};
  const takes = project.clips.filter((c) => c.info?.hasAudio && !c.info?.isImage);
  const [pick, setPick] = useState('');
  const take = takes.find((c) => c.id === pick) || takes.find((c) => sel?.kind === 'clip' && c.id === sel.id) || takes.find((c) => c.path === sl.path) || takes[0];
  const [view, setView] = useState(sl.words ? 'review' : 'script');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState(null);
  const [o, setO] = useState(() => ({ model: pref.get('sl.model', 'base'), language: pref.get('sl.lang', 'en'), verbatim: pref.get('sl.verbatim', '1') === '1' }));
  const setOpt = (k, v) => { setO((x) => ({ ...x, [k]: v })); pref.set(`sl.${k === 'language' ? 'lang' : k}`, k === 'verbatim' ? (v ? '1' : '0') : v); };
  useEffect(() => { call('models:status').then(setModels).catch(() => {}); }, []);

  // the script is typed locally and saved into the project shortly after typing stops
  const [script, setScript] = useState(sl.script || '');
  useEffect(() => { setScript(project.scriptLock?.script || ''); }, [project.scriptLock?.script]);
  useEffect(() => {
    if (script === (project.scriptLock?.script || '')) return undefined;
    const t = setTimeout(() => update((d) => { d.scriptLock = { ...(d.scriptLock || {}), script }; }, false), 500);
    return () => clearTimeout(t);
  }, [script]); // eslint-disable-line react-hooks/exhaustive-deps

  // comparison (recomputed only when the script, the take or the keep-list change)
  const result = useMemo(() => (sl.words ? align(sl.script || '', sl.words, sl.keep ?? DEFAULT_KEEP) : null),
    [sl.script, sl.checkedAt, sl.keep]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = useMemo(() => (result ? withActions(result.issues, sl.actions) : []), [result, sl.actions]);
  const mapT = (t) => sourceToTimeline(project.clips, lay.items, sl.path, t);
  const onTimeline = !!sl.path && project.clips.some((c) => c.path === sl.path);

  // word under the playhead (karaoke highlight)
  const timed = useMemo(() => (result ? result.scriptWords.map((w, n) => ({ n, s: w.start, e: w.end })).filter((x) => x.s != null).sort((a, b) => a.s - b.s) : []), [result]);
  const nowWord = useMemo(() => {
    const loc = sl.path ? locate(project.clips, time) : null;
    if (!loc || loc.clip.path !== sl.path || !timed.length) return -1;
    let lo = 0, hi = timed.length - 1, hit = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (timed[m].s <= loc.local) { hit = m; lo = m + 1; } else hi = m - 1; }
    return hit >= 0 && loc.local <= timed[hit].e + 0.3 ? timed[hit].n : -1;
  }, [time, timed, project.clips, sl.path]);

  const missingModel = models && !models.whisperModels?.[o.model];
  const check = async () => {
    if (!take) return toast('Add your recording to the timeline first.');
    if (!script.trim()) return toast('Paste the correct script first.');
    // check the whole take, even if it has already been split into pieces
    const pieces = project.clips.filter((c) => c.path === take.path);
    const tin = Math.min(...pieces.map((c) => c.in || 0)), tout = Math.max(...pieces.map((c) => c.out ?? c.info?.duration ?? 0));
    setBusy(true);
    try {
      const words = await runJob('Script Lock: listening to your take', 'job:transcribeWords', take.path, { in: tin, out: tout, model: o.model, language: o.language, verbatim: o.verbatim });
      if (!words.length) { toast('No speech was found in that clip.', 'error'); return; }
      update((d) => { d.scriptLock = { ...(d.scriptLock || {}), script, path: take.path, name: take.info?.name, in: tin, out: tout, words, actions: {}, checkedAt: Date.now() }; });
      setView('review'); setFilter('all');
    } catch { /* toasted by runJob */ } finally { setBusy(false); }
  };

  const setAction = (key, a) => update((d) => { d.scriptLock.actions = { ...(d.scriptLock.actions || {}), [key]: a }; });
  const goTo = (srcT, play) => {
    const t = mapT(srcT);
    if (t == null) return toast('That part is no longer on the timeline (it was cut).');
    setTime(Math.max(0, t - (play ? 0.8 : 0.15)));
    if (play) setPlaying(true);
  };

  const applyCuts = () => {
    const ranges = cutRanges(issues, sl.words, { takeIn: sl.in, takeOut: sl.out });
    if (!ranges.length) return toast('No mistakes are marked Cut.');
    const next = subtractRanges(project.clips, sl.path, ranges, uid);
    const sig = (cs) => cs.map((c) => `${c.path}|${c.in}|${c.out}`).join(';');
    if (sig(next) === sig(project.clips)) return toast('Those mistakes are already cut.');
    update((d) => { d.clips = subtractRanges(d.clips, sl.path, ranges, uid); });
    const secs = ranges.reduce((a, r) => a + r.end - r.start, 0);
    const n = issues.filter((i) => i.action === 'cut').length;
    toast(`Cut ${n} mistake${n === 1 ? '' : 's'} (${secs.toFixed(1)} s) from the timeline. Undo with Ctrl+Z.`, 'success');
  };

  const makeCaptions = () => {
    const cues = scriptCues(result.scriptWords, issues, mapT);
    if (!cues.length) return toast('Nothing from this take is on the timeline.');
    const n = project.subtitles.cues.length;
    if (n && !confirm(`Replace the ${n} existing captions with your exact script?`)) return;
    update((d) => { d.subtitles.cues = cues.map((c) => ({ ...c, id: uid() })); d.subtitles.burn = true; });
    toast(`${cues.length} captions made from your script, timed to your delivery. Style them in the Captions tab.`, 'success');
  };

  const saveFixes = async () => {
    const f = await call('dialog:save', { defaultPath: `${stripExt(sl.name || 'take')}.fixes.json`, filters: [{ name: 'Script Lock fix list', extensions: ['json'] }] });
    if (!f) return;
    await call('scriptlock:saveFixes', f, fixList({ source: sl.path, take: { in: sl.in, out: sl.out }, script: sl.script, result, issues }));
    toast('Fix list saved', 'success', { label: 'Show file', fn: () => call('shell:show', f) });
  };

  const importTxt = async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Text', extensions: ['txt', 'md'] }] });
    if (f) setScript(await call('voice:readText', f));
  };

  const counts = {};
  issues.forEach((i) => { counts[i.type] = (counts[i.type] || 0) + 1; });
  const shown = issues.filter((i) => filter === 'all' || i.type === filter);
  const todo = issues.filter((i) => i.action !== 'keep');
  const wordCount = script.trim() ? script.trim().split(/\s+/).length : 0;

  return (
    <div className="sl">
      <div className="phead"><h2><Icon n="lock" /> Script Lock</h2>
        <p className="muted small">Preach with fire. Mistakes are fine: paste the exact words you meant, and Script Lock finds every slip in your take.</p></div>

      <div className="chips sl-views">
        <button className={view === 'script' ? 'on' : ''} onClick={() => setView('script')}>1 · Script &amp; take</button>
        <button className={view === 'review' ? 'on' : ''} disabled={!result} onClick={() => setView('review')}>2 · Review{result ? ` (${issues.length})` : ''}</button>
      </div>

      {view === 'script' && <>
        <Field label="Your take (a clip on the timeline)">
          {takes.length
            ? <Sel value={take?.id || ''} onChange={setPick} options={Object.fromEntries(takes.map((c) => [c.id, `${c.info?.name || 'clip'} · ${fmt((c.out ?? 0) - (c.in || 0)).slice(0, 5)}`]))} />
            : <p className="muted small">Import your recording in Media and add it to the timeline.</p>}
        </Field>
        <Field label={`Correct script · ${wordCount.toLocaleString()} words`}>
          <textarea className="sl-script" value={script} onChange={(e) => setScript(e.target.value)} placeholder="Paste the exact words you meant to say: your sermon, teaching or video script." />
        </Field>
        <div className="row gap"><button onClick={importTxt}><Icon n="folder" /> Import .txt</button></div>
        <div className="grid2">
          <Field label="Language"><Sel value={o.language} onChange={(v) => setOpt('language', v)} options={LANGS} /></Field>
          <Field label="AI model"><Sel value={o.model} onChange={(v) => setOpt('model', v)} options={MODELS} /></Field>
        </div>
        <Check label="Hear every stumble (writes down um, repeats and restarts)" checked={o.verbatim} onChange={(v) => setOpt('verbatim', v)} />
        <Field label="Ad-libs to keep (not counted as mistakes)">
          <input value={sl.keep ?? DEFAULT_KEEP} onChange={(e) => update((d) => { d.scriptLock = { ...(d.scriptLock || {}), keep: e.target.value }; }, false)} />
        </Field>
        <button className="primary wide" disabled={busy || !take || !wordCount} onClick={check}><Icon n="lock" /> {busy ? 'Listening…' : 'Check my delivery'}</button>
        {missingModel && <p className="muted small sl-warn">Whisper {o.model} isn't downloaded yet: get it in AI Tools → Setup (one time, free).</p>}
        <p className="muted small">Runs offline on this PC. Small or Medium catches more slips than Base.</p>
      </>}

      {view === 'review' && result && <>
        {!onTimeline && <p className="small sl-warn">The checked take is no longer on the timeline. Add it back to jump, cut or caption.</p>}
        <div className="card sl-score">
          <div className="sl-big">{result.stats.accuracy}<small>%</small></div>
          <div><b>{result.stats.matched.toLocaleString()} of {result.stats.scriptWords.toLocaleString()} words said right</b>
            <div className="muted small">{todo.length ? `${todo.length} to fix` : 'Clean take, nothing to fix.'} · {sl.name}</div></div>
        </div>

        <button className="primary wide" disabled={!onTimeline || !issues.some((i) => i.action === 'cut')} onClick={applyCuts}><Icon n="scissors" /> Cut stumbles from timeline</button>
        <div className="row gap">
          <button disabled={!onTimeline} onClick={makeCaptions}><Icon n="cc" /> Captions from script</button>
          <button onClick={saveFixes}><Icon n="download" /> Fix list</button>
        </div>
        <p className="muted small">Regenerate and Insert are saved in the fix list for the coming voice + lip-sync step. For now, re-record just those lines or leave them.</p>

        <div className="chips sl-filters">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All {issues.length}</button>
          {Object.keys(ISSUE_TYPES).filter((t) => counts[t]).map((t) => (
            <button key={t} className={filter === t ? 'on' : ''} onClick={() => setFilter(t)}>{ISSUE_TYPES[t]} {counts[t]}</button>
          ))}
        </div>
        <div className="sl-issues">
          {!shown.length && <p className="muted small center">No mistakes here. Well preached!</p>}
          {shown.map((i) => (
            <div key={i.key} className="sl-issue">
              <button className="link small" onClick={() => goTo(i.start, true)} title="Play this moment">{fmt(i.start).slice(0, 5)}</button>
              <div className="sl-what">
                <span className={`sl-badge t-${i.type}`}>{ISSUE_TYPES[i.type]}</span>
                {i.type === 'wrong' ? <><s>{i.said}</s> → <b>{i.should}</b></> : i.type === 'missing' ? <>Skipped <b>{i.should}</b></> : i.action === 'cut' ? <s>{i.said}</s> : <span>{i.said}</span>}
                <div className="sl-acts">{ACTIONS_FOR[i.type].map((a) => (
                  <button key={a} className={i.action === a ? 'on' : ''} onClick={() => setAction(i.key, a)}>{ACT_LABEL[a]}</button>
                ))}</div>
              </div>
            </div>
          ))}
        </div>

        <h4>Your script, marked</h4>
        <div className="sl-marked">
          {(() => {
            const byAnchor = {};
            issues.forEach((i) => { if (!i.script.length || i.type === 'wrong') (byAnchor[i.anchor] ||= []).push(i); });
            const chip = (i) => (i.type === 'wrong'
              ? <span key={'c' + i.key} className="sl-was" title="What you said" onClick={() => goTo(i.start, true)}>{i.said}</span>
              : <span key={'c' + i.key} className={`sl-chip ${i.action === 'keep' ? 'keep' : 'cut'}`} title={ISSUE_TYPES[i.type]} onClick={() => goTo(i.start, true)}>{i.said}</span>);
            const out = (byAnchor[-1] || []).map(chip);
            result.scriptWords.forEach((w, n) => {
              const iss = w.issue != null ? issues[w.issue] : null;
              const cls = ['sl-w', n === nowWord && 'now', iss && iss.action !== 'keep' && (iss.type === 'missing' ? 'miss' : 'bad')].filter(Boolean).join(' ');
              out.push(<span key={'w' + n} className={cls} onClick={() => w.start != null && goTo(w.start, false)}
                title={iss ? (iss.type === 'missing' ? 'You skipped this' : `You said: ${iss.said}`) : undefined}>{w.text}</span>);
              (byAnchor[n] || []).forEach((i) => out.push(chip(i)));
            });
            return out;
          })()}
        </div>
        <button className="wide" onClick={() => setView('script')}>Edit script or check another take</button>
      </>}
    </div>
  );
}
