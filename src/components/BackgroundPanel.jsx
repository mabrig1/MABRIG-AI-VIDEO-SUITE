import React,{useState,useEffect} from 'react';
import {useApp} from '../App.jsx';
import {call,baseName} from '../lib/api.js';
import {BackgroundControls} from './Inspector.jsx';

export default function BackgroundPanel(){
  const {project,sel,setSel,runJob,toast,importFiles,addToTimeline,jobs}=useApp();
  const clips=project.clips.filter(c=>!c.info?.isImage&&c.info?.hasVideo);
  const clip=clips.find(c=>sel?.kind==='clip'&&sel.id===c.id)||clips[0];
  const [ready,setReady]=useState(null),[busy,setBusy]=useState(false);
  const active=Object.keys(jobs).length>0;
  useEffect(()=>{let alive=true;call('models:status').then(s=>{if(alive)setReady(!!s.rvm)}).catch(()=>{if(alive)setReady(null)});return()=>{alive=false};},[]);
  const install=async()=>{setBusy(true);try{await runJob('Downloading background removal model','job:installRvm');setReady(true);toast('Background removal is ready','success');}catch{}finally{setBusy(false);}};
  const add=async()=>{try{const paths=await call('dialog:open',{multi:false,filters:[{name:'Video',extensions:['mp4','mov','mkv','webm','avi','m4v']}]});if(!paths.length)return;const items=await importFiles(paths);if(items[0]?.info?.hasVideo&&!items[0].info.isImage)addToTimeline(items[0]);}catch(e){toast(e.message,'error');}};
  return <div className="background-panel">
    <h3>Remove &amp; Replace Background</h3>
    <p className="muted small">AI isolates the person in your video. Choose a branded animated studio, your own image or video, a solid colour, blur or a transparent export.</p>
    <div className="card">
      <h4>1. Select a video</h4>
      {clip?<select aria-label="Video to remove background from" value={clip.id} disabled={active||busy} onChange={e=>setSel({kind:'clip',id:e.target.value})} style={{width:'100%'}}>{clips.map(c=><option key={c.id} value={c.id}>{baseName(c.path)}</option>)}</select>:<p className="muted small">Import a video to begin.</p>}
      <button className="wide" disabled={active||busy} onClick={add} style={{marginTop:8}}>Import video</button>
    </div>
    <div className="card">
      <h4>2. Background removal AI</h4>
      {ready===true?<p className="ok small">AI model ready</p>:<><p className="muted small">Free one-time local AI model download (15 MB).</p><button className="wide" disabled={busy||active} onClick={install}>{busy?'Downloading…':'Get background removal model'}</button></>}
    </div>
    <div className="card">
      <h4>3. Choose replacement</h4>
      {clip?<BackgroundControls key={clip.id} c={clip} disabled={active||busy||ready!==true}/>:<p className="muted small">Select a video first.</p>}
    </div>
  </div>;
}
