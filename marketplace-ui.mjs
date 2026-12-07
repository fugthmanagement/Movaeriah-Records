import {artistBooth} from './artist-booth.mjs';
import {downloadBeatFile, listBeatDrafts, makeArtistLink, openArtistPack, prepareArtistShare, readArtistLink,
 removeBeatDraft, saveBeatDraft, saveLinkedBeat, shareBeatAudio} from './beat-marketplace.mjs';
const $=id=>document.getElementById(id);
const n=(tag,label)=>{const item=document.createElement(tag);if(label)item.textContent=label;return item;};
const status=text=>{$('market-status').textContent=text;};
const showError=e=>status(e?.message||String(e));
let edit=0;
function addButton(text,fn){
 const b=n('button',text);b.type='button';b.onclick=async()=>{
  b.disabled=true;
  try{await fn();}catch(e){showError(e);}finally{b.disabled=false;}
 };return b;
}
function anchor(text,href){const a=n('a',text);a.href=href;a.className='button';return a;}
const urls=new Set(), booths=new Set();
function cleanupBooths(){for(const dispose of booths)dispose();booths.clear();}
async function refresh(){
 const token=++edit,beats=await listBeatDrafts();if(token!==edit)return;
 cleanupBooths();
 for(const url of urls)URL.revokeObjectURL(url);
 urls.clear();
 const entries=beats.map(beat=>{
  const card=n('article'),name=n('h3',beat.title),meta=n('p',[beat.genre,beat.bpm&&beat.bpm+' BPM',beat.duration&&Math.round(beat.duration)+' sec',beat.kind==='link'?'Linked audio':'Saved on this device'].filter(Boolean).join(' · '));
  card.className='card stack artist-card';meta.className='muted';
  const row=n('div');row.className='row';
  const playable=n('div'),player=n('audio');player.controls=true;player.preload='none';player.setAttribute('aria-label','Play '+beat.title);
  if(beat.kind==='link'){
   playable.append(addButton('Load linked audio',()=>{
    player.src=beat.audioUrl;playable.replaceChildren(player);
    status('Audio loaded from its public host.');void player.play().catch(()=>{});
   }));
   const link=anchor('Open audio file',beat.audioUrl);link.target='_blank';link.rel='noreferrer';row.append(link);
   row.append(addButton('Copy listing link',async()=>{
    const link=makeArtistLink(beat,location.href);
    try{await navigator.clipboard.writeText(link);status('Listing link copied.');}
    catch{showLink(link);}
   }));
  }else{
   const url=URL.createObjectURL(beat.wav);urls.add(url);player.src=url;playable.append(player);
   row.append(addButton('Download WAV',()=>downloadBeatFile(beat.wav,beat.title)));
   const share=addButton('Share artist pack',async()=>{
    // Prepare first so a second user gesture can activate native sharing on phones.
    const packed=await prepareArtistShare(beat);
    const send=addButton('Send or download pack',async()=>{
     const result=await shareBeatAudio(packed,true);
     status(result==='downloaded'?'Pack downloaded. Attach it to a message for your artist.':
      result==='shared'?'Pack handed to your phone’s share app.':'Share cancelled.');
    });
    share.replaceWith(send);send.focus();status('Artist pack ready. Tap Send or download pack.');
   });
   row.append(share);
  }
  row.append(anchor('Open Studio to record','./studio.html#studio'));
  row.append(addButton('Remove from this list',async()=>{
   await removeBeatDraft(beat.id);status('Removed from this browser’s list.');await refresh();
  }));
  const hint=n('p',beat.kind==='link'?'Download the beat from its host, then import the audio in Studio.':'Download WAV, then choose Import audio in Studio to record over the beat.');
  hint.className='muted';
  card.append(name,meta,playable,row,hint);
  if(beat.kind==='local'){const booth=artistBooth(beat);booths.add(booth.dispose);card.append(booth.panel);}
  return card;
 });
 $('artist-beats').replaceChildren(...(entries.length?entries:[n('p','No beats saved yet. Open an artist pack, or save a mix or new beat from Genesis.')]));
}
function showLink(link){
 const field=$('generated-link');field.value=link;field.hidden=false;$('copy-link').hidden=false;
}
function setIncoming(){
 const panel=$('incoming-link');
 panel.hidden=true;
 try{
  const beat=readArtistLink(location.hash);if(!beat)return;
  panel.hidden=false;$('incoming-label').textContent=beat.title+' · '+new URL(beat.audioUrl).hostname+' · audio loads only after you choose Play.';
  $('accept-link').onclick=async()=>{
   const button=$('accept-link');button.disabled=true;
   try{await saveLinkedBeat(beat);history.replaceState(null,'',location.pathname+location.search);panel.hidden=true;await refresh();status('Public listing saved.');}
   catch(e){showError(e);}finally{button.disabled=false;}
  };
 }catch(e){showError(e);}
}
$('artist-pack').onchange=async event=>{
 const input=event.target,file=input.files[0];input.value='';if(!file)return;
 try{
  input.disabled=true;
  const beat=await openArtistPack(file);await saveBeatDraft(beat);await refresh();
  status('Beat added to this browser’s list.');
 }catch(e){showError(e);}finally{input.disabled=false;}
};
$('public-beat').onsubmit=async event=>{
 event.preventDefault();
 try{
  const values=Object.fromEntries(new FormData(event.target)),beat={...values,bpm:Number(values.bpm)};
  const url=makeArtistLink(beat,location.href);
  showLink(url);await saveLinkedBeat(beat);await refresh();status('Listing link ready to share. Existing public audio stays at its host.');
 }catch(e){showError(e);}
};
$('copy-link').onclick=async()=>{
 try{await navigator.clipboard.writeText($('generated-link').value);status('Listing link copied.');}
 catch{$('generated-link').focus();$('generated-link').select();status('Select and copy this listing link.');}
};
window.addEventListener('hashchange',setIncoming);
window.addEventListener('pagehide',()=>{cleanupBooths();for(const url of urls)URL.revokeObjectURL(url);urls.clear();});
window.addEventListener('pageshow',event=>{if(event.persisted)void refresh().catch(showError);});
setIncoming();void refresh().catch(showError);
