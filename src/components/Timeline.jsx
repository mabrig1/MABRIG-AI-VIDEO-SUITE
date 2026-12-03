import React, { useEffect, useRef, useState } from 'react';
import { fmt } from '@engine/timeline.js';
import { mediaUrl } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';

const HEAD = 92;

export default function Timeline() {
  const { project, update, sel, setSel, time, setTime, lay, splitAtPlayhead, deleteSelected, addToTimeline, setPlaying } = useApp();
  const [pps, setPps] = useState(40); // pixels per second
  const [dropAt, setDropAt] = useState(null);
  const scroller = useRef(null);
  const drag = useRef(null);
  const total = Math.max(lay.total, ...project.texts.map((t) => t.end || 0), ...project.music.map((m) => (m.start || 0) + ((m.out ?? 0) - (m.in || 0))), 10);
  const width = total * pps + 300;

  // fit timeline to view when the first clip arrives
  const fitted = useRef(false);
  useEffect(() => {
    if (!fitted.current && lay.total > 0 && scroller.current) {
      fitted.current = true;
      setPps(Math.max(4, Math.min(160, (scroller.current.clientWidth - HEAD - 80) / lay.total)));
    }
  }, [lay.total]);

  // follow the playhead while playing
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    const x = HEAD + time * pps;
    if (x > s.scrollLeft + s.clientWidth - 60 || x < s.scrollLeft + HEAD) s.scrollLeft = Math.max(0, x - HEAD - 40);
  }, [time, pps]);

  const xToTime = (clientX) => {
    const r = scroller.current.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + scroller.current.scrollLeft - HEAD) / pps);
  };

  // ---------- generic pointer dragging ----------
  const startDrag = (e, d) => {
    e.stopPropagation();
    e.preventDefault();
    drag.current = { ...d, x0: e.clientX, moved: false };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dt = (e.clientX - d.x0) / pps;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
    const first = !d.moved;
    d.moved = true;
    if (d.kind === 'playhead') { setTime(Math.min(lay.total, xToTime(e.clientX))); return; }
    if (d.kind === 'clip-move') { setDropAt(xToTime(e.clientX)); return; }
    update((p) => {
      if (d.kind === 'clip-trim') {
        const c = p.clips.find((x) => x.id === d.id);
        if (!c) return;
        const sp = c.speed || 1;
        const max = c.info?.isImage ? 3600 : c.info?.duration ?? c.out;
        if (d.edge === 'l' && !c.info?.isImage) c.in = +Math.min(Math.max(0, d.o.in + dt * sp), c.out - 0.1).toFixed(3);
        else c.out = +Math.min(Math.max(c.in + 0.1, d.o.out + dt * sp), max).toFixed(3);
      } else {
        const arr = d.kind.startsWith('text') ? p.texts : d.kind.startsWith('cue') ? p.subtitles.cues : p.music;
        const it = arr.find((x) => x.id === d.id);
        if (!it) return;
        if (d.kind.endsWith('move')) {
          const len = (d.o.end ?? 0) - d.o.start;
          it.start = +Math.max(0, d.o.start + dt).toFixed(3);
          if (it.end != null) it.end = +(it.start + len).toFixed(3);
        } else if (d.edge === 'l') it.start = +Math.min(Math.max(0, d.o.start + dt), it.end - 0.2).toFixed(3);
        else it.end = +Math.max(it.start + 0.2, d.o.end + dt).toFixed(3);
      }
    }, first);
  };
  const onUp = (e) => {
    window.removeEventListener('pointermove', onMove);
    const d = drag.current;
    drag.current = null;
    setDropAt(null);
    if (!d) return;
    if (!d.moved) { if (d.select) setSel(d.select); if (d.kind === 'playhead') setTime(Math.min(lay.total, xToTime(e.clientX))); return; }
    if (d.kind === 'clip-move') {
      const t = xToTime(e.clientX);
      update((p) => {
        const from = p.clips.findIndex((c) => c.id === d.id);
        if (from < 0) return;
        const [c] = p.clips.splice(from, 1);
        let to = lay.items.filter((it, i) => i !== from && it.start + it.dur / 2 < t).length;
        p.clips.splice(Math.min(to, p.clips.length), 0, c);
      });
    }
  };

  const onLibDrop = (e) => {
    const raw = e.dataTransfer.getData('mabrig/lib');
    if (!raw) return;
    e.preventDefault();
    const item = JSON.parse(raw);
    const t = xToTime(e.clientX);
    if (item.info.type === 'audio') addToTimeline(item, { at: +t.toFixed(2) });
    else addToTimeline(item, { index: lay.items.filter((it) => it.start + it.dur / 2 < t).length });
  };

  // ruler ticks
  const step = pps > 80 ? 1 : pps > 30 ? 2 : pps > 12 ? 5 : pps > 5 ? 10 : 30;
  const ticks = [];
  for (let s = 0; s <= total + 5; s += step) ticks.push(s);
  const isSel = (kind, id) => sel?.kind === kind && sel?.id === id;

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <button onClick={splitAtPlayhead} title="Split (S)"><Icon n="split" /></button>
        <button onClick={deleteSelected} disabled={!sel} title="Delete (Del)"><Icon n="trash" /></button>
        <span className="muted small">Drag clips to reorder · drag edges to trim · drop media here</span>
        <div className="spacer" />
        <button onClick={() => setPps((p) => Math.max(2, p / 1.4))} title="Zoom out"><Icon n="zoomout" /></button>
        <input type="range" min="2" max="200" value={pps} onChange={(e) => setPps(+e.target.value)} />
        <button onClick={() => setPps((p) => Math.min(250, p * 1.4))} title="Zoom in"><Icon n="zoomin" /></button>
      </div>
      <div className="tl-scroll" ref={scroller} onDragOver={(e) => e.preventDefault()} onDrop={onLibDrop}>
        <div className="tl-inner" style={{ width }}>
          <div className="tl-row ruler" onPointerDown={(e) => { setPlaying(false); startDrag(e, { kind: 'playhead' }); setTime(Math.min(lay.total, xToTime(e.clientX))); }}>
            <div className="tl-head" />
            {ticks.map((s) => <span key={s} className="tick" style={{ left: HEAD + s * pps }}>{fmt(s).slice(0, 5)}</span>)}
          </div>

          <Track label="Text">
            {project.texts.map((t) => (
              <Block key={t.id} cls="text" sel={isSel('text', t.id)} left={t.start * pps} w={(t.end - t.start) * pps}
                onBody={(e) => startDrag(e, { kind: 'text-move', id: t.id, o: { ...t }, select: { kind: 'text', id: t.id } })}
                onL={(e) => startDrag(e, { kind: 'text-trim', edge: 'l', id: t.id, o: { ...t } })}
                onR={(e) => startDrag(e, { kind: 'text-trim', edge: 'r', id: t.id, o: { ...t } })}>
                {t.text}
              </Block>
            ))}
          </Track>

          <Track label="Video" tall>
            {project.clips.map((c, i) => {
              const it = lay.items[i];
              return (
                <Block key={c.id} cls={`clip ${c.info?.type}`} sel={isSel('clip', c.id)} left={it.start * pps} w={it.dur * pps}
                  style={c.thumbUrl || c.info?.isImage ? { backgroundImage: `url("${mediaUrl(c.info?.isImage ? c.path : c.thumbUrl)}")` } : undefined}
                  onBody={(e) => startDrag(e, { kind: 'clip-move', id: c.id, select: { kind: 'clip', id: c.id } })}
                  onL={(e) => startDrag(e, { kind: 'clip-trim', edge: 'l', id: c.id, o: { ...c } })}
                  onR={(e) => startDrag(e, { kind: 'clip-trim', edge: 'r', id: c.id, o: { ...c } })}>
                  <b>{c.info?.name}</b>
                  <span>{fmt(it.dur)}{c.speed && c.speed !== 1 ? ` · ${c.speed}x` : ''}{c.enhance ? ' · 🎙' : ''}{c.mute ? ' · 🔇' : ''}</span>
                  {c.transition?.type && c.transition.type !== 'none' && i < project.clips.length - 1 && <i className="tr-badge" title={c.transition.type}>⧓</i>}
                </Block>
              );
            })}
            {dropAt != null && <i className="drop-marker" style={{ left: HEAD + dropAt * pps }} />}
          </Track>

          <Track label="Captions">
            {project.subtitles.cues.map((q) => (
              <Block key={q.id} cls="cue" sel={isSel('cue', q.id)} left={q.start * pps} w={(q.end - q.start) * pps}
                onBody={(e) => startDrag(e, { kind: 'cue-move', id: q.id, o: { ...q }, select: { kind: 'cue', id: q.id } })}
                onL={(e) => startDrag(e, { kind: 'cue-trim', edge: 'l', id: q.id, o: { ...q } })}
                onR={(e) => startDrag(e, { kind: 'cue-trim', edge: 'r', id: q.id, o: { ...q } })}>
                {q.text}
              </Block>
            ))}
          </Track>

          <Track label="Music / Voice">
            {project.music.map((m) => {
              const len = (m.out ?? m.info?.duration ?? 0) - (m.in || 0);
              return (
                <Block key={m.id} cls={m.voice ? 'music voice' : 'music'} sel={isSel('music', m.id)} left={(m.start || 0) * pps} w={len * pps}
                  onBody={(e) => startDrag(e, { kind: 'music-move', id: m.id, o: { start: m.start || 0 }, select: { kind: 'music', id: m.id } })}>
                  {m.voice ? '🎙' : '♪'} {m.info?.name}
                </Block>
              );
            })}
          </Track>

          <div className="playhead" style={{ left: HEAD + time * pps }} onPointerDown={(e) => { setPlaying(false); startDrag(e, { kind: 'playhead' }); }} />
        </div>
      </div>
    </div>
  );
}

function Track({ label, tall, children }) {
  return (
    <div className={`tl-row track ${tall ? 'tall' : ''}`}>
      <div className="tl-head">{label}</div>
      <div className="tl-lane">{children}</div>
    </div>
  );
}

function Block({ cls, sel, left, w, style, onBody, onL, onR, children }) {
  return (
    <div className={`blk ${cls} ${sel ? 'sel' : ''}`} style={{ left, width: Math.max(6, w), ...style }} onPointerDown={onBody}>
      {onL && <i className="h l" onPointerDown={onL} />}
      <div className="blk-body">{children}</div>
      {onR && <i className="h r" onPointerDown={onR} />}
    </div>
  );
}
