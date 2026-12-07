import { test } from 'node:test';
import assert from 'node:assert/strict';
import {wave} from '../audio.js';
import {beatMetadata,makeArtistPack,makeArtistLink,openArtistPack,readArtistLink} from '../beat-marketplace.mjs';

const data=Float32Array.from({length:800},(_,i)=>Math.sin(i/2)*.2);
const wav=wave({length:data.length,sampleRate:8000,numberOfChannels:1,getChannelData:()=>data});
test('artist pack remains playable WAV, transfers only deliberate metadata, and strips it from the decoded WAV',async()=>{
 const pack=await makeArtistPack({wav,title:'A / Beat',genre:'Trap',bpm:81.75,duration:600,privateSource:'SECRET',notes:['SECRET NOTES']});
 const packText=await pack.text();
 assert.match(packText,/movaeriah-artist-beat/);
 assert.doesNotMatch(packText,/SECRET/);
 const restored=await openArtistPack(new File([pack],'test.movaeriah.wav'));
 assert.deepEqual(beatMetadata(restored),{title:'A / Beat',genre:'Trap',bpm:81.75,duration:.1});
 assert.deepEqual(new Uint8Array(await restored.wav.arrayBuffer()),new Uint8Array(await wav.arrayBuffer()));
 const packedAgain=await makeArtistPack({...restored,wav:pack,title:'Different'});
 assert.doesNotMatch(await packedAgain.text(),/A \/ Beat/);
});
test('arbitrary file and truncated audio are rejected',async()=>{
 await assert.rejects(openArtistPack(new Blob(['not audio'])),/WAV/);
 await assert.rejects(openArtistPack(wav.slice(0,-2)),/incomplete|complete/);
});
test('public links use fragments and never include notes or tokenized URLs',()=>{
 const link=makeArtistLink({audioUrl:'https://music2.example.com/tracks/beat.wav',title:'Safe',bpm:83,secret:'PRIVATE'},'https://example.com/genesis.html');
 assert.match(link,/\/marketplace\.html#/);
 assert.doesNotMatch(link,/PRIVATE/);
 assert.equal(readArtistLink(new URL(link).hash).bpm,83);
 for(const value of ['http://host.com/test.wav','https://owner:password@host.com/test.wav','https://host.com/test.wav?token=PRIVATE','https://127.0.0.1/test.wav','https://x.local/test.wav','https://host.com/landing.html']){
  assert.throws(()=>makeArtistLink({audioUrl:value},'https://example.com/marketplace.html'),/public HTTPS/);
 }
});
