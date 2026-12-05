import test from 'node:test';
import assert from 'node:assert/strict';
import {trimRange,parseCaptions,activeCaption,fadeOpacity,exportDimensions} from '../website/studio/editing.js';
test('trim allows long source and clamps to valid bounds',()=>{assert.deepEqual(trimRange(100,160,300),{start:100,end:160,length:60});assert.deepEqual(trimRange(-1,99,20),{start:0,end:20,length:20});});
test('SRT and WebVTT parse original timestamps',()=>{const c=parseCaptions('1\n00:00:01,500 --> 00:00:03,000\nHello\n\n00:04.000 --> 00:05.000 align:start\nWorld');assert.equal(c.length,2);assert.equal(activeCaption(c,1.6),'Hello');assert.equal(activeCaption(c,3),'');assert.equal(activeCaption(c,4.5),'World');});
test('fade clamps at endpoints and midpoint',()=>{assert.equal(fadeOpacity(2,2,8,1),0);assert.equal(fadeOpacity(4,2,8,1),1);assert.equal(fadeOpacity(8,2,8,1),0);});
test('1080p portrait and landscape preserve aspect',()=>{assert.deepEqual(exportDimensions(3840,2160,1080),[1920,1080]);assert.deepEqual(exportDimensions(2160,3840,1080),[1080,1920]);assert.deepEqual(exportDimensions(640,360,1080),[640,360]);});
