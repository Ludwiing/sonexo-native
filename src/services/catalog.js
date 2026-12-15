// Compartir consultas idénticas entre el mapa, el buscador y el reproductor.
const waitlist=new Map(),memory=new Map(),requests=new Map();
const uuid=s=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s||'');
async function cached(key,fn){
 if(memory.has(key))return memory.get(key);
 if(!requests.has(key))requests.set(key,Promise.resolve().then(fn).then(x=>{if(memory.size>120)memory.delete(memory.keys().next().value);memory.set(key,x);return x}).finally(()=>requests.delete(key)));
 return requests.get(key)
}
async function jsonGet(url,timeout=7200){
 const ctr=new AbortController(),t=setTimeout(()=>ctr.abort(),timeout);
 try{const r=await fetch(url,{signal:ctr.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('HTTP '+r.status);return await r.json()}finally{clearTimeout(t)}
}
let cb=0;const appleLog=[];
// En iOS iTunes redirige a musics://, incluso al pedir JSON. El servidor
// recibe el término una sola vez y devuelve las dos clases de resultados.
function mobileCatalog(){
 return /iPhone|iPod|iPad|Android/i.test(navigator.userAgent)||
  navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
}
function catalogRows(params){
 const endpoint=location.hostname.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/search':'./api/search';
 const url=endpoint+'?'+new URLSearchParams(params);
 return cached(url,async()=>{
  if(navigator.onLine===false)throw Error('offline');
  const data=await jsonGet(url,5700);
  if(!Array.isArray(data?.results))throw Error('iTunes');
  return data;
 }).then(data=>{
  if(data.partial||!data.results.length)memory.delete(url);
  return data.results;
 });
}
async function apple(path,params){
 const lookup=path==='lookup'&&/^\d+$/.test(params.id);
 const search=path==='search'&&params.entity==='song'&&params.term?.length>=2;
 if(mobileCatalog()&&(lookup||search)){
  const filter=lookup?(params.entity==='album'?{artistId:params.id}:{id:params.id}):
   (params.attribute==='artistTerm'?{artist:params.term}:{term:params.term});
  const rows=await catalogRows(filter);
  return rows.filter(row=>params.entity==='album'?row.wrapperType==='collection':row.kind==='song').slice(0,params.limit);
 }
 try{return await directApple(path,params)}
 catch(error){
  if(lookup&&navigator.onLine!==false)return catalogRows(params.entity==='album'?{artistId:params.id}:{id:params.id});
  throw error;
 }
}
function directApple(path,params){
 const url='https://itunes.apple.com/'+path+'?'+new URLSearchParams({country:'US',media:'music',...params});
 return cached(url,()=>new Promise((resolve,reject)=>{
  if(navigator.onLine===false)return reject(Error('offline'));
  while(appleLog.length&&Date.now()-appleLog[0]>60000)appleLog.shift();
  if(appleLog.length>=18)return reject(Error('limit'));
  appleLog.push(Date.now());
  const name='sonexoSearch'+(++cb),el=document.createElement('script');
  const finish=(err,data)=>{clearTimeout(timer);el.remove();delete window[name];if(err)reject(Error('iTunes'));else resolve(data.results||[])};
  const timer=setTimeout(()=>finish(true),7600);window[name]=data=>finish(!Array.isArray(data?.results),data);
  el.onerror=()=>finish(true);el.referrerPolicy='no-referrer';el.src=url+'&callback='+name;document.head.append(el);
 }));
}
async function mb(endpoint,params={},aborted=()=>false,refresh=false){
 const url='https://musicbrainz.org/ws/2/'+endpoint+'?'+new URLSearchParams({fmt:'json',...params});
 if(refresh)memory.delete(url);
 return cached(url,async()=>{
  if(navigator.onLine===false)throw Error('offline');
  const now=Date.now(),at=Math.max(waitlist.get('mb')||0,now);
  waitlist.set('mb',at+1120);if(at>now)await delay(at-now);
  if(aborted())throw Error('cancelled');
  return jsonGet(url)
 });
}
function artistName(credit){return (credit||[]).map(t=>(t.name||t.artist?.name||'')+(t.joinphrase||'')).join('').trim()}
function getAlbum(artist,title){
 const key=clean(title),by=clean(artist);
 return albums.find(a=>clean(a.title)===key&&clean(a.artist)===by);
}
function albumFromMB({artist,title,year,release,group,tags=[],origin='mb',cover=''}){
 if(!artist||!title||!uuid(release))return null;
 let a=getAlbum(artist,title)||byId.get('mb-'+release);
 if(!a){
  const labels=unique(tags.map(t=>t.name||t).filter(t=>typeof t==='string').slice(0,6));
  const aliases=labels.flatMap(l=>genres.find(([re])=>re.test(clean(l)))?.[1]||[]);
  a=addAlbum({id:'mb-'+release,artist,title,year:parseInt(year)||0,tags:unique([...labels,...aliases]).slice(0,9),group:uuid(group)?group:'',mbid:release,origin,cover,url:'https://musicbrainz.org/release/'+release,complete:false});
 }
 if(!a.mbid)a.mbid=release;
 if(!a.group&&uuid(group))a.group=group;
 return a;
}
function trackFromMB(r){
 const artist=artistName(r['artist-credit']);
 const releases=(r.releases||[]).filter(x=>uuid(x.id)&&x.title);
 const rel=releases.find(x=>x['release-group']?.['primary-type']==='Album'&&!(x['release-group']['secondary-types']?.length))||releases.find(x=>x.status==='Official')||releases[0];
 if(!rel||!artist||!r.title)return;
 const a=albumFromMB({artist,title:rel.title,year:rel.date||r['first-release-date'],release:rel.id,group:rel['release-group']?.id,tags:r.tags});
 if(!a)return;
 const title=a.tracks.find(t=>clean(t)===clean(r.title))||r.title;
 if(!a.complete&&!a.tracks.includes(title))a.tracks.push(title);
 (a.ids||={})[clean(title)]=r.id;
 return item(a,title);
}
function chart(vs){
 const seen=new Set();
 return vs.filter(v=>{
  if(!v)return false;
  const k=clean(v.artist)+' '+clean(v.title)+(v.t?' song':' album');
  if(seen.has(k))return false;
  seen.add(k);return true;
 });
}
async function searchApple(term,dead){
 let rows;
 if(mobileCatalog())rows=await catalogRows({term});
 else{
  const jobs=['song','album'].map(entity=>directApple('search',{term,entity,limit:entity==='song'?40:20}));
  const done=await Promise.allSettled(jobs);
  rows=done.flatMap(d=>d.value||[]);
  if(!dead()&&done.some(r=>r.status==='rejected')){
   try{rows.push(...await catalogRows({term}))}
   catch(error){if(!rows.length)throw error}
  }
 }
 if(dead())return [];
 const result=[];
 for(const x of rows){
  const a=fromStore(x);if(!a)continue;
  let title='';
  if(x.kind==='song'&&x.trackName){
   title=a.tracks.find(t=>clean(t)===clean(x.trackName)||clean(t)===clean(x.trackName.split(/\s+\(feat\./i)[0]))||x.trackName;
  }
  result.push(item(a,title));
 }
 return chart(result)
}
async function searchMB(term,dead){
 const q=clean(term);if(!q)return [];
 const terms=q.split(' ').slice(0,13).map(t=>'(recording:"'+t+'" OR artist:"'+t+'")').join(' AND ');
 const releases=q.split(' ').slice(0,13).map(t=>'(release:"'+t+'" OR artist:"'+t+'")').join(' AND ');
 const replies=await Promise.allSettled([mb('recording',{query:terms,limit:18},dead),mb('release',{query:'('+releases+') AND status:official AND primarytype:album',limit:15},dead)]);
 if(dead())return [];
 if(replies.every(r=>r.status==='rejected'))throw Error('MusicBrainz');
 const tracks=(replies[0].value?.recordings||[]).map(trackFromMB).filter(Boolean),items=[];
 for(const r of replies[1].value?.releases||[]){
  const a=albumFromMB({artist:artistName(r['artist-credit']),title:r.title,year:r.date,release:r.id,group:r['release-group']?.id,tags:r.tags});
  if(a)items.push(item(a));
 }
 return chart([...tracks,...items,...tracks.map(v=>item(v.a))])
}
function timeLabel(ms){return Number.isFinite(ms)&&ms>0?Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0'):''}
async function fetchTracks(a){
 if(a.complete)return a;
 if(a.origin==='apple'){
  const list=await apple('lookup',{id:a.id,entity:'song',limit:200});
  const arr=list.filter(x=>x.kind==='song'&&x.trackName&&String(x.collectionId)===a.id).sort((l,r)=>l.discNumber-r.discNumber||l.trackNumber-r.trackNumber);
  if(!arr.length)throw Error('missing');
  const collection=list.find(x=>x.wrapperType==='collection'&&String(x.collectionId)===a.id);
  if(collection)fromStore(collection);
  for(const t of arr){
    if(t.trackId===1775741899) t.trackName='Last Christmas';
    fromStore(t);
  }
  a.tracks=arr.map(t=>t.trackName);
  a.durations=arr.map(t=>timeLabel(t.trackTimeMillis));a.complete=true;
 }else if(uuid(a.mbid)){
  const data=await mb('release/'+a.mbid,{inc:'recordings+artist-credits+release-groups+genres'});
  // La numeración se reinicia en cada disco. No reordenar la respuesta en caché.
  const byPosition=(l,r)=>l.position-r.position;
  const arr=(data.media||[]).slice().sort(byPosition)
   .flatMap(m=>(m.tracks||[]).slice().sort(byPosition)).filter(t=>t.title||t.recording?.title);
  if(!arr.length)throw Error('missing');
  a.tracks=arr.map(t=>t.title||t.recording.title);
  a.durations=arr.map(t=>timeLabel(t.length||t.recording?.length));
  a.year=parseInt(data.date)||a.year;
  a.tags=unique([...(data.genres||[]).map(t=>t.name),...a.tags]).slice(0,8);
  arr.forEach((t,i)=>{
   (a.ids||={})[clean(a.tracks[i])]=t.recording?.id;
   const artist=artistName(t['artist-credit']||t.recording?.['artist-credit']);if(artist)(a.artists||={})[clean(a.tracks[i])]=artist;
  });
  a.complete=true;
 }
 return a;
}
