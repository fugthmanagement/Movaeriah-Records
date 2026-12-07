export const SCORE_TYPE='movaeriah-rebuild-score';
export const clock=(time)=>Math.floor(Math.max(0,time)/60)+':'+String(Math.floor(Math.max(0,time)%60)).padStart(2,'0');
const limit=(v,a,b)=>Math.min(b,Math.max(a,v));
const clean=(v,max=90)=>typeof v==='string'?v.trim().slice(0,max):'';
export function readScore(input){
 if(typeof input==='string'){if(input.length>4*1024*1024)throw Error('Choose a note sheet under 4 MB.');input=JSON.parse(input);}
 if(input?.format!==SCORE_TYPE||input.version!==1||!Array.isArray(input.segments)||input.segments.length<1||input.segments.length>360)throw Error('This is not a Genesis note sheet.');
 let count=0, after=0;
 const segments=input.segments.map((s,i)=>{
  if(!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.start<after-.005||s.end<=s.start||s.end-s.start>5.06||s.end>1800||!Array.isArray(s.lanes)||s.lanes.length>16)throw Error('This sheet contains an invalid or overlapping window.');
  after=s.end;
  const seen=new Set(),lanes=s.lanes.map(l=>{
   const id=clean(l.id,30);
   if(!id||seen.has(id)||!Array.isArray(l.notes))throw Error('This sheet contains an invalid instrument lane.');
   seen.add(id);count+=l.notes.length;if(count>14000)throw Error('This sheet contains too many notes.');
   const notes=l.notes.map(n=>{
    if(!Number.isFinite(n.start)||n.start<s.start-.005||n.start>=s.end||!Number.isFinite(n.duration)||n.duration<=0||!Number.isInteger(n.pitch)||n.pitch<0||n.pitch>127||!Number.isFinite(n.velocity))throw Error('A note in this sheet is out of range.');
    return {start:Math.max(s.start,n.start),duration:Math.min(n.duration,s.end-n.start),pitch:n.pitch,velocity:limit(n.velocity,0,1),confidence:Number.isFinite(n.confidence)?limit(n.confidence,0,1):undefined};
   });
   const activity=id==='vocals'&&Array.isArray(l.activity)?l.activity.slice(0,150).flatMap(r=>{
    if(!Number.isFinite(r?.start)||!Number.isFinite(r?.duration)||r.start<s.start-.005||r.start>=s.end||r.duration<=0)return [];
    const start=Math.max(s.start,r.start);
    return [{start,duration:Math.min(r.duration,s.end-start)}];
   }):undefined;
   return {id,label:clean(l.label)||id,instrument:id==='vocals'?'voice':clean(l.instrument,30)||id,
    confidence:Number.isFinite(l.confidence)?limit(l.confidence,0,1):undefined,
    ...(typeof l.hidden==='boolean'?{hidden:l.hidden}:{}),...(l.uncertain===true?{uncertain:true}:{}),...(l.uncertain===true&&clean(l.evidence,160)?{evidence:clean(l.evidence,160)}:{}),...(activity?{activity}:{}),notes};
  });
  return {id:'segment:'+i,start:s.start,end:s.end,lanes,kept:s.kept===true};
 });
 return {format:SCORE_TYPE,version:1,title:clean(input.title)||'Genesis note sheet',segments,bpm:Number.isFinite(input.bpm)?limit(input.bpm,50,200):undefined};
}
export function makeScore(title,segments,bpm){return readScore({format:SCORE_TYPE,version:1,title,segments:[...segments].sort((a,b)=>a.start-b.start),bpm});}
const seeded=seed=>{let x=seed|0;return()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};};
const drumAnchors=new Set(['kick','snare']);
const drumIds=new Set(['kick','snare','clap','hat','openhat','rim','perc']);
export function isAccompanimentLane(lane){
 return lane.id!=='vocals'&&lane.role!=='vocals'&&lane.role!=='drums'&&lane.role!=='bass'&&lane.id!=='bass'&&!drumIds.has(lane.id)&&!lane.instrument?.startsWith('bass');
}
function validSource(s){
 const o=s.source;
 return o&&Number.isFinite(o.offset)&&Number.isFinite(o.start)&&o.start>=o.offset&&[15,30,60].includes(o.span);
}
export function variationSourcePlan(segments){
 const ranges=[];
 for(const s of segments){
  if(!validSource(s))continue;
  const {offset,start,span}=s.source, at=s.start,duration=s.end-s.start,pos=start-offset;
  if(duration<=0)continue;
  const previous=ranges.at(-1);
  if(previous&&previous.offset===offset&&previous.span===span&&
   Math.abs(previous.at+previous.duration-at)<.003&&Math.abs(previous.pos+previous.duration-pos)<.003){
   previous.duration=s.end-previous.at;
  }else ranges.push({offset,span,at,pos,duration});
 }
 return ranges;
}

