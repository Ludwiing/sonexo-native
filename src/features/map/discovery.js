const discoveredArtists=new Set();
let discoveryTimer,discoveryBusy=false,discoveryAfter=0;
function discoverMore(net,depth,needed=false){
 if(!needed&&depth<=(net.explored||0))return;
 net.explored=depth;
 clearTimeout(discoveryTimer);
 const groups=net.bands.slice(Math.max(0,depth-2),depth+1);
 const artists=unique([net.root.a.artist,...groups.flat().map(i=>net.records[i].v.a.artist)]);
 const artist=artists.find(a=>a&&!discoveredArtists.has(clean(a)));
 const dead=()=>graph!==net||(!needed&&visibleDepth===0)||!$('results').hidden||!$('backdrop').hidden;
 function finish(found){
  if(!net.awaiting)return;
  net.awaiting=false;
  if(dead())return;
  $('toast').hidden=true;
  if(found){
   if(!net.disc&&!active.length){active=related(cur);draw(false)}
   if(extendChart(graph).length){travel(Math.max(level,depth+1));return}
  }
  notify(tr('Faltan datos para ampliar esta rama. Prueba con otro criterio de afinidad.','Not enough data to extend this branch. Try another affinity criterion.'));
 }
 if(!artist||navigator.onLine===false){finish(false);return}
 if(needed)notify(tr('Buscando nuevas conexiones…','Finding new connections…'),12000);
 async function load(){
  if(dead()||discoveryBusy||discoveredArtists.has(clean(artist))){finish(false);return}
  discoveryBusy=true;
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
  try{
   if(!found&&!dead()){
    const data=await mb('recording',{query:'artist:"'+clean(artist)+'" AND primarytype:album',limit:36},dead);
    if(!dead())for(const r of data.recordings||[])if(trackFromMB(r))found=true;
   }
  }catch{}finally{
   discoveryBusy=false;
   discoveryAfter=Date.now()+(found?4400:16000);
   if(found)discoveredArtists.add(clean(artist));
   finish(found);
  }
 }
 discoveryTimer=setTimeout(load,needed?0:Math.max(230,discoveryAfter-Date.now()));
}
