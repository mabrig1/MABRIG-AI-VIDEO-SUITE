// Pure utilities for browser preview and export.
export function trimRange(start,end,duration){
  const d=Number(duration);if(!Number.isFinite(d)||d<=0)return {start:0,end:0,length:0};
  const a=Math.max(0,Math.min(Math.max(0,d-.1),Number(start)||0));
  const b=Math.max(Math.min(d,a+.1),Math.min(d,Number(end)||d));
  return {start:a,end:b,length:b-a};
}
export function parseCaptions(text){
  const ts=s=>{const parts=s.trim().replace(',','.').split(':').map(Number);if(parts.some(n=>!Number.isFinite(n)))return NaN;return parts.reduce((a,b)=>a*60+b,0);};
  return String(text).replace(/^\uFEFF/,'').replace(/\r/g,'').split(/\n\s*\n/).flatMap(block=>{
    const lines=block.split('\n'),i=lines.findIndex(l=>l.includes('-->'));if(i<0)return [];
    const [a,b]=lines[i].split('-->'),start=ts(a),end=ts(b.trim().split(/\s+/)[0]);
    const content=lines.slice(i+1).join('\n').replace(/<[^>]*>/g,'').trim();
    return Number.isFinite(start)&&Number.isFinite(end)&&end>start&&content?[{start,end,text:content.slice(0,600)}]:[];
  }).sort((a,b)=>a.start-b.start);
}
export function activeCaption(cues,t){return cues.find(c=>t>=c.start&&t<c.end)?.text||'';}
export function fadeOpacity(t,start,end,seconds){const f=Math.min(Math.max(0,Number(seconds)||0),(end-start)/2);return f?Math.max(0,Math.min(1,(t-start)/f,(end-t)/f)):1;}
export function exportDimensions(width,height,quality){const w=width||1280,h=height||720,q=Number(quality)||720;const scale=Math.min(1,q/Math.min(w,h),(q*16/9)/Math.max(w,h));const even=n=>Math.max(2,Math.round(n/2)*2);return [even(w*scale),even(h*scale)];}
