// Estimates a single pulse from isolated drum onsets; never moves the notes.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const weightOf=lane=>({kick:1,snare:1.3,clap:1.2,hat:.43,openhat:.55}[lane]??1);

export function estimateTempo(hits,{duration}={}){
 if(!Array.isArray(hits))return null;
 const events=[];
 for(const raw of hits.slice(0,12000)){
  const t=typeof raw==='number'?raw:raw?.start;
  if(!Number.isFinite(t)||t<0||t>120||Number.isFinite(duration)&&t>duration+.001)continue;
  const lane=raw?.lane??raw?.instrument;
  const v=Number.isFinite(raw?.velocity)?clamp(raw.velocity,.12,1):.75;
  const c=Number.isFinite(raw?.confidence)?clamp(raw.confidence,.12,1):.75;
  const w=weightOf(lane)*(.4+.6*v)*(.3+.7*c);
  events.push({t,w,snare:lane==='snare'||lane==='clap',quality:v*c,anchor:lane==='kick'||lane==='snare'||lane==='clap'});
 }
 events.sort((a,b)=>a.t-b.t);
 // Adjacent drum estimates of the same transient should vote once.
 const merged=[];
 for(const event of events){
  const prior=merged.at(-1);
  if(prior&&event.t-prior.t<.027){
   if(event.w>prior.w)prior.t=event.t;
   prior.w=Math.max(event.w,prior.w)+.12*Math.min(event.w,prior.w);
   prior.anchor||=event.anchor;
  }else merged.push({...event});
 }
 const span=(merged.at(-1)?.t??0)-(merged[0]?.t??0);
 if(merged.length<6||span<3.2)return null;
 if(merged.length>600){
  // Keep strong attacks without favoring one part of the excerpt.
  merged.sort((a,b)=>b.w-a.w);merged.length=600;merged.sort((a,b)=>a.t-b.t);
 }
 let mass=0;
 for(const e of merged){e.w*=e.anchor?1.18:1;mass+=e.w;}
 const candidates=[];
 for(let bpm=55;bpm<=200;bpm+=.25){
  let a=0,b=0,c=0,d=0;
  const angular=2*Math.PI*bpm/60;
  for(const e of merged){
   const x=e.t*angular;
   a+=e.w*Math.cos(x);b+=e.w*Math.sin(x);
   c+=e.w*Math.cos(2*x);d+=e.w*Math.sin(2*x);
  }
  const pulse=Math.hypot(a,b)/mass, subdivision=Math.hypot(c,d)/mass;
  let phase=Math.atan2(b,a), score=.76*pulse+.24*subdivision;
  if(pulse<.15)phase=Math.atan2(d,c)/2;
  // Prefer common half-time tactus only as a weak tie breaker.
  score-=.055*Math.abs(Math.log2(bpm/100));
  candidates.push({bpm,phase,score,pulse,subdivision});
 }
 let best=candidates.reduce((a,b)=>b.score>a.score?b:a);
 if(best.pulse<.42||best.score<.5)return fromAccents(events);
 // A half-time score is preferred only when the primary pulse itself has
 // substantial evidence. A subdivision alone can't make a fast pulse slower.
 const fast=best;
 const half=candidates.filter(c=>Math.abs(c.bpm-fast.bpm/2)<=Math.max(.75,fast.bpm*.008))
   .reduce((a,b)=>b.score>a.score?b:a,{score:0,pulse:0});
 if(half.bpm&&half.pulse>=.55&&half.score>=.54&&fast.score-half.score<.195)best=half;
 const isOctave=c=>Math.abs(c.bpm/(best.bpm*2)-1)<.015||Math.abs((2*c.bpm)/best.bpm-1)<.015;
 const competitors=candidates.filter(c=>Math.abs(c.bpm-best.bpm)>Math.max(3,best.bpm*.04));
 const competitor=competitors.filter(c=>!isOctave(c)).reduce((a,b)=>b.score>a.score?b:a,{score:0});
 const octave=competitors.filter(isOctave).reduce((a,b)=>b.score>a.score?b:a,{score:0});
 let estimate=best.bpm;
 const i=candidates.indexOf(best),left=candidates[i-1],right=candidates[i+1];
 if(left&&right){
  const q=left.score-2*best.score+right.score;
  if(q<0)estimate+=.125*clamp((left.score-right.score)/q,-1,1);
 }
 const seconds=60/estimate;
 let x=0,y=0;
 for(const e of merged){const v=2*Math.PI*e.t/seconds;x+=e.w*Math.cos(v);y+=e.w*Math.sin(v);}
 const phase=(Math.atan2(y,x)/(2*Math.PI)+1)%1;
 let beatOffset=phase*seconds;
 if(seconds-beatOffset<.0005)beatOffset=0;
 const bpm=Math.round(estimate*100)/100;
 const alternate=octave.bpm&&best.score-octave.score<.13?octave:competitor.bpm&&best.score-competitor.score<.12?competitor:null;
 const confidence=clamp(.48*best.pulse+.34*clamp((best.score-competitor.score)/.25,0,1)+.18*clamp(span/20,0,1)-(alternate ? .07 : 0),0,1);
 return {bpm,beatOffset:Math.round(beatOffset*1000)/1000,confidence:Math.round(confidence*100)/100,
   ...(alternate?{alternateBpm:alternate.bpm}:{})};
}

