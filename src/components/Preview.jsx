import React, { useEffect, useRef, useState } from 'react';
import { locate, fmt } from '@engine/timeline.js';
import { LOOKS, ASPECTS, TEXT_STYLES } from '@engine/looks.js';
import { KARAOKE_STYLES, cueWordsMatch, activeWord } from '@engine/karaoke.js';
import { mediaUrl, call } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Icon } from './Icon.jsx';

export default function Preview() {
  const { project, time, setTime, playing, setPlaying, lay, splitAtPlayhead, runJob, toast } = useApp();
  const vref = useRef(null);
  const boxRef = useRef(null);
  const musicRefs = useRef({});
  const [boxH, setBoxH] = useState(400);
  const asp = ASPECTS[project.aspect] || ASPECTS['16:9'];
  const loc = locate(project.clips, time);
  const clip = loc?.clip;
  const isImg = clip?.info?.isImage;
  const st = useRef({});
  st.current = { project, lay };

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setBoxH(e.contentRect.height));
    if (boxRef.current) ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, []);

  const setVideo = (c, local, play) => {
    const v = vref.current;
    if (!v || !c || c.info?.isImage) { v?.pause(); return; }
    const url = mediaUrl(c.path);
    const apply = () => {
      if (Math.abs(v.currentTime - local) > 0.05) v.currentTime = local;
      v.playbackRate = c.speed || 1;
      v.muted = !!c.mute;
      v.volume = Math.min(1, c.volume ?? 1);
      if (play) v.play().catch(() => {});
    };
    if (v.dataset.src !== url) {
      v.dataset.src = url;
      v.src = url;
      v.addEventListener('loadedmetadata', apply, { once: true });
    } else if (v.readyState >= 1) apply();
  };

  // scrubbing / paused: show the frame under the playhead
  useEffect(() => { if (!playing && loc) setVideo(clip, loc.local, false); }, [time, playing, project.clips]); // eslint-disable-line

  // playback clock
  useEffect(() => {
    if (!playing) {
      vref.current?.pause();
      Object.values(musicRefs.current).forEach((a) => a?.pause());
      return;
    }
    if (!st.current.project.clips.length) { setPlaying(false); return; }
    let raf;
    let t = time >= lay.total - 0.05 ? 0 : time;
    let last = performance.now();
    let idx = -1;
    const tick = (now) => {
      const { project: p, lay: L } = st.current;
      t += (now - last) / 1000;
      last = now;
      if (t >= L.total) { setTime(L.total); setPlaying(false); return; }
      const l = locate(p.clips, t);
      if (l) {
        if (l.index !== idx) { idx = l.index; setVideo(l.clip, l.local, true); }
        else if (!l.clip.info?.isImage) {
          const v = vref.current;
          if (v && Math.abs(v.currentTime - l.local) > 0.35) v.currentTime = l.local;
        }
      }
      for (const m of p.music) {
        const a = musicRefs.current[m.id];
        if (!a) continue;
        const len = (m.out ?? m.info?.duration ?? 0) - (m.in || 0);
        const inside = t >= (m.start || 0) && t < (m.start || 0) + len;
        a.volume = Math.min(1, m.volume ?? 0.35);
        if (inside && a.paused) { a.currentTime = (m.in || 0) + t - (m.start || 0); a.play().catch(() => {}); }
        else if (!inside && !a.paused) a.pause();
      }
      setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]); // eslint-disable-line

  const look = LOOKS[clip?.look || project.look] || LOOKS.none;
  const k = boxH / asp.h; // px per canvas px
  const fit = clip?.fit || project.fit;
  const bar = project.letterbox || LOOKS[project.look]?.letterbox ? Math.max(0, (asp.h - asp.w / 2.39) / 2) * k : 0;
  const texts = project.texts.filter((t) => time >= t.start && time <= t.end);
  const cue = project.subtitles.cues.find((c) => time >= c.start && time <= c.end);
  const kar = project.subtitles.style?.karaoke ? KARAOKE_STYLES[project.subtitles.style.karaoke] : null;
  const subSize = (project.subtitles.style?.size || (kar ? 72 : 56)) * Math.min(asp.w, asp.h) / 1080 * k;
  const fadeOp = project.fadeIn && time < project.fadeIn ? time / project.fadeIn
    : project.fadeOut && time > lay.total - project.fadeOut ? Math.max(0, (lay.total - time) / project.fadeOut) : 1;

  const renderPreview = async () => {
    try {
      const out = await runJob('Rendering exact preview', 'job:preview', project);
      await call('shell:open', out);
    } catch { /* toast already shown */ }
  };

  return (
    <div className="preview">
      <div className="canvas-area">
        <div ref={boxRef} className="canvas" style={{ aspectRatio: `${asp.w} / ${asp.h}`, background: project.background || '#000' }}>
          {fit === 'blur' && clip && (
            isImg ? <img className="media bgblur" src={mediaUrl(clip.path)} alt="" />
              : <div className="media bgblur fallback" />
          )}
          <video ref={vref} className="media" style={{ display: isImg || !clip ? 'none' : 'block', objectFit: fit === 'fill' ? 'cover' : 'contain', filter: look.css, opacity: fadeOp }} playsInline />
          {isImg && <img className={`media ${clip.kenburns && playing ? 'ken' : ''}`} src={mediaUrl(clip.path)} alt="" style={{ objectFit: fit === 'fill' || clip.kenburns ? 'cover' : 'contain', filter: look.css, opacity: fadeOp, animationDuration: `${loc.dur}s` }} />}
          {!clip && <div className="empty">Import media and add it to the timeline<br /><span className="muted">or drag files from Explorer anywhere into this window</span></div>}
          {bar > 0 && <><i className="lbar" style={{ top: 0, height: bar }} /><i className="lbar" style={{ bottom: 0, height: bar }} /></>}
          {texts.map((t) => {
            const s = TEXT_STYLES[t.style] || TEXT_STYLES.title;
            const size = (t.size || s.size) * Math.min(asp.w, asp.h) / 1080 * k;
            return (
              <div key={t.id} className={`ovl pos-${t.position || 'center'} font-${s.font}`} style={{
                fontSize: size, color: t.color || s.color,
                background: (t.box ?? s.box) ? (t.boxColor || s.boxColor) + 'E6' : 'transparent',
                padding: (t.box ?? s.box) ? `${size * 0.2}px ${size * 0.35}px` : 0,
                textShadow: s.shadow ? `0 ${size * 0.04}px ${size * 0.08}px rgba(0,0,0,.7)` : 'none',
              }}>{t.text}</div>
            );
          })}
          {cue && project.subtitles.burn && kar && (
            <div className="subtitle kar" style={{ fontSize: subSize, bottom: `${(asp.w < asp.h ? 22 : 7)}%`, color: kar.color, WebkitTextStroke: `${Math.max(1, subSize / 14)}px #000` }}>
              {cueWordsMatch(cue) ? (() => {
                const a = activeWord(cue, time);
                return cue.words.map((w, i) => (
                  <span key={i} className={i === a ? 'on' : ''} style={i === a ? { color: kar.active, background: kar.activeBox || 'transparent', transform: `scale(${kar.pop})` } : undefined}>
                    {kar.uppercase ? w.text.toUpperCase() : w.text}
                  </span>
                ));
              })() : (kar.uppercase ? cue.text.toUpperCase() : cue.text)}
            </div>
          )}
          {cue && project.subtitles.burn && !kar && (
            <div className="subtitle" style={{ fontSize: subSize, bottom: `${(asp.w < asp.h ? 22 : 7)}%`, color: project.subtitles.style?.color || '#fff',
              background: project.subtitles.style?.box !== false ? 'rgba(0,0,0,.75)' : 'transparent' }}>
              {project.subtitles.style?.uppercase ? cue.text.toUpperCase() : cue.text}
            </div>
          )}
          {project.watermark?.path && <img className={`wm wm-${project.watermark.position || 'tr'}`} src={mediaUrl(project.watermark.path)} alt="" style={{ width: `${(project.watermark.scale || 0.12) * 100}%`, opacity: project.watermark.opacity ?? 0.85 }} />}
        </div>
        {project.music.map((m) => <audio key={m.id} ref={(el) => (musicRefs.current[m.id] = el)} src={mediaUrl(m.path)} preload="auto" />)}
      </div>
      <div className="transport">
        <button onClick={() => setTime(0)} title="Start (Home)"><Icon n="start" /></button>
        <button className="play" onClick={() => setPlaying((p) => !p)} title="Play / Pause (Space)"><Icon n={playing ? 'pause' : 'play'} size={18} /></button>
        <button onClick={() => setTime(lay.total)} title="End"><Icon n="end" /></button>
        <span className="tc">{fmt(time)} <span className="muted">/ {fmt(lay.total)}</span></span>
        <div className="spacer" />
        <button onClick={splitAtPlayhead} title="Split at playhead (S)"><Icon n="split" /> Split</button>
        <button onClick={renderPreview} disabled={!project.clips.length} title="Render an exact preview with transitions & effects"><Icon n="eye" /> Exact preview</button>
        <button className="link" onClick={() => toast('Live preview shows cuts, looks, text and captions. Transitions, blur-fill, Ken Burns timing and audio ducking are exact in "Exact preview" and Export.')}>?</button>
      </div>
    </div>
  );
}
