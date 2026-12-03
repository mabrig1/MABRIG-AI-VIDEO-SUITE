import React, { useState } from 'react';
import { EXPORT_PRESETS, ASPECTS } from '@engine/looks.js';
import { fmt } from '@engine/timeline.js';
import { call, baseName } from '../lib/api.js';
import { useApp } from '../App.jsx';
import { Field, Check, Sel } from './Inspector.jsx';
import { Icon } from './Icon.jsx';

export default function ExportDialog({ onClose }) {
  const { project, lay, runJob, toast } = useApp();
  const [preset, setPreset] = useState('high');
  const [gpu, setGpu] = useState(false);
  const [state, setState] = useState('setup');
  const [out, setOut] = useState(null);
  const asp = ASPECTS[project.aspect];
  const pr = EXPORT_PRESETS[preset];
  const W = Math.round((asp.w * pr.scale) / 2) * 2, H = Math.round((asp.h * pr.scale) / 2) * 2;

  const go = async () => {
    const safe = (project.name || 'video').replace(/[^\w\- ]+/g, '').trim() || 'video';
    const file = await call('dialog:save', { defaultPath: `${safe}.mp4`, filters: [{ name: 'MP4 video', extensions: ['mp4'] }] });
    if (!file) return;
    setState('rendering');
    try {
      await runJob(`Exporting ${baseName(file)}`, 'job:render', project, file, { preset, gpu });
      setOut(file);
      setState('done');
    } catch {
      setState('setup');
    }
  };

  return (
    <div className="modal-back" onClick={state !== 'rendering' ? onClose : undefined}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Export video</h2>
        {state === 'setup' && <>
          <Field label="Quality"><Sel value={preset} onChange={setPreset} options={EXPORT_PRESETS} /></Field>
          <p className="muted">{asp.label} · {W}×{H} · {project.fps} fps · H.264 MP4 · {fmt(lay.total)}</p>
          <Check label="Use NVIDIA GPU encoder (faster, needs a GeForce/RTX card)" checked={gpu} onChange={setGpu} />
          {project.clips.some((c) => c.enhance) && <p className="small">🎙 Voice enhancement is on for some clips.</p>}
          {project.subtitles.burn && project.subtitles.cues.length > 0 && <p className="small">💬 {project.subtitles.cues.length} captions will be burned in.</p>}
          <div className="row gap end">
            <button onClick={onClose}>Cancel</button>
            <button className="primary" onClick={go}><Icon n="export" /> Choose location & export</button>
          </div>
        </>}
        {state === 'rendering' && <p>Rendering… you can follow progress at the bottom right. Large projects take a while — keep the app open.</p>}
        {state === 'done' && <>
          <p>✅ Export finished: <b>{baseName(out)}</b></p>
          <div className="row gap end">
            <button onClick={() => call('shell:show', out)}>Show in folder</button>
            <button onClick={() => call('shell:open', out)}>Play</button>
            <button className="primary" onClick={() => { toast('Export complete', 'success'); onClose(); }}>Done</button>
          </div>
        </>}
      </div>
    </div>
  );
}
