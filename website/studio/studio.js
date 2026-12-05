import {TEMPLATES,paintTemplate} from './holographic.js';
const $=id=>document.getElementById(id);
const v=$('input'),out=$('output'),ctx=out.getContext('2d',{alpha:false});
const fg=document.createElement('canvas'),fc=fg.getContext('2d');
const mask=document.createElement('canvas'),mc=mask.getContext('2d');
const segInput=document.createElement('canvas'),sc=segInput.getContext('2d',{alpha:false});
let segmenter=null,loading=null,sourceURL=null,bgURL=null,bg=null,resultURL=null,job=null,ac=null,audioSource=null,audioDest=null,monitor=null,lastStamp=-1,lastFrame=-1,hasMask=false,maskData=null,sourceReady=false;
let customReady=false,sourceGeneration=0,bgGeneration=0,frameError=false;
const BASE='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const MODEL='https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const fmt=t=>Math.floor((t||0)/60)+':'+String(Math.floor((t||0)%60)).padStart(2,'0');
const status=t=>{$('status').textContent=t;};
function error(e){$('error').hidden=false;$('error').textContent=e?.message||String(e);}
function clearError(){$('error').hidden=true;frameError=false;}
const options=TEMPLATES.map(t=>new Option(t.name,t.id));options.forEach(o=>$('template').add(o));
const types=[['video/mp4;codecs=avc1.42001f,mp4a.40.2','MP4'],['video/mp4','MP4 (browser default)'],['video/webm;codecs=vp9,opus','WebM VP9'],['video/webm;codecs=vp8,opus','WebM VP8'],['video/webm','WebM']].filter(([m])=>typeof MediaRecorder!=='undefined'&&MediaRecorder.isTypeSupported(m));
types.forEach(([m,n])=>$('format').add(new Option(n,m)));
function refresh(){
  const mode=$('mode').value,needsCustom=['image','video'].includes(mode),busy=!!job;
  $('templateOptions').hidden=mode!=='template';$('customLabel').hidden=!needsCustom;$('colorLabel').hidden=mode!=='color';
  $('custom').accept=mode==='image'?'image/*':'video/*';
  $('export').disabled=busy||!sourceReady||!Number.isFinite(v.duration)||v.duration>180||!types.length||!out.captureStream||(!segmenter&&mode!=='original')||(needsCustom&&!customReady)||frameError;
  $('play').disabled=busy||!sourceReady;$('seek').disabled=busy||!sourceReady;
  for(const id of ['source','mode','template','brand','custom','color','soft','quality','format','loadAI'])$(id).disabled=busy||(id==='loadAI'&&!!loading);
  $('cancel').hidden=!busy;
}
async function loadAI(){
  if(segmenter)return segmenter;if(loading)return loading;
  loading=(async()=>{
    clearError();$('aiInfo').textContent='Downloading AI runtime and model…';refresh();
    const {FilesetResolver,ImageSegmenter}=await import(BASE+'/vision_bundle.mjs');
    const vision=await FilesetResolver.forVisionTasks(BASE+'/wasm');
    segmenter=await ImageSegmenter.createFromOptions(vision,{baseOptions:{modelAssetPath:MODEL,delegate:'CPU'},runningMode:'VIDEO',outputCategoryMask:false,outputConfidenceMasks:true});
    $('aiInfo').textContent='AI ready · local person segmentation';lastFrame=-1;hasMask=false;status('AI ready. Preview and export your replacement.');
    return segmenter;
  })();
  try{return await loading;}catch(e){$('aiInfo').textContent='AI download failed. Check your connection and retry.';error(e);throw e;}finally{loading=null;refresh();}
}
$('loadAI').onclick=()=>loadAI().catch(()=>{});
function resize(){
  const cap=Number($('quality').value),ratio=v.videoWidth&&v.videoHeight?v.videoWidth/v.videoHeight:16/9,even=x=>Math.max(2,Math.round(x/2)*2);
  const w=ratio>=1?even(Math.min(v.videoWidth||1280,cap*16/9)):even(Math.min(v.videoWidth||720,cap));
  const h=even(w/ratio);const scale=Math.min(1,(cap*16/9)/Math.max(w,h));
  out.width=fg.width=even(w*scale);out.height=fg.height=even(h*scale);
  const k=Math.min(1,480/Math.max(out.width,out.height));segInput.width=even(out.width*k);segInput.height=even(out.height*k);
  $('resolution').textContent=out.width+' × '+out.height;hasMask=false;lastFrame=-1;
}
function waitEvent(el,evt,ms=15000){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>finish(new Error('Media could not load. Try an MP4 or WebM file.')),ms);const success=()=>finish(),fail=()=>finish(new Error('Unsupported or damaged media file.'));function finish(e){clearTimeout(timer);el.removeEventListener(evt,success);el.removeEventListener('error',fail);e?reject(e):resolve();}el.addEventListener(evt,success,{once:true});el.addEventListener('error',fail,{once:true});});}
function cover(c,media,w,h){const iw=media.videoWidth||media.naturalWidth||media.width,ih=media.videoHeight||media.naturalHeight||media.height;if(!iw||!ih)return;const k=Math.max(w/iw,h/ih);c.drawImage(media,(w-iw*k)/2,(h-ih*k)/2,iw*k,ih*k);}
$('source').onchange=async()=>{
  const f=$('source').files[0];if(!f)return;const gen=++sourceGeneration;clearError();sourceReady=false;v.pause();refresh();$('download').hidden=true;$('resultBox').hidden=true;
  if(sourceURL)URL.revokeObjectURL(sourceURL);sourceURL=URL.createObjectURL(f);
  try{const pending=waitEvent(v,'loadeddata');v.src=sourceURL;v.load();await pending;if(gen!==sourceGeneration)return;
    if(!Number.isFinite(v.duration)||v.duration<=0||!v.videoWidth)throw new Error('Select a finite video with a visual track.');
    sourceReady=true;resize();$('seek').max=v.duration;$('seek').value=0;$('sourceInfo').textContent=f.name+' · '+fmt(v.duration);
    if(v.duration>180)status('Preview available; export currently supports videos up to 3 minutes.');else status('Video loaded. Enable AI and select a replacement.');
    refresh();if(!segmenter&&$('mode').value!=='original')loadAI().catch(()=>{});
  }catch(e){if(gen===sourceGeneration){error(e);refresh();}}
};
function releaseBackground(){bgGeneration++;customReady=false;if(bg instanceof HTMLVideoElement){bg.pause();bg.removeAttribute('src');bg.load();}if(bgURL)URL.revokeObjectURL(bgURL);bgURL=null;bg=null;$('custom').value='';}
$('mode').onchange=()=>{clearError();releaseBackground();refresh();if(sourceReady&&$('mode').value!=='original'&&!segmenter)loadAI().catch(()=>{});};
$('custom').onchange=async()=>{
  const f=$('custom').files[0];if(!f)return;clearError();customReady=false;if(bg instanceof HTMLVideoElement)bg.pause();if(bgURL)URL.revokeObjectURL(bgURL);const gen=++bgGeneration;bgURL=URL.createObjectURL(f);refresh();
  try{
    if($('mode').value==='image'){const im=new Image();const pending=waitEvent(im,'load');im.src=bgURL;await pending;if(gen!==bgGeneration)return;bg=im;}
    else{const el=document.createElement('video');el.muted=true;el.playsInline=true;el.loop=true;const pending=waitEvent(el,'loadeddata');el.src=bgURL;await pending;if(gen!==bgGeneration)return;if(!el.videoWidth||!Number.isFinite(el.duration))throw new Error('Choose a valid background video.');bg=el;}
    customReady=true;refresh();if(!v.paused&&bg instanceof HTMLVideoElement)bg.play().catch(()=>{});
  }catch(e){if(gen===bgGeneration){error(e);refresh();}}
};
function updateMask(){
  if(!segmenter||!sourceReady||v.readyState<2)return;
  if(lastFrame===v.currentTime&&hasMask)return;
  sc.drawImage(v,0,0,segInput.width,segInput.height);
  const timestamp=Math.max(performance.now(),lastStamp+1);lastStamp=timestamp;
  segmenter.segmentForVideo(segInput,timestamp,result=>{
    const masks=result.confidenceMasks;if(!masks?.length)throw new Error('AI did not return a person mask.');
    const labels=segmenter.getLabels?.()||[];const personIndex=labels.findIndex(x=>/person|foreground|selfie/i.test(x));
    const m=masks[masks.length===1?0:personIndex>=0?personIndex:1];const values=m.getAsFloat32Array();
    if(mask.width!==m.width||mask.height!==m.height||!maskData){mask.width=m.width;mask.height=m.height;maskData=mc.createImageData(m.width,m.height);}
    const a=maskData.data,soft=Number($('soft').value),lo=.5-soft,hi=.5+soft;
    for(let i=0;i<values.length;i++){let x=Math.max(0,Math.min(1,(values[i]-lo)/Math.max(.001,hi-lo)));a[i*4+3]=Math.round(255*x*x*(3-2*x));}
    mc.putImageData(maskData,0,0);hasMask=true;
  });lastFrame=v.currentTime;
}
$('soft').oninput=()=>{lastFrame=-1;};
$('quality').onchange=()=>{resize();};
function composite(t){
  const w=out.width,h=out.height,mode=$('mode').value;ctx.globalCompositeOperation='source-over';ctx.fillStyle='#030a17';ctx.fillRect(0,0,w,h);
  if(mode==='template')paintTemplate(ctx,w,h,t,$('template').value,$('brand').checked);
  else if(mode==='color'){ctx.fillStyle=$('color').value;ctx.fillRect(0,0,w,h);}
  else if(mode==='blur'&&sourceReady){ctx.save();ctx.filter='blur(24px)';ctx.drawImage(v,-24,-24,w+48,h+48);ctx.restore();}
  else if((mode==='image'||mode==='video')&&customReady)cover(ctx,bg,w,h);
  if(!sourceReady||v.readyState<2)return;
  if(mode==='original'||!segmenter||!hasMask||(['image','video'].includes(mode)&&!customReady)){cover(ctx,v,w,h);return;}
  fc.globalCompositeOperation='source-over';fc.clearRect(0,0,w,h);fc.drawImage(v,0,0,w,h);
  fc.globalCompositeOperation='destination-in';fc.drawImage(mask,0,0,w,h);fc.globalCompositeOperation='source-over';ctx.drawImage(fg,0,0);
}
function frame(now){
  try{if(!frameError){if(sourceReady&&$('mode').value!=='original')updateMask();composite(sourceReady?(job||!v.paused?v.currentTime:now/1000):now/1000);if(sourceReady){$('seek').value=v.currentTime;$('clock').textContent=fmt(v.currentTime)+' / '+fmt(v.duration);if(job){$('progress').value=Math.min(1,v.currentTime/v.duration);status('Rendering '+Math.round($('progress').value*100)+'% · keep this tab visible.');}}}}
  catch(e){frameError=true;error(e);if(job)stopJob(true);refresh();}
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
v.onplay=()=>{$('play').textContent='Pause';if(bg instanceof HTMLVideoElement)bg.play().catch(()=>{});};
v.onpause=()=>{$('play').textContent='Play';if(bg instanceof HTMLVideoElement)bg.pause();};
v.onended=()=>{if(job)stopJob(false);else if(bg instanceof HTMLVideoElement)bg.pause();};
v.onerror=()=>{if(job){error('The source video stopped decoding.');stopJob(true);}};
$('play').onclick=async()=>{try{if(v.paused){if(v.ended)v.currentTime=0;await v.play();}else v.pause();}catch(e){error(e);}};
$('seek').oninput=()=>{v.currentTime=Number($('seek').value);lastFrame=-1;if(bg instanceof HTMLVideoElement&&bg.duration)bg.currentTime=v.currentTime%bg.duration;};
async function seekStart(el){el.pause();if(el.currentTime>.001||el.ended){const pending=waitEvent(el,'seeked');el.currentTime=0;await pending;}}
function stopJob(cancel){const j=job;if(!j)return;j.cancelled=j.cancelled||cancel;v.pause();if(bg instanceof HTMLVideoElement)bg.pause();if(j.rec&&j.rec.state!=='inactive')j.rec.stop();else if(!j.rec){j.cancelled=true;cleanup(j);}}
function cleanup(j){if(monitor)monitor.gain.value=1;j.videoStream?.getTracks().forEach(t=>t.stop());if(job===j)job=null;$('progress').hidden=true;refresh();}
$('cancel').onclick=()=>{status('Export cancelled.');stopJob(true);};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&job){error('Export cancelled because the tab was hidden. Keep the studio visible during rendering.');stopJob(true);}});
$('export').onclick=async()=>{
  if($('export').disabled)return;clearError();$('download').hidden=true;$('resultBox').hidden=true;
  const j={cancelled:false,chunks:[]};job=j;refresh();$('progress').hidden=false;$('progress').value=0;status('Preparing video and audio…');
  try{
    // MediaElementAudioSourceNode must be created only once for this element.
    if(!ac){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw new Error('This browser does not support audio export.');ac=new C();audioSource=ac.createMediaElementSource(v);audioDest=ac.createMediaStreamDestination();audioSource.connect(audioDest);monitor=ac.createGain();audioSource.connect(monitor);monitor.connect(ac.destination);}
    await ac.resume();monitor.gain.value=0;await seekStart(v);if(bg instanceof HTMLVideoElement)await seekStart(bg);
    if(j.cancelled||job!==j)return;
    lastFrame=-1;if($('mode').value!=='original')updateMask();composite(0);
    const videoStream=out.captureStream(24);j.videoStream=videoStream;
    const stream=new MediaStream([...videoStream.getVideoTracks(),...audioDest.stream.getAudioTracks()]);
    const mimeType=$('format').value;const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:5_000_000,audioBitsPerSecond:128_000});j.rec=rec;
    rec.ondataavailable=e=>{if(e.data.size)j.chunks.push(e.data);};
    rec.onerror=e=>{error(e.error||new Error('Recording failed.'));stopJob(true);};
    rec.onstop=()=>{
      try{
        if(j.cancelled||!j.chunks.length){status('No video saved.');return;}
        const type=rec.mimeType||mimeType,blob=new Blob(j.chunks,{type});if(resultURL)URL.revokeObjectURL(resultURL);resultURL=URL.createObjectURL(blob);
        const ext=type.includes('mp4')?'mp4':'webm';$('download').href=resultURL;$('download').download='mabrig-background-'+Date.now()+'.'+ext;$('download').hidden=false;
        $('result').src=resultURL;$('resultBox').hidden=false;status('Render complete · '+(blob.size/1048576).toFixed(1)+' MB. Preview or save your video.');
      }finally{cleanup(j);}
    };
    rec.start(500);await v.play();
  }catch(e){error(e);if(j.rec)stopJob(true);else cleanup(j);}
};
window.addEventListener('pagehide',()=>{if(job)stopJob(true);});
resize();refresh();if(!types.length||!out.captureStream)status('This browser cannot record the canvas. Try the latest Chrome or Edge.');
