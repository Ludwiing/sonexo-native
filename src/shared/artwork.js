const palettes=['7c42ab f75352','e56039 9d3222','e6a181 54559b','2874ab e87533','f3955f 9c4249','101214 222231','54accb eebe6d','17191c bba683','ce2d37 761526','e9952a 264a50','353332 995232','a08d84 281c15','f48355 2aa6b4','1f683d 648b26','e0bbaa 382f42','ee6c88 5449b1','e97c40 221b27','f9a122 d558a1','c3312a 381312','20577d 1b2030','3483ae f9947e','31324a 63596b','1d4875 e06587','242d7c d12c39','bf896d 4f5761','2152a1 f03e13','c47927 181c25','ef6876 6d3f9b','676275 131324','8297a0 353844','4a3636 151216','d1d1d1 1b1b1b'];
const noArt=new Set(),readyArt=new Map();
// Las URL son pistas para la sesión, nunca retener el historial entero.
function rememberArt(cache,key,value){
 if(cache.size>=256&&!cache.has(key))cache.delete(cache.keys().next().value);
 if(cache===noArt)cache.add(key);
 else cache.set(key,value);
}
function branchCover(url,depth){
 if(depth==null||!/^https:\/\/[^/]+\.mzstatic\.com\/image\/thumb\//i.test(url))return url;
 const size=Number(depth)>0?160:256;
 return url.replace(/\/(?:400x400|600x600)bb(?=\.(?:jpg|png|webp)$)/i,'/'+size+'x'+size+'bb');
}
// Algunos originales del catálogo superan los 1.500 px. Resolver sus
// miniaturas por ID en una sola consulta, compartida con la recuperación.
// Si tarda, mostrar el original. Nunca bloquear el mapa ni la reproducción.
let alternativeArt,quickArt;
function seedCovers(){
 if(!alternativeArt){
  alternativeArt=apple('lookup',{id:SEED.map(r=>r.id).join(',')}).then(rows=>{
   const dict=new Map();
   for(const r of rows){
    if(r.artworkUrl100&&r.collectionId)dict.set(String(r.collectionId),artUrl(r));
   }
   return dict;
  }).catch(()=>new Map());
  quickArt=new Promise(resolve=>{
   const timer=setTimeout(()=>resolve(null),1200);
   alternativeArt.then(covers=>{clearTimeout(timer);resolve(covers);quickArt=alternativeArt});
  });
 }
 return alternativeArt;
}
async function recoverArt(a,img){
 if(a.i==null||navigator.onLine===false){img.remove();return}
 try{
  const src=(await seedCovers()).get(a.id);
  if(validUrl(src)&&!noArt.has(src)){img.onerror=()=>{rememberArt(noArt,src);img.remove()};img.src=src}
  else img.remove()
 }catch{img.remove()}
}

// Las fotos se resuelven por artista, fuera de la caché de álbumes y de
// Media Session. Compartir solicitudes entre el mapa, la lista y el buscador.
const artistPortraits=(()=>{
 const cache=new Map(),pending=new Map(),queue=[];
 const keyOfName=name=>name.normalize('NFKC').trim().toLowerCase();
 let running=0;
 function cached(key){
  const entry=cache.get(key);
  if(entry?.until>Date.now())return entry;
  cache.delete(key);
 }
 function albumCover(node){
  if(!node.isConnected||node.querySelector('img'))return;
  const key=keyOfName(node.dataset.portrait);
  const candidates=albums.filter(a=>a.artist&&keyOfName(a.artist)===key)
   .sort((a,b)=>Number(b.tracks?.length>1)-Number(a.tracks?.length>1)||(b.year||0)-(a.year||0));
  const sources=candidates.map(artSources).filter(list=>list.length);
  if(!sources.length)return;
  // Try the primary covers before slower archive mirrors.
  const urls=unique([...sources.map(list=>list[0]),...sources.flat()]);
  const img=document.createElement('img');
  img.alt='';img.draggable=false;img.decoding='async';img.referrerPolicy='no-referrer';
  img.onload=()=>{img.className='ready'};
  img.onerror=()=>{
   if(!node.isConnected||!urls.length){img.remove();return}
   img.src=urls.shift();
  };
  node.append(img);
  img.src=urls.shift();
 }
 function paint(node,row){
  if(!node.isConnected||node.querySelector('img'))return;
  if(!row?.image)return albumCover(node);
  const img=document.createElement('img');
  img.alt='';img.draggable=false;img.decoding='async';img.referrerPolicy='no-referrer';
  img.onload=()=>{
   img.className='ready';
   node.title=row.source;
   node.dataset.provider=row.source;
   const link=node.closest('a.artistProfile');
   if(link&&validUrl(row.url)){
    link.href=row.url;
    link.setAttribute('aria-label',node.dataset.portrait+' · '+row.source);
    link.title=node.title=tr('Foto de ','Photo from ')+row.source+' ↗';
   }
  };
  img.onerror=()=>{img.remove();row.image=null;row.until=Date.now()+900000;albumCover(node)};
  node.append(img);
  img.src=row.image;
 }
 function drain(){
  const max=navigator.connection?.saveData?1:3;
  while(running<max&&queue.length){
   const job=queue.shift(),{key,name,id,nodes}=job;
   if(!nodes.some(n=>n.isConnected)){pending.delete(key);continue}
   running++;
   const params=new URLSearchParams({portrait:name});
   if(id)params.set('appleId',id);
   const endpoint=typeof location!=='undefined'&&location.hostname.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/artists':'/api/artists';
   jsonGet(endpoint+'?'+params,7600).catch(()=>null).then(data=>{
    const image=validUrl(data?.image)?data.image:null;
    const row={image,source:data?.source,url:data?.url,until:Date.now()+(image?43200000:900000)};
    if(cache.size>=256)cache.delete(cache.keys().next().value);
    cache.set(key,row);
    for(const node of nodes)paint(node,row);
   }).finally(()=>{pending.delete(key);running--;drain()});
  }
 }
 function request(node){
  const name=node.dataset.portrait,id=node.dataset.appleArtist,key=keyOfName(name);
  const hit=cached(key);
  if(hit)return paint(node,hit);
  if(navigator.onLine===false)return albumCover(node);
  if(pending.has(key)){pending.get(key).nodes.push(node);return}
  const job={key,name,id,nodes:[node]};
  pending.set(key,job);
  if(node.closest('.center'))queue.unshift(job);else queue.push(job);
  drain();
 }
 // Un solo observador por lote, sin conservar referencias globales a mapas anteriores.
 function observe(nodes){
  if(typeof IntersectionObserver==='undefined'){
   queueMicrotask(()=>{for(const node of nodes)if(node.isConnected)request(node)});
   return;
  }
  const observer=new IntersectionObserver(entries=>{
   for(const {target,isIntersecting} of entries){
    if(!target.isConnected||isIntersecting)observer.unobserve(target);
    if(target.isConnected&&isIntersecting)request(target);
   }
  });
  for(const node of nodes)observer.observe(node);
 }
 function markup(a,name){
  const initials=name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase();
  const id=a?.storeArtist;
  const apple=Number.isSafeInteger(id)&&id>0&&keyOfName(a.artist)===keyOfName(name)?' data-apple-artist="'+id+'"':'';
  return '<span class="art artistPortrait" aria-hidden="true" data-portrait="'+esc(name)+'"'+apple+'><span>'+esc(initials)+'</span></span>';
 }
 return {markup,observe,source:name=>cached(keyOfName(name))?.image};
})();

function picture(a,artistName,mini=false){
 if(artistName)return artistPortraits.markup(a,artistName);
 const n=a.i??(Array.from(a.title).reduce((s,c)=>s+c.charCodeAt(0),0)%palettes.length);
 const [p,c]=palettes[n].split(' ');
 // En una luna de pocos píxeles el título ya está en el botón. Evitar
 // medir dos textos y rasterizar otra textura debajo de cada miniatura.
 if(mini)return '<span class="art moonArt" aria-hidden="true" data-art="'+esc(a.id)+'" style="--c1:#'+p+';--c2:#'+c+'"></span>';
 return '<span class="art v'+(n%4)+'" aria-hidden="true" data-art="'+esc(a.id)+'" style="--c1:#'+p+';--c2:#'+c+'"><span class="substitute"><small>'+esc(a.artist)+'</small><b>'+esc(a.title)+'</b></span></span>';
}
function artSources(a){
 return unique([readyArt.get(a.id),a.cover,a.group&&'https://coverartarchive.org/release-group/'+a.group+'/front-250',a.mbid&&'https://coverartarchive.org/release/'+a.mbid+'/front-250']).filter(u=>validUrl(u)&&!noArt.has(u));
}
function loadArt(root=document,depth=root.dataset?.depth){
 let portraits;
 for(const node of root.querySelectorAll(':is([data-art],[data-portrait]):not([data-loaded])')){
  if(node.dataset.portrait){
   node.dataset.loaded='yes';
   (portraits??=[]).push(node);
   continue;
  }
  const a=byId.get(node.dataset.art);if(!a)continue;
  node.dataset.loaded='yes';
  const opts=artSources(a);
  // Reservar la imagen completa para la estrella, el reproductor y el
  // fundido. La miniatura nunca reemplaza la imagen de Media Session.
  let original=opts[0],thumb=branchCover(original,depth);
  const img=document.createElement('img');img.alt='';img.draggable=false;img.referrerPolicy='no-referrer';img.decoding='async';
  if(root.id==='matches'||root.id==='playerArt')img.loading='lazy';
  img.onload=()=>{
   img.className='ready';
   if(thumb!==original&&img.src===thumb){
    img.dataset.fullCover=original;
    return;
   }
   if(readyArt.get(a.id)===img.src)return;
   rememberArt(readyArt,a.id,img.src);
   audioSessionControls.artworkLoaded(a);
  };
  img.onerror=()=>{rememberArt(noArt,img.src);if(opts.length)img.src=opts.shift();else recoverArt(a,img)};
  node.append(img);
  function start(){
   if(thumb!==original&&!noArt.has(thumb))opts.unshift(thumb);
   if(opts.length)img.src=opts.shift();
   else if(root.id!=='playerArt')recoverArt(a,img);
  }
  if(depth!=null&&a.i!=null&&original===thumb&&navigator.onLine!==false){
   seedCovers();
   quickArt.then(covers=>{
    if(img.isConnected===false)return;
    const cover=covers?.get(a.id);
    if(cover&&branchCover(cover,depth)!==cover&&root.contains(node)){
     original=cover;
     thumb=branchCover(cover,depth);
    }
    start();
   });
  }else start();
 }
 if(portraits)artistPortraits.observe(portraits);
}
