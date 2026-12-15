// «De» o «by» puede separar un título del artista y también formar parte
// del nombre. Conservar siempre la consulta literal como primera opción.
function musicQuery(str){
 const q=clean(str);
 const joined=q.replace(/^(.+) (?:de|por|by) (.+)$/,'$1 $2');
 return {q,joined,compact:q.replace(/ /g,''),tokens:q.split(' '),words:joined.split(' ')};
}
// Los recuentos pertenecen a grabaciones, nunca a un álbum completo.
// La posición del proveedor desempata cuando falta un recuento publicado.
const searchPopularity=(()=>{
 const tracks=new Map(),artists=new Map(),hits=new Map();
 if(typeof streamSources!=='undefined')for(const [who,report] of Object.entries(streamSources)){
  const artist=clean(who);
  // Índice pequeño del top de cada artista. Evitar recorrer los informes
  // completos al escribir un título o invertir el orden de los términos.
  for(const [name] of report.top||[]){
   const title=clean(name);
   for(const term of [artist,title,title+' '+artist,artist+' '+title]){
    if(!hits.has(term))hits.set(term,new Set());
    hits.get(term).add(who);
   }
  }
  for(const [name,count] of [...Object.entries(report.totals||{}),...(report.top||[])]){
   const key=artist+'|'+clean(name);
   if(!Number.isSafeInteger(count)||count<=0)continue;
   tracks.set(key,Math.max(count,tracks.get(key)||0));
   artists.set(artist,Math.max(count,artists.get(artist)||0));
  }
 }
 return {artists,tracks,hits};
})();
function searchKey(v){return clean(v.artist)+'|'+clean(v.title)+(v.t?'':'|album')}
// Cada actualización del Top global sustituye la lista completa. Indexar
// sus puestos una vez por edición y reutilizarlos al escribir y ordenar.
let rankedTracks,searchRanks;
function searchRank(key){
 const tracks=typeof homeChart!=='undefined'&&homeChart?.tracks;
 if(!tracks)return;
 if(tracks!==rankedTracks){
  rankedTracks=tracks;
  searchRanks=new Map(tracks.map(r=>[clean(r.artist)+'|'+clean(r.title),r.rank]));
 }
 return searchRanks.get(key);
}
function searchScore(v,{q,joined,compact,tokens,words},position){
 const name=clean(v.title),artist=clean(v.artist),both=name+' '+artist;
 const all=v.t&&v.a.artist!==v.artist?both+' '+clean(v.a.artist):both;
 const reverse=artist+' '+name;
 let score=0;
 if(both===q||reverse===q)score=650;
 else if(name===q&&(v.t||artist!==q))score=600;
 else if(both===joined||reverse===joined||both.replace(/ /g,'')===compact||reverse.replace(/ /g,'')===compact)score=550;
 else if(artist===q)score=searchPopularity.artists.has(q)?600:500;
 else if(name.startsWith(q))score=400;
 else if(both.startsWith(q)||reverse.startsWith(q))score=360;
 else if(tokens.every(t=>all.includes(t)))score=300;
 else if(joined!==q&&words.every(t=>all.includes(t)))score=250;
 if(!score)return 0;
 const key=artist+'|'+name;
 const count=v.t&&searchPopularity.tracks.get(key);
 const rank=v.t&&!count&&searchRank(key);
 const provider=position==null?0:10/(1+position*.15);
 const fame=count?14+Math.log10(count)*2:rank?14+12/rank:provider;
 const derivative=/\b(karaoke|tribute to|in the style of|originally performed by|homenaje a)\b/.test(both)&&!q.includes('karaoke');
 return score+(v.t?5:0)+fame+(v.a.i!=null ? .1 : 0)-(derivative?42:0);
}
// Reutilizar las pistas ya encontradas. La red completa solo se construye
// al abrir el artista, nunca por cada pulsación del teclado.
function artistMatch(rows,term){
 const key=clean(term);
 if(!key||key==='various artists'||key==='varios artistas')return;
 const tracks=rows.filter(v=>v.t&&clean(v.artist)===key);
 if(!tracks.length)return;
 const best=tracks.find(v=>v.a.cover)||tracks[0];
 const reach=searchPopularity.artists.get(key)||0;
 const title=rows.find(v=>v.t&&clean(v.title)===key&&clean(v.artist)!==key);
 // Una canción homónima con más escuchas conserva el primer lugar.
 if(title&&((searchPopularity.tracks.get(searchKey(title))||0)>reach||
    !reach&&tracks.length===1&&best.a.i==null))return;
 const node={key,name:best.artist,tracks:[best]};
 return {id:'artists|'+key,networkKind:'artists',node,featured:true};
}
function searchLocal(str,scope=albums){
 const query=musicQuery(str),out=[];
 if(!query.q)return [];
 function check(v){
  const score=searchScore(v,query);
  if(score)out.push({v,score});
 }
 for(const a of scope){check(item(a));for(const t of a.tracks)check(item(a,t))}
 if(typeof artistHits==='function')for(const name of searchPopularity.hits.get(query.q)||searchPopularity.hits.get(query.joined)||[]){
  const tracks=out.filter(({v})=>v.t&&clean(v.artist)===clean(name)).map(({v})=>v);
  for(const {v} of artistHits({name,tracks})){
   if(v.a.origin==='kworb')check(v);
  }
 }
 return out.sort((x,y)=>y.score-x.score).map(k=>k.v);
}
