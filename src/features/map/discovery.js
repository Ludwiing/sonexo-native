const discoveredArtists=new Set();
let discoveryTimer,discoveryQueue=Promise.resolve(),discoveryAfter=0;
async function discoverArtist(artist,dead){
 let found=false;
 try{
  if(appleLog.filter(t=>Date.now()-t<60000).length<11){
   const rows=await apple('search',{term:artist,attribute:'artistTerm',entity:'song',limit:50});
   if(!dead())for(const row of rows){
    if(row.kind!=='song'||!row.trackName||!row.collectionName)continue;
    const name=clean(row.collectionArtistName||row.artistName);
    if(!(' '+name+' ').includes(' '+clean(artist)+' '))continue;
    if(fromStore(row))found=true;
   }
  }
 }catch{}
 if(!found&&!dead())try{
  const data=await mb('recording',{query:'artist:"'+clean(artist)+'" AND primarytype:album',limit:36},dead);
  if(!dead())for(const r of data.recordings||[])if(trackFromMB(r))found=true;
 }catch{}
 discoveryAfter=Date.now()+(found?4400:16000);
 if(found)discoveredArtists.add(clean(artist));
 return found;
}
function discoverMore(net,depth,needed=false){
 if(!needed&&(net.awaiting||depth<=(net.explored||0)))return;
 net.explored=depth;
 clearTimeout(discoveryTimer);
 const groups=net.bands.slice(Math.max(0,depth-2),depth+1).reverse();
 const artists=unique([net.root.a.artist,...groups.flat().map(i=>net.records[i].v.a.artist)]);
 const dead=()=>graph!==net||(!needed&&visibleDepth===0)||!$('results').hidden||!$('backdrop').hidden;
 // Una petición manual espera la precarga. Solo ella puede mover la cámara.
 const ticket=needed?Symbol():null;
 if(needed)net.awaiting=ticket;
 function advance(){
  if(!needed||net.awaiting!==ticket||dead()||level<depth)return false;
  if(!net.disc&&!active.length){
   active=related(cur);
   if(active.length){net.awaiting=false;draw(false);return true}
  }
  if(!extendChart(net).length)return false;
  net.awaiting=false;
  travel(Math.max(level,depth+1));
  return true;
 }
 async function load(){
  try{
   if(dead()||advance()||navigator.onLine===false)return;
   let attempts=0;
   for(const artist of artists){
    if(dead()||needed&&(net.awaiting!==ticket||level<depth))return;
    if(!artist||discoveredArtists.has(clean(artist)))continue;
    const found=await discoverArtist(artist,dead);
    if(!needed||found&&advance()||++attempts>=3)return;
   }
  }finally{
   if(needed&&net.awaiting===ticket)net.awaiting=false;
  }
 }
 discoveryTimer=setTimeout(()=>{
  discoveryQueue=discoveryQueue.then(load,load);
  return discoveryQueue;
 },needed?0:Math.max(230,discoveryAfter-Date.now()));
}
