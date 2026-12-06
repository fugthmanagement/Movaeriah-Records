import {composeFromRoot} from './genesis-engine.mjs';

// Three original performance guides. These encode coarse tempo, density and
// rest characteristics only. They do not embed the referenced audio, its
// measured hit grid, or any transcribed lead melody.
const guides=[
 {id:'open-pocket', label:'83 BPM · Open Pocket', bpm:83, style:'drill', tonic:6,
  kick:[0,7,10,14], snare:[4,12,15], hat:[0,2,5,6,8,11,14], openhat:[10],
  breaks:[{startStep:59,steps:5}], instruments:['kick','snare','clap','hat','openhat','bass','piano','pluck','pad']},
 {id:'tight-pocket', label:'89 BPM · Tight Pocket', bpm:89, style:'fusion', tonic:2,
  kick:[0,2,5,7,10,12,14], snare:[4,11,12], hat:[0,1,3,5,6,7,8,10,12,13,15],openhat:[3,14],
  breaks:[], instruments:['kick','snare','clap','hat','openhat','bass','piano','pluck','pad']},
 {id:'wide-pocket', label:'78 BPM · Wide Pocket', bpm:78, style:'trap', tonic:1,
  kick:[0,6,11], snare:[4,8,12], hat:[0,3,5,7,8,10,12,14], openhat:[7,15],
  breaks:[], instruments:['kick','snare','hat','openhat','bass','piano','pluck','pad']}
];
export const focusRoots=guides.map(g=>{
  const events=[];
  for(let bar=0;bar<4;bar++){
    for(const lane of ['kick','snare','hat','openhat']){
      let steps=g[lane].slice();
      if(bar===1&&lane==='kick')steps=steps.map(step=>step===g.kick[1]?step+1:step);
      if(bar===2&&lane==='snare')steps=steps.filter(step=>step!==15);
      if(bar===3&&lane==='hat')steps=[...new Set([...steps,13,15])].filter(step=>step!==5);
      if(bar===3&&lane==='snare')steps=[...new Set([...steps,14])];
      for(const step of steps){
        const pos=bar*16+step;
        if(g.breaks.some(b=>pos>=b.startStep&&pos<b.startStep+b.steps))continue;
        const velocity=lane==='snare' ? (step===4||step===12?.88:.62) : lane==='kick' ? (step===0?.9:.73) : (.48+(step%4===0?.12:0));
        events.push({track:lane,step:pos,velocity,roll:lane==='snare'&&bar===3&&step===14?2:0});
      }
    }
  }
  return {type:'sheet',id:'focus:'+g.id,title:g.label,tag:g.style,tonic:g.tonic,instruments:g.instruments,data:{
    format:'movaeriah-rhythm-sheet',version:1,title:g.label,bpm:g.bpm,bars:4,meter:[4,4],events,stops:g.breaks,
    sections:[{name:'Opening pocket',startBar:0,bars:2},{name:'Response',startBar:2,bars:2}]
  }};
});
const entries=[
 ['cold-felt','Cold Felt',0,'pocket','drill','Dry drums, low piano chords and a cut before the return.',[],126],
 ['wire-chime','Wire Chime',0,'melodic','drill','Bell answers over piano, with more space between kicks.',['pad'],146],
 ['chapel-shadow','Chapel Shadow',0,'cinematic','fusion','Sustained strings, a stripped bridge and a low piano return.',[],162],
 ['alarm-bell','Alarm Bell',1,'pocket','trap','A busy kick pocket under lean, short piano hits.',['pad','openhat'],134],
 ['redline-keys','Redline Keys',1,'melodic','fusion','A bright piano-and-pluck exchange riding shifting hats.',[],154],
 ['razor-cut','Razor Cut',1,'cinematic','drill','Dark pads and a sparse second verse before the hook opens up.',[],172],
 ['airlock','Airlock',2,'pocket','trap','Open hats, soft piano and a wide pad with long spaces for vocals.',['pluck'],128],
 ['blue-window','Blue Window',2,'melodic','fusion','A higher bell and piano answer, with a different hook phrase.',[],150],
 ['street-lantern','Street Lantern',2,'cinematic','trap','Slow bass, a pad swell and a low-register piano outro.',['openhat'],168]
];
export const focusCatalog=entries.map(([id,title,ri,direction,style,description,omit,length])=>{
 const root=focusRoots[ri];
 return {id,title,rootId:root.id,direction,style,description,length,bpm:root.data.bpm,instruments:root.instruments.filter(i=>!omit.includes(i))};
});
export const getFocusRoot=id=>focusRoots.find(x=>x.id===id);
export const getFocusPreset=id=>focusCatalog.find(x=>x.id===id);
export function playFocusPreset(preset){
 const root=getFocusRoot(preset.rootId);
 if(!root)throw Error('This preset has no source guide.');
 const pattern=composeFromRoot(root,{style:preset.style,direction:preset.direction,seed:'focus-nine/'+preset.id,targetSeconds:preset.length,
   instruments:preset.instruments,include808:preset.instruments.includes('bass')});
 return {...pattern,title:preset.title,presetId:preset.id};
}
