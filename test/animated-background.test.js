import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runFFmpeg,probe} from '../engine/ffmpeg.js';
import {compositeMatte} from '../engine/matting.js';
import {TEMPLATES,frameSize,TEMPLATE_FPS,LOOP_SECONDS} from '../src/lib/holographic.js';

test('ten distinct animated templates with even landscape and portrait dimensions',()=>{
  assert.equal(TEMPLATES.length,10);assert.equal(new Set(TEMPLATES.map(t=>t.id)).size,10);
  assert.equal(new Set(TEMPLATES.map(t=>t.motif)).size,10);
  assert.deepEqual(frameSize(1920,1080),[1280,720]);
  assert.deepEqual(frameSize(1080,1920),[720,1280]);
  assert.equal(TEMPLATE_FPS*LOOP_SECONDS,144);
});
test('composite a short looping background behind a longer matte, retaining original audio',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mabrig-background-test-'));
  const p=n=>path.join(dir,n);
  try{
    await runFFmpeg(['-f','lavfi','-i','color=red:s=160x90:r=24:d=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',p('person.mp4')]);
    await runFFmpeg(['-f','lavfi','-i','color=black:s=160x90:r=24:d=2,drawbox=x=60:y=20:w=40:h=70:color=white:t=fill','-c:v','libx264','-pix_fmt','yuv420p',p('matte.mp4')]);
    await runFFmpeg(['-f','lavfi','-i','testsrc2=s=160x90:r=24:d=0.5','-c:v','libx264','-pix_fmt','yuv420p',p('bg.mp4')]);
    await compositeMatte(p('person.mp4'),p('out.mp4'),{matte:p('matte.mp4'),w:160,h:90,fps:24},{background:{type:'video',video:p('bg.mp4')},len:2});
    const out=await probe(p('out.mp4'));assert.ok(out.hasVideo&&out.hasAudio);assert.ok(out.duration>1.9&&out.duration<2.2);assert.equal(out.width,160);assert.equal(out.height,90);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
