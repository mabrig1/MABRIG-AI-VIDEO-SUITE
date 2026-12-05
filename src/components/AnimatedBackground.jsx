import React,{useEffect,useRef,useState} from 'react';
import {TEMPLATES,paintTemplate,makeTemplateFrames,LOOP_SECONDS} from '../lib/holographic.js';
import {useApp} from '../App.jsx';
import {call} from '../lib/api.js';

export default function AnimatedBackground({clip,disabled,onApply}){
  const {runJob,toast}=useApp();
  const [id,setId]=useState(TEMPLATES[0].id),[brand,setBrand]=useState(true),[progress,setProgress]=useState(null);
  const canvas=useRef(null);
  useEffect(()=>{
    const el=canvas.current;if(!el)return;
    let req;const start=performance.now(),ctx=el.getContext('2d',{alpha:false});
    const tick=now=>{paintTemplate(ctx,el.width,el.height,(now-start)/1000,id,brand);req=requestAnimationFrame(tick);};
    req=requestAnimationFrame(tick);return()=>cancelAnimationFrame(req);
  },[id,brand,clip.id]);
  const apply=async()=>{
    if(disabled||progress!==null)return;
    setProgress(0);
    try{
      const frames=await makeTemplateFrames(id,clip.info?.width,clip.info?.height,brand,p=>setProgress(Math.round(p*100)));
      const path=await runJob('Encoding animated background','job:template',id,frames);
      await onApply({type:'video',video:path});
    }catch(e){toast(e.message,'error');}finally{setProgress(null);}
  };
  const portrait=clip.info?.height>clip.info?.width;
  return <div className="card" style={{marginTop:8}}>
    <h4>Animated background studio</h4>
    <select aria-label="Animation template" value={id} disabled={disabled||progress!==null} onChange={e=>setId(e.target.value)} style={{width:'100%'}}>
      {TEMPLATES.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
    <canvas ref={canvas} width={portrait?270:480} height={portrait?480:270} aria-label="Animated template preview" style={{display:'block',width:'100%',maxHeight:240,objectFit:'contain',background:'#020817',border:'1px solid #254b80',borderRadius:8,margin:'10px 0'}} />
    <label className="check"><input type="checkbox" checked={brand} disabled={disabled||progress!==null} onChange={e=>setBrand(e.target.checked)}/> MABRIG TECHNOLOGIES wordmark</label>
    <p className="muted small">{LOOP_SECONDS}-second repeating motion · local rendering · no AI credits. The original audio is retained.</p>
    <button className="primary wide" disabled={disabled||progress!==null} onClick={apply}>{progress===null?'Remove & replace with animation':progress<100?'Drawing animation '+progress+'%':'Encoding / replacing…'}</button>
  </div>;
}
