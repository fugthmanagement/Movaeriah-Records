// Local-only overdub: mic goes to the recording, never to the headphones.
let activeCapture;
export function artistBooth(beat){
 const n=(tag,text)=>{const x=document.createElement(tag);if(text)x.textContent=text;return x;};
 const panel=n('details'),open=n('summary','Record over beat'),help=n('p','Use headphones to keep the beat out of your microphone. Takes stay in this tab until you download them.'),
  row=n('div'),start=n('button','Start recording'),stop=n('button','Stop recording'),status=n('p'),result=n('div');
 panel.className='artist-booth';help.className='muted';row.className='row';status.className='status';status.setAttribute('role','status');
 start.type=stop.type='button';stop.disabled=true;
 row.append(start,stop);panel.append(open,help,row,status,result);
 let take,url,generation=0;
 function finish(capture){
  if(take===capture)take=undefined;
  try{capture.backing?.stop();}catch{}
  capture.mic?.getTracks().forEach(t=>t.stop());
  capture.stream?.getTracks().forEach(t=>t.stop());
  void capture.ctx?.close().catch(()=>{});
  if(activeCapture===capture)activeCapture=undefined;
  if(!take){stop.disabled=true;start.disabled=false;}
 }
 function end(discard=false){
  const capture=take;if(!capture)return;
  capture.discard=discard;
  if(capture.recorder&&capture.recorder.state!=='inactive'){capture.recorder.stop();return;}
  finish(capture);
 }
 stop.onclick=()=>end();
 start.onclick=async()=>{
  if(take)return;
  if(activeCapture){status.textContent='Stop recording on the other beat first.';return;}
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio||!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder!=='function'){
   status.textContent='Recording isn’t available in this browser. Download the beat to use in Studio.';return;
  }
  if(beat.duration>300){status.textContent='Use a beat of five minutes or less in this recorder.';return;}
  let ctx;try{ctx=new Audio();}catch{status.textContent='This browser could not start audio.';return;}
  const capture={ctx,chunks:[]},stamp=++generation;take=activeCapture=capture;
  start.disabled=true;stop.disabled=false;status.textContent='Allow microphone access to start…';
  try{
   await capture.ctx.resume();
   if(take!==capture)return;
   const media=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false},video:false});
   if(take!==capture){media.getTracks().forEach(t=>t.stop());return;}
   capture.mic=media;
   const buffer=await capture.ctx.decodeAudioData(await beat.wav.arrayBuffer());
   if(take!==capture)return;
   if(buffer.duration>300)throw Error('Use a beat of five minutes or less in this recorder.');
   const ctx=capture.ctx,dest=ctx.createMediaStreamDestination(),mic=ctx.createMediaStreamSource(media);
   const micLevel=ctx.createGain(),beatLevel=ctx.createGain(),monitor=ctx.createGain();
   micLevel.gain.value=.72;beatLevel.gain.value=.68;monitor.gain.value=.65;
   mic.connect(micLevel).connect(dest);
   const backing=ctx.createBufferSource();backing.buffer=buffer;
   backing.connect(beatLevel).connect(dest);backing.connect(monitor).connect(ctx.destination);
   capture.backing=backing;capture.stream=dest.stream;
   const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported?.(t));
   const rec=capture.recorder=new MediaRecorder(dest.stream,mime?{mimeType:mime}:undefined);
   rec.ondataavailable=e=>{if(e.data.size)capture.chunks.push(e.data);};
   rec.onerror=()=>{capture.discard=true;finish(capture);status.textContent='The recording could not be completed.';};
   rec.onstop=()=>{
    finish(capture);
    if(capture.discard||stamp!==generation)return;
    if(!capture.chunks.length){status.textContent='No audio was recorded. Try again.';return;}
    const blob=new Blob(capture.chunks,{type:rec.mimeType||capture.chunks[0].type});
    if(url)URL.revokeObjectURL(url);
    url=URL.createObjectURL(blob);
    const player=n('audio'),download=n('a','Download vocal + beat');
    player.controls=true;player.src=url;player.setAttribute('aria-label','Playback of recorded take');
    const ext=blob.type.includes('mp4')?'m4a':blob.type.includes('ogg')?'ogg':'webm';
    download.href=url;download.download='movaeriah-overdub.'+ext;download.className='button';
    result.replaceChildren(player,download);
    status.textContent='Take is ready. Download it before leaving this page.';
   };
   backing.onended=()=>{if(take===capture)end();};
   rec.start(500);backing.start(ctx.currentTime+.06);
   status.textContent='Recording mic and beat. Tap Stop when you finish.';
  }catch(e){
   if(take!==capture)return;
   finish(capture);status.textContent=e?.name==='NotAllowedError'?'Microphone permission was not granted.':e?.message||'Could not start recording.';
  }
 };
 return {panel,dispose:()=>{generation++;end(true);if(url)URL.revokeObjectURL(url);url=undefined;}};
}
