// Source-relative vocal activity and a conservative subtraction pass for
// zero-lag voice bleed in the separated accompaniment. No raw audio in scores.
function rms(a,start,end){
 let sum=0;
 for(let i=start;i<end;i++)sum+=(a?.[i]??0)**2;
 return Math.sqrt(sum/Math.max(1,end-start));
}
export function vocalActivity(source,rate,start,end){
 const v=source.vocals;
 if(!v?.length)return [];
 const width=Math.max(10,Math.round(rate*.04)), from=Math.round(start*rate), to=Math.min(v.length,Math.floor(end*rate));
 let run; const ranges=[];
 for(let a=from;a<to;a+=width){
  const b=Math.min(to,a+width), lead=rms(v,a,b);
  const competing=Math.max(rms(source.other,a,b),rms(source.drums,a,b)*.8,rms(source.bass,a,b)*.55);
  if(lead>=Math.max(.0035,competing*.10)){
   if(run&&a-run.end<=width*2)run.end=b;
   else {run={start:a,end:b};ranges.push(run);}
  }
 }
 const ms=x=>Math.round(1000*x)/1000;
 return ranges.filter(r=>r.end-r.start>=width*2).map(r=>({start:ms(r.start/rate),duration:ms((r.end-r.start)/rate)}));
}
export function reduceAlignedVocalBleed(other,voice,rate,from=0,to=other?.length??0){
 if(!other?.length||!voice?.length)return other;
 const hop=Math.max(32,Math.round(rate*.04)), begin=Math.max(0,from|0), end=Math.min(to|0,other.length,voice.length);
 if(end<=begin)return other;
 const horizon=Math.max(1,Math.ceil((end-begin)/hop));
 const slopes=new Float32Array(horizon+1);
 for(let j=0;j<=horizon;j++){
  const center=begin+j*hop,a=Math.max(0,center-hop),b=Math.min(other.length,voice.length,center+hop);
  let cross=0, vv=0, yy=0, v=0, y=0;
  for(let i=a;i<b;i++){
   const x=voice[i], z=other[i]; cross+=x*z;vv+=x*x;yy+=z*z;v+=x;y+=z;
  }
  const n=Math.max(1,b-a);
  cross-=v*y/n;vv-=v*v/n;yy-=y*y/n;
  if(vv/n<.0035**2||yy<=0)continue;
  const coherence=cross/Math.sqrt(vv*yy);
  // Leave accompaniment alone unless the same waveform is measurably
  // present at a weaker level. Ignore anti-phase / dominant instrumental tone.
  const ratio=cross/vv;
  if(coherence>.40&&ratio>.025&&ratio<.80)slopes[j]=ratio*Math.min(1,(coherence-.30)/.30)*.94;
 }
 if(!slopes.some(Boolean))return other;
 const cleaned=other.slice();
 for(let i=begin;i<end;i++){
  const x=(i-begin)/hop,j=Math.floor(x),f=x-j;
  cleaned[i]-=voice[i]*(slopes[j]*(1-f)+slopes[j+1]*f);
 }
 return cleaned;
}
