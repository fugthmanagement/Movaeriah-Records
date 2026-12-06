// Import locally. File names and phone-supplied MIME types are not authoritative.
import { makeScore, readScore, SCORE_TYPE } from './rebuild-logic.mjs';
import { readRhythmSheet, RHYTHM_SHEET_FORMAT } from './rhythm-blueprints.mjs';
import { readArrangementSheet, ARRANGEMENT_SHEET_FORMAT } from './arrangement-sheet.mjs';
import { parseMidi, parseMusicXML } from './score-import.mjs';

const MAX_BYTES = 4 * 1024 * 1024;
const BANK = {
 kick:['Kick',36],snare:['Snare',38],clap:['Clap',39],hat:['Closed hi-hat',42],openhat:['Open hi-hat',46],
 bass:['808 / Bass',36],piano:['Piano',60],pluck:['Bells / Pluck',72],pad:['Strings / Pad',60],
 guitar:['Nylon guitar',60],sax:['Tenor sax',60],synth:['Synth',60],mallet:['Marimba',60]
};
const DRUMS = new Set(['kick','snare','clap','hat','openhat']);
const gmDrum = pitch => [35,36].includes(pitch)?'kick':[37,38,40].includes(pitch)?'snare':pitch===39?'clap':
 [42,44].includes(pitch)?'hat':[46,49,51,52,55,57,59].includes(pitch)?'openhat':null;
const gmProgram = p => !Number.isInteger(p)?'piano':p<8?'piano':p<16?'mallet':p<24?'synth':p<32?'guitar':
 p<40?'bass':p<56?'pad':p<64?'synth':p<72?'sax':p<80?'sax':p<96?'synth':p<104?'pad':p<112?'pluck':'mallet';
const stopAt=(stops,n)=>stops.some(s=>n>=s.startStep&&n<s.startStep+s.steps);

