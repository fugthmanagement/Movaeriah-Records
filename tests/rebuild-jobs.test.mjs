import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyLocalRebuild, makeLocalJob, normalizeAnalysisSpan, planStemCache, safeRebuildPending } from '../rebuild-jobs.mjs';
test('an interrupted local job is described as resumable, not as remote work',()=>{
  const source=new Blob(['fixture-recording'],{type:'audio/wav'});
  const record=makeLocalJob({file:source,name:'local.wav',jobId:'example',now:17,snapshot:{segments:[]}});
  assert.equal(record.storage,'local-device');
  assert.equal(record.source.bytes,source.size);
  assert.equal(record.source.name,'local.wav');
  assert.equal(classifyLocalRebuild(record),'ready');
  assert.equal(classifyLocalRebuild({...record,stage:'transcribing',pending:{kind:'analyze',offset:15,span:15}}),'resume');
  assert.equal(classifyLocalRebuild({...record,stage:'redoing',pending:null}),'ready');
  assert.equal(classifyLocalRebuild(null),'missing');
  assert.equal(Object.keys(record).includes('file'),false);
});
test('saved checkpoint uses exact window span and selected analysis settings',()=>{
  assert.equal(normalizeAnalysisSpan('15'),15);
  assert.equal(normalizeAnalysisSpan(27),60);
  assert.deepEqual(safeRebuildPending({kind:'analyze',offset:30,span:'15',settings:{drumProfile:'snare-focus',uncertainNotes:'soften'}}),{
    kind:'analyze',offset:30,span:15,settings:{drumProfile:'snare-focus',uncertainNotes:'soften'}
  });
  assert.deepEqual(safeRebuildPending({kind:'redo',offset:20,span:30,segmentIndex:2,segmentId:'audio:20:30:2',mode:'strict'}),{
    kind:'redo',offset:20,span:30,segmentIndex:2,segmentId:'audio:20:30:2',mode:'strict',settings:{drumProfile:'balanced',uncertainNotes:'keep'}
  });
  assert.equal(safeRebuildPending({kind:'redo',offset:20,segmentIndex:999,segmentId:'bogus'}),null);
});
test('recent private checkpoints win and never exceed the local cap',()=>{
  const entries=[{key:'older',savedAt:10,bytes:50},{key:'newer',savedAt:20,bytes:15},{key:'same-window',savedAt:30,bytes:32}];
  const result=planStemCache(entries,{key:'same-window',savedAt:40,bytes:20},55);
  assert.deepEqual(result.keep.map(x=>x.key),['same-window','newer']);
  assert.deepEqual(result.evict.map(x=>x.key),['older']);
  assert.equal(result.bytes,35);
});
