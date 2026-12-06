import test from 'node:test';
import assert from 'node:assert/strict';
import { dbToGain, guardMixPeak, mixDefaults, mixSettings } from '../rebuild-mixer.mjs';

const pcm=(...channels)=>{
 const data=channels.map(a=>Float32Array.from(a));
 return {numberOfChannels:data.length,getChannelData:i=>data[i]};
};
test('mix settings migrate older jobs and keep original supplied tracks at unity',()=>{
 assert.deepEqual(mixSettings({},true),{drums:0,bass:0,other:0,vocals:0});
 assert.deepEqual(mixSettings({}),mixDefaults());
 assert.deepEqual(mixSettings({drums:80,bass:-100,other:NaN,vocals:'4'}),{drums:6,bass:-18,other:.5,vocals:0});
});
test('headroom keeps channels and transients in balance without clipping',()=>{
 const b=pcm([0,1.8,.4],[.1,-.9,-.2]);
 assert.ok(guardMixPeak(b)<1);
 assert.ok(Math.abs(b.getChannelData(0)[1]-dbToGain(-1.5))<1e-6);
 assert.ok(Math.abs(b.getChannelData(1)[1]/b.getChannelData(0)[1]+.5)<1e-6);
});
test('quiet mixes are not amplified, and invalid samples do not contaminate the render',()=>{
 const b=pcm([.05,NaN,Infinity],[0,.3,-.3]), before=b.getChannelData(1).slice();
 assert.equal(guardMixPeak(b),1);
 assert.deepEqual(b.getChannelData(1),before);
 assert.deepEqual([...b.getChannelData(0)],[Math.fround(.05),0,0]);
});
