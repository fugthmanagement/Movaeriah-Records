import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packAlignedPCM,alignSuppliedScore,SOURCE_RATE} from '../rebuild-source-stems.mjs';
function buffer(...data){
 const channels=data.map(xs=>Float32Array.from(xs));
 return {numberOfChannels:channels.length,sampleRate:SOURCE_RATE,length:channels[0].length,getChannelData:i=>channels[i]};
}
async function sample(blob,frame,channel){
 const samples=new DataView(await blob.arrayBuffer());
 return samples.getInt16(44+4*frame+2*channel,true)/32768;
}
test('original files preserve stereo, start time and isolation, with short tracks padded',async()=>{
 const result=packAlignedPCM([{name:'drums',buffer:buffer([.2,.1,0],[.1,.2,0])},{name:'other',buffer:buffer([.3,.1])}]);
 assert.deepEqual(result.roles,['drums','other']);
 assert.deepEqual(result.stems.map(x=>x.name),['drums','bass','other']);
 assert.ok(Math.abs((await sample(result.mix,0,0))-.5)<.001);
 assert.ok(Math.abs((await sample(result.mix,0,1))-.4)<.001);
 assert.equal(await sample(result.stems[1].blob,0,0),0);
 assert.equal(await sample(result.stems[2].blob,2,0),0);
 assert.throws(()=>packAlignedPCM([{name:'other',buffer:buffer([1])},{name:'other',buffer:buffer([1])}]),/Invalid/);
});
test('supplied notes replace guesses but not the end of the stem range',()=>{
 const base={duration:9,bpm:92,tempo:{bpm:92},segments:[{start:0,end:5,lanes:[{id:'kick',notes:[{start:0}]}]},{start:5,end:9,lanes:[]}]};
 const supplied={bpm:111,segments:[{start:0,end:3,lanes:[{id:'melody',instrument:'guitar',notes:[{start:.53,duration:.13,pitch:68,velocity:.8}]}]}]};
 const done=alignSuppliedScore(base,supplied);
 assert.equal(done.bpm,111);
 assert.equal(done.tempo,undefined);
 assert.equal(done.segments[0].lanes[0].instrument,'guitar');
 assert.equal(done.segments[0].lanes[0].notes[0].start,.53);
 assert.equal(done.segments[1].end,9);
 assert.deepEqual(done.segments[1].lanes,[]);
});
