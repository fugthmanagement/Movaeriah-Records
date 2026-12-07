// Rebuild jobs are private to this browser origin. There is deliberately no
// network transport: an interrupted local worker only continues when reopened.
export const REBUILD_JOB_DB='movaeriah-rebuild-jobs';
export const REBUILD_JOB_VERSION=1;
export const REBUILD_JOB_TTL=7*24*60*60*1000;
export const REBUILD_AUDIO_LIMIT=128*1024*1024;
export const REBUILD_STEM_CACHE_LIMIT=72*1024*1024;
const currentKey='active';
const stageNames=new Set(['ready','separating','transcribing','redoing','paused','failed']);
const names=new Set(['drums','bass','other','vocals']);
const required=['drums','bass','other'];
const text=(x,fallback='')=>typeof x==='string'&&x.trim()?x.trim().slice(0,200):fallback;
const sound=x=>typeof Blob==='function'&&x instanceof Blob&&x.size>0;
const finite=(x,fallback=0)=>Number.isFinite(x)?x:fallback;
const id=()=>globalThis.crypto?.randomUUID?.()??'job-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const windowOffset=x=>Math.round(Math.max(0,Math.min(1799.999,finite(x,0)))*1000)/1000;
const sourceKey=id=>'source:'+id;
export const normalizeAnalysisSpan=x=>[15,30,60].includes(Number(x))?Number(x):60;
const stemKey=(id,offset,span)=>'stems:'+id+':'+windowOffset(offset)+':'+normalizeAnalysisSpan(span);
const enabledStage=(stage,fallback='ready')=>stageNames.has(stage)?stage:fallback;

const safeSettings=x=>({
  drumProfile:['balanced','snare-focus','strict'].includes(x?.drumProfile)?x.drumProfile:'balanced',
  uncertainNotes:['keep','soften','skip'].includes(x?.uncertainNotes)?x.uncertainNotes:'keep',
  ...(typeof x?.enhancedPitch==='boolean'?{enhancedPitch:x.enhancedPitch}:{})
});
function safeLearnedPlan(plan){
  if(!['timing','density','register','balanced'].includes(plan?.state)||!['balanced','strict','detail','drums'].includes(plan?.id))return null;
  const before=plan.before||{}, settings=plan.settings||{};
  if(![before.score,before.confidence,settings.sensitivity,settings.confidenceFloor,settings.maxVoices].every(Number.isFinite))return null;
  if(before.score<0||before.score>100||before.confidence<0||before.confidence>100||
   settings.sensitivity<0||settings.sensitivity>1||settings.confidenceFloor<.3||settings.confidenceFloor>.72||
   ![1,2,3].includes(settings.maxVoices))return null;
  return {id:plan.id,state:plan.state,before:{score:before.score,confidence:before.confidence},
    settings:{sensitivity:settings.sensitivity,confidenceFloor:settings.confidenceFloor,maxVoices:settings.maxVoices,
     ...(settings.drumProfile==='snare-focus'?{drumProfile:'snare-focus'}:{})}};
}
export function safeRebuildPending(x){
  if(!x||typeof x!=='object'||!['analyze','redo'].includes(x.kind))return null;
  if(x.kind==='redo'){
    if(!Number.isInteger(x.segmentIndex)||x.segmentIndex<0||x.segmentIndex>=20||!text(x.segmentId))return null;
    const plan=safeLearnedPlan(x.learnedPlan);
    return {kind:'redo',offset:windowOffset(x.offset),span:normalizeAnalysisSpan(x.span),segmentIndex:x.segmentIndex,segmentId:text(x.segmentId),
      mode:['balanced','strict','sensitive'].includes(x.mode)?x.mode:'balanced',settings:safeSettings(x.settings),...(plan?{learnedPlan:plan}:{})};
  }
  return {kind:'analyze',offset:windowOffset(x.offset),span:normalizeAnalysisSpan(x.span),settings:safeSettings(x.settings)};
}
export function classifyLocalRebuild(job){
  if(!job)return 'missing';
  if(job.pending&&['separating','transcribing','redoing','paused','failed'].includes(job.stage))return 'resume';
  return 'ready';
}
export function makeLocalJob({file, name, snapshot, jobId, now=Date.now()}={}){
  if(file!=null&&(!sound(file)||file.size>REBUILD_AUDIO_LIMIT))throw new Error('Choose audio under 128 MB for local recovery.');
  return {version:REBUILD_JOB_VERSION,jobId:text(jobId,id()),kind:file?'audio':'score',
    stage:'ready',pending:null,createdAt:now,updatedAt:now,
    source:file?{name:text(name??file.name,'Audio file'),type:text(file.type),bytes:file.size}:null,
    snapshot:snapshot??null,stems:[],storage:'local-device'};
}
function usable(record,now){
  return record?.version===REBUILD_JOB_VERSION&&typeof record?.jobId==='string'&&
    Number.isFinite(record.updatedAt)&&record.updatedAt>now-REBUILD_JOB_TTL;
}
function selectedStems(stems){
  if(!Array.isArray(stems))throw new Error('No separated stems are available to save locally.');
  const grouped=new Map();
  for(const item of stems){
    const name=String(item?.name??item?.id??'').toLowerCase();
    if(names.has(name)&&sound(item?.blob))grouped.set(name,{name,blob:item.blob});
  }
  if(required.some(name=>!grouped.has(name)))throw new Error('The local checkpoint needs drums, bass, and other stems.');
  return [...grouped.values()];
}
export function planStemCache(existing,newEntry,maxBytes=REBUILD_STEM_CACHE_LIMIT){
  const sorted=[newEntry,...(Array.isArray(existing)?existing:[]).filter(x=>x.key!==newEntry.key).sort((a,b)=>b.savedAt-a.savedAt)];
  let bytes=0;
  const keep=[],evict=[];
  for(const x of sorted){
    if(!Number.isFinite(x.bytes)||x.bytes<=0||bytes+x.bytes>maxBytes){evict.push(x);continue;}
    bytes+=x.bytes;keep.push(x);
  }
  return {keep,evict,bytes};
}

