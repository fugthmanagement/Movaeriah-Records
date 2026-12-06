import { SOURCE_ROLES } from './rebuild-source-stems.mjs';

const SEPARATED_LEVELS=Object.freeze({drums:1,bass:-1.5,other:.5,vocals:0});
export const MIX_LIMIT_DB=-1.5;
export const MIX_RATE=44100;
export const mixDefaults=(supplied=false)=>Object.fromEntries(SOURCE_ROLES.map(role=>[role,supplied?0:SEPARATED_LEVELS[role]]));
export const mixDb=(value,fallback=0)=>typeof value==='number'&&Number.isFinite(value)?Math.max(-18,Math.min(6,value)):fallback;
export const dbToGain=db=>10**(db/20);

export function mixSettings(saved,supplied=false){
 const defaults=mixDefaults(supplied);
 return Object.fromEntries(SOURCE_ROLES.map(role=>[role,mixDb(saved?.[role],defaults[role])]));
}

// Apply one stereo-linked gain only when necessary. Never hard clip or
// compress individual transients; do not amplify a quiet render.
export function guardMixPeak(buffer,limitDb=MIX_LIMIT_DB){
 const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
 let peak=0;
 for(const channel of channels)for(let i=0;i<channel.length;i++){
  if(!Number.isFinite(channel[i]))channel[i]=0;
  peak=Math.max(peak,Math.abs(channel[i]));
 }
 const scale=peak>0?Math.min(1,dbToGain(limitDb)/peak):1;
 if(scale<1)for(const channel of channels)for(let i=0;i<channel.length;i++)channel[i]*=scale;
 return scale;
}
