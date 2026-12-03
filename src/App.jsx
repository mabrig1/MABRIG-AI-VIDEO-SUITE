import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { newProject, layout, locate, uid, fmt, clipDuration } from '@engine/timeline.js';
import { ASPECTS } from '@engine/looks.js';
import { bridge, call, newJobId, baseName, stripExt } from './lib/api.js';
import Preview from './components/Preview.jsx';
import Timeline from './components/Timeline.jsx';
import Inspector from './components/Inspector.jsx';
import ExportDialog from './components/ExportDialog.jsx';
import { MediaPanel, TextPanel, AudioPanel, CaptionsPanel, LooksPanel, AIPanel, RecordPanel, ToolsPanel } from './components/Panels.jsx';
import GeneratePanel from './components/GeneratePanel.jsx';
import VoicePanel from './components/VoicePanel.jsx';
import ShortsPanel, { ShortsBoard } from './components/ShortsPanel.jsx';
import { Icon } from './components/Icon.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const TABS = [
  ['shorts', 'Shorts', 'shorts'], ['generate', 'Generate', 'gen'], ['voice', 'Voice', 'mic'], ['media', 'Media', 'film'], ['text', 'Text', 'type'], ['audio', 'Music', 'music'], ['captions', 'Captions', 'cc'],
  ['looks', 'Looks', 'sparkle'], ['ai', 'AI Tools', 'wand'], ['record', 'Record', 'rec'], ['tools', 'Quick Cut', 'scissors'],
];

