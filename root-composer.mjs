import { readRhythmSheet } from './rhythm-blueprints.mjs';
import { addHarmony, approveArrangement, composerDirections, composerInstruments, directionPlan, resolveInstruments } from './composer-harmony.mjs';
export { approveArrangement, composerDirections, composerInstruments };
const core=['kick','snare','clap','hat','openhat'];
const labels={kick:'Kick',snare:'Snare',clap:'Clap',hat:'Closed Hi-Hat',openhat:'Open Hi-Hat',bass:'808 / Bass'};
const styles=Object.freeze({
  drill:{label:'Chicago Drill',genre:'drill',kit:'tight',kick:[0,5,11,14],hat:[0,3,6,7,10,13,15],fills:[11,13,15],swing:.024},
  trap:{label:'Trap Rap',genre:'hiphop',kit:'dry',kick:[0,6,9,12,14],hat:[0,2,4,6,8,10,12,14],fills:[10,14,15],swing:.068},
  fusion:{label:'Chicago × Trap',genre:'drill',kit:'snap',kick:[0,5,9,13,14],hat:[0,2,6,7,10,12,15],fills:[11,14,15],swing:.041}
});
export const rootComposerStyles=Object.freeze(Object.entries(styles).map(([id,s])=>({id,label:s.label,genre:s.genre})));
const aliasStyle={hiphop:'trap',chicago:'drill',traprap:'trap','trap-rap':'trap','chicago-drill':'drill',merged:'fusion',hybrid:'fusion'};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const num=(n,fallback)=>n!==null&&n!==''&&Number.isFinite(Number(n))?Number(n):fallback;
const text=(n,fallback='')=>typeof n==='string'&&n.trim()?n.trim().slice(0,120):fallback;
const validRows=new Set([...core,'bass','piano','keys','pluck','pad','guitar','sax']);
function rngFrom(seed){
  let state=2166136261;
  for(const c of String(seed))state=Math.imul(state^c.codePointAt(0),16777619);
  return ()=>{
    state|=0;state=state+0x6d2b79f5|0;
    let t=Math.imul(state^state>>>15,1|state);
    t=t+Math.imul(t^t>>>7,61|t)^t;
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
function shortHash(parts) {
  let n=2166136261;
  for(const p of parts) for(const c of String(p)) n=Math.imul(n^c.charCodeAt(0),16777619);
  return (n>>>0).toString(36);
}
function sanitizeAncestor(node){
  if(!node||typeof node!=='object')return null;
  const {kind,id,title,style}=node;
  if(!id||typeof id!=='string')return null;
  return {kind:kind==='sheet'?'sheet':'pattern',id:text(id),title:text(title,'Previously selected root'),...(style?{style:text(style)}:{})};
}
function normalizeStop(item,bars) {
  const {startStep,steps}=item??{};
  return Number.isInteger(startStep)&&Number.isInteger(steps)&&startStep>=0&&steps>0&&startStep+steps<=bars*16?{startStep,steps}:null;
}
function addRestMarkers(steps,existing,bars){
  const stops=existing.slice();
  const sound=Array.from({length:bars*16},(_,i)=>core.some(id=>steps[id]?.steps[i]>.03));
  // A saved drum score may lack explicit stop annotations. Only a four-step
  // tail between active bars is inferred, not silence at the leading edge.
  if(!stops.length) for(let bar=0;bar<bars-1;bar++){
    const i=bar*16, now=sound.slice(i,i+16), next=sound.slice(i+16,i+32);
    const end=now.lastIndexOf(true);
    if(end>=5&&end<=10&&next.filter(Boolean).length>=3&&now.filter(Boolean).length>=4) stops.push({startStep:i+end+1,steps:15-end,inferred:true});
  }
  return stops;
}
function asRoot(input) {
  if(!input) throw new Error('Choose a private rhythm sheet or a saved beat as the root.');
  const data=input.data??input.sheet??input.pattern??input;
  const kind=input.type==='sheet'||input.kind==='sheet'||data.format==='movaeriah-rhythm-sheet'||typeof data==='string'?'sheet':'pattern';
  let tempo,bars,lanes,stops,title,ancestry=[],rhythmFromMelody=false;
  if(kind==='sheet'){
    const parsed=readRhythmSheet(data);
    tempo=parsed.bpm;bars=parsed.bars;title=text(input.title,parsed.title);
    stops=parsed.stops.map(x=>({...x}));
    lanes=Object.fromEntries(core.map(id=>[id,{steps:Array(bars*16).fill(0),rolls:Array(bars*16).fill(0)}]));
    for(const e of parsed.events){
      lanes[e.track].steps[e.step]=e.velocity;
      lanes[e.track].rolls[e.step]=e.roll;
    }
  } else {
    if(!data||!Array.isArray(data.tracks))throw new Error('The saved beat has no editable rhythm grid.');
    if(!Number.isFinite(data.bpm)||data.bpm<55||data.bpm>200||!Number.isInteger(data.bars)||data.bars<1||data.bars>160)throw new Error('The saved beat needs a supported tempo and bar count.');
    tempo=data.bpm;bars=data.bars;title=text(input.title,text(data.title,text(data.blueprint?.label,'Saved beat')));
    lanes={};
    for(const t of data.tracks){
      if(!t||!validRows.has(t.id)||!Array.isArray(t.steps)||t.mute)continue;
      const vol=clamp(num(t.volume,1),0,1);
      lanes[t.id]={
        steps:Array.from({length:bars*16},(_,i)=>clamp(num(t.steps[i],0)*vol,0,1)),
        rolls:Array.from({length:bars*16},(_,i)=>Math.round(clamp(num(t.rolls?.[i],0),0,4))),
        notes:!core.includes(t.id)?Array.from({length:bars*16},(_,i)=>Number.isFinite(t.notes?.[i])?clamp(t.notes[i],24,96):null):undefined
      };
    }
    stops=(Array.isArray(data.stops)?data.stops:[]).map(s=>normalizeStop(s,bars)).filter(Boolean);
    stops=addRestMarkers(lanes,stops,bars);
    const snapshots=[...(Array.isArray(data.roots)?data.roots:[]),data.root,...(Array.isArray(data.root?.ancestry)?data.root.ancestry:[])].map(sanitizeAncestor).filter(Boolean);
    ancestry=[...new Map(snapshots.map(x=>[x.id,x])).values()].slice(0,8);
  }
  if(!core.some(id=>lanes[id]?.steps.some(Boolean))){
    const pitched=Object.entries(lanes).filter(([id,row])=>!core.includes(id)&&row.steps.some(Boolean));
    if(!pitched.length)throw new Error('This root has no active drums or pitched notes to carry into a new song.');
    rhythmFromMelody=true;
    const hat=Array(bars*16).fill(0), snare=Array(bars*16).fill(0), kick=Array(bars*16).fill(0);
    for(let i=0;i<bars*16;i++){
      const level=Math.max(...pitched.map(([,row])=>row.steps[i]));
      if(!level)continue;
      hat[i]=level*.78;
      if(i%16===0)kick[i]=level*.70;
      else if(i%4===0)snare[i]=level*.63;
    }
    for(const [id,steps] of Object.entries({hat,snare,kick}))lanes[id]={steps,rolls:Array(steps.length).fill(0)};
  }
  const rhythmKeys=core.flatMap(id=>{
    const t=lanes[id];
    return t?.steps.flatMap((v,i)=>v>0?[id,i,Math.round(v*100)]:[])??[];
  });
  const id=text(input.id,text(input.key,text(data.id,text(data.blueprintId,`private-${shortHash([tempo,bars,...rhythmKeys])}`))));
  const hint=input.tonic??input.tonalHint?.tonic??data.harmony?.key?.tonic;
  const tonalHint=Number.isInteger(hint)?{tonic:((hint%12)+12)%12}:undefined;
  return {kind,id,title,tempo,bars,lanes,stops,ancestry,tonalHint,rhythmFromMelody,signature:shortHash([tempo,bars,...rhythmKeys,...stops.flatMap(x=>[x.startStep,x.steps])])};
}
function featuresFor(root){
  const groove={};
  for(const lane of core) {
    const points=Array.from({length:16},()=>({hits:0,velocity:0}));
    for(let i=0;i<root.bars*16;i++){
      const velocity=root.lanes[lane]?.steps[i]??0;
      if(velocity>0){points[i%16].hits++;points[i%16].velocity+=velocity;}
    }
    groove[lane]=points.flatMap((p,step)=>p.hits?[{step,probability:p.hits/root.bars,velocity:p.velocity/p.hits}]:[]);
  }
  const snareAnchors=groove.snare.slice().sort((a,b)=>b.probability-a.probability||b.velocity-a.velocity||a.step-b.step);
  const strongSteps=snareAnchors.slice(0,Math.min(4,snareAnchors.length)).map(x=>x.step).sort((a,b)=>a-b);
  const stopBars=[...new Set(root.stops.map(x=>Math.floor(x.startStep/16)))];
  const accentLanes=core.filter(id=>groove[id].length).sort((a,b)=>groove[b].reduce((sum,x)=>sum+x.probability*x.velocity,0)-groove[a].reduce((sum,x)=>sum+x.probability*x.velocity,0));
  const quality=Array.from({length:root.bars},(_,i)=>{
    let sum=0,snares=0;
    for(let j=0;j<16;j++)for(const id of core){
      const level=root.lanes[id]?.steps[i*16+j]??0;
      sum+=level;
      if(id==='snare'&&level>0)snares+=level;
    }
    return {i,sum,snares};
  });
  const anchorStart=quality.find(x=>x.snares>=.40&&x.sum>=1.5)?.i??quality.slice().sort((a,b)=>b.snares-a.snares||b.sum-a.sum)[0].i;
  const anchorBar=Object.fromEntries(core.map(id=>[id,groove[id].flatMap(x=>{
    const velocity=root.lanes[id]?.steps[anchorStart*16+x.step]??0;
    return velocity>0?[{step:x.step,velocity}]:[];
  })]));
  return {groove,snareAnchors,strongSteps,stopBars,stops:root.stops.map(x=>({...x})),accentLanes,anchorStart,anchorBar,rhythmFromMelody:root.rhythmFromMelody,has808:!!root.lanes.bass?.steps.some(Boolean)};
}
function summary(root,features=featuresFor(root)){
  const {kind,id,title,tempo,bars,signature,ancestry}=root;
  return {kind,id,title,tempo,bpm:tempo,bars,signature,ancestry,features};
}
export function describeRoot(root){
  if(Array.isArray(root))return root.map(x=>summary(asRoot(x)));
  return summary(asRoot(root));
}
const form=[
  ['Intro',5,'A'],['Verse 1',14,'A'],['Hook 1',8,'A'],['Breakdown',5,'Break'],
  ['Verse 2',13,'B'],['Hook 2',8,'B'],['Hook Return',11,'A′'],['Outro',4,'A′']
];
function formFor(bars,roots,plan){
  let start=0,w=0;
  const total=plan.weights.reduce((sum,x)=>sum+x,0);
  return form.map(([name,weight,motif],index)=>{
    w+=plan.weights[index]??weight;
    const end=index===form.length-1?bars:Math.round(w*bars/total);
    const main=motif==='B'&&roots.length>1?1+(index%Math.max(1,roots.length-1)):0;
    const section={name,startBar:start,bars:end-start,motif,sourceRootId:roots[main].id,sourceIndex:main,sourceRootIds:[roots[0].id],
      sourceWindow:{primaryStartBar:roots[0].features.anchorStart,sourceBars:roots[0].bars}};
    start=end;return section;
  }).filter(x=>x.bars>0);
}
function barSource(root,description,local,b,shift){
  const start=description.features.anchorStart;
  const extra=b&&root.bars>1?Math.max(1,Math.floor(root.bars/2))+shift:0;
  return ((start+local+extra)%root.bars+root.bars)%root.bars;
}
function generateRows(bars,include808,voice,selected) {
  const ids=[...core,...(include808?['bass']:[]),...selected.filter(id=>id!=='bass'&&!core.includes(id))];
  return ids.map(id=>({id,label:labels[id]??composerInstruments.find(x=>x.id===id)?.label??id,steps:Array(bars*16).fill(0),
    notes:Array(bars*16).fill(null), chords:Array(bars*16).fill(null), roles:Array(bars*16).fill(null),
    rolls:Array(bars*16).fill(0), slides:Array(bars*16).fill(0),
    kits:Array(bars*16).fill(voice.kit), styles:Array(bars*16).fill(voice.genre), sourceIndices:Array(bars*16).fill(null)}));
}
function stopWindows(root,sourceBar,outBar){
  const from=sourceBar*16,to=from+16;
  return root.stops.flatMap(({startStep,steps})=>{
    const start=Math.max(from,startStep), end=Math.min(to,startStep+steps);
    return start<end?[{startStep:outBar*16+(start-from),steps:end-start}]:[];
  });
}
function mergeStops(stops){
  const result=[];
  for(const item of stops.sort((a,b)=>a.startStep-b.startStep)){
    const last=result.at(-1);
    if(last&&last.startStep+last.steps>=item.startStep){last.steps=Math.max(last.startStep+last.steps,item.startStep+item.steps)-last.startStep;}
    else result.push({...item});
  }
  return result;
}
function write(row,i,level,roll,source,style) {
  if(level<=0||i<0||i>=row.steps.length||level<row.steps[i])return;
  row.steps[i]=clamp(level,0,1);row.rolls[i]=Math.round(clamp(roll??0,0,4));
  row.sourceIndices[i]=source??null;
  if(style){row.kits[i]=style.kit;row.styles[i]=style.genre;}
}
function applyCuts(rows,stops){
  for(const {startStep,steps} of stops)for(const t of rows)for(let i=startStep;i<startStep+steps;i++){
    t.steps[i]=0;t.notes[i]=null;t.chords[i]=null;t.roles[i]=null;t.rolls[i]=0;t.slides[i]=0;t.sourceIndices[i]=null;
  }
}
function forceDistinct(output,previous,firstAnchorSet){
  if(!previous?.tracks) return;
  const shape=output.tracks.map(t=>t.steps.slice(0,32).map(x=>Boolean(x)).join()).join('|');
  const prior=output.tracks.map(t=>previous.tracks.find(x=>x.id===t.id)?.steps.slice(0,32).map(x=>Boolean(x)).join()??'').join('|');
  if(shape!==prior)return;
  const hats=output.tracks.find(t=>t.id==='hat');
  const slot=Array.from({length:16},(_,i)=>i).find(i=>i%2===1&&!firstAnchorSet.has(i)&&!output.stops.some(s=>i>=s.startStep&&i<s.startStep+s.steps));
  if(slot==null)return;
  if(hats){
    hats.steps[slot]=hats.steps[slot]?0:.66;
    hats.rolls[slot]=hats.steps[slot]?1:0;
  } else {
    const row=output.tracks[0], sample=row?.steps.findIndex(Boolean);
    if(!row||sample<0)return;
    const free=Array.from({length:16},(_,i)=>i).find(i=>i%2===1&&!row.steps[i]&&!firstAnchorSet.has(i)&&
      !output.tracks.some(t=>t.roles?.[i]==='lead'||t.roles?.[i]==='answer')&&
      !output.stops.some(st=>i>=st.startStep&&i<st.startStep+st.steps));
    if(free===undefined)return;
    row.steps[free]=Math.max(.22,row.steps[sample]*.62);
    row.notes[free]=row.notes[sample];row.chords[free]=row.chords[sample];
    if(row.gates)row.gates[free]=Math.min(row.gates[sample]||.1,.075);
    row.roles[free]=row.roles[sample]==='lead'?'answer':row.roles[sample];
  }
}
export function composeFromRoot(input,{style,genre,direction='pocket',instruments,seed='root-composer',targetSeconds=150,bpm,previous,include808=true,donors=[]}={}){
  const sourceList=Array.isArray(input)?input:[input,...(Array.isArray(donors)?donors:[])];
  const roots=sourceList.slice(0,3).map(asRoot);
  if(!roots.length)throw new Error('Select at least one root.');
  const descriptions=roots.map(r=>summary(r));
  const plan=directionPlan(direction), selected=resolveInstruments(instruments,include808);
  include808=selected.includes('bass');
  const primary=roots[0], picked=style??genre??'drill';
  const styleId=Object.hasOwn(styles,picked)?picked:(Object.hasOwn(aliasStyle,picked)?aliasStyle[picked]:'drill'), voice=styles[styleId];
  bpm=clamp(num(bpm,primary.tempo),55,200);
  const seconds=clamp(num(targetSeconds,150),120,180);
  const bars=clamp(Math.round(bpm*seconds/240),Math.ceil(bpm*120/240),Math.floor(bpm*180/240));
  const sections=formFor(bars,descriptions,plan), allTracks=generateRows(bars,include808,voice,selected), tracks=allTracks.filter(t=>selected.includes(t.id));
  const byLane=Object.fromEntries(allTracks.map(t=>[t.id,t]));
  const rng=rngFrom(seed+'|'+plan.id), swing=clamp(voice.swing+(plan.id==='pocket'?0:plan.id==='melodic'?.034:-.015),0,.25);
  const shift=Math.floor(rng()*4), bassRoot=[33,35,36,38,40,41,43][Math.floor(rng()*7)];
  const stops=[], firstAnchors=new Set();
  let primaryStopCount=0;
  for(const section of sections){
    const distinctive=section.motif==='B', breakdown=section.motif==='Break', hook=section.name.includes('Hook');
    const sectionKit=styleId==='fusion'?(distinctive?styles.trap:styles.drill):voice;
    for(let local=0;local<section.bars;local++){
      const bar=section.startBar+local, offset=bar*16, intro=section.name==='Intro', outro=section.name==='Outro';
      const anchor=rootBarFor(local,distinctive,primary,descriptions[0],shift);
      const playDonor=roots.length>1&&(distinctive||hook&&local%4===3||section.motif==='A′'&&local%8===5);
      const donorIndex=playDonor?1+((section.sourceIndex-1+Math.max(0,local)+roots.length-1)%(roots.length-1)):0;
      const donor=roots[donorIndex], donorBar=donorIndex?barSource(donor,descriptions[donorIndex],local,distinctive,shift):anchor;
      if(!section.sourceRootIds.includes(donor.id))section.sourceRootIds.push(donor.id);
      const atCut=stopWindows(primary,anchor,bar);
      primaryStopCount+=atCut.length; stops.push(...atCut);
      if(donorIndex&&distinctive) stops.push(...stopWindows(donor,donorBar,bar));
      const barHasStop=atCut.length>0;
      const phaseLast=local===section.bars-1||local%4===3;
      const formGain=intro?.76:outro?.68:breakdown?.70:hook?1:.86;
      for(const lane of core) {
        const row=byLane[lane], rootGrid=primary.lanes[lane], donorGrid=donor.lanes[lane];
        for(let i=0;i<16;i++){
          const src=anchor*16+i, dst=offset+i, other=donorBar*16+i;
          const a=rootGrid?.steps[src]??0, b=donorGrid?.steps[other]??0;
          if(donorIndex&&lane!=='snare'&&b>0&&(!a||distinctive&&(i+local)%2===0)) {
            write(row,dst,b*formGain*(lane==='hat'?.86:.96),donorGrid.rolls?.[other],donorIndex,styleId==='fusion'?styles.trap:sectionKit);
          }
          if(a>0){
            const anchorHit=lane==='snare'||(local%4===0&&!distinctive);
            const leaveSpace=!anchorHit&&((breakdown&&i>7)||(outro&&lane==='hat'&&i%4!==0)||(intro&&lane==='openhat'));
            if(!leaveSpace) {
              write(row,dst,a*formGain*(anchorHit?1:.79+.20*rng()),rootGrid.rolls?.[src],0,sectionKit);
              if(lane==='snare'&&bar===0)firstAnchors.add(i);
            }
          }
          if(lane==='snare'&&donorIndex&&b>=.40&&distinctive&&!barHasStop){
            if(!a)write(row,dst,b*.64,donorGrid.rolls?.[other],donorIndex,sectionKit);
            else if(local%4===0)write(byLane.clap,dst,b*.53,0,donorIndex,sectionKit);
          }
        }
      }
      const lean=breakdown||outro;
      if(!lean&&!atCut.some(stop=>stop.startStep===offset&&stop.steps===16)){
        const variantBias=(local+shift)%4;
        const kickPool=local%2===0?plan.kick:sectionKit.kick;
        const addKick=kickPool[(variantBias+Math.floor(rng()*2))%kickPool.length];
        if(!byLane.kick.steps[offset+addKick]&&(!intro||local>0))write(byLane.kick,offset+addKick,(hook?.79:.62)+.09*rng(),0,null,sectionKit);
        for(const i of local%2===0?plan.hat:voice.hat){
          const threshold=sectionKit===styles.drill?.63:.55;
          if(!byLane.hat.steps[offset+i]&&rng()>threshold)write(byLane.hat,offset+i,(intro?.42:.52)+.12*rng(),0,null,sectionKit);
        }
        if((styleId==='drill'||styleId==='fusion')&&local%2===1) {
          const slot=variantBias%2?15:7;
          write(byLane.hat,offset+slot,.63,variantBias%2?3:2,null,styles.drill);
        }
        if(styleId==='trap'&&local%2===1)write(byLane.hat,offset+(variantBias%2?14:6),.57,2,null,styles.trap);
        if(phaseLast){
          (local%2===0?plan.fill:sectionKit.fills).forEach((i,k)=>{
            if(!byLane.snare.steps[offset+i])write(byLane.snare,offset+i,.46+.10*k,sectionKit===styles.drill&&k===2?2:0,null,sectionKit);
          });
          if(hook||distinctive) write(byLane.clap,offset+15,.56,0,null,sectionKit);
        }
      }
      if(breakdown&&local===section.bars-1&&!atCut.length){
        write(byLane.snare,offset+11,.73,styleId==='trap'?1:2,null,sectionKit);
        stops.push({startStep:offset+16-plan.cut,steps:plan.cut});
      }
      if(include808&&byLane.bass&&!intro&&!breakdown&&!(outro&&local>1)){
        const rootBass=donor.lanes.bass?.steps.some(Boolean)?donor.lanes.bass:primary.lanes.bass;
        const source=donor.lanes.bass?.steps.some(Boolean)?donorBar:anchor;
        const progression=distinctive?[0,3,5,-2]:[0,0,-2,3];
        const tonic=bassRoot+progression[local%4];
        for(let i=0;i<16;i++){
          const actual=byLane.kick.steps[offset+i], hint=rootBass?.steps[source*16+i]??0;
          if(actual<.23&&hint<.30)continue;
          if(outro&&i!==0&&i!==8)continue;
          const note=rootBass?.notes?.[source*16+i];
          const dst=offset+i;
          write(byLane.bass,dst,Math.max(actual,hint)*.78,0,hint>0?donorIndex:null,sectionKit);
          byLane.bass.notes[dst]=Number.isFinite(note)?clamp(note+(distinctive?2:0),30,54):clamp(tonic+(i===14&&hook?7:0),29,54);
          if(sectionKit===styles.drill && i>=10 && (local%2===1||hook))byLane.bass.slides[dst]=i%2?5:-5;
          else if(styleId==='trap'&&hook&&i===14)byLane.bass.slides[dst]=-3;
        }
      }
    }
    section.sourceCount=section.sourceRootIds.length;
  }
  function rootBarFor(local,b,root,desc,s) {
    // Return and opening both begin from the same representative phrase.
    return barSource(root,desc,local,b,s);
  }
  const cutGrid=mergeStops(stops);
  // Some roots have no open hats or claps. If explicitly requested, give that
  // channel restrained punctuation instead of silently returning an empty row.
  for(const row of tracks){
    if(!core.includes(row.id) || row.steps.some(Boolean))continue;
    const pulse={kick:0,snare:8,clap:12,hat:6,openhat:14}[row.id];
    for(let bar=1;bar<bars;bar+=3){
      const at=bar*16+pulse;
      if(!cutGrid.some(s=>at>=s.startStep&&at<s.startStep+s.steps))write(row,at,row.id==='snare'?.67:.44,0,null,voice);
    }
    if(!row.steps.some(Boolean)){
      const at=Array.from({length:bars*16},(_,i)=>i).find(i=>!cutGrid.some(s=>i>=s.startStep&&i<s.startStep+s.steps));
      if(at!==undefined)write(row,at,.50,0,null,voice);
    }
  }
  const harmony=addHarmony({rows:byLane,selected,sections,bars,root:primary,plan,style:styleId,seed,bpm,swing});
  applyCuts(tracks,cutGrid);
  // Quiet roots may cut the only curated strike of a sparse selected lane.
  // Repeat a sensible note from that lane at the first safe grid slot.
  for(const row of tracks)if(!row.steps.some(Boolean)){
    const at=Array.from({length:bars*16},(_,i)=>i).find(i=>!cutGrid.some(s=>i>=s.startStep&&i<s.startStep+s.steps));
    if(at===undefined)continue;
    write(row,at,.36,0,null,voice);
    const oct={bass:36,piano:60,pad:60,pluck:72,guitar:60,sax:60}[row.id];
    if(oct!==undefined){row.notes[at]=oct+harmony.key.tonic;row.roles[at]=row.id==='bass'?'bass':'answer';}
  }
  const actualCounts=roots.map((r,index)=>{
    let hits=0;
    for(const row of tracks)for(let i=0;i<row.steps.length;i++)if(row.steps[i]>0&&row.sourceIndices[i]===index)hits++;
    return hits;
  });
  const recoverable=descriptions.map((r,index)=>({...r,contributedHits:actualCounts[index],role:index===0?'primary':'donor'}));
  for(const section of sections){
    const from=section.startBar*16,to=(section.startBar+section.bars)*16;
    const sourceHits=Array(roots.length).fill(0);
    for(const row of tracks)for(let at=from;at<to;at++){
      const fromRoot=row.sourceIndices[at];
      if(row.steps[at]>0 && Number.isInteger(fromRoot))sourceHits[fromRoot]++;
    }
    section.sources=sourceHits.flatMap((hits,index)=>hits>0?[index]:[]);
    section.sourceRootIds=section.sources.map(i=>roots[i].id);
    section.sourceCount=section.sources.length;
    section.sourceHits=sourceHits;
  }
  const duration=bars*240/bpm;
  const output={title:`${primary.title} · ${voice.label} · ${plan.label}`,genre:voice.genre,bpm,bars,tracks,sections,stops:cutGrid,seed,variant:'root-composer',
    duration,style:styleId,styleLabel:voice.label,swing,literalRhythm:true,kit:voice.kit,drumsOnly:selected.every(id=>core.includes(id)),direction:plan.id,directionLabel:plan.label,checkedInstruments:selected,harmony,
    root:recoverable[0],roots:recoverable,has808:Boolean(include808),
    preservedAnchors:byLane.snare.steps.filter((v,i)=>v>0&&byLane.snare.sourceIndices[i]===0).length,preservedStops:primaryStopCount,composerVersion:1};
  forceDistinct(output,previous,firstAnchors);
  output.qa=approveArrangement(output);
  return output;
}

