// Identificadores de las listas de canciones de iTunes. Un subgénero sin
// lista propia se consulta por nombre, nunca con el ID de su familia.
const charts=new Map(Object.entries({
 blues:2,classical:5,country:6,electronic:7,jazz:11,'latin music':12,pop:14,'r&b':15,
 'hip hop':18,rock:21,reggae:24,'j-pop':27,'k-pop':51,baroque:1018,bluegrass:1035,
 'honky tonk':1039,house:1048,techno:1050,trance:1051,bebop:1053,ambient:1056,
 'christmas music':1080,'jazz fusion':1110,'latin jazz':1111,'latin pop':1117,
 'latin urban':1119,'regional mexican':1123,'tropical music':1124,britpop:1132,
 disco:1137,funk:1139,'neo soul':1141,soul:1143,'blues rock':1147,metal:1153,
 'rock and roll':1157,rockabilly:1158,dancehall:1183,dub:1193,folk:1289,
 flamenco:1295,dubstep:100014
}));
const tags=new Map(Object.entries({
 'dominican dembow':['dembow'],'reggaeton':['reggaetón'],'hip hop':['hip-hop'],
 'synth pop':['synth-pop','synthpop'],'r&b':['rhythm and blues'],
 'drum and bass':['drum & bass'],'rock and roll':["rock 'n' roll"],
 'latin urban':['urbano latino'],'art rock':['art-rock'],'neo soul':['neo-soul']
}));
const uuid=s=>typeof s==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s);
const text=s=>typeof s==='string'&&s.length<=512&&s.trim()&&!/[\x00-\x1f\x7f]/.test(s);
const number=s=>/^[1-9]\d{0,14}$/.test(s)?Number(s):0;
const norm=s=>s.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const cache=new Map();
async function get(url,signal){
 const response=await fetch(url,{signal,redirect:'error',headers:{Accept:'application/json','User-Agent':'Sonexo/1.0 (https://sonexo.app)'}});
 if(!response.ok)throw Error('HTTP '+response.status);
 const chunks=[];
 let bytes=0;
 for await(const chunk of response.body){
  bytes+=chunk.byteLength;
  if(bytes>2*1024*1024)throw Error('catalog size');
  chunks.push(chunk);
 }
 return JSON.parse(Buffer.concat(chunks).toString());
}

// Radio de ListenBrainz devuelve identificadores. Resolverlos en un solo
// lote y aceptar únicamente las grabaciones de la selección original.
async function radio(tag,signal){
 const base='https://api.listenbrainz.org/1/';
 const params=new URLSearchParams({tag,operator:'OR',pop_begin:60,pop_end:100,count:50});
 for(const alias of tags.get(tag)||[])params.append('tag',alias);
 const rows=await get(base+'lb-radio/tags?'+params,signal);
 if(!Array.isArray(rows))throw Error('tags');
 const ids=[...new Set(rows.map(r=>r?.recording_mbid).filter(uuid))].slice(0,50);
 if(!ids.length)return [];
 const info=await get(base+'metadata/recording/?'+new URLSearchParams({
  recording_mbids:ids.join(','),inc:'artist release'
 }),signal);
 const results=[];
 for(const id of ids){
  const {artist,recording,release}=info[id]||{};
  if(!text(artist?.name)||!text(recording?.name)||!text(release?.name)||!uuid(release.mbid))continue;
  results.push({source:'lb',id,artist:artist.name,title:recording.name,album:release.name,
   release:release.mbid,group:uuid(release.release_group_mbid)?release.release_group_mbid:'',
   year:/^\d{4}$/.test(release.year)?Number(release.year):0});
 }
 return results;
}

function chartTrack(row,genre){
 const trackId=number(row?.id?.attributes?.['im:id']);
 const album=row?.['im:collection'];
 const link=album?.link?.attributes?.href||row?.id?.label||'';
 const collectionId=number(String(link).match(/\/(?:id)?(\d+)(?:[/?#]|$)/)?.[1]);
 const artistName=row?.['im:artist']?.label,trackName=row?.['im:name']?.label,collectionName=album?.['im:name']?.label;
 if(!collectionId||!trackId||![artistName,trackName,collectionName].every(text))return;
 const art=row['im:image'];
 const artwork=Array.isArray(art)?art.at(-1)?.label:'';
 return {source:'apple',kind:'song',collectionId,trackId,artistName,trackName,collectionName,
  primaryGenreName:genre,artworkUrl100:typeof artwork==='string'&&/^https:\/\/[\w.-]+\.mzstatic\.com\//i.test(artwork)?artwork:''};
}
async function apple(tag,signal,metadata){
 const id=charts.get(tag);
 if(id){
  try{
   const {feed}=await get('https://itunes.apple.com/us/rss/topsongs/limit=100/genre='+id+'/json',signal);
   const category=String(feed?.id?.label||'').match(/\/genre=(\d+)(?:\/|$)/)?.[1];
   if(Array.isArray(feed?.entry)){
    const rows=feed.entry.slice(0,100).filter(r=>Number(category)===id||Number(r?.category?.attributes?.['im:id'])===id)
     .map(r=>chartTrack(r,tag)).filter(Boolean);
    if(rows.length)return rows;
   }
  }catch(error){if(signal.aborted||error.message==='HTTP 429')throw error}
 }
 const params=new URLSearchParams({country:'US',media:'music',entity:'song',attribute:'genreIndex',term:tag,limit:100});
 const {results}=await get('https://itunes.apple.com/search?'+params,signal);
 if(!Array.isArray(results))throw Error('iTunes');
 const allowed=new Set([tag,...(tags.get(tag)||[])].map(norm));
 return results.slice(0,100).map(r=>metadata(r,'song')).filter(r=>r?.primaryGenreName&&allowed.has(norm(r.primaryGenreName)))
  .map(r=>({...r,source:'apple'}));
}

export async function genreCatalog(tag,metadata){
 const prior=cache.get(tag);
 if(prior?.expires>Date.now())return prior.job;
 const signal=AbortSignal.timeout(5400);
 const entry={expires:Date.now()+900000};
 entry.job=Promise.allSettled([apple(tag,signal,metadata),radio(tag,signal)]).then(replies=>{
  const ok=replies.filter(r=>r.status==='fulfilled');
  const results=ok.flatMap(r=>r.value);
  if((ok.length<2||!results.length)&&cache.get(tag)===entry)cache.delete(tag);
  if(!ok.length)throw Error('catalog unavailable');
  return {tag,results,partial:ok.length<2};
 });
 if(cache.size>=80)cache.delete(cache.keys().next().value);
 cache.set(tag,entry);
 return entry.job;
}
