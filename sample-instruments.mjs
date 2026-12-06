import { assets, patchDefinitions } from './samples/catalog.mjs';

const alias = Object.freeze({keys:'piano',strings:'pad',openHat:'openhat',closedHat:'hat',hihat:'hat',bass808:'bass',sub:'bass',lead:'synth'});
const fetchCache=new Map(), decodedCache=new Map();
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const known=id=>typeof id==='string'&&(Object.hasOwn(alias,id)?alias[id]:id);
const own=(obj,key)=>Object.hasOwn(obj,key);
const finite=(n,fallback)=>Number.isFinite(n)?n:fallback;
const sourceRate=(note,anchor)=>2**(clamp(note-anchor,-36,36)/12);

export const recordedInstruments=Object.freeze(Object.entries(patchDefinitions)
  .map(([id,{label,kind,files}])=>Object.freeze({id,label,kind,source:'recorded',count:files.length})));
export const recordedSamplerCredits=Object.freeze([
  {name:'Versilian Community Sample Library',author:'Versilian Studios',url:'https://github.com/sgossner/VCSL',license:'CC0-1.0'},
  {name:'Versilian Studios Chamber Orchestra 2 Community Edition',author:'Versilian Studios',url:'https://github.com/sgossner/VSCO-2-CE',license:'CC0-1.0'},
  {name:'Roland TR-808 Sound Sample Set',author:'Michael Fischer',url:'https://github.com/tidalcycles/sounds-tr808-fischer',license:'CC0-1.0'},
  {name:'FreePats Spanish Classical Guitar',author:'Roberto, FreePats',url:'https://freepats.zenvoid.org/Guitar/acoustic-guitar.html',license:'CC0-1.0'}
]);
export const supportsRecordedInstrument=id=>own(patchDefinitions,known(id));
const genericLaneAliases=Object.freeze({melody:'piano',other:'piano',closedhat:'hat'});
export function resolveLanePatch(lane){
  for(const id of [lane?.instrument,lane?.id]){
    const patch=typeof id==='string'&&own(genericLaneAliases,id)?genericLaneAliases[id]:known(id);
    if(typeof patch==='string'&&own(patchDefinitions,patch))return patch;
  }
  return 'piano';
}
export const hasInstrumentSample=(bank,id)=>Boolean(bank?.patches?.[known(id)]?.samples?.length);

function abortError(signal){return signal?.reason??new DOMException('Sample loading was canceled.','AbortError');}
function waitFor(result,signal){
  if(!signal)return result;
  if(signal.aborted)return Promise.reject(abortError(signal));
  return new Promise((resolve,reject)=>{
    const stop=()=>reject(abortError(signal));
    signal.addEventListener('abort',stop,{once:true});
    result.then(x=>{signal.removeEventListener('abort',stop);resolve(x);},e=>{signal.removeEventListener('abort',stop);reject(e);});
  });
}
function cached(cache,key,task){
  if(!cache.has(key)){
    const work=Promise.resolve().then(task).catch(error=>{cache.delete(key);throw error;});
    cache.set(key,work);
  }
  return cache.get(key);
}
function assetUrl(file){
  if(!/^[a-z0-9-]+\.[a-z0-9]+$/.test(file))throw new Error('Invalid sample filename.');
  return new URL('./samples/'+file,import.meta.url);
}
const limits={maxBytes:248*1024,minDuration:.015,maxDuration:30};
function decodeBuffer(ctx,data){
  return new Promise((resolve,reject)=>{
    try {
      const answer=ctx.decodeAudioData(data,resolve,reject);
      if(answer?.then)answer.then(resolve,reject);
    } catch(error){reject(error);}
  });
}
async function decodeAsset(ctx,key,fetcher,localDownloads,localDecodes){
  const item=assets[key];
  if(!item)throw new Error('Recording “'+key+'” is not in the instrument bank.');
  const url=assetUrl(item.file), cacheable=fetcher===globalThis.fetch;
  const fetchAudio=async ()=>{
    const response=await fetcher(url,{credentials:'same-origin'});
    if(!response.ok)throw new Error('HTTP '+response.status+' for '+item.file);
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength<32||bytes.byteLength>limits.maxBytes)throw new Error('Unexpected recording length for '+item.file);
    return bytes;
  };
  const decode=async()=>{
    const data=await cached(cacheable?fetchCache:localDownloads,url.href,fetchAudio);
    const buffer=await decodeBuffer(ctx,data.slice(0));
    if(!buffer||buffer.duration<limits.minDuration||buffer.duration>limits.maxDuration||!buffer.numberOfChannels)throw new Error('Recorded audio could not be decoded: '+item.file);
    return buffer;
  };
  const buffer=await cached(cacheable?decodedCache:localDecodes,url.href+'@'+ctx.sampleRate,decode);
  if(decodedCache.size>18)decodedCache.delete(decodedCache.keys().next().value);
  if(!(item.offset>=0&&item.duration>0&&item.offset+item.duration<buffer.duration+.035))throw new Error('Recording range is invalid: '+item.file);
  return {...item,buffer};
}

