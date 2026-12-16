// Las mismas cadenas se comparan muchas veces al abrir nuevas ramas.
const normalized=new Map();
function clean(s){
 if(normalized.has(s))return normalized.get(s);
 const value=String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9\u00c0-\uffff]+/g,' ').trim();
 if(normalized.size>=12000)normalized.clear();
 normalized.set(s,value);
 return value;
}
const unique=arr=>[...new Set(arr)], range=(a,b)=>Math.min(a,Math.max(b,0));
const albums=[],byId=new Map(),trackTags=new Map();
// iTunes y MusicBrainz pueden referirse al mismo disco con IDs distintos.
// Mantener la primera edición igual que al recorrer el catálogo en orden.
const albumByName=new Map();
const albumNameKey=(artist,title)=>clean(artist)+'|'+clean(title);
const catalogAlbum=(artist,title)=>albumByName.get(albumNameKey(artist,title));
const idFor=(a,t='')=>a.id+':'+clean(t);
function catalogYear(date){
 return /^\d{4}(?:-|$)/.test(date)?parseInt(date,10):0;
}
function releaseYear(a,t){
 return (t&&a.releaseDates&&catalogYear(a.releaseDates[clean(t)]))||a.year||0;
}
function addAlbum(a){
 if(byId.has(a.id))return byId.get(a.id);
 // Las recopilaciones guardadas antes de separar ambas fechas podían
 // heredar el año de la primera pista. Renovar la ficha al abrir el disco.
 if(a.origin==='apple'&&a.year&&!a.collectionReleaseDate&&a.releaseDates){
  const years=new Set(Object.values(a.releaseDates).map(catalogYear).filter(Boolean));
  if(years.size>1&&years.has(a.year)){a.year=0;a.complete=false}
 }
 a.tags=unique(a.tags.map(v=>v.toLowerCase()));a.tracks=a.tracks||[];
 const name=albumNameKey(a.artist,a.title);
 if(!albumByName.has(name))albumByName.set(name,a);
 byId.set(a.id,a);albums.push(a);return a;
}
const profiles=[
 ['bajo melódico','0:7,3 1:3,8,9 2:4 3:1,5 4:5,10 5:11 6:7 7:5,6,8 18:10 19:5,7 20:2,5,9 21:9,10 22:8 24:3'],
 ['baile','0:1,7 1:5,9 2:4,5 4:5 7:1,6,8 9:5,6 12:2,3,4,11 13:3,12 14:5,7 15:1,4 17:6,10 18:9,10 19:4,5 20:2,4,5,7,9 21:1,4,5,8,14 22:2 23:1,9 24:6 27:4,6 28:1,2,4'],
 ['atmósfera etérea','0:2,4,5,8,12,13 1:4,6,12 2:10 3:6,9 4:7,10,14 5:12 6:9 7:2,4,10 8:1,3,4,5,6,7,8,9 12:14,17 15:6 18:13 19:11 21:6,9,11 22:1,5,12,22 23:4,5 24:9,11,13 25:3,4,7,8 26:4,5,8 27:10 29:5,8'],
 ['desarrollo progresivo','0:1,13 1:1,4,12 2:1,8 3:6,9 4:7 7:3,7,13 8:6 18:13 19:4 21:7,11 22:1,12,22 23:6 25:4,9 29:1,11'],
 ['sintetizadores retro','0:1,2,3,7 1:3,9 2:1,4,5 3:3 4:4,5,10 6:9 7:5 12:8 15:1 18:9,10,11 19:2,3,4,5,15 20:4,5 21:3,10 22:2,3,14 23:9 24:3,4 27:4,10 28:1,4'],
 ['melancolía','0:4,5,7,12,13 1:4,7,12 2:3 3:2,7,8,9 4:10,11,14 5:6,9,12 6:3,6,9 7:4,5,9 8:1,3,4,6,9 9:4,7 10:3,5,8 11:4,11 12:5,14,17,19,21 13:9,11,14,16 14:8,13,16 15:6,7 16:5,6 17:1,15 18:4,11,13,14 19:7,11,15 21:9 22:5,12,22 23:5,6,8,9 24:9,11,13 25:3,4,5,10 26:4,5,6 29:4,8,11'],
 ['guitarra rítmica','0:7,9 1:8 2:2,7 3:1,2,4,7 4:10 5:1,2,3,4,5,10,11 6:1,2,4,7 7:1,6,8 8:2 20:9 21:2,3 25:2,4,9 26:1,2,5 29:2,3'],
 ['balada','0:4,10 3:2 5:6 7:4 9:4,7,8 10:3,5,8 11:4,11,12 12:6,21 13:11 14:6,8,13 16:2,5,6 17:5 18:4 19:11 22:5 23:5,8 24:11 25:3,10 26:4,6 28:12 29:4,7,11'],
 ['bachata romántica','9:2,4,7,8 10:1,3,4,5,6,8,9 11:2,3,4,5,6,8,10,12,13 14:3 16:1,2,3,4,5,6,7,8'],
 ['percusión caribeña','9:1,2,3,5,6,7,8 10:1,7,8 11:2,3,4,6,10 12:2,4,13,14,16,20 13:1,3,5,12,13,14,16,17 14:3,11 15:14 16:1,2 17:1,12'],
 ['ritmo urbano','10:1,9 11:7,13 12:1,3,4,5,7,8,9,10,11,12,15,16,18,22,23 13:1,2,4,6,7,8,10,15 14:1,2,5,7,10,15 15:2,3,4,5,7,11,12 17:2,3,4,6,8,10,11,12,15,16'],
 ['pop tropical','9:3,5,6,8 10:1,6 11:6,13 12:1,8,13,14,17,20,23 13:4,5,16 14:3 15:1,3,6 16:1,2,5 17:1,7,12,17']
];
SEED.forEach((a,i)=>{a.i=i;a.id=a.url.split('/').pop();a.complete=true;addAlbum(a)});
for(const [tag,list] of profiles)for(const key of list.split(' ')){
 const [i,nums]=key.split(':'),a=SEED[i];
 for(const n of nums.split(',')){const t=a.tracks[n-1];if(!t)continue;const id=idFor(a,t);trackTags.set(id,[...(trackTags.get(id)||[]),tag])}
}
function tempo(a,t){
 if(!a.tempos)return 0;
 if(t)return a.tempos[a.tracks.indexOf(t)]||0;
 const values=a.tempos.filter(Boolean).sort((a,b)=>a-b);
 return values.length>=4 ? Math.round((values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2) : 0;
}
const localItems=new Map();
function item(a,t=''){
 if(a.i==null)return makeItem(a,t);
 const k=a.i+'|'+t;
 if(!localItems.has(k))localItems.set(k,makeItem(a,t));
 return localItems.get(k);
}
function makeItem(a,t=''){const id=idFor(a,t);return {a,t,id,title:t||a.title,artist:a.artists?.[clean(t)]||a.artist,profile:trackTags.get(id)||[],bpm:tempo(a,t)}}
