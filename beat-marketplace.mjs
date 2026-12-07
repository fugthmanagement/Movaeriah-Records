const maxWave = 64 * 1024 * 1024;
const maxHeader = 2048;
const dbName = 'movaeriah-artist-beats';
let dbPromise;
const str = (value, limit) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0,limit) : '';
export function beatMetadata({title,bpm,duration,genre} = {}){
 return {title:str(title,80)||'Untitled beat',genre:str(genre,40)||'Instrumental',
  bpm:Number.isFinite(bpm)&&bpm>=30&&bpm<=300?Math.round(bpm*100)/100:null,
  duration:Number.isFinite(duration)&&duration>0&&duration<=900?Math.round(duration*1000)/1000:null};
}
const id = () => globalThis.crypto.randomUUID();
const tag = (view,offset) => String.fromCharCode(...Array.from({length:4},(_,i)=>view.getUint8(offset+i)));
async function inspectWave(wav){
 if(!(wav instanceof Blob)||wav.size<44||wav.size>maxWave)throw Error('Choose a WAV beat under 64 MB.');
 const partial=async(offset,length)=>new DataView(await wav.slice(offset,offset+length).arrayBuffer());
 const root=await partial(0,12);
 if(tag(root,0)!=='RIFF'||tag(root,8)!=='WAVE'||root.getUint32(4,true)!==wav.size-8)throw Error('This is not a complete RIFF WAV file.');
 let fmt,fmtChunk,frames,dataChunk,metadata;
 for(let offset=12,i=0;offset<wav.size&&i<64;i++){
  if(offset+8>wav.size)throw Error('The WAV chunk is truncated.');
  const header=await partial(offset,8),name=tag(header,0),n=header.getUint32(4,true),start=offset+8;
  const end=start+n+(n&1);
  if(end>wav.size)throw Error('The WAV chunk is truncated.');
  if(name==='fmt '&&n>=16){
   if(fmtChunk)throw Error('This WAV contains multiple format chunks.');
   fmt=await partial(start,16);fmtChunk={offset,end};
  }
  if(name==='data'){
   if(dataChunk)throw Error('This WAV contains multiple audio chunks.');
   frames=n;dataChunk={offset,end};
  }
  if(name==='mvbt'){
   if(metadata||n>maxHeader)throw Error('Invalid artist-pack metadata.');
   try{metadata=JSON.parse(await wav.slice(start,start+n).text());}catch{throw Error('Invalid artist-pack metadata.');}
   if(metadata?.format!=='movaeriah-artist-beat'||metadata.version!==1)throw Error('Unsupported artist-pack version.');
  }
  if(end===wav.size)break;
  if(i===63)throw Error('The WAV has too many chunks.');
  offset=end;
 }
 const rate=fmt?.getUint32(4,true),frameBytes=fmt?.getUint16(12,true),channels=fmt?.getUint16(2,true);
 const encoding=fmt?.getUint16(0,true),bits=fmt?.getUint16(14,true);
 if(![1,3].includes(encoding)||![1,2].includes(channels)||![8,16,24,32].includes(bits)||
   (encoding===3&&bits!==32)||frameBytes!==(bits/8)*channels||!frames||rate<8000||rate>192000||frames%frameBytes)throw Error('Use mono or stereo PCM WAV audio.');
 const duration=frames/(rate*frameBytes);
 if(duration>900)throw Error('Artist packs support up to 15 minutes.');
 return {duration,metadata,fmtChunk,dataChunk};
}
// Only preserve format and sample chunks; arbitrary file metadata is never
// copied when preparing a shareable beat.
function cleanWave(wav,info,extra){
 const {fmtChunk:f,dataChunk:d}=info;
 const length=12+(f.end-f.offset)+(d.end-d.offset)+(extra?.length??0);
 if(length>maxWave)throw Error('This beat is too large for an artist pack.');
 const root=new Uint8Array(12);
 root.set(new TextEncoder().encode('RIFF'));root.set(new TextEncoder().encode('WAVE'),8);
 new DataView(root.buffer).setUint32(4,length-8,true);
 return new Blob([root,wav.slice(f.offset,f.end),wav.slice(d.offset,d.end),...(extra?[extra]:[])],{type:'audio/wav'});
}
export async function openArtistPack(wav){
 const info=await inspectWave(wav),{duration,metadata}=info;
 const title=typeof wav.name==='string'?wav.name.replace(/(?:\.movaeriah)?\.wav$/i,''):undefined;
 return {...beatMetadata({...metadata,title:metadata?.title||title,duration}),wav:cleanWave(wav,info)};
}
export async function makeArtistPack(beat){
 const {wav}=beat,info=await inspectWave(wav);
 const data=new TextEncoder().encode(JSON.stringify({format:'movaeriah-artist-beat',version:1,...beatMetadata({...beat,duration:info.duration})}));
 const chunk=new Uint8Array(8+data.length+(data.length&1));
 chunk.set(new TextEncoder().encode('mvbt'));new DataView(chunk.buffer).setUint32(4,data.length,true);chunk.set(data,8);
 return cleanWave(wav,info,chunk);
}
function database(){
 if(!globalThis.indexedDB)throw Error('This browser cannot save a local marketplace draft.');
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  const req=indexedDB.open(dbName,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('beats',{keyPath:'id'});
  req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();dbPromise=undefined;};resolve(db);};
  req.onerror=()=>reject(req.error);
 }).catch(e=>{dbPromise=undefined;throw e;});
 return dbPromise;
}
async function access(mode,work){
 const db=await database();
 return new Promise((resolve,reject)=>{
  const transaction=db.transaction('beats',mode),req=work(transaction.objectStore('beats'));
  transaction.oncomplete=()=>resolve(req.result);
  transaction.onabort=transaction.onerror=()=>reject(transaction.error||Error('The marketplace action could not be completed.'));
 });
}
export async function saveBeatDraft(beat){
 const info=await inspectWave(beat.wav);
 const item={...beatMetadata({...beat,duration:info.duration}),wav:cleanWave(beat.wav,info),id:id(),createdAt:Date.now(),kind:'local'};
 await access('readwrite',store=>store.add(item));
 return item;
}
export async function listBeatDrafts(){
 return (await access('readonly',store=>store.getAll())).sort((a,b)=>b.createdAt-a.createdAt);
}
export function getBeatDraft(beatId){
 if(!/^[0-9a-f-]{36}$/i.test(beatId||''))return Promise.resolve(undefined);
 return access('readonly',store=>store.get(beatId));
}
export function removeBeatDraft(beatId){return access('readwrite',store=>store.delete(beatId));}

