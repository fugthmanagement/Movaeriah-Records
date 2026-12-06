// Optional private, local audio-to-note pass. Model by Spotify AB (Apache 2.0).
const MODEL='https://raw.githubusercontent.com/spotify/basic-pitch/9991303bba609a3b93089d13ec80d1d495083596/basic_pitch/saved_models/icassp_2022/nmp.onnx';
const MODEL_SHA='2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec';
const ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const RATE=22050, FFT_HOP=256, INPUT=43844, OVERLAP=30, HOP=INPUT-OVERLAP*FFT_HOP;
const INPUT_KEY='serving_default_input_2:0', NOTE='StatefulPartitionedCall:1', ONSET='StatefulPartitionedCall:2';
const PITCHES=88, LIMIT=30;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const abort=signal=>signal?.reason??new DOMException('Cancelled.','AbortError');

export function decodeBasicPitchFrames(frames,onsets,secondsAt,duration,kind){
 const out=[], total=frames.length/PITCHES;
 const low=kind==='bass'?0:12, high=kind==='bass'?42:83;
 for(let p=low;p<=high;p++){
  const at=t=>t>=0&&t<total?frames[t*PITCHES+p]:0;
  const onset=t=>t>=0&&t<total?onsets[t*PITCHES+p]:0;
  let start=-1, last=-1, sum=0, count=0, peak=0;
  const finalize=()=>{
   if(start>=0&&last-start>=5&&peak>=.42){
    const t=clamp(secondsAt(start),0,duration), stop=clamp(secondsAt(last+1),t,duration);
    if(stop-t>=.053){
     out.push({start:Math.round(t*1000)/1000,duration:Math.round((stop-t)*1000)/1000,pitch:p+21,
      velocity:Math.round(clamp(.33+.54*Math.sqrt(sum/count),.35,.95)*1000)/1000,
      confidence:Math.round(clamp(peak*.68+sum/count*.32,0,1)*1000)/1000});
    }
   }
   start=-1;last=-1;sum=0;count=0;peak=0;
  };
  for(let t=0;t<total;t++){
   const value=at(t), a=onset(t);
   const attack=a>=.44&&a>=onset(t-1)&&a>onset(t+1)&&Math.max(value,at(t+1),at(t+2))>.26;
   if(start>=0&&(t-last>4||(attack&&t-start>=8)))finalize();
   if(start<0&&(attack||(value>.52&&at(t+1)>.48&&at(t+2)>.43)))start=t;
   if(start>=0&&value>=.27){last=t;sum+=value;count++;peak=Math.max(peak,value);}
  }
  finalize();
 }
 return out.sort((a,b)=>a.start-b.start||a.pitch-b.pitch);
}

async function verifiedModel(){
 const r=await fetch(MODEL,{credentials:'omit'});
 if(!r.ok)throw Error('The optional note model could not download.');
 const data=await r.arrayBuffer();
 if(data.byteLength!==230444)throw Error('The note model download was incomplete.');
 const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('');
 if(sha!==MODEL_SHA)throw Error('The note model did not match the pinned release.');
 return data;
}