export default function App() {
  const [project, setProject] = useState(newProject);
  const [projectFile, setProjectFile] = useState(null);
  const [sel, setSel] = useState(null); // { kind: 'clip'|'text'|'music'|'cue', id }
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState('shorts');
  const [jobs, setJobs] = useState({});
  const [toasts, setToasts] = useState([]);
  const [showExport, setShowExport] = useState(false);
  const [shorts, setShorts] = useState(null); // Sermon → Shorts session: { file, info, words, moments, picked, style, results }
  const hist = useRef({ past: [], future: [] });
  const loaded = useRef(false);

  // ---------- project updates with undo ----------
  const update = useCallback((fn, record = true) => {
    setProject((prev) => {
      const next = structuredClone(prev);
      fn(next);
      if (record) {
        hist.current.past.push(prev);
        if (hist.current.past.length > 150) hist.current.past.shift();
        hist.current.future = [];
      }
      return next;
    });
  }, []);
  const undo = useCallback(() => setProject((cur) => {
    const p = hist.current.past.pop();
    if (!p) return cur;
    hist.current.future.push(cur);
    return p;
  }), []);
  const redo = useCallback(() => setProject((cur) => {
    const n = hist.current.future.pop();
    if (!n) return cur;
    hist.current.past.push(cur);
    return n;
  }), []);

  // ---------- toasts & jobs ----------
  const toast = useCallback((msg, kind = 'info', action) => {
    const id = uid();
    setToasts((t) => [...t, { id, msg, kind, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 9000 : 5000);
  }, []);
  useEffect(() => bridge?.onProgress(({ id, p, msg }) => setJobs((j) => (j[id] ? { ...j, [id]: { ...j[id], p, msg: msg ?? j[id].msg } } : j))), []);
  const runJob = useCallback(async (label, ch, ...args) => {
    const id = newJobId();
    setJobs((j) => ({ ...j, [id]: { label, p: 0 } }));
    try {
      return await call(ch, id, ...args);
    } catch (e) {
      if (e.message !== 'Cancelled') toast(`${label}: ${e.message}`, 'error');
      else toast(`${label} cancelled`);
      throw e;
    } finally {
      setJobs((j) => { const n = { ...j }; delete n[id]; return n; });
    }
  }, [toast]);
  const cancelJob = (id) => call('job:cancel', id);

  // ---------- autosave / restore ----------
  useEffect(() => {
    call('project:restore').then((p) => { if (p?.clips) { setProject({ ...newProject(), ...p }); if (p.clips.length) setTab('media'); } }).catch(() => {}).finally(() => (loaded.current = true));
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    const t = setTimeout(() => call('project:autosave', project).catch(() => {}), 800);
    return () => clearTimeout(t);
  }, [project]);

  // ---------- media ----------
  const importFiles = useCallback(async (paths) => {
    const added = [];
    for (const p of paths) {
      if (project.library?.some((l) => l.path === p)) continue;
      try {
        const info = await call('media:probe', p);
        if (info.type === 'unknown') { toast(`${baseName(p)}: unsupported file`, 'error'); continue; }
        const thumb = info.hasVideo ? await call('media:thumb', p, Math.min(1, info.duration / 3)).catch(() => null) : null;
        added.push({ id: uid(), path: p, info, thumb });
      } catch (e) { toast(`${baseName(p)}: ${e.message}`, 'error'); }
    }
    if (added.length) update((d) => { d.library = [...(d.library || []), ...added]; });
    return added;
  }, [project.library, toast, update]);

  const addToTimeline = useCallback((item, opts = {}) => {
    const { info, path } = item;
    if (info.type === 'audio') {
      update((d) => d.music.push({ id: uid(), path, info, start: opts.at ?? 0, in: 0, out: info.duration, volume: 0.35, duck: true, fadeIn: 1, fadeOut: 2 }));
      toast(`Added "${info.name}" as background music`);
      return;
    }
    const clip = { id: uid(), path, info, thumbUrl: item.thumb, in: 0, out: info.duration, speed: 1, volume: 1, transition: null, kenburns: info.isImage };
    update((d) => {
      if (opts.index != null) d.clips.splice(opts.index, 0, clip);
      else d.clips.push(clip);
      if (d.clips.length === 1 && info.width && info.height && !opts.keepAspect) {
        d.aspect = info.height > info.width * 1.2 ? '9:16' : Math.abs(info.width - info.height) < 20 ? '1:1' : '16:9';
      }
    });
  }, [update, toast]);

  // ---------- editing ops ----------
  const lay = useMemo(() => layout(project.clips), [project.clips]);
  const splitAtPlayhead = useCallback(() => {
    const loc = locate(project.clips, time);
    if (!loc) return;
    const { clip, local } = loc;
    if (local - clip.in < 0.1 || clip.out - local < 0.1) return toast('Move the playhead inside a clip to split it.');
    update((d) => {
      const i = d.clips.findIndex((c) => c.id === clip.id);
      const a = d.clips[i];
      const b = { ...structuredClone(a), id: uid(), in: local };
      a.out = local;
      a.transition = null;
      d.clips.splice(i + 1, 0, b);
    });
  }, [project.clips, time, update, toast]);

  const deleteSelected = useCallback(() => {
    if (!sel) return;
    update((d) => {
      if (sel.kind === 'clip') d.clips = d.clips.filter((c) => c.id !== sel.id);
      if (sel.kind === 'text') d.texts = d.texts.filter((c) => c.id !== sel.id);
      if (sel.kind === 'music') d.music = d.music.filter((c) => c.id !== sel.id);
      if (sel.kind === 'cue') d.subtitles.cues = d.subtitles.cues.filter((c) => c.id !== sel.id);
    });
    setSel(null);
  }, [sel, update]);

  const duplicateSelected = useCallback(() => {
    if (sel?.kind !== 'clip') return;
    update((d) => {
      const i = d.clips.findIndex((c) => c.id === sel.id);
      if (i >= 0) d.clips.splice(i + 1, 0, { ...structuredClone(d.clips[i]), id: uid() });
    });
  }, [sel, update]);

  // ---------- AI operations on the timeline ----------
  const autoCutClip = useCallback(async (clipId, opts = {}) => {
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip?.info?.hasAudio) return toast('That clip has no audio to analyse.');
    const r = await call('media:speech', clip.path, { in: clip.in, out: clip.out, threshold: opts.threshold ?? -35, minSilence: opts.minSilence ?? 0.45, margin: opts.margin ?? 0.12 });
    if (r.segments.length <= 1 && Math.abs(r.keptDuration - r.originalDuration) < 0.3) return toast('No long silences found in that clip.');
    update((d) => {
      const i = d.clips.findIndex((c) => c.id === clipId);
      const base = d.clips[i];
      const parts = r.segments.map((s, k) => ({ ...structuredClone(base), id: uid(), in: s.start, out: s.end, transition: k === r.segments.length - 1 ? base.transition : null }));
      d.clips.splice(i, 1, ...parts);
    });
    toast(`Auto-cut: removed ${fmt(r.originalDuration - r.keptDuration)} of silence (${r.segments.length} pieces kept).`, 'success');
  }, [project.clips, update, toast]);

  const autoCutAll = useCallback(async (opts) => {
    const ids = project.clips.filter((c) => c.info?.hasAudio && !c.info?.isImage).map((c) => c.id);
    if (!ids.length) return toast('No clips with audio on the timeline.');
    for (const id of ids) await autoCutClip(id, opts);
  }, [project.clips, autoCutClip, toast]);

  const generateCaptions = useCallback(async (o) => {
    const targets = project.clips.map((c, i) => ({ c, start: lay.items[i].start })).filter(({ c }) => c.info?.hasAudio && !c.info?.isImage && !c.mute);
    if (!targets.length) return toast('Add a clip with speech first.');
    let all = [];
    // transcribe each distinct source range; merge consecutive pieces of the same file into one pass
    for (const { c, start } of targets) {
      const cues = await runJob(`Transcribing ${c.info.name}`, 'job:transcribe', c.path, { ...o, wordTimes: true, in: c.in, out: c.out });
      const at = (t) => +(start + t / (c.speed || 1)).toFixed(3);
      all = all.concat(cues.map((q) => ({ id: uid(), text: q.text, start: at(q.start), end: at(q.end),
        ...(q.words ? { words: q.words.map((w) => ({ text: w.text, start: at(w.start), end: at(w.end) })) } : {}) })));
    }
    update((d) => { d.subtitles.cues = all.sort((a, b) => a.start - b.start); d.subtitles.burn = true; });
    toast(`Generated ${all.length} captions — edit them in the Captions tab.`, 'success');
  }, [project.clips, lay, runJob, update, toast]);

  const removeBgClip = useCallback(async (clipId, background) => {
    const clip = project.clips.find((c) => c.id === clipId);
    if (!clip || clip.info?.isImage) return;
    const transparent = background.type === 'transparent';
    const out = `${stripExt(clip.path)}-nobg-${Date.now().toString(36)}.${transparent ? 'webm' : 'mp4'}`;
    await runJob('Removing background', 'job:removebg', clip.path, out, { background, start: clip.in, end: clip.out });
    const [item] = await importFiles([out]);
    if (item && !transparent) update((d) => { const c = d.clips.find((x) => x.id === clipId); Object.assign(c, { path: out, info: item.info, in: 0, out: item.info.duration }); });
    toast(transparent ? `Saved transparent video: ${baseName(out)}` : 'Background replaced on the timeline clip.', 'success', { label: 'Show file', fn: () => call('shell:show', out) });
  }, [project.clips, runJob, importFiles, update, toast]);

  // A found moment → a vertical 9:16 edit on the timeline (word-by-word captions + hook title) to finish by hand.
  const shortToTimeline = useCallback((m) => {
    if (!shorts?.file) return;
    const at = lay.total;
    const words = (shorts.words || []).filter((w) => w.start >= m.start - 0.01 && w.end <= m.end + 0.4)
      .map((w) => ({ text: w.text, start: +(at + w.start - m.start).toFixed(3), end: +(at + w.end - m.start).toFixed(3) }));
    const lines = [];
    for (const w of words) {
      const cur = lines[lines.length - 1];
      if (!cur || cur.words.length >= 3 || w.start - cur.words[cur.words.length - 1].end > 0.5 || /[.!?]$/.test(cur.words[cur.words.length - 1].text)) lines.push({ words: [w] });
      else cur.words.push(w);
    }
    update((d) => {
      if (!d.clips.length) { d.aspect = '9:16'; d.fit = 'fill'; d.subtitles.style = { ...d.subtitles.style, size: Math.max(d.subtitles.style?.size || 0, 80) }; }
      d.clips.push({ id: uid(), path: shorts.file, info: shorts.info, in: m.start, out: m.end, speed: 1, volume: 1, transition: null, enhance: true });
      d.subtitles.cues.push(...lines.map((l) => ({ id: uid(), text: l.words.map((w) => w.text).join(' '), start: l.words[0].start, end: l.words[l.words.length - 1].end, words: l.words })));
      d.subtitles.cues.sort((a, b) => a.start - b.start);
      d.subtitles.burn = true;
      d.subtitles.style = { ...d.subtitles.style, karaoke: d.subtitles.style?.karaoke || 'fire' };
      d.texts.push({ id: uid(), text: m.title, style: 'hook', position: 'top', start: +at.toFixed(2), end: +(at + 3.5).toFixed(2), animation: 'pop' });
    });
    setTab('media');
    setTime(at);
    toast('Moment added to the timeline as a vertical edit with animated captions.', 'success');
  }, [shorts, lay.total, update, toast]);

  // ---------- project files ----------
  const saveProject = useCallback(async (as = false) => {
    let f = projectFile;
    if (!f || as) f = await call('dialog:save', { defaultPath: `${project.name || 'Project'}.mabrig`, filters: [{ name: 'Mabrig project', extensions: ['mabrig'] }] });
    if (!f) return;
    await call('project:save', f, project);
    setProjectFile(f);
    toast(`Saved ${baseName(f)}`, 'success');
  }, [project, projectFile, toast]);
  const openProject = useCallback(async () => {
    const [f] = await call('dialog:open', { multi: false, filters: [{ name: 'Mabrig project', extensions: ['mabrig'] }] });
    if (!f) return;
    const p = await call('project:load', f);
    hist.current = { past: [], future: [] };
    setProject({ ...newProject(), ...p });
    setProjectFile(f);
    setSel(null); setTime(0);
  }, []);
  const newProj = () => {
    if (project.clips.length && !confirm('Start a new project? Unsaved changes will be lost.')) return;
    hist.current = { past: [], future: [] };
    setProject(newProject()); setProjectFile(null); setSel(null); setTime(0);
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); setPlaying((p) => !p); }
      else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
      else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); saveProject(e.shiftKey); }
      else if ((e.ctrlKey || e.metaKey) && k === 'e') { e.preventDefault(); setShowExport(true); }
      else if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); duplicateSelected(); }
      else if (k === 's') splitAtPlayhead();
      else if (k === 'delete' || k === 'backspace') deleteSelected();
      else if (k === 'arrowleft') setTime((t) => Math.max(0, t - (e.shiftKey ? 1 : 1 / 30)));
      else if (k === 'arrowright') setTime((t) => Math.min(lay.total, t + (e.shiftKey ? 1 : 1 / 30)));
      else if (k === 'home') setTime(0);
      else if (k === 'end') setTime(lay.total);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, saveProject, splitAtPlayhead, deleteSelected, duplicateSelected, lay.total]);

  // drag & drop from Explorer
  const onDrop = async (e) => {
    e.preventDefault();
    const paths = [...e.dataTransfer.files].map((f) => bridge?.pathForFile(f)).filter(Boolean);
    if (paths.length) { const items = await importFiles(paths); if (!project.clips.length) items.filter((i) => i.info.type !== 'audio').forEach((i) => addToTimeline(i)); }
  };

  const ctx = {
    project, update, undo, redo, sel, setSel, time, setTime, playing, setPlaying, lay,
    runJob, toast, importFiles, addToTimeline, splitAtPlayhead, deleteSelected, duplicateSelected,
    autoCutClip, autoCutAll, generateCaptions, removeBgClip, setShowExport, jobs,
    shorts, setShorts, shortToTimeline,
  };
  const Panel = { shorts: ShortsPanel, generate: GeneratePanel, voice: VoicePanel, media: MediaPanel, text: TextPanel, audio: AudioPanel, captions: CaptionsPanel, looks: LooksPanel, ai: AIPanel, record: RecordPanel, tools: ToolsPanel }[tab];

  return (
    <Ctx.Provider value={ctx}>
      <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <header className="topbar">
          <div className="brand"><span className="flame">▲</span><b>MABRIG</b> AI VIDEO SUITE</div>
          <div className="menu">
            <button onClick={newProj}>New</button>
            <button onClick={openProject}>Open</button>
            <button onClick={() => saveProject(false)}>Save</button>
            <button onClick={undo} title="Undo (Ctrl+Z)"><Icon n="undo" /></button>
            <button onClick={redo} title="Redo (Ctrl+Y)"><Icon n="redo" /></button>
          </div>
          <input className="projname" value={project.name} onChange={(e) => update((d) => { d.name = e.target.value; }, false)} />
          <div className="spacer" />
          <span className="muted small">{ASPECTS[project.aspect]?.label} · {fmt(lay.total)}</span>
          <button className="primary" onClick={() => setShowExport(true)} disabled={!project.clips.length}><Icon n="export" /> Export</button>
        </header>

        <nav className="tabs">
          {TABS.map(([id, label, icon]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}><Icon n={icon} /><span>{label}</span></button>
          ))}
        </nav>
        <aside className="panel"><Panel /></aside>
        <main className="stage">{tab === 'shorts' ? <ShortsBoard /> : <Preview />}</main>
        <aside className="inspector"><Inspector /></aside>
        <section className="timeline-wrap"><Timeline /></section>

        {showExport && <ExportDialog onClose={() => setShowExport(false)} />}

        <div className="jobs">
          {Object.entries(jobs).map(([id, j]) => (
            <div key={id} className="job">
              <div className="row"><span>{j.label}</span><span>{Math.round((j.p || 0) * 100)}%</span><button className="link" onClick={() => cancelJob(id)}>Cancel</button></div>
              <div className="bar"><i style={{ width: `${(j.p || 0) * 100}%` }} /></div>
              {j.msg && <div className="muted small jobmsg">{j.msg}</div>}
            </div>
          ))}
        </div>
        <div className="toasts">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              <span>{t.msg}</span>
              {t.action && <button className="link" onClick={t.action.fn}>{t.action.label}</button>}
            </div>
          ))}
        </div>
      </div>
    </Ctx.Provider>
  );
}

export { clipDuration };
