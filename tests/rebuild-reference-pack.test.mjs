import test from 'node:test';
import assert from 'node:assert/strict';
import {readReferencePack} from '../rebuild-reference-pack.mjs';
import {safeRebuildPending} from '../rebuild-jobs.mjs';
const mp3=Buffer.from('ID3'+'.'.repeat(48)).toString('base64');
const pack={format:'movaeriah-reference-pack',version:1,title:'Reference',source:mp3,stems:{bass:mp3,other:mp3}};
const open=x=>readReferencePack(new Blob([JSON.stringify(x)]));
test('a private reference pack contains separate original and role-specific audio',async()=>{
 const value=await open(pack);
 assert.equal(value.title,'Reference');assert.equal(value.source.type,'audio/mpeg');
 assert.deepEqual(value.files.map(f=>f.name),['bass','other']);
});
test('invalid audio, missing instrumental stems and unknown formats are rejected',async()=>{
 await assert.rejects(open({...pack,version:2}),/not a supported/);
 await assert.rejects(open({...pack,stems:{vocals:mp3}}),/instrumental stem/);
 await assert.rejects(open({...pack,source:Buffer.from('xxx'.repeat(24)).toString('base64')}),/require MP3/);
});
test('resuming a guided retry preserves the same bounded settings and baseline',()=>{
 const pending={kind:'redo',segmentId:'audio:0:60:1',segmentIndex:1,span:60,mode:'balanced',
  learnedPlan:{id:'drums',state:'timing',before:{score:52,confidence:81},settings:{sensitivity:.56,maxVoices:2,confidenceFloor:.52,drumProfile:'snare-focus'}}};
 assert.deepEqual(safeRebuildPending(pending).learnedPlan,pending.learnedPlan);
 assert.equal(safeRebuildPending({...pending,learnedPlan:{...pending.learnedPlan,before:{score:200,confidence:81}}}).learnedPlan,undefined);
});
