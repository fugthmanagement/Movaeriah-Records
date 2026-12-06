import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importNoteFile, readNoteText } from '../rebuild-import.mjs';
const file = (contents,name='download.bin')=>Object.assign(new Blob([contents],{type:'application/octet-stream'}),{name});
const rhythm=(title,events)=>({format:'movaeriah-rhythm-sheet',version:1,title,bpm:80,bars:2,events});
const note=(track,step,roll=0)=>({track,step,velocity:.82,roll});

test('Imports renamed sheets and multi-sheet .json.txt rhythm packs by content',async()=>{
 const first=rhythm('One',[note('kick',0),note('snare',28,2)]), second=rhythm('Two',[note('hat',8)]);
 const pack={format:'movaeriah-rhythm-pack',version:1,sheets:[first,second]};
 const out=await importNoteFile(file('\uFEFF'+JSON.stringify(pack),'Private pack.json.txt'));
 assert.deepEqual(out.scores.map(s=>s.title),['One','Two']);
 assert.equal(out.scores[0].segments.length,2);
 assert.deepEqual(out.scores[0].segments[1].lanes.map(l=>[l.id,l.notes.length]),[['snare',3]]);
 assert.equal(out.scores[1].segments[0].lanes.length,1);
 const inAgain=await importNoteFile(file(JSON.stringify(out.scores[0]),'notes.data'));
 assert.deepEqual(inAgain.scores[0],out.scores[0]);
});
test('Explains that an arrangement map has no musical notes',()=>{
 assert.throws(()=>readNoteText(JSON.stringify({format:'movaeriah-arrangement-map',version:1,sections:[{name:'Intro'}]})),/no playable notes/);
});
test('Converts playable legacy chords and clips them into aligned windows',()=>{
 const steps=Array(48).fill(0), chords=[],gates=[];steps[26]=.7;chords[26]=[48,60,67];gates[26]=4;
 const {scores:[score]}=readNoteText(JSON.stringify({format:'movaeriah-arrangement-sheet',version:1,pattern:{bpm:80,bars:3,tracks:[{id:'keys',steps,chords,gates}]}}));
 assert.equal(score.segments[0].lanes[0].notes.length,3);
 assert.equal(score.segments[1].lanes[0].notes[0].start,5);
 assert.deepEqual(score.segments[0].lanes[0].notes.map(n=>n.pitch),[48,60,67]);
});
test('Reads MIDI magic independently of extension with General MIDI sample mappings',async()=>{
 const track=[0,0xc0,26, 0,0x90,60,90, 0x60,0x80,60,0,0,0xff,0x2f,0];
 const smf=Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,track.length,...track]);
 const out=await importNoteFile(file(smf,'unrecognized.dat'));
 assert.equal(out.scores[0].segments[0].lanes[0].id,'guitar');
 assert.equal(out.scores[0].segments[0].lanes[0].notes[0].duration,.5);
});