export async function runBasicPitchPCM(samples,{kind='other',onProgress}={}){
 if(!(samples instanceof Float32Array)||samples.length>RATE*LIMIT||samples.length<RATE*.13)throw Error('Choose at least 0.13 seconds and up to 30 seconds for enhanced notes.');
 let peak=0;for(const x of samples)peak=Math.max(peak,Math.abs(x));
 if(peak<.001)return [];
 const gain=Math.min(12,.86/peak);
 const {InferenceSession,Tensor,env}=await import(ORT+'ort.wasm.min.mjs');
 env.wasm.wasmPaths=ORT;
 env.wasm.numThreads=1;
 const model=await InferenceSession.create(await verifiedModel(),{executionProviders:['wasm']});
 try{
  const PAD=(OVERLAP/2)*FFT_HOP, length=samples.length/RATE;
  const windows=Math.ceil((samples.length+PAD)/HOP), frames=[], onsets=[], times=[];
  for(let w=0;w<windows;w++){
   const input=new Float32Array(INPUT), from=w*HOP-PAD;
   for(let i=Math.max(0,-from);i<INPUT&&from+i<samples.length;i++)input[i]=samples[from+i]*gain;
   const tensor=new Tensor('float32',input,[1,INPUT,1]);
   let output;
   try{output=await model.run({[INPUT_KEY]:tensor},[NOTE,ONSET]);}
   finally{tensor.dispose();}
   try{
    const notes=output[NOTE],starts=output[ONSET],n=notes.dims[1];
    if(notes.dims[2]!==PITCHES||n<=OVERLAP||starts.data.length!==notes.data.length)throw Error('Unexpected note model output.');
    for(let f=OVERLAP/2;f<n-OVERLAP/2;f++){
     const t=(from+f*FFT_HOP)/RATE;
     if(t>=length)break;
     times.push(t);
     for(let j=0;j<PITCHES;j++){frames.push(notes.data[f*PITCHES+j]);onsets.push(starts.data[f*PITCHES+j]);}
    }
   }finally{for(const x of Object.values(output))x.dispose();}
   onProgress?.((w+1)/windows);
  }
  const frameAt=t=>times[t]??length;
  return decodeBasicPitchFrames(frames,onsets,frameAt,length,kind);
 }finally{await model.release();}
}

export async function refinePitchNotes(blob,{signal,onProgress,kind='other',offset=0,duration=LIMIT}={}){
 if(signal?.aborted)throw abort(signal);
 if(!(blob instanceof Blob)||blob.size<44||blob.size>50*1024*1024)throw Error('The isolated track is missing or too large.');
 const C=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
 if(!C||typeof Worker!=='function')throw Error('Enhanced notes need browser audio and workers.');
 const decoded=await new C(1,1,RATE).decodeAudioData(await blob.arrayBuffer());
 if(signal?.aborted)throw abort(signal);
 const from=clamp(Math.round((Number(offset)||0)*RATE),0,decoded.length), size=Math.min(decoded.length-from,Math.round(clamp(Number(duration)||LIMIT,0,LIMIT)*RATE));
 const pcm=new Float32Array(size);
 for(let c=0;c<decoded.numberOfChannels;c++){
  const data=decoded.getChannelData(c);
  for(let i=0;i<size;i++)pcm[i]+=data[from+i]/decoded.numberOfChannels;
 }
 return new Promise((resolve,reject)=>{
  const worker=new Worker(import.meta.url,{type:'module'});
  const close=()=>{signal?.removeEventListener('abort',cancel);worker.terminate();};
  const fail=err=>{close();reject(err);};
  const cancel=()=>fail(abort(signal));
  signal?.addEventListener('abort',cancel,{once:true});
  if(signal?.aborted){cancel();return;}
  worker.onmessage=({data})=>{
   if(data.type==='progress'){try{onProgress?.(data.progress);}catch(err){fail(err);}return;}
   if(data.type==='result'){close();resolve(data.notes);return;}
   fail(Error(data.message||'Enhanced note analysis failed.'));
  };
  worker.onerror=e=>fail(Error(e.message||'Could not open the enhanced note worker.'));
  worker.onmessageerror=()=>fail(Error('The note worker response was invalid.'));
  try{worker.postMessage({pcm,kind},[pcm.buffer]);}catch(e){fail(e);}
 });
}

if(typeof WorkerGlobalScope!=='undefined'&&globalThis instanceof WorkerGlobalScope){
 self.onmessage=async({data})=>{
  try{
   const notes=await runBasicPitchPCM(data.pcm,{kind:data.kind,onProgress:progress=>self.postMessage({type:'progress',progress})});
   self.postMessage({type:'result',notes});
  }catch(error){self.postMessage({type:'error',message:error?.message??'Enhanced analysis failed.'});}
 };
}