function safeFilename(title){return str(title,80).replace(/[^\p{L}\p{N} _-]+/gu,'').trim().replace(/\s+/g,'-')||'marketplace-beat';}
export function downloadBeatFile(blob,title,pack=false){
 const href=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=href;a.download=safeFilename(title)+(pack?'.movaeriah.wav':'.wav');
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
}
export async function shareBeatAudio({wav,title},pack=false){
 if(!(wav instanceof Blob)||!wav.size)throw Error('Render the beat first.');
 if(typeof navigator.share==='function'&&typeof File==='function'){
  const file=new File([wav],safeFilename(title)+(pack?'.movaeriah.wav':'.wav'),{type:'audio/wav'});
  const payload={files:[file],title:beatMetadata({title}).title};
  try{
   if(navigator.canShare?.(payload)){await navigator.share(payload);return 'shared';}
  }catch(e){if(e?.name==='AbortError')return 'cancelled';}
 }
 downloadBeatFile(wav,title,pack);return 'downloaded';
}
export async function prepareArtistShare(beat){return {...beat,wav:await makeArtistPack(beat)};}

function publicAudioUrl(value){
 let url;
 try{url=new URL(str(value,650));}catch{throw Error('Enter a direct, public HTTPS audio URL.');}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.port||
   !/\.[a-z]{2,}$/i.test(url.hostname)||
   /(?:^|\.)(?:localhost|local|internal|test|example|invalid|onion)$/i.test(url.hostname)||
   !/\.(?:mp3|wav|ogg|opus|aac|m4a|flac|webm)$/i.test(url.pathname)){
  throw Error('Use a direct public HTTPS audio file without sign-in, credentials, or query tokens.');
 }
 return url.href;
}
export function makeArtistLink(beat,base){
 const metadata=beatMetadata(beat),url=new URL('./marketplace.html',base),params=new URLSearchParams();
 params.set('audio',publicAudioUrl(beat.audioUrl));params.set('title',metadata.title);params.set('genre',metadata.genre);
 if(metadata.bpm)params.set('bpm',String(metadata.bpm));
 url.hash=params.toString();return url.href;
}
export function readArtistLink(hash){
 if(typeof hash!=='string'||hash.length>2500)throw Error('This artist link is too large.');
 const params=new URLSearchParams(hash.replace(/^#/,''));
 if(!params.has('audio'))return undefined;
 return {...beatMetadata({title:params.get('title'),bpm:Number(params.get('bpm')),genre:params.get('genre')}),audioUrl:publicAudioUrl(params.get('audio'))};
}
export async function saveLinkedBeat(beat){
 const item={...beatMetadata(beat),audioUrl:publicAudioUrl(beat.audioUrl),id:id(),createdAt:Date.now(),kind:'link'};
 await access('readwrite',store=>store.add(item));
 return item;
}