function fromNotes(title,bpm,end,notes){
 if(!Number.isFinite(end)||end<=0||end>1800)throw Error('Note sheets must be no longer than 30 minutes.');
 if(notes.length>14000)throw Error('This file has too many notes. Split it into smaller scores.');
 const segments=Array.from({length:Math.ceil(end/5)},(_,i)=>({start:i*5,end:Math.min(end,(i+1)*5),lanes:[]}));
 let fragments=0;
 for(const n of notes){
  if(n.start<0||n.start>=end||n.duration<=0||!n.velocity)continue;
  const stop=Math.min(end,n.start+n.duration);
  for(let i=Math.floor(n.start/5);i<segments.length&&segments[i].start<stop;i++){
   if(++fragments>14000)throw Error('This file has too many note events after dividing it into windows.');
   const s=segments[i],start=Math.max(s.start,n.start),id=n.instrument;
   let lane=s.lanes.find(l=>l.id===id);
   if(!lane){lane={id,label:BANK[id][0],instrument:id,notes:[]};s.lanes.push(lane);}
   lane.notes.push({start,duration:Math.min(s.end,stop)-start,pitch:n.pitch,velocity:n.velocity});
  }
 }
 if(!fragments)throw Error('This file has no playable notes for the current sample bank.');
 for(const s of segments)for(const l of s.lanes)l.notes.sort((a,b)=>a.start-b.start||a.pitch-b.pitch);
 return makeScore(title,segments,bpm);
}
function addHit(target,instrument,step,duration,velocity,roll=0,pitches=[BANK[instrument][1]]){
 for(let i=0;i<=roll;i++){
  for(const pitch of pitches){
   if(target.length>=14000)throw Error('This file has too many notes. Split it into smaller scores.');
   target.push({instrument,start:step+i*duration/(roll+1),duration:duration/(roll+1),
    pitch,velocity:Math.min(1,velocity*(i===0?1:.78-i*.06))});
  }
 }
}
function rhythm(value){
 const sheet=readRhythmSheet(value), step=15/sheet.bpm, notes=[];
 for(const e of sheet.events)if(!stopAt(sheet.stops,e.step))addHit(notes,e.track,e.step*step,step,e.velocity,e.roll);
 return fromNotes(sheet.title,sheet.bpm,sheet.bars*16*step,notes);
}
function arrangement(value){
 const sheet=readArrangementSheet(value),step=15/sheet.bpm,notes=[];
 for(const row of sheet.tracks){
  const id=row.id==='keys'?'piano':row.id;
  for(let i=0;i<row.steps.length;i++){
   if(!row.steps[i]||!row.volume||stopAt(sheet.stops,i))continue;
   const chord=row.chords?.[i], pitch=row.notes?.[i]??BANK[id][1];
   const gate=row.gates?.[i]??(DRUMS.has(id)?1:1.45);
   if(gate<=0)continue;
   const start=(i+(i%2?sheet.swing:0))*step;
   addHit(notes,id,start,gate*step,row.volume*row.steps[i],DRUMS.has(id)?row.rolls?.[i]??0:0,chord?.length?[...new Set(chord)]:[pitch]);
  }
 }
 return fromNotes(sheet.title,sheet.bpm,sheet.bars*16*step,notes);
}
function musical(result,title){
 const notes=result.notes.flatMap(n=>{
  const instrument=n.drum?gmDrum(n.pitch):gmProgram(n.program);
  return instrument?[{...n,instrument,velocity:n.velocity/127}]:[];
 });
 return fromNotes(title,result.bpm,result.duration,notes);
}
export function readNoteText(raw,{title='Imported note sheet'}={}){
 const str=raw.replace(/^\uFEFF/,'').trim();
 if(!str)throw Error('This file is empty.');
 if(str[0]==='<'){
  const score=musical(parseMusicXML(str),title);
  return {scores:[score], format:'MusicXML', details:'Pitched parts use recorded keys; choose a different patch in the editor.'};
 }
 if(str[0]!=='{' && str[0]!=='[')throw Error('Choose a Genesis sheet or rhythm pack (including .txt copies), Standard MIDI, or plain MusicXML. For a recording, use Choose audio.');
 let value;
 try{value=JSON.parse(str);}catch{throw Error('The note file contains incomplete or invalid JSON. Download the original file again.');}
 if(value?.format===SCORE_TYPE)return {scores:[readScore(value)],format:'Genesis note sheet'};
 if(value?.format===RHYTHM_SHEET_FORMAT)return {scores:[rhythm(value)],format:'Rhythm sheet',details:'This file contains drums only.'};
 if(value?.format==='movaeriah-rhythm-pack'){
  if(value.version!==1||!Array.isArray(value.sheets)||value.sheets.length<1||value.sheets.length>12)throw Error('A version 1 rhythm pack needs 1 to 12 sheets.');
  const scores=value.sheets.map(rhythm);
  return {scores,format:'Rhythm pack',details:'These older packs contain drum patterns, not original audio or melodies.'};
 }
 if(value?.format===ARRANGEMENT_SHEET_FORMAT)return {scores:[arrangement(value)],format:'Playable arrangement',details:'Legacy kits map to the current recorded sounds. Old pitch slides and effects are not stored in these notes.'};
 if(value?.format==='movaeriah-arrangement-map')throw Error('This arrangement map lists the tempo, sections and instruments, but has no playable notes. Import a playable arrangement or rhythm pack, or choose the original audio.');
 throw Error('Unrecognized note format. Choose a Genesis sheet, playable arrangement, rhythm pack, Standard MIDI, or plain MusicXML.');
}
export async function importNoteFile(file){
 if(!file||!Number.isFinite(file.size)||file.size<1||file.size>MAX_BYTES)throw Error('Choose a nonempty note file under 4 MB.');
 const bytes=await file.arrayBuffer(),head=new Uint8Array(bytes,0,Math.min(bytes.byteLength,8));
 const title=(file.name||'Imported score').replace(/(?:\.(?:musicxml|xml|midi?|txt))+$|\.json$/gi,'');
 if(head[0]===77&&head[1]===84&&head[2]===104&&head[3]===100){
  return {scores:[musical(parseMidi(bytes),title)],format:'Standard MIDI', details:'MIDI instruments are approximated with the current recorded sounds.'};
 }
 if(head[0]===80&&head[1]===75)throw Error('This file is a ZIP or compressed MusicXML. Extract it first and choose the actual note file.');
 return readNoteText(new TextDecoder().decode(bytes),{title});
}
