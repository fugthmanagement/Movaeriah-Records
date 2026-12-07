import { SOURCE_ROLES } from './rebuild-source-stems.mjs';

export const REFERENCE_PACK_CAP=8*1024*1024;
function audioBlob(value){
 if(typeof value!=='string'||value.length<32||value.length>REFERENCE_PACK_CAP||!/^[a-z0-9+/]+={0,2}$/i.test(value)||value.length%4)throw Error('Invalid audio in this reference pack.');
 const binary=atob(value),data=Uint8Array.from(binary,c=>c.charCodeAt(0));
 if(!((data[0]===73&&data[1]===68&&data[2]===51)||(data[0]===255&&(data[1]&224)===224)))throw Error('Reference packs require MP3 audio.');
 return new Blob([data],{type:'audio/mpeg'});
}
export async function readReferencePack(file){
 if(!(file instanceof Blob)||file.size<32||file.size>REFERENCE_PACK_CAP)throw Error('Choose a Genesis reference pack under 8 MB.');
 let pack;try{pack=JSON.parse(await file.text());}catch{throw Error('This file is not a readable Genesis reference pack.');}
 if(pack?.format!=='movaeriah-reference-pack'||pack.version!==1||!pack.stems||typeof pack.stems!=='object')throw Error('This is not a supported Genesis reference pack.');
 if(Object.keys(pack.stems).some(role=>!SOURCE_ROLES.includes(role)))throw Error('This pack contains an unsupported stem.');
 const files=SOURCE_ROLES.filter(role=>Object.hasOwn(pack.stems,role)).map(name=>({name,file:audioBlob(pack.stems[name])}));
 if(!files.some(x=>x.name!=='vocals'))throw Error('A reference pack needs at least one instrumental stem.');
 const source=audioBlob(pack.source);
 const title=typeof pack.title==='string'&&pack.title.trim()?pack.title.trim().slice(0,90):'Private reference';
 return {title,source,files};
}