export function createRebuildJobStore(indexedDB=globalThis.indexedDB,{dbName=REBUILD_JOB_DB,now=()=>Date.now(),maxStemBytes=REBUILD_STEM_CACHE_LIMIT}={}){
  let opened;
  function open(){
    if(!indexedDB?.open)return Promise.reject(new Error('This browser doesn’t have local audio storage.'));
    if(!opened)opened=new Promise((resolve,reject)=>{
      const request=indexedDB.open(dbName,REBUILD_JOB_VERSION);
      request.onupgradeneeded=()=>{
        const db=request.result;
        for(const name of ['jobs','media'])if(!db.objectStoreNames.contains(name))db.createObjectStore(name);
      };
      request.onsuccess=()=>{
        const db=request.result;
        db.onversionchange=()=>{db.close();opened=undefined;};
        resolve(db);
      };
      request.onerror=()=>reject(request.error??new Error('Local audio storage could not open.'));
      request.onblocked=()=>reject(new Error('Close the other Genesis tab to open local audio storage.'));
    }).catch(error=>{opened=undefined;throw error;});
    return opened;
  }
  async function transact(mode,body){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['jobs','media'],mode);
      const jobs=tx.objectStore('jobs'), media=tx.objectStore('media');
      let result, problem;
      const finish=value=>{result=value;};
      const fail=error=>{problem=error;try{tx.abort();}catch{}};
      const each=(request,fn)=>{
        request.onsuccess=()=>{try{fn(request.result);}catch(error){fail(error);}};
      };
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(problem??tx.error??new Error('The local save was interrupted.'));
      tx.onerror=()=>{problem??=tx.error;};
      try{body({jobs,media,finish,each,fail});}catch(error){fail(error);}
    });
  }
  async function clear(jobId){
    return transact('readwrite',({jobs,media,finish,each})=>each(jobs.get(currentKey),entry=>{
      if(jobId&&entry?.jobId!==jobId){finish(false);return;}
      jobs.delete(currentKey);media.clear();finish(true);
    }));
  }
  async function get(){
    const result=await transact('readonly',({jobs,media,finish,each})=>each(jobs.get(currentKey),entry=>{
      if(!entry){finish(null);return;}
      if(!usable(entry,now())){finish({expired:true,jobId:entry.jobId});return;}
      if(entry.kind!=='audio'){finish({...entry,file:null});return;}
      each(media.get(sourceKey(entry.jobId)),file=>finish({...entry,file:sound(file)?file:null}));
    }));
    if(result?.expired){await clear(result.jobId);return null;}
    return result;
  }
  async function begin(input){
    const job=makeLocalJob({...input,now:now()});
    return transact('readwrite',({jobs,media,finish})=>{
      media.clear();
      if(job.source)media.put(input.file,sourceKey(job.jobId));
      jobs.put(job,currentKey);
      finish(job);
    });
  }
  function patch(jobId,next){
    return transact('readwrite',({jobs,finish,each})=>each(jobs.get(currentKey),old=>{
      if(!old||old.jobId!==jobId){finish(false);return;}
      const clean={...old,
        stage:enabledStage(next?.stage,old.stage),
        ...(Object.hasOwn(next,'pending')?{pending:safeRebuildPending(next.pending)}:{}),
        ...(Object.hasOwn(next,'snapshot')?{snapshot:next.snapshot??null}:{}),
        updatedAt:now()};
      jobs.put(clean,currentKey);finish(true);
    }));
  }
  function rememberStems(jobId,offset,stems,span=60){
    const saved=selectedStems(stems), key=stemKey(jobId,offset,span);
    return transact('readwrite',({jobs,media,finish,each})=>each(jobs.get(currentKey),old=>{
      if(!old||old.jobId!==jobId){finish(false);return;}
      const bytes=saved.reduce((n,x)=>n+x.blob.size,0), savedAt=now();
      if(bytes>maxStemBytes){finish(false);return;}
      const plan=planStemCache(old.stems,{key,offset:windowOffset(offset),span:normalizeAnalysisSpan(span),bytes,savedAt},maxStemBytes);
      for(const evicted of plan.evict)media.delete(evicted.key);
      media.put(saved,key);
      jobs.put({...old,stems:plan.keep,updatedAt:savedAt},currentKey);
      finish(true);
    }));
  }
  function getStems(jobId,offset,span=60){
    if(!jobId)return Promise.resolve(null);
    return transact('readonly',({jobs,media,finish,each})=>each(jobs.get(currentKey),old=>{
      if(!old||old.jobId!==jobId){finish(null);return;}
      each(media.get(stemKey(jobId,offset,span)),value=>finish(Array.isArray(value)?value:null));
    }));
  }
  return Object.freeze({get,begin,patch,rememberStems,getStems,clear});
}

