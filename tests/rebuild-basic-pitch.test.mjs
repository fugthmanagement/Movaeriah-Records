import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decodeBasicPitchFrames,runBasicPitchPCM} from '../rebuild-basic-pitch.mjs';

test('enhanced note decoder retains overlapping pitches and the second attack on a repeated pitch',()=>{
 const width=88, f=new Float32Array(width*120), o=new Float32Array(f.length);
 const place=(pitch,from,to)=>{
  for(let i=from;i<to;i++)f[i*width+pitch-21]=.84;
  o[from*width+pitch-21]=.72;
 };
 place(48,12,32);place(60,12,30);place(64,16,40);place(60,35,54);
 const notes=decodeBasicPitchFrames(f,o,i=>i*.01,1.2);
 assert.deepEqual(notes.map(n=>[n.pitch,n.start,n.duration]),[
  [48,.12,.2],[60,.12,.18],[64,.16,.24],[60,.35,.19]
 ]);
 assert.ok(notes.every(n=>n.confidence>.7&&n.velocity>.6));
});
test('silent input and invalid or oversized PCM are handled without a model download',async()=>{
 assert.deepEqual(await runBasicPitchPCM(new Float32Array(22050)),[]);
 await assert.rejects(()=>runBasicPitchPCM(null),/up to 30 seconds/);
 await assert.rejects(()=>runBasicPitchPCM(new Float32Array(661501)),/up to 30 seconds/);
});
