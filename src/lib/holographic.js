// Original, dependency-free animated broadcast backgrounds. All motion is periodic.
export const TEMPLATES = [
  {id:'command',name:'Midnight AI Command Center',motif:'network',accent:'#39bfff',secondary:'#174ce0'},
  {id:'cyber',name:'CyberSwarm Defense',motif:'radar',accent:'#16d9ff',secondary:'#2761d8'},
  {id:'quantum',name:'Quantum Research Lab',motif:'atom',accent:'#68aaff',secondary:'#7359e9'},
  {id:'global',name:'Global Technology Network',motif:'globe',accent:'#40e3ff',secondary:'#2876ff'},
  {id:'broadcast',name:'Sapphire Broadcast Studio',motif:'wave',accent:'#65c9ff',secondary:'#2058c7'},
  {id:'data',name:'Digital Intelligence Wall',motif:'chart',accent:'#25bfff',secondary:'#3359ed'},
  {id:'cloud',name:'Cloud Infrastructure',motif:'server',accent:'#7ecfff',secondary:'#1c55c5'},
  {id:'agents',name:'Agentic AI Laboratory',motif:'hex',accent:'#38d4ff',secondary:'#6554d9'},
  {id:'executive',name:'Executive Blue Observatory',motif:'orbit',accent:'#91d7ff',secondary:'#245ac5'},
  {id:'cinema',name:'Deep Blue Cinematic Stage',motif:'ribbon',accent:'#20c6ff',secondary:'#454de5'},
];
export const LOOP_SECONDS = 6;
export const TEMPLATE_FPS = 24;
export function frameSize(width,height) {
  const ratio=Number(width)/Number(height);
  if (!Number.isFinite(ratio)||ratio<=0) return [1280,720];
  const even=n=>Math.max(2,Math.round(n/2)*2);
  return ratio>=1 ? [1280,even(1280/ratio)] : [even(1280*ratio),1280];
}
const TAU=Math.PI*2;
const rgb=(hex,a)=>'rgba('+parseInt(hex.slice(1,3),16)+','+parseInt(hex.slice(3,5),16)+','+parseInt(hex.slice(5,7),16)+','+a+')';
export function paintTemplate(ctx,w,h,time,id='command',brand=true) {
  const theme=TEMPLATES.find(x=>x.id===id)||TEMPLATES[0];
  const {accent,secondary,motif}=theme;
  const t=TAU*((time%LOOP_SECONDS)/LOOP_SECONDS);
  const u=Math.min(w,h), cx=w/2, hy=h*.72;
  const portrait=w<h;
  ctx.save();ctx.clearRect(0,0,w,h);
  const bg=ctx.createRadialGradient(cx,h*.56,u*.025,cx,h*.56,Math.max(w,h)*.76);
  bg.addColorStop(0,'#0b2854');bg.addColorStop(.40,'#071a38');bg.addColorStop(1,'#010610');
  ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  const line=(points,color,width=1,glow=0)=>{ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.strokeStyle=color;ctx.lineWidth=width;ctx.shadowColor=accent;ctx.shadowBlur=glow;ctx.stroke();ctx.shadowBlur=0;};
  const ellipse=(x,y,rx,ry,color,width=1,glow=0,angle=0,start=0,end=TAU)=>{ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,start,end);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.shadowColor=accent;ctx.shadowBlur=glow;ctx.stroke();ctx.shadowBlur=0;};
  const dot=(x,y,r,color,glow=0)=>{ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fillStyle=color;ctx.shadowColor=accent;ctx.shadowBlur=glow;ctx.fill();ctx.shadowBlur=0;};
  // Architectural beams and layered ceiling, with dark central presenter space.
  for(let s of [-1,1]){
    const edge=cx+s*w*.5;
    for(let i=0;i<4;i++){
      const q=i/4,x=cx+s*w*(.24+.06*i), top=h*(.16+.015*i);
      line([[edge,top-u*.09],[x,top],[x,hy],[edge,h*.84]],rgb(accent,.08+.06*i),u*(.003+i*.0008));
      line([[edge,top-u*.09],[x,top],[x,hy]],rgb(accent,.28),u*.0015,u*.009);
    }
    const beam=ctx.createLinearGradient(edge,0,cx+s*w*.22,0);
    beam.addColorStop(0,rgb(secondary,.24));beam.addColorStop(1,rgb(secondary,0));
    ctx.fillStyle=beam;ctx.fillRect(s<0?0:cx+w*.22,h*.16,w*.28,h*.56);
  }
  // Reflective perspective floor and glowing stage.
  const floor=ctx.createLinearGradient(0,hy,0,h);
  floor.addColorStop(0,'#081d3a');floor.addColorStop(.45,'#07142b');floor.addColorStop(1,'#020817');
  ctx.fillStyle=floor;ctx.fillRect(0,hy,w,h-hy);
  for(let i=-12;i<=12;i++) line([[cx+i*w*.022,hy],[cx+i*w*.115,h]],rgb(accent,.12),u*.001);
  for(let i=0;i<9;i++){let y=hy+(h-hy)*(i/8)**2;line([[0,y],[w,y]],rgb(accent,.11),u*.001);}
  const stageY=h*.85,rx=w*.39,ry=h*.065;
  const halo=ctx.createRadialGradient(cx,stageY,0,cx,stageY,w*.45);
  halo.addColorStop(0,rgb(accent,.14));halo.addColorStop(1,rgb(accent,0));
  ctx.save();ctx.translate(cx,stageY);ctx.scale(1,.29);ctx.translate(-cx,-stageY);ctx.fillStyle=halo;ctx.fillRect(0,stageY-w*.45,w,w*.9);ctx.restore();
  ctx.beginPath();ctx.ellipse(cx,stageY,rx,ry,0,0,TAU);ctx.fillStyle='#081a33';ctx.fill();
  for(let i=0;i<4;i++) ellipse(cx,stageY,rx*(1-i*.12),ry*(1-i*.12),rgb(accent,.22+i*.12),u*.0018,i===0?u*.013:0);
  for(let i=0;i<4;i++) ellipse(cx,stageY,rx,ry,accent,u*.004,u*.012,0,t+i*TAU/4,t+i*TAU/4+.45);
  // Floating glass panels positioned at the outer edges.
  function panel(x,y,pw,ph,side) {
    const g=ctx.createLinearGradient(x,y,x+pw,y+ph);
    g.addColorStop(0,rgb(accent,.13));g.addColorStop(1,'rgba(3,13,30,.7)');
    ctx.fillStyle=g;ctx.strokeStyle=rgb(accent,.65);ctx.lineWidth=u*.0018;
    ctx.beginPath();ctx.roundRect(x,y,pw,ph,u*.012);ctx.fill();ctx.shadowColor=accent;ctx.shadowBlur=u*.012;ctx.stroke();ctx.shadowBlur=0;
    const X=x+pw*.5,Y=y+ph*.42,R=Math.min(pw*.31,ph*.23);
    ctx.save();ctx.beginPath();ctx.rect(x+pw*.07,y+ph*.07,pw*.86,ph*.86);ctx.clip();
    for(let i=0;i<9;i++){let q=y+ph*(.1+i*.09);line([[x+pw*.09,q],[x+pw*.91,q]],rgb(accent,.09));}
    for(let i=0;i<6;i++){let q=x+pw*(.1+i*.16);line([[q,y+ph*.08],[q,y+ph*.9]],rgb(accent,.08));}
    if(motif==='radar'||motif==='orbit'){
      for(let i=1;i<=4;i++)ellipse(X,Y,R*i/4,R*i/4,rgb(accent,.46));
      for(let i=0;i<8;i++){let a=i*TAU/8;line([[X,Y],[X+R*Math.cos(a),Y+R*Math.sin(a)]],rgb(accent,.2));}
      const a=t*(side===1?1:-1);line([[X,Y],[X+R*Math.cos(a),Y+R*Math.sin(a)]],accent,u*.002,u*.012);
      for(let i=0;i<5;i++)dot(X+R*.72*Math.cos(i*2.4),Y+R*.72*Math.sin(i*2.4),u*.003,rgb(accent,.7),u*.009);
    }else if(motif==='globe'||motif==='atom'){
      ellipse(X,Y,R,R,accent,u*.002,u*.007);
      for(let i=1;i<4;i++)ellipse(X,Y,R*i/4,R,rgb(accent,.35),1,0,.16*Math.sin(t));
      for(let i=1;i<4;i++)ellipse(X,Y,R,R*i/4,rgb(accent,.34));
      if(motif==='atom')for(let i=0;i<3;i++)ellipse(X,Y,R*1.3,R*.43,rgb(accent,.8),u*.002,u*.008,i*TAU/6+t);
      dot(X+R*Math.cos(t),Y+R*Math.sin(t),u*.004,'#e6faff',u*.013);
    }else if(motif==='chart'||motif==='server'){
      for(let i=0;i<8;i++){let v=(.3+.6*(.5+.5*Math.sin(i*1.7+t+side)));let bx=x+pw*(.1+i*.1),by=Y+ph*.15;
        ctx.fillStyle=rgb(accent,.28+v*.4);
        if(motif==='server'){ctx.fillRect(x+pw*.1,y+ph*(.13+i*.072),pw*.8,ph*.045);dot(x+pw*(.7+.14*v),y+ph*(.15+i*.072),u*.002,accent,u*.006);}
        else ctx.fillRect(bx,by-ph*.36*v,pw*.064,ph*.36*v);}
    }else if(motif==='wave'||motif==='ribbon'){
      for(let j=0;j<5;j++){const pts=[];for(let i=0;i<=60;i++){let p=i/60;pts.push([x+pw*(.09+.82*p),Y+R*.65*Math.sin(p*TAU*1.8+t+j*.45)*Math.sin(p*Math.PI)+j*u*.009]);}line(pts,rgb(accent,.26+j*.12),u*.0018,j===4?u*.007:0);}
    }else{
      const nodes=Array.from({length:motif==='hex'?7:10},(_,i)=>[X+R*Math.cos(i*2.4+.12*Math.sin(t))*(i%3?1:.45),Y+R*Math.sin(i*2.4+.12*Math.sin(t))*(i%3?1:.45)]);
      nodes.forEach((p,i)=>{nodes.forEach((q,j)=>{if(j>i&&(j-i===1||(i+j)%4===0))line([p,q],rgb(accent,.25),u*.0014);});dot(...p,u*.0035,rgb(accent,.65+.3*Math.sin(t+i)),u*.008);});
    }
    for(let i=0;i<4;i++)line([[x+pw*.12,y+ph*(.76+i*.045)],[x+pw*(.45+.35*(.5+.5*Math.sin(i*2+side))),y+ph*(.76+i*.045)]],rgb(accent,.42),u*.002);
    const scan=y+ph*(.5+.38*Math.sin(t+side));line([[x+pw*.08,scan],[x+pw*.92,scan]],rgb(accent,.35),u*.002,u*.008);
    ctx.restore();
  }
  const pw=w*(portrait?.26:.205),ph=h*(portrait?.28:.39);
  panel(w*.035,h*.28,pw,ph,-1);panel(w-.035*w-pw,h*.28,pw,ph,1);
  // Edge-only particle ribbons keep the speaker's face unobstructed.
  for(let side of [-1,1])for(let j=0;j<4;j++){
    let pts=[];for(let i=0;i<=64;i++){let p=i/64;pts.push([cx+side*w*(.23+.29*p),h*(.69+.08*Math.sin(p*Math.PI*1.3+t+j*.32))+j*u*.008]);}
    line(pts,rgb(j%2?secondary:accent,.15+j*.09),u*.0015,j===3?u*.01:0);
  }
  for(let i=0;i<32;i++){
    const side=i%2?1:-1,x=cx+side*w*(.27+.2*((i*37%97)/97)),y=h*(.2+.45*((i*53%101)/101));
    const alpha=.12+.35*(.5+.5*Math.sin(t+i*1.7));
    dot(x,y,u*(.0009+(i%3)*.0005),rgb(accent,alpha),u*.005);
  }
  // Fixed, correctly spelled typographic wordmark. Not an invented corporate logo.
  if(brand){
    const font=Math.min(w*.055,h*.055);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='700 '+font+'px "Segoe UI", Arial, sans-serif';
    ctx.shadowColor=accent;ctx.shadowBlur=u*.018;
    const metal=ctx.createLinearGradient(0,h*.065,0,h*.12);
    metal.addColorStop(0,'#ffffff');metal.addColorStop(.55,'#e4f3ff');metal.addColorStop(1,'#77b8f1');
    ctx.fillStyle=metal;ctx.fillText('MABRIG TECHNOLOGIES',cx,h*.085,w*.88);ctx.shadowBlur=0;
    line([[w*.25,h*.132],[w*.75,h*.132]],rgb(accent,.6),u*.0017,u*.008);
  }
  ctx.restore();
}
export async function makeTemplateFrames(id,width,height,brand,onProgress=()=>{}) {
  const [w,h]=frameSize(width,height);
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Could not create the background canvas.');
  const frames=[];
  for(let i=0;i<LOOP_SECONDS*TEMPLATE_FPS;i++){
    paintTemplate(ctx,w,h,i/TEMPLATE_FPS,id,brand);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.90));
    if(!blob)throw new Error('Could not encode animation frame.');
    frames.push(new Uint8Array(await blob.arrayBuffer()));
    onProgress((i+1)/(LOOP_SECONDS*TEMPLATE_FPS));
  }
  return frames;
}
