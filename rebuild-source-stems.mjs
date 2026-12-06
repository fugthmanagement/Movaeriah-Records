import {wave} from './audio.js';

export const SOURCE_ROLES=Object.freeze(['drums','bass','other','vocals']);
export const SOURCE_RATE=44100;
const CAP=60*SOURCE_RATE;
export function packAlignedPCM(entries){
 if(!Array.isArray(entries)||!entries.length)throw Error('Choose at least one original stem.');
 const duration=Math.max(...entries.map(x=>x.buffer.length));
 if(!duration||duration>CAP)throw Error('Trim original stems to an aligned clip of 60 seconds or less first.');
 const tracks=new Map();
 for(const {name,buffer} of entries){
  if(!SOURCE_ROLES.includes(name)||tracks.has(name)||buffer.sampleRate!==SOURCE_RATE)throw Error('Invalid original stem.');
  const pair=[new Float32Array(duration),new Float32Array(duration)];
  pair[0].set(buffer.getChannelData(0));pair[1].set(buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1)));
  tracks.set(name,pair);
 }
 const mix=[new Float32Array(duration),new Float32Array(duration)];
 for(const pair of tracks.values()) for(let j=0;j<2;j++)for(let i=0;i<duration;i++)mix[j][i]+=pair[j][i];
 let peak=1;for(const channel of mix)for(const n of channel)peak=Math.max(peak,Math.abs(n));
 if(peak>1)for(const channel of mix)for(let i=0;i<duration;i++)channel[i]/=peak;
 const wav=pair=>wave({length:duration,sampleRate:SOURCE_RATE,numberOfChannels:2,getChannelData:i=>pair[i]});
 const silentPair=[new Float32Array(duration),new Float32Array(duration)];
 let silent;
 const stems=SOURCE_ROLES.filter(name=>name!=='vocals'||tracks.has(name)).map(name=>{
  const pair=tracks.get(name);
  return {name,blob:pair?wav(pair):(silent??=wav(silentPair))};
 });
 return {stems,mix:wav(mix),duration:duration/SOURCE_RATE,roles:[...tracks.keys()]};
}

export async function importAlignedStems(files){
 if(!files.length)throw Error('Choose at least one original stem.');
 if(files.some(x=>!(x.file instanceof Blob)||!x.file.size))throw Error('Choose nonempty audio files.');
 if(files.reduce((n,x)=>n+x.file.size,0)>64*1024*1024)throw Error('Choose up to 64 MB total for this local import.');
 const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
 if(!Offline)throw Error('This browser cannot decode audio locally.');
 const context=new Offline(2,1,SOURCE_RATE), entries=[];
 for(const {name,file} of files){
  let buffer;
  try{buffer=await context.decodeAudioData(await file.arrayBuffer());}
  catch{throw Error('Could not open the '+name+' stem. Try WAV or MP3.');}
  if(buffer.length>CAP)throw Error('The '+name+' stem is over 60 seconds. Export the same shorter range for each track.');
  entries.push({name,buffer});
 }
 return packAlignedPCM(entries);
}

// Align a supplied score to the original track windows. The estimates are only
// used for vocal activity; unprovided instrument parts are not invented.
export function alignSuppliedScore(result,score,withVocals=false){
 const source=score.segments;
 const segments=result.segments.map(window=>{
  const lanes=new Map();
  for(const old of source){
   if(old.start>=window.end||old.end<=window.start)continue;
   for(const lane of old.lanes){
    if(lane.id==='vocals')continue;
    for(const note of lane.notes){
     const start=Math.max(window.start,note.start), end=Math.min(window.end,note.start+note.duration);
     if(end<=start)continue;
     if(!lanes.has(lane.id))lanes.set(lane.id,{...lane,notes:[]});
     lanes.get(lane.id).notes.push({...note,start,duration:end-start});
    }
   }
  }
  if(withVocals)for(const lane of window.lanes.filter(l=>l.id==='vocals'))lanes.set(lane.id,{...lane,notes:[],hidden:true});
  return {...window,lanes:[...lanes.values()]};
 });
 return {...result,tempo:undefined,bpm:score.bpm,segments};
}