export function remixSegments(segments,{seed=1,strength='medium',bpm,previous,preserveAccompaniment=false}={}){
 if(!segments.length)throw Error('Select at least one 5-second window.');
 const rng=seeded(seed||1),step=Number.isFinite(bpm)?15/limit(bpm,55,190):.12,weight={light:.2,medium:.45,strong:.68}[strength]??.45;
 let time=0,moved=0;
 const copies=segments.map((s,index)=>{
  const length=s.end-s.start,begin=time;time+=length;
  const anchors=s.lanes.filter(l=>drumAnchors.has(l.id)).flatMap(l=>l.notes).map(n=>n.start-s.start);
  const lanes=s.lanes.map(l=>{
   if(preserveAccompaniment&&s.origin&&isAccompanimentLane(l))return {...l,notes:l.notes.map(n=>({...n,start:begin+n.start-s.start}))};
   const groups=[];
   for(const n of [...l.notes].sort((a,b)=>a.start-b.start)){
    const at=limit(n.start-s.start,0,Math.max(0,length-.02));
    const last=groups.at(-1);
    if(last&&Math.abs(last.at-at)<=.035)last.notes.push(n);
    else groups.push({at,notes:[n]});
   }
   let lastTime=-.05;
   const notes=groups.flatMap((g,i)=>{
    let pos=g.at, next=groups[i+1]?.at??length;
    const edge=g.at<step||g.at>length-step;
    const fixed=drumAnchors.has(l.id)&&(edge||Math.abs(g.at/step-Math.round(g.at/step/4)*4)<.16);
    if(!fixed&&!edge&&rng()<weight){
      const shift=(rng()<.5?-1:1)*(rng()<.33?step:step*.5);
      const proposal=limit(g.at+shift,lastTime+.045,Math.max(lastTime+.045,next-.046));
      if(proposal>=0&&proposal<length-.02&&Math.abs(proposal-pos)>.018&&(!['bass'].includes(l.id)||!anchors.some(a=>Math.abs(a-proposal)<.025))){pos=proposal;moved++;}
    }
    lastTime=pos;
    return g.notes.map(n=>({...n,start:begin+pos,duration:Math.max(.018,Math.min(n.duration,drumIds.has(l.id)||l.role==='drums'?Math.max(.018,next-pos-.012):Infinity,length-pos))}));
   });
   return {...l,notes};
  });
  return {id:'new:'+index,start:begin,end:time,lanes,...(s.origin?{source:{offset:s.origin.offset,span:s.origin.span??60,start:s.start}}:{})};
 });
 // A restrained offset produces a new take even if all detected notes were anchors.
 const signature=xs=>JSON.stringify(xs.flatMap(s=>s.lanes.flatMap(l=>l.notes.map(n=>Math.round(n.start*1000)))));
 if(!moved||previous&&signature(copies)===signature(previous)){
  for(const s of copies){
   const lane=s.lanes.find(l=>(!preserveAccompaniment||!s.source||!isAccompanimentLane(l))&&l.notes.some(n=>s.end-n.start>.12));if(!lane)continue;
   const group=lane.notes[0], at=group.start,delta=.034+(Math.abs(seed)%7)*.01;
   for(const n of lane.notes.filter(x=>Math.abs(x.start-at)<.03)){n.start=Math.min(n.start+delta,s.end-.024);n.duration=Math.min(n.duration,s.end-n.start);}
   moved++;break;
  }
 }
 return {segments:copies,moved,duration:time};
}
