export const ARRANGEMENT_SHEET_FORMAT='movaeriah-arrangement-sheet';
const labels={kick:'Kick',snare:'Snare',clap:'Clap',hat:'Closed Hi-Hat',openhat:'Open Hi-Hat',bass:'808 / Bass',piano:'Piano',pluck:'Bells / Pluck',pad:'Strings / Pad',keys:'Keys',guitar:'Guitar',sax:'Sax'};
const clip=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const clean=(value,fallback='',limit=120)=>typeof value==='string'&&value.trim()?value.trim().slice(0,limit):fallback;
const styles=new Set(['drill','trap','fusion','hiphop','bounce','gospel','rnb','country']);
const nullable=n=>Number.isFinite(n)?clip(Math.round(n),24,96):null;
export function readArrangementSheet(value){
  if(typeof value==='string'){
    if(value.length>2000000)throw Error('Keep arrangement sheets under 2 MB.');
    try{value=JSON.parse(value);}catch{throw Error('This is not valid arrangement sheet JSON.');}
  }
  if(value?.format!==ARRANGEMENT_SHEET_FORMAT||value.version!==1)throw Error('This arrangement sheet version is not supported.');
  const data=value.pattern;
  if(!data||!Number.isFinite(data.bpm)||data.bpm<55||data.bpm>200||!Number.isInteger(data.bars)||data.bars<1||data.bars>160)throw Error('The sheet needs a supported tempo and bar count.');
  if(!Array.isArray(data.tracks)||data.tracks.length<1||data.tracks.length>Object.keys(labels).length)throw Error('The sheet needs one or more supported instrument tracks.');
  const length=data.bars*16, seen=new Set();
  const tracks=data.tracks.map(row=>{
    if(!Object.hasOwn(labels,row?.id)||seen.has(row.id)||!Array.isArray(row.steps)||row.steps.length!==length||
      row.steps.some(n=>!Number.isFinite(n)||n<0||n>1))throw Error('A sheet instrument lane is invalid.');
    seen.add(row.id);
    const track={id:row.id,label:labels[row.id],steps:[...row.steps],volume:Number.isFinite(row.volume)?clip(row.volume,0,1.5):1,mute:row.mute===true};
    if(Array.isArray(row.notes))track.notes=Array.from({length},(_,i)=>nullable(row.notes[i]));
    if(Array.isArray(row.chords))track.chords=Array.from({length},(_,i)=>Array.isArray(row.chords[i])?row.chords[i].slice(0,5).map(nullable).filter(n=>n!==null):null);
    if(Array.isArray(row.rolls))track.rolls=Array.from({length},(_,i)=>Number.isFinite(row.rolls[i])?clip(Math.round(row.rolls[i]),0,4):0);
    if(Array.isArray(row.styles))track.styles=Array.from({length},(_,i)=>styles.has(row.styles[i])?row.styles[i]:null);
    if(Array.isArray(row.slides))track.slides=Array.from({length},(_,i)=>Number.isFinite(row.slides[i])?clip(row.slides[i],-24,24):0);
    if(Array.isArray(row.kits))track.kits=Array.from({length},(_,i)=>clean(row.kits[i],'',24)||null);
    if(Array.isArray(row.gates))track.gates=Array.from({length},(_,i)=>Number.isFinite(row.gates[i])?clip(row.gates[i],0,4):null);
    if(Array.isArray(row.roles))track.roles=Array.from({length},(_,i)=>clean(row.roles[i],'',30)||null);
    if(typeof row.kit==='string')track.kit=clean(row.kit,'',32);
    return track;
  }).filter(r=>!r.mute);
  if(!tracks.some(row=>row.steps.some(v=>v>0)))throw Error('The sheet has no audible instrument events.');
  const stops=(Array.isArray(data.stops)?data.stops:[]).slice(0,length).filter(s=>Number.isInteger(s?.startStep)&&Number.isInteger(s?.steps)&&s.startStep>=0&&s.steps>0&&s.startStep+s.steps<=length).map(s=>({startStep:s.startStep,steps:s.steps}));
  const sections=(Array.isArray(data.sections)?data.sections:[]).slice(0,32).filter(s=>Number.isInteger(s?.startBar)&&Number.isInteger(s?.bars)&&s.startBar>=0&&s.bars>0&&s.startBar+s.bars<=data.bars).map(s=>({name:clean(s.name,'Section'),motif:clean(s.motif),startBar:s.startBar,bars:s.bars}));
  const safeRoot=r=>r&&typeof r.id==='string'?{id:clean(r.id),title:clean(r.title,'Imported root'),kind:r.kind==='sheet'?'sheet':'pattern',style:styles.has(r.style)?r.style:undefined}:undefined;
  const roots=(Array.isArray(data.roots)?data.roots:[]).slice(0,3).map(safeRoot).filter(Boolean);
  const key=data.harmony?.key, harmony=key&&Number.isInteger(key.tonic)&&Array.isArray(key.allowed)?{
    key:{tonic:clip(key.tonic,0,11),name:clean(key.name),allowed:[...new Set(key.allowed.filter(n=>Number.isInteger(n)&&n>=0&&n<12))]},
    byBar:Array.isArray(data.harmony.byBar)?data.harmony.byBar.slice(0,data.bars).map((x,i)=>({bar:i,chord:clean(x?.chord),motif:clean(x?.motif),lead:clean(x?.lead)})):[]
  }:undefined;
  return {title:clean(data.title,'Imported playable sheet'),bpm:data.bpm,bars:data.bars,tracks,stops,harmony,checkedInstruments:tracks.map(t=>t.id),
    kit:clean(data.kit,'',24),literalRhythm:data.literalRhythm===true,drumsOnly:tracks.every(t=>['kick','snare','clap','hat','openhat'].includes(t.id)),
    sections:sections.length?sections.sort((a,b)=>a.startBar-b.startBar):[{name:'Imported arrangement',startBar:0,bars:data.bars}],
    genre:styles.has(data.genre)?data.genre:'drill',style:styles.has(data.style)?data.style:undefined,
    swing:Number.isFinite(data.swing)?clip(data.swing,0,.4):0,minor:data.minor!==false,variant:'root-composer',
    seed:clean(data.seed,'imported-sheet'),direction:clean(data.direction,'pocket',30),tonic:Number.isFinite(data.tonic)?clip(Math.round(data.tonic),0,11):undefined,
    scale:Array.isArray(data.scale)?data.scale.filter(n=>Number.isInteger(n)&&n>=0&&n<12).slice(0,12):undefined,
    root:safeRoot(data.root)??roots[0],roots,importedPlayable:true};
}
export function writeArrangementSheet(pattern){
  const tracks=(pattern?.tracks||[]).filter(row=>!row.mute);
  return {format:ARRANGEMENT_SHEET_FORMAT,version:1,pattern:readArrangementSheet({format:ARRANGEMENT_SHEET_FORMAT,version:1,pattern:{...pattern,tracks}})};
}
