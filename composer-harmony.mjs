// Arrangement decisions use a single stable key per source; the production
// direction changes the mode, rhythm, voicing, and division of instrument roles.
export const composerInstruments=Object.freeze([
  {id:'kick',label:'Kick',group:'Drums',default:true}, {id:'snare',label:'Snare / Rim',group:'Drums',default:true},
  {id:'clap',label:'Clap',group:'Drums',default:true}, {id:'hat',label:'Closed Hi-Hat',group:'Drums',default:true},
  {id:'openhat',label:'Open Hi-Hat',group:'Drums',default:true}, {id:'bass',label:'808 / Bass',group:'Bass',default:true},
  {id:'piano',label:'Piano',group:'Harmony',default:false}, {id:'pluck',label:'Bells / Pluck',group:'Melody',default:false},
  {id:'pad',label:'Strings / Pad',group:'Harmony',default:false}, {id:'guitar',label:'Guitar',group:'Melody',default:false},
  {id:'sax',label:'Sax',group:'Melody',default:false}
].map(Object.freeze));
const plans={
  pocket:{id:'pocket',label:'Pocket & Space',description:'Sparse chords and short calls over a snare-led pocket.',mode:'Natural minor',
    scale:[0,2,3,5,7,8,10],later:[3,5,0,4],home:[0,0,5,4],return:[0,0,5,4],
    leadA:[0,7,11],leadB:[2,9,14],degreeA:[0,2,4],degreeB:[4,3,1],piano:[1,9],pianoB:[3,10],pad:[4,12],
    kick:[0,6,11,14],hat:[0,3,6,10,14],fill:[10,14,15],weights:[6,17,7,5,13,7,10,4],cut:2},
  melodic:{id:'melodic',label:'Melodic Lift',description:'A brighter answering motif, rhythmic piano and a wider second hook.',mode:'Dorian',
    scale:[0,2,3,5,7,9,10],later:[3,4,2,5],home:[0,3,5,4],return:[0,3,5,4],
    leadA:[1,5,9,14],leadB:[0,6,10,13],degreeA:[2,3,4,6],degreeB:[4,6,5,2],piano:[0,6,13],pianoB:[2,7,12],pad:[3,10],
    kick:[0,4,9,13],hat:[1,4,7,10,13,15],fill:[9,11,15],weights:[5,14,10,4,10,11,12,4],cut:1},
  cinematic:{id:'cinematic',label:'Cinematic Cuts',description:'Wide string voicings, falling motif and longer dramatic breaks.',mode:'Phrygian',
    scale:[0,1,3,5,7,8,10],later:[5,1,4,3],home:[0,1,5,4],return:[0,1,5,4],
    leadA:[0,10,15],leadB:[3,7,12],degreeA:[4,2,0],degreeB:[3,2,1],piano:[0,11],pianoB:[4,12],pad:[2,8,13],
    kick:[0,5,10,15],hat:[0,2,7,8,13,15],fill:[8,12,15],weights:[9,12,8,7,10,8,10,6],cut:3}
};
export const composerDirections=Object.freeze(Object.values(plans).map(({id,label,description})=>Object.freeze({id,label,description})));
const aliases={keys:'piano',bells:'pluck',strings:'pad',bass808:'bass',drums:'drums',openHat:'openhat',closedHat:'hat'};
const pitchRows=new Set(['bass','piano','pluck','pad','guitar','sax']);
const leadRows=new Set(['pluck','guitar','sax']);
const range={bass:[29,51],piano:[50,73],pad:[51,77],pluck:[65,92],guitar:[56,82],sax:[60,84]};
const leadRegister={pluck:24,guitar:12,sax:24};
const pcNames=['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
const mod=(n,k)=>((n%k)+k)%k;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const asMidi=(x)=>Number.isInteger(x)&&x>=0&&x<=127;
export function resolveInstruments(requested,include808=true){
  if(requested===undefined){
    return composerInstruments.filter(x=>x.default&&(x.id!=='bass'||include808)).map(x=>x.id);
  }
  if(!Array.isArray(requested))throw new Error('Select arrangement instruments by name.');
  const parsed=new Set(requested.flatMap(id=>{
    const normalized=Object.hasOwn(aliases,id)?aliases[id]:id;
    return normalized==='drums'?['kick','snare','clap','hat','openhat']:[normalized];
  }));
  const selected=composerInstruments.filter(x=>parsed.has(x.id)).map(x=>x.id);
  if(!selected.length)throw new Error('Select at least one instrument before composing.');
  return selected;
}
export function directionPlan(name) {
  if(name==='cinematic'||name==='melodic')return plans[name];
  if(name==='minimal')return plans.pocket;
  return plans.pocket;
}
function keyAnchor(root,plan){
  const inherited=root?.tonalHint?.tonic;
  if(Number.isInteger(inherited))return mod(inherited,12);
  const notes=root?.lanes?.bass?.notes??[];
  const weights=Array(12).fill(0);
  for(let i=0;i<notes.length;i++){
    if(asMidi(notes[i])&&(root.lanes.bass.steps[i]??0)>.1)weights[notes[i]%12]+=(i%16===0?3:i%4===0?2:1)*(root.lanes.bass.steps[i]??1);
  }
  const strongest=Math.max(...weights);
  if(strongest>1)return weights.indexOf(strongest);
  // Root-specific but independent of the retry seed or chosen direction.
  const fallback=[0,2,3,5,7,9,10];
  return fallback[(parseInt(root?.signature,36)>>>0)%fallback.length];
}
const inRange=(note,low,high)=>{
  while(note<low)note+=12;
  while(note>high)note-=12;
  return clamp(note,low,high);
};
const degreeMidi=(key,degree,register=0)=>key.base+key.scale[mod(degree,7)]+12*Math.floor(degree/7)+register;
function midiFor(id,key,degree,register=0) {
  const [low,high]=range[id];
  return inRange(degreeMidi(key,degree,register),low,high);
}
function nearestScale(note,key,[lo,hi],targetPitchClass){
  let best=lo, score=Infinity;
  for(let midi=lo;midi<=hi;midi++){
    if(!key.allowed.includes(midi%12))continue;
    const cost=Math.abs(midi-note)+(targetPitchClass===undefined?0:midi%12===targetPitchClass?0:15);
    if(cost<score){score=cost;best=midi;}
  }
  return best;
}
function chordFor(key,id,degree,wide){
  const tones=id==='pad'?[degree,degree+4,degree+7]:[degree,degree+2,degree+4];
  const register=id==='pad'?24:12;
  let notes=tones.map((d,i)=>midiFor(id,key,d,register+(wide&&i===1?12:0))).sort((a,b)=>a-b);
  if(notes[1]-notes[0]<3&&notes[1]+12<=range[id][1])notes=[notes[0],notes[2],notes[1]+12].sort((a,b)=>a-b);
  return [...new Set(notes)];
}
function noteName(scalePc){return pcNames[mod(scalePc,12)];}
function chordName(key,degree){
  const root=degreeMidi(key,degree), third=mod(degreeMidi(key,degree+2)-root,12), fifth=mod(degreeMidi(key,degree+4)-root,12);
  return noteName(root)+(fifth===6?'°':third===3?'m':'');
}
function strike(row,index,velocity,note,role,chord){
  if(!row||index<0||index>=row.steps.length)return;
  row.steps[index]=clamp(velocity,.06,.92);
  row.notes[index]=note;
  row.roles[index]=role;
  if(chord)row.chords[index]=chord;
}
function activeVoicing(selected) {
  return selected.filter(x=>x==='piano'||x==='pad');
}
function setKeysAndPad({i,bar,local,sec,harmonic,plan,key,degree,selected,rows,hook,coarse}){
  const chordIDs=activeVoicing(selected), contrast=sec.motif==='B',outro=sec.name==='Outro';
  const solo=selected.length===1, piano=rows.piano, pad=rows.pad;
  if(piano&&(solo||!coarse||!pad)){
    const pattern=contrast?plan.pianoB:plan.piano;
    const steps=outro?pattern.slice(0,1):pattern;
    let indices=plan.id==='pocket'&&!hook&&!solo?steps.slice(0,1):steps;
    if (plan.id==='melodic'&&hook&&i%2===1) indices=[...new Set([...indices,15])];
    const notes=chordFor(key,'piano',degree,plan.id==='cinematic');
    for(const [count,idx] of indices.entries()){
      const velocity=hook?.54:coarse?.36:.42;
      if(plan.id==='melodic' && count>0 && !coarse && !solo) {
        const n=notes[count%notes.length];
        strike(piano,bar*16+idx,velocity*.74,n,'broken-chord',[n]);
      } else strike(piano,bar*16+idx,velocity,notes[0],'chords',notes);
    }
  }
  if(pad&&(solo||plan.id==='cinematic'||hook||local%2===0||coarse)){
    const steps=outro?plan.pad.slice(0,1):plan.id==='pocket'?plan.pad.slice(0,1):plan.pad;
    const notes=chordFor(key,'pad',degree,plan.id==='cinematic');
    for(const idx of steps)strike(pad,bar*16+idx,(chordIDs.length>1?.32:.48)*(hook?1.05:.86),notes[0],'bed',notes);
  }
}
function applyBassRow(row,bar,key,degree,{hook,sourcePitch,scaleToChord}){
  if(!row)return;
  for(let i=0;i<16;i++){
    const at=bar*16+i;
    if(!(row.steps[at]>0))continue;
    const input=asMidi(row.notes[at])?row.notes[at]:sourcePitch;
    const want=pitchRows.has(row.id)?mod(degreeMidi(key,degree+(i===14&&hook?4:0)),12):undefined;
    row.notes[at]=nearestScale(input,key,range.bass,(scaleToChord||i%8===0)?want:undefined);
    if(row.slides?.[at]){
      const target=nearestScale(row.notes[at]+row.slides[at],key,range.bass);
      row.slides[at]=target-row.notes[at];
    }
    row.roles[at]='bass';
  }
}
export function addHarmony({rows,selected,sections,bars,root,plan,style,seed,bpm,swing=0}){
  const tonic=keyAnchor(root,plan);
  const key={tonic,base:36+tonic,scale:[...plan.scale],mode:plan.mode,allowed:plan.scale.map(i=>mod(i+tonic,12)),name:pcNames[tonic]+' '+plan.mode};
  const leads=selected.filter(id=>leadRows.has(id)), leadRotation=(parseInt(root.signature,36)>>>0)%Math.max(1,leads.length);
  const melodyRows=selected.filter(id=>pitchRows.has(id)&&id!=='bass');
  const hasHarmony=selected.some(id=>pitchRows.has(id));
  const color=(Array.from(String(seed)).reduce((n,c)=>(n*31+c.codePointAt(0))>>>0,0)%3)-1;
  const byBar=[];
  for(const sec of sections)for(let local=0;local<sec.bars;local++){
    const bar=sec.startBar+local, contrast=sec.motif==='B', hook=sec.name.includes('Hook');
    const coarse=sec.motif==='Break'||sec.name==='Intro',outro=sec.name==='Outro';
    const progression=outro?[0,0]:coarse&&sec.motif==='Break'?[5,4]:contrast?plan.later:sec.motif==='A′'?plan.return:plan.home;
    const degree=progression[local%progression.length];
    const harmony={bar,chord:chordName(key,degree),degree,motif:sec.motif,lead:null};
    byBar[bar]=harmony;
    setKeysAndPad({i:local,bar,local,sec,harmonic:melodyRows,plan,key,degree,selected,rows,hook,coarse});
    applyBassRow(rows.bass,bar,key,degree,{hook,sourcePitch:key.base,scaleToChord:hook});
    if(!leads.length)continue;
    // Never two lead instruments at once. A and A′ share the contour, with
    // different instrumentation on answer sections if two leads were chosen.
    const leadId=leads[(leadRotation+(contrast?1:0)+(sec.name==='Verse 1'&&local%4===3?2:0)+Math.floor(local/4))%leads.length];
    const noVox=hook||coarse||sec.motif==='A′';
    if(outro&&local>1&&selected.length>1)continue;
    const indices=contrast?plan.leadB:plan.leadA, contour=contrast?plan.degreeB:plan.degreeA;
    const directionColor=contrast?(color<=0?-1:1):color;
    const phrasing=indices.map((step,index)=>({step,n:contour[index]}));
    const chosen=noVox||selected.length===1?phrasing:local%2===0?phrasing.filter((_,i)=>i%2===0):phrasing.slice(-1);
    for(const [hit,{step,n}] of chosen.entries()){
      let leadDegree=n+((local%4===2)?1:0)+directionColor;
      if(step%4===0)leadDegree=degree+[0,2,4][(hit+(contrast?1:0))%3];
      const note=midiFor(leadId,key,leadDegree,leadRegister[leadId]);
      strike(rows[leadId],bar*16+step,(hook?.63:coarse?.49:.54)*(hit===0?1:.84),note,noVox?'lead':'answer');
    }
    harmony.lead=leadId;
  }
  const natural={piano:.54,pluck:.32,pad:.69,guitar:.22,sax:.27};
  const onset=(i)=>(i+(i%2?swing:0))*15/bpm;
  const leadOnsets=[];
  for(const id of melodyRows){
    const row=rows[id];
    row.gates=Array(bars*16).fill(0);
    for(let i=0;i<row.steps.length;i++){
      if(!(row.steps[i]>0))continue;
      // Legible chord changes: let notes ring to the bar boundary, not
      // across a chord change. This also shortens a late one-bar pickup.
      const remaining=onset((Math.floor(i/16)+1)*16)-onset(i);
      row.gates[i]=Math.max(.034,Math.min(natural[id],remaining-.022));
      if(leadRows.has(id))leadOnsets.push({i,row});
    }
  }
  leadOnsets.sort((a,b)=>a.i-b.i);
  for(let q=0;q<leadOnsets.length-1;q++){
    const here=leadOnsets[q], next=leadOnsets[q+1];
    if(here.row===next.row)continue;
    const between=onset(next.i)-onset(here.i);
    here.row.gates[here.i]=Math.max(.028,Math.min(here.row.gates[here.i],between-.022));
  }
  return {key,byBar,active:hasHarmony,direction:plan.id,leadRows:leads,shareBarLimit:.42,style};
}
export function approveArrangement(pattern){
  const tracks=Array.isArray(pattern?.tracks)?pattern.tracks:[];
  const bars=Number.isInteger(pattern?.bars)?pattern.bars:0;
  const max=bars*16, checked=Array.isArray(pattern?.checkedInstruments)?pattern.checkedInstruments:tracks.map(t=>t.id);
  const known=new Set(composerInstruments.map(x=>x.id));
  const checks=[];
  const check=(id,pass,description)=>checks.push({id,pass:Boolean(pass),ok:Boolean(pass),description});
  check('instrument-selection',checked.length>0&&new Set(checked).size===checked.length&&tracks.length===checked.length&&tracks.every(t=>known.has(t.id)&&checked.includes(t.id)),'Only selected instruments are scheduled.');
  check('grid-shape',bars>0&&tracks.every(t=>Array.isArray(t.steps)&&t.steps.length===max&&t.steps.every(v=>Number.isFinite(v)&&v>=0&&v<=1)), 'Every channel has a bounded, consistent step grid.');
  const stats={bars,activeInstruments:[],pitchOnsets:0,offKey:0,overlappingLeads:0,leadDensity:0,cutHits:0,rangeViolations:0};
  const lead=Array(max).fill(0), leadEvents=[], allowed=pattern?.harmony?.key?.allowed;
  for(const track of tracks) {
    if(!Array.isArray(track.steps))continue;
    let active=false;
    for(let i=0;i<Math.min(max,track.steps.length);i++){
      if(!(track.steps[i]>0))continue;
      active=true;
      if(leadRows.has(track.id)&&['lead','answer'].includes(track.roles?.[i])){
        lead[i]++;
        if(track.gates?.[i]>0)leadEvents.push({i,id:track.id,gate:track.gates[i]});
      }
      if(!pitchRows.has(track.id))continue;
      const tones=track.chords?.[i]?.length?track.chords[i]:[track.notes?.[i]];
      stats.pitchOnsets++;
      for(const note of tones){
        if(!asMidi(note)||!Array.isArray(allowed)||!allowed.includes(note%12))stats.offKey++;
        if(!asMidi(note)||note<range[track.id][0]||note>range[track.id][1])stats.rangeViolations++;
      }
      const target=track.slides?.[i]&&asMidi(track.notes?.[i])?track.notes[i]+track.slides[i]:null;
      if(target!==null&&Array.isArray(allowed)&&!allowed.includes(mod(target,12)))stats.offKey++;
    }
    if(active)stats.activeInstruments.push(track.id);
  }
  stats.overlappingLeads=lead.filter(n=>n>1).length;
  const onset=(i)=>(i+(i%2?(pattern?.swing??0):0))*15/(pattern?.bpm??120);
  leadEvents.sort((a,b)=>a.i-b.i);
  for(let i=1;i<leadEvents.length;i++){
    const prev=leadEvents[i-1], next=leadEvents[i];
    if(prev.id!==next.id&&prev.i!==next.i&&onset(prev.i)+prev.gate>onset(next.i)+1e-6)stats.overlappingLeads++;
  }
  stats.leadDensity=lead.filter(Boolean).length/Math.max(1,max);
  check('sound',stats.activeInstruments.length===checked.length&&checked.length>0,'Every checked channel has audible material.');
  check('shared-key',stats.offKey===0,'Voicings, bass targets, and melody use a common key.');
  check('register',stats.rangeViolations===0,'Notes stay within their instrument’s arranged register.');
  check('melody-space',stats.overlappingLeads===0&&stats.leadDensity<=.34,'Only one lead attacks at a time, with space between phrases.');
  for(const stop of Array.isArray(pattern?.stops)?pattern.stops:[]){
    if(!Number.isInteger(stop?.startStep)||!Number.isInteger(stop?.steps)||stop.steps<1||stop.startStep<0||stop.startStep+stop.steps>max){stats.cutHits++;continue;}
    for(const t of tracks)for(let i=stop.startStep;i<stop.startStep+stop.steps;i++)if(t.steps?.[i]>0)stats.cutHits++;
  }
  check('clean-cuts',stats.cutHits===0,'All channels honor arrangement cuts.');
  const issues=checks.filter(x=>!x.pass).map(x=>x.description);
  return {approved:issues.length===0,passed:issues.length===0,ok:issues.length===0,status:issues.length?'needs-review':'approved',checks,issues,stats};
}

