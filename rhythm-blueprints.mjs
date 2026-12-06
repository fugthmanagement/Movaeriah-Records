// Original, synthetic rhythm families. No reference recordings or imported
// cue sheets are bundled with these patterns.
export const RHYTHM_SHEET_FORMAT='movaeriah-rhythm-sheet';
export const RHYTHM_SHEET_VERSION=1;
export const DRUM_STEPS_PER_BAR=16;
const MAX_BARS=160, MAX_FILE=5*1024*1024;
const names={kick:'Kick',snare:'Snare',clap:'Clap',hat:'Closed Hi-Hat',openhat:'Open Hi-Hat'};
const rows=Object.keys(names);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const toNum=(x,fallback)=>x!==null&&x!==''&&Number.isFinite(Number(x))?Number(x):fallback;
const limitText=(x,fallback='')=>typeof x==='string'&&x.trim()?x.trim().slice(0,120):fallback;
const families=[
  {id:'pocket',label:'Hip-Hop Pocket',style:'hiphop',bpm:89,kit:'dusty',kick:[0,3,8,11],snare:[4,12],hat:[0,2,6,8,10,14],clap:[12],openhat:[7],names:['Tape Pocket','Late Checkout','Corner Loop','Rooftop Break','Head Nod Relay']},
  {id:'half',label:'Half-Time Trap',style:'hiphop',bpm:178,kit:'dry',kick:[0,6,10,14],snare:[8],hat:[0,2,4,6,9,10,12,14],clap:[8],openhat:[7,15],names:['Half-Light','Midnight Snare','Wrong Foot','Dry Floor','After Hours Roll']},
  {id:'step',label:'Offbeat Drill',style:'drill',bpm:142,kit:'tight',kick:[0,5,11,14],snare:[7,12],hat:[0,3,6,7,10,12,15],clap:[12],openhat:[11],names:['Side Street','Step Around','Cold Turn','Blind Corner','Switchback']},
  {id:'bounce',label:'Bounce Trap',style:'bounce',bpm:147,kit:'snap',kick:[0,3,7,10,13],snare:[8,12],hat:[0,2,4,6,8,11,12,15],clap:[4,12],openhat:[3],names:['Rubber Floor','Handclap Alley','Skip Step','Front Porch','Street Parade']},
  {id:'gospel',label:'Gospel Trap',style:'gospel',bpm:134,kit:'room',kick:[0,4,7,10,13],snare:[8,14],hat:[0,2,4,6,8,10,13,15],clap:[4,8,12],openhat:[7],names:['Amen Break','Stomp Response','Sunday Steps','Pew Bounce','Choir Entry']},
  {id:'slow',label:'R&B Slow Pocket',style:'rnb',bpm:83,kit:'soft',kick:[0,5,8,11],snare:[5,13],hat:[0,3,6,8,11,14],clap:[13],openhat:[15],names:['Blue Hour','Close Mic','Silk Stop','Candle Shift','Backbeat Whisper']},
  {id:'chops',label:'Broken Pocket',style:'hiphop',bpm:105,kit:'grain',kick:[0,2,7,10,14],snare:[3,9,13],hat:[1,4,6,9,12,14],clap:[9],openhat:[6],names:['Cutaway','Scrap Loop','Broken Clock','Bus Brake','Crosswalk']},
  {id:'country',label:'Country Backbeat',style:'country',bpm:108,kit:'brush',kick:[0,8,15],snare:[4,12],hat:[0,2,4,6,8,10,12,14],clap:[],openhat:[15],names:['Gravel Road','Boot Tap','Back Porch','Side Door','Barn Stomp']},
  {id:'stomp',label:'Stomp & Stop',style:'gospel',bpm:116,kit:'heavy',kick:[0,4,8,11,14],snare:[4,11,12],hat:[0,3,4,7,8,11,12,15],clap:[4,12],openhat:[8],names:['March Drop','Stop Sign','Double Stomp','Hard Reset','Crowd Call']},
  {id:'roll',label:'Rolling Snare Trap',style:'hiphop',bpm:166,kit:'bright',kick:[0,2,6,9,13],snare:[8,11,15],hat:[1,2,4,5,8,10,13,14],clap:[8],openhat:[7,11],names:['Fuse Run','Quick Turn','Pressure Roll','Double Back','Runout']}
];
const variations=[
  {timing:'backbeat and end-of-phrase pickup',role:'lead',tempo:0},
  {timing:'delayed answer snare and half-bar stop',role:'late',tempo:-4},
  {timing:'cross-step snare and a one-beat break',role:'cross',tempo:5},
  {timing:'three-hit snare fill into a short cut',role:'roll',tempo:9},
  {timing:'call-and-response snares with a full-bar stop',role:'stop',tempo:-7}
];
export const drumBlueprints=Object.freeze(families.flatMap((family,fi)=>variations.map((variation,vi)=>Object.freeze({
  id:`${family.id}-${vi+1}`,label:family.names[vi],family:family.id,familyLabel:family.label,bpm:family.bpm+variation.tempo,
  description:`${family.label}: ${variation.timing}.`,genre:family.style,kit:family.kit,index:fi*5+vi
}))));
export const blueprintFamilies=Object.freeze(families.map(({id,label})=>Object.freeze({id,label})));
const sectionForm=[
  ['Intro',.06,'A'],['Groove A',.23,'A'],['Break / Fill',.07,'break'],['Groove B',.22,'B'],['Stop / Return',.08,'break'],['Groove A Return',.25,'A'],['Outro',.09,'outro']
];
function sectionsAt(bars){
  let start=0, weight=0;
  return sectionForm.map(([name,fraction,motif],i)=>{
    weight+=fraction; const stop=i===sectionForm.length-1?bars:Math.round(bars*weight);
    const part={name,startBar:start,bars:stop-start,motif};
    start=stop; return part;
  }).filter(x=>x.bars>0);
}
function makeRows(bars,genre,kit){
  return rows.map(id=>({id,label:names[id],steps:Array(bars*16).fill(0),notes:Array(bars*16).fill(null),
    rolls:Array(bars*16).fill(0),styles:Array(bars*16).fill(genre),kits:Array(bars*16).fill(kit)}));
}
function compose({genre,bpm,bars,tracks,sections,stops=[],seed,variant,kit,title,extra={}}){
  return {genre,bpm,bars,tracks,sections,stops,seed,variant,kit,title,swing:0,minor:false,
    duration:bars*240/bpm,literalRhythm:true,...extra};
}
function makeRandom(seed){
  let state=2166136261;
  for(const char of String(seed)) state=Math.imul(state^char.codePointAt(0),16777619);
  return ()=>{
    state|=0; state=state+0x6d2b79f5|0;
    let t=Math.imul(state^state>>>15,1|state); t=t+Math.imul(t^t>>>7,61|t)^t;
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
function hoursInBars(bpm,seconds){
  seconds=clamp(toNum(seconds,150),120,180);
  return clamp(Math.round(seconds*bpm/240),Math.ceil(120*bpm/240),Math.floor(180*bpm/240));
}
const grid=(step)=>((step%16)+16)%16;
const unique=list=>[...new Set(list.map(grid))].sort((a,b)=>a-b);
function positions(family,variation,lane,alt,seedSwitch){
  const base=family[lane].slice();
  if(!base.length && lane!=='clap') return [];
  const k=variation===0?base:variation===1?base.map((s,i)=>i===base.length-1?s+1:s):
    variation===2?base.map((s,i)=>i%2?s-1:s+1):
    variation===3?[...base, lane==='snare'?13:lane==='hat'?7:lane==='clap'?15:6]:
    base.map((s,i)=>i===1?s+2:s).filter((_,i)=>lane==='hat'||i!==2);
  if(lane==='snare'&&variation===4) k.push(11);
  if(lane==='snare'&&variation===0&&family.id==='roll') k.push(12);
  if(alt){
    if(lane==='snare') k.splice(1,0,(k.at(-1)??12)-2);
    if(lane==='kick') k.splice(Math.min(1,k.length),1,(k[1]??6)+(seedSwitch%2?2:-2));
    if(lane==='hat') k.push(seedSwitch%2?13:5);
    if(lane==='clap')k.push(seedSwitch%2?11:15);
  }
  return unique(k);
}
function markStop(tracks,stops,startStep,steps){
  if(!Number.isInteger(startStep)||!Number.isInteger(steps)||steps<1||startStep<0)return;
  stages: for(let i=startStep;i<startStep+steps;i++){
    for(const t of tracks){
      if(i>=t.steps.length)break stages;
      t.steps[i]=0; t.rolls[i]=0;
    }
  }
  stops.push({startStep,steps});
}
function put(track,step,velocity,roll=0){
  if(step<0||step>=track.steps.length)return;
  track.steps[step]=Math.max(track.steps[step],clamp(velocity,0,1));
  track.rolls[step]=Math.max(track.rolls[step],Math.min(4,Math.max(0,roll)));
}
function ensureDifferent(out,other){
  if(!other || (out.blueprintId && out.blueprintId!==other.blueprintId))return;
  const row=out.tracks.find(x=>x.id==='snare'), prior=other.tracks?.find(x=>x.id==='snare');
  if(!row||!prior)return;
  const count=Math.min(32,row.steps.length,prior.steps.length);
  if(!row.steps.slice(0,count).every((v,i)=>Boolean(v)===Boolean(prior.steps[i])&&row.rolls[i]===(prior.rolls?.[i]??0)))return;
  const hit=[2,6,10,14].find(i=>!row.steps[i])??6;
  put(row,hit,.76,1);
}
export function generateDrumBlueprint({id,seed='blueprint',bpm,targetSeconds=150,previous,family='all'}={}){
  let choices=drumBlueprints.filter(x=>family==='all'||x.family===family||x.genre===family);
  if(!choices.length)choices=drumBlueprints;
  const rng=makeRandom(seed), pool=choices.filter(x=>x.id!==previous?.blueprintId);
  const blueprint=drumBlueprints.find(x=>x.id===id)??(pool.length?pool:choices)[Math.floor(rng()*(pool.length||choices.length))];
  const familySpec=families[Math.floor(blueprint.index/5)], variation=blueprint.index%5;
  bpm=Math.round(clamp(toNum(bpm,blueprint.bpm),55,200));
  const bars=hoursInBars(bpm,targetSeconds), sections=sectionsAt(bars), tracks=makeRows(bars,blueprint.genre,blueprint.kit), stops=[];
  const seedSwitch=Math.floor(rng()*8);
  for(const section of sections) for(let local=0;local<section.bars;local++){
    const bar=section.startBar+local, offset=bar*16;
    const alt=section.motif==='B'||(section.motif==='A'&&local%4===3);
    const reduced=section.motif==='outro', inBreak=section.motif==='break';
    for(const track of tracks){
      const hit=positions(familySpec,variation,track.id,alt,seedSwitch);
      for(const i of hit){
        if(reduced&&track.id==='hat'&&i%4!==0)continue;
        if(reduced&&track.id==='openhat')continue;
        if(inBreak&&local===0&&track.id!=='snare'&&i>9)continue;
        const accent=track.id==='snare'?i===4||i===8||i===12?.91:.77:track.id==='kick'?i===0?.89:.74:track.id==='hat'?.51:.61;
        const level=(reduced?.64:1)*(accent+(rng()-.5)*.095);
        put(track,offset+i,level,track.id==='snare'&&variation===3&&i===13?2:track.id==='hat'&&variation===3&&i===15?2:0);
      }
    }
    const snare=tracks.find(t=>t.id==='snare'), hat=tracks.find(t=>t.id==='hat');
    const phraseEnd=local===section.bars-1||local%4===3;
    if(phraseEnd&&section.motif!=='outro'){
      [12,14,15].forEach((step,i)=>put(snare,offset+step,.68+i*.08,variation===3&&i===2?3:0));
      if(variation!==1)put(hat,offset+15,.59,variation>=3?2:0);
    }
    if(inBreak&&local===0){
      const breakLength=(variation===4?16:variation===1?8:variation===0?2:4);
      markStop(tracks,stops,variation===4?offset:offset+16-breakLength,breakLength);
    }else if(inBreak&&local===section.bars-1&&section.bars>1){
      if(variation===0)put(snare,offset+15,.88);
      else if(variation===2)markStop(tracks,stops,offset+13,3);
      else if(variation===3){put(snare,offset+12,.80,3);markStop(tracks,stops,offset+14,2);}
    }
  }
  const output=compose({genre:blueprint.genre,bpm,bars,tracks,sections,stops,seed,variant:'drum-blueprint',kit:blueprint.kit,title:blueprint.label,
    extra:{blueprintId:blueprint.id,blueprint,drumsOnly:true}});
  ensureDifferent(output,previous);
  return output;
}
const aliases=Object.freeze({openHat:'openhat',closedHat:'hat',hihat:'hat'});
const laneOf=value=>aliases[value]??value;
function validInteger(value){return Number.isInteger(value);}
function sectionFromSparse(section,index,bars){
  if(!section||!validInteger(section.startBar)||!validInteger(section.bars)||section.startBar<0||section.bars<1||section.startBar+section.bars>bars) throw new Error('A rhythm sheet section is outside the bar grid.');
  return {name:limitText(section.name,`Section ${index+1}`),startBar:section.startBar,bars:section.bars};
}
function stopFromSparse(stop,bars){
  const {startStep,steps}=stop??{};
  if(!validInteger(startStep)||!validInteger(steps)||startStep<0||steps<1||startStep+steps>bars*16) throw new Error('A stop is outside the rhythm sheet grid.');
  return {startStep,steps};
}
function sectionsFromBarLabels(labels){
  const found=[];
  for(let i=0;i<labels.length;i++){
    const name=limitText(labels[i],'Reference rhythm');
    if(found.at(-1)?.name===name)found.at(-1).bars++;
    else found.push({name,startBar:i,bars:1});
  }
  return found;
}
export function readRhythmSheet(input){
  if(typeof input==='string'){
    if(input.length>MAX_FILE) throw new Error('Keep rhythm sheets under 5 MB.');
    try{input=JSON.parse(input.replace(/^\uFEFF/,''));}catch{throw new Error('This is not valid rhythm-sheet JSON.');}
  }
  if(!input||Array.isArray(input)||typeof input!=='object') throw new Error('Open a versioned rhythm sheet JSON.');
  if(input.format!==RHYTHM_SHEET_FORMAT||input.version!==RHYTHM_SHEET_VERSION) throw new Error('This rhythm sheet version is not supported.');
  const lanes=Array.isArray(input.bars)?input.bars:null, bars=lanes?(input.barCount??lanes.length):input.bars;
  if(!validInteger(bars)||bars<1||bars>MAX_BARS) throw new Error('A rhythm sheet must contain between 1 and 160 bars.');
  if(input.meter!==undefined&&(!Array.isArray(input.meter)||input.meter[0]!==4||input.meter[1]!==4)) throw new Error('Rhythm sheet version 1 uses a 4/4 grid.');
  const bpm=input.bpm;
  if(typeof bpm!=='number'||!Number.isFinite(bpm)||bpm<55||bpm>200) throw new Error('Rhythm sheet tempo must be 55–200 BPM.');
  const events=new Map();
  const push=event=>{
    const track=laneOf(event?.track), step=event?.step, velocity=event?.velocity, roll=event?.roll??0;
    if(!rows.includes(track)||!validInteger(step)||step<0||step>=bars*16||!Number.isFinite(velocity)||velocity<0||velocity>1||!validInteger(roll)||roll<0||roll>4) throw new Error('A rhythm event has an invalid lane, step, velocity, or roll.');
    if(!velocity) return;
    const key=`${track}:${step}`;
    const prior=events.get(key);
    if(prior) {prior.velocity=Math.max(velocity,prior.velocity);prior.roll=Math.max(roll,prior.roll);}
    else events.set(key,{track,step,velocity,roll});
  };
  let labelSections=[];
  const laneStops=[];
  if(lanes){
    const labels=Array(bars).fill(null);
    for(let ix=0;ix<lanes.length;ix++){
      const bar=lanes[ix], index=bar?.index??ix;
      if(!validInteger(index)||index<0||index>=bars) throw new Error('A rhythm sheet lane is outside the bar grid.');
      labels[index]=bar.section;
      for(const lane of rows){
        const values=bar[lane]??(lane==='openhat'?bar.openHat:undefined);
        if(values==null)continue;
        if(!Array.isArray(values)||values.length!==16) throw new Error('Each rhythm-sheet lane needs 16 step velocities.');
        values.forEach((velocity,i)=>push({track:lane,step:index*16+i,velocity,roll:lane==='snare'?(bar.snareRoll?.[i]??0):0}));
      }
      if(bar.stop===true)laneStops.push({startStep:index*16,steps:16});
    }
    labelSections=sectionsFromBarLabels(labels);
  }
  if(input.events!==undefined) {
    if(!Array.isArray(input.events)||input.events.length>MAX_BARS*16*(rows.length+1)) throw new Error('This rhythm sheet has too many events.');
    input.events.forEach(push);
  }else if(!lanes)throw new Error('No rhythm events or lane grids were supplied.');
  if(input.sections!==undefined&&(!Array.isArray(input.sections)||input.sections.length>MAX_BARS)) throw new Error('Invalid rhythm sheet sections.');
  if(input.stops!==undefined&&(!Array.isArray(input.stops)||input.stops.length>MAX_BARS*16)) throw new Error('Invalid rhythm sheet stops.');
  const sections=input.sections?.length ? input.sections.map((x,i)=>sectionFromSparse(x,i,bars)).sort((a,b)=>a.startBar-b.startBar) :
    labelSections.length ? labelSections : [{name:'Reference rhythm',startBar:0,bars}];
  const stops=(input.stops??[]).map(x=>stopFromSparse(x,bars));
  // Dense analyzers sometimes flag a partial stop rather than an empty bar.
  // Only infer the whole-bar mute if the grid actually has no events there.
  for(const stop of laneStops){
    if(![...events.values()].some(e=>e.step>=stop.startStep&&e.step<stop.startStep+stop.steps))stops.push(stop);
  }
  const sortedEvents=[...events.values()].sort((a,b)=>a.step-b.step||rows.indexOf(a.track)-rows.indexOf(b.track));
  const merged=[];
  for(const stop of stops.sort((a,b)=>a.startStep-b.startStep)){
    const prior=merged.at(-1);
    if(prior&&stop.startStep<=prior.startStep+prior.steps)prior.steps=Math.max(prior.steps,stop.startStep+stop.steps-prior.startStep);
    else merged.push(stop);
  }
  return {format:RHYTHM_SHEET_FORMAT,version:1,title:limitText(input.title,'Imported rhythm sheet'),bpm,bars,meter:[4,4],sections,
    stops:merged,events:sortedEvents,
    ...(Number.isFinite(input.confidence)?{confidence:clamp(input.confidence,0,1)}:{}),
    ...(Number.isFinite(input.offsetSeconds)?{offsetSeconds:Math.max(0,input.offsetSeconds)}:{})};
}
export function rhythmFingerprint(sheetOrInput) {
  const sheet=readRhythmSheet(sheetOrInput), hist=Object.fromEntries(rows.map(row=>[row,Array(16).fill(0)]));
  for(const e of sheet.events)hist[e.track][e.step%16]++;
  return {bars:sheet.bars,tempo:sheet.bpm,snareSteps:hist.snare,
    stopBars:[...new Set(sheet.stops.map(s=>Math.floor(s.startStep/16)))],
    hitCount:sheet.events.length,densityByLane:Object.fromEntries(rows.map(row=>[row,hist[row].reduce((sum,n)=>sum+n,0)/(16*sheet.bars)]))};
}
export function generateFromRhythmSheet(sheetOrInput,{mode='exact',seed='private-rhythm',bpm,targetSeconds,previous}={}){
  const sheet=readRhythmSheet(sheetOrInput), exact=mode==='exact';
  if(!exact&&mode!=='variant')throw new Error('Use Exact Grid or New Take.');
  bpm=exact?sheet.bpm:Math.round(clamp(toNum(bpm,sheet.bpm),55,200));
  const naturalBars=sheet.bars;
  let bars=exact||targetSeconds===undefined?naturalBars:hoursInBars(bpm,targetSeconds);
  const tracks=makeRows(bars,'hiphop',exact?'dry':'tight');
  const byLane=Object.fromEntries(tracks.map(t=>[t.id,t])), sections=exact?sheet.sections:targetSeconds===undefined?sheet.sections:sectionsAt(bars);
  const rng=makeRandom(seed), stops=[];
  for(let offset=0;offset<bars*16;offset+=naturalBars*16){
    for(const event of sheet.events){
      const step=offset+event.step;
      if(step>=bars*16)continue;
      if(exact){put(byLane[event.track],step,event.velocity,event.roll);continue;}
      const track=byLane[event.track], bar=Math.floor(step/16), local=step%16;
      const velocity=clamp(event.velocity*(.89+.20*rng()),.02,1);
      // A new take keeps every documented snare position and stop as
      // landmarks, but reharmonizes rhythm accents with kicks, hats and fills.
      if(event.track==='snare'){
        put(track,step,velocity,event.roll);
        if(bar%4===3&&local>6&&local<15&&event.velocity>.45&&rng()<.52)put(track,Math.min(step+1,bar*16+15),.42,local>=12?1:0);
      }else if(event.track==='hat'||event.track==='openhat'){
        const push=local%2===0&&local!==0&&local<15&&rng()<.27?step+1:step;
        put(track,push,velocity,event.roll);
      }else{
        const pickup=event.track==='kick'&&local>7&&local<15&&bar%4===2&&rng()<.48?step+1:step;
        put(track,pickup,velocity,event.roll);
      }
    }
    for(const stop of sheet.stops){
      const from=offset+stop.startStep, last=Math.min(from+stop.steps,bars*16);
      if(from<last){
        if(exact)stops.push({startStep:from,steps:last-from});
        else markStop(tracks,stops,from,last-from);
      }
    }
  }
  if(!exact) {
    const hats=byLane.hat;
    const free=[3,7,11,15].filter(i=>i<hats.steps.length&&!stops.some(s=>i>=s.startStep&&i<s.startStep+s.steps));
    if(free.length){
      // Audibly separate exact replay from a new take, even on a one-bar sheet.
      const start=Math.floor(rng()*free.length);
      for(let j=0;j<free.length;j++){
        const i=free[(start+j)%free.length], prior=previous?.tracks?.find(t=>t.id==='hat');
        const exactHit=sheet.events.some(e=>e.track==='hat'&&e.step===i);
        if(!prior||Boolean(prior.steps?.[i])===exactHit||j===free.length-1){hats.steps[i]=(prior?Boolean(prior.steps?.[i]):exactHit)?0:.61;break;}
      }
    }
  }
  return compose({genre:'hiphop',bpm,bars,tracks,sections,stops,seed,variant:exact?'rhythm-exact':'rhythm-variant',kit:exact?'dry':'tight',
    title:sheet.title,extra:{drumsOnly:true,rhythmMode:mode,rhythmFingerprint:rhythmFingerprint(sheet),originOffsetSeconds:sheet.offsetSeconds??0}});
}


// Browser-only transcription scaffold: quantized onset hypotheses, never
// source samples or an exact claim about the uploaded recording.
export function rhythmSheetFromAnalysis(analysis,{title='Analyzed percussion',bpm,offsetSeconds=0,maxBars=160}={}) {
  if(!analysis||!Array.isArray(analysis.percussion))throw new Error('Analyze the drum audio before creating a rhythm sheet.');
  bpm=clamp(toNum(bpm,toNum(analysis.bpm,120)),55,200);
  offsetSeconds=Math.max(0,toNum(offsetSeconds,0));
  maxBars=Math.round(clamp(toNum(maxBars,160),1,160));
  const gridSeconds=15/bpm;
  const events=[];
  for(const event of analysis.percussion){
    const track=laneOf(event?.kind??event?.track), at=event?.at;
    if(!rows.includes(track)||!Number.isFinite(at)||at<offsetSeconds-gridSeconds/2)continue;
    const step=Math.round((at-offsetSeconds)/gridSeconds);
    if(step<0||step>=maxBars*16)continue;
    events.push({track,step,velocity:clamp(toNum(event.strength??event.velocity,.58),.13,1)});
  }
  if(!events.length)throw new Error('No drum transients landed on this rhythm grid.');
  const songLength=Math.max(toNum(analysis.duration,0)-offsetSeconds,0);
  const furthestStep=Math.max(...events.map(x=>x.step));
  const bars=Math.min(maxBars,Math.max(1,Math.ceil((furthestStep+1)/16),Math.ceil(songLength/(16*gridSeconds))));
  const stops=[];
  for(const pause of Array.isArray(analysis.pauses)?analysis.pauses:[]){
    if(!Number.isFinite(pause?.start)||!Number.isFinite(pause?.end))continue;
    const startStep=Math.max(0,Math.ceil((pause.start-offsetSeconds)/gridSeconds)),
      end=Math.min(bars*16,Math.floor((pause.end-offsetSeconds)/gridSeconds));
    if(end-startStep>=3&&!events.some(hit=>hit.step>=startStep&&hit.step<end))stops.push({startStep,steps:end-startStep});
  }
  return readRhythmSheet({format:RHYTHM_SHEET_FORMAT,version:1,title,bpm,bars,events,stops,offsetSeconds,
    confidence:toNum(analysis.confidence,undefined)});
}