export async function loadInstrumentSamples(ctx,{ids=recordedInstruments.map(x=>x.id),signal,fetch:fetcher=globalThis.fetch}={}){
  if(!ctx||typeof ctx.decodeAudioData!=='function'||typeof fetcher!=='function')throw new Error('This browser does not support loading instrument recordings.');
  if(signal?.aborted)throw abortError(signal);
  const requested=[...new Set(Array.from(typeof ids==='string'?[ids]:ids,known))];
  const patches=Object.create(null), localDownloads=new Map(), localDecodes=new Map();
  const pending=Promise.all(requested.map(async id=>{
    const patch=own(patchDefinitions,id)?patchDefinitions[id]:null;
    if(!patch)throw new Error('No recorded sample is available for “'+id+'”.');
    try{
      const samples=await Promise.all(patch.files.map(key=>decodeAsset(ctx,key,fetcher,localDownloads,localDecodes)));
      patches[id]=Object.freeze({...patch,samples:Object.freeze(samples)});
    } catch(error){
      throw new Error('Could not load the '+patch.label+' recordings. '+(error?.message??'Try reloading the sound bank.'),{cause:error});
    }
  }));
  await waitFor(pending,signal);
  return Object.freeze({source:'recorded',sampleRate:ctx.sampleRate,patches:Object.freeze(patches),has:id=>Boolean(patches[known(id)])});
}

function sampleFor(patch,note,kit,alternate,velocity){
  const all=patch.samples;
  if(patch.kind==='drum'){
    const acoustic=['brush','room','dusty','soft'].includes(kit);
    const color=acoustic?'acoustic':kit==='tight'||kit==='snap'?'tight':'machine';
    const candidates=all.filter(x=>x.variant===color);
    const machine=all.filter(x=>x.variant==='machine');
    const list=candidates.length?candidates:machine.length?machine:all;
    return list[Math.abs(alternate??0)%list.length];
  }
  const sorted=all.map((s,i)=>({s,i,cost:Math.abs((s.root??60)-note)+(s.layer==='soft'&&velocity>.7?.08:s.layer==='hard'&&velocity<.46?.08:0)}))
    .sort((a,b)=>a.cost-b.cost||a.i-b.i);
  return sorted[0].s;
}

export function scheduleSampleHit(ctx,bank,id,{at=ctx.currentTime,velocity=.7,note,chord,gate,roll=0,step=.125,slide=0,destination=ctx.destination,kit,alternate=0,level=1}={}){
  id=known(id);
  const patch=bank?.patches?.[id];
  if(!patch?.samples?.length)throw new Error('No recording was loaded for “'+id+'”.');
  const hit=Math.max(ctx.currentTime,finite(at,ctx.currentTime));
  velocity=clamp(finite(velocity,.7),0,1);
  level=clamp(finite(level,1),0,2);
  if(velocity===0||level===0)return [];
  const isDrum=patch.kind==='drum';
  const notes=isDrum?[null]:[...new Set(Array.isArray(chord)&&chord.some(Number.isFinite)?chord.filter(Number.isFinite).slice(0,6):[finite(note,patch.root??60)])];
  const repeats=isDrum?Math.round(clamp(finite(roll,0),0,4)):0;
  const nodes=[];
  for(let r=0;r<=repeats;r++){
    for(const [i,midi] of notes.entries()){
      const s=sampleFor(patch,midi,kit,Math.floor(finite(alternate,0))+r,velocity);
      const start=hit+r*finite(step,.125)/(repeats+1);
      const source=ctx.createBufferSource(), scale=ctx.createGain();
      const rate=isDrum?finite(s.rate,1):sourceRate(clamp(midi,0,127),s.root??60);
      const gainVelocity=(r===0?velocity:velocity*(.66+r*.05))*level*(patch.level??.8)*(s.level??1)/(notes.length**.64);
      const voiceOffset=finite(s.offset,0);
      const sourceTime=Math.max(.02,Math.min(s.duration,s.buffer.duration-voiceOffset)/rate);
      const requested=Number.isFinite(gate)&&gate>0?gate:undefined;
      // A grid gate describes a drum hit position, not when its natural tail should
      // be cut. Keep a little tail for body without smearing fast hi-hat rolls.
      const drumTail=id==='kick'?.18:id==='snare'||id==='snare-room'?.20:id==='clap'?.145:0;
      const hold=requested===undefined?Math.min(sourceTime,patch.maxGate??sourceTime):
        Math.min(sourceTime,Math.max(requested,drumTail));
      const attack=Math.min(hold*.24,patch.attack??.003);
      const end=start+hold;
      const release=Math.min(hold*.45,patch.release??.045);
      source.buffer=s.buffer;
      source.playbackRate.setValueAtTime(rate,start);
      if(!isDrum&&slide&&hold>.05)source.playbackRate.exponentialRampToValueAtTime(rate*2**(clamp(slide,-12,12)/12),start+Math.min(hold*.77,.22));
      scale.gain.setValueAtTime(.0001,start);
      scale.gain.linearRampToValueAtTime(gainVelocity,start+attack);
      scale.gain.setValueAtTime(gainVelocity,Math.max(start+attack,end-release));
      scale.gain.linearRampToValueAtTime(.0001,end);
      source.connect(scale); scale.connect(destination);
      source.start(start,voiceOffset);
      source.stop(end+.002);
      (source.addEventListener?.bind(source)??((_,fn)=>{source.onended=fn;}))('ended',()=>{source.disconnect();scale.disconnect();},{once:true});
      nodes.push(source);
    }
  }
  return nodes;
}