function fromAccents(events){
 // Heavy syncopation can cancel the aggregate pulse. Use repeating snare/clap
 // accents on quarter/eighth/sixteenth grids as a lower-confidence second pass.
 const accents=events.filter(e=>e.snare&&e.quality>=.23);
 if(accents.length<8||accents.at(-1).t-accents[0].t<7.25)return null;
 const total=accents.reduce((n,e)=>n+e.quality**2,0), fits=[];
 for(let bpm=55;bpm<=120;bpm+=.25){
  const mags=[],angle=2*Math.PI*bpm/60;
  let phase=0;
  for(const mult of [1,2,4]){
   let x=0,y=0;
   for(const e of accents){const a=e.t*angle*mult,w=e.quality**2;x+=w*Math.cos(a);y+=w*Math.sin(a);}
   mags.push(Math.hypot(x,y)/total);
   if(mult===1)phase=Math.atan2(y,x);
  }
  const score=.24*mags[0]+.44*mags[1]+.32*mags[2]-.07*Math.abs(Math.log2(bpm/88));
  fits.push({bpm,score,phase,mags});
 }
 const top=fits.reduce((a,b)=>a.score>b.score?a:b);
 const next=fits.filter(f=>Math.abs(f.bpm-top.bpm)>3.3).reduce((a,b)=>a.score>b.score?a:b,{score:0});
 const margin=top.score-next.score;
 if(top.score<.58||top.mags[0]<.32||top.mags[1]<.46||margin<.065)return null;
 const k=fits.indexOf(top),l=fits[k-1],r=fits[k+1];
 let refined=top.bpm;
 if(l&&r){const q=l.score-2*top.score+r.score;if(q<0)refined+=.125*clamp((l.score-r.score)/q,-1,1);}
 let x=0,y=0;
 for(const e of accents){const a=e.t*2*Math.PI*refined/60,w=e.quality**2;x+=w*Math.cos(a);y+=w*Math.sin(a);}
 const beatOffset=((Math.atan2(y,x)/(2*Math.PI)+1)%1)*60/refined;
 const bpm=Math.round(refined*100)/100;
 return {bpm,beatOffset:Math.round(beatOffset*1000)/1000,confidence:Math.round(clamp(.34+margin+.13*top.score,.43,.68)*100)/100,
   ...(top.mags[1]>.56&&bpm<=100?{alternateBpm:Math.round(bpm*2*100)/100}:{}),method:'accent-grid'};
}
