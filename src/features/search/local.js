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
 const tracks=new Map(),artists=new Map();
 if(typeof streamSources!=='undefined')for(const [who,report] of Object.entries(streamSources)){
  const artist=clean(who);
  for(const [name,count] of [...Object.entries(report.totals||{}),...(report.top||[])]){
   const key=artist+'|'+clean(name);
   if(!Number.isSafeInteger(count)||count<=0)continue;
   tracks.set(key,Math.max(count,tracks.get(key)||0));
   artists.set(artist,Math.max(count,artists.get(artist)||0));
  }
 }
 return {artists,tracks};
})();
function searchKey(v){return clean(v.artist)+'|'+clean(v.title)+(v.t?'':'|album')}
function searchScore(v,{q,joined,compact,tokens,words},position){
 const name=clean(v.title),artist=clean(v.artist),both=name+' '+artist;
 const all=v.t&&v.a.artist!==v.artist?both+' '+clean(v.a.artist):both;
 const reverse=artist+' '+name;
 let score=0;
 if(both===q||reverse===q)score=650;
 else if(name===q&&(v.t||artist!==q))score=600;
 else if(both===joined||reverse===joined||both.replace(/ /g,'')===compact||reverse.replace(/ /g,'')===compact)score=550;
 else if(artist===q)score=500;
 else if(name.startsWith(q))score=400;
 else if(both.startsWith(q)||reverse.startsWith(q))score=360;
 else if(tokens.every(t=>all.includes(t)))score=300;
 else if(joined!==q&&words.every(t=>all.includes(t)))score=250;
 if(!score)return 0;
 const count=v.t&&searchPopularity.tracks.get(searchKey(v));
 const rank=v.t&&typeof homeChart!=='undefined'&&homeChart?.tracks?.find(r=>clean(r.artist)===artist&&clean(r.title)===name)?.rank;
 const provider=position==null?0:10/(1+position*.15);
 const fame=count?14+Math.log10(count)*2:rank?14+12/rank:provider;
 const derivative=/\b(karaoke|tribute to|in the style of|originally performed by|homenaje a)\b/.test(both)&&!q.includes('karaoke');
 return score+(v.t?5:0)+fame+(v.a.i!=null ? .1 : 0)-(derivative?42:0);
}
function searchLocal(str,scope=albums){
 const query=musicQuery(str),out=[];
 if(!query.q)return [];
 function check(v){
  const score=searchScore(v,query);
  if(score)out.push({v,score});
 }
 for(const a of scope){check(item(a));for(const t of a.tracks)check(item(a,t))}
 if(typeof artistHits==='function'&&searchPopularity.artists.has(query.q)){
  const tracks=out.filter(({v})=>v.t&&clean(v.artist)===query.q).map(({v})=>v);
  for(const {v} of artistHits({name:tracks[0]?.artist||str,tracks})){
   if(v.a.origin==='kworb')check(v);
  }
 }
 return out.sort((x,y)=>y.score-x.score).map(k=>k.v);
}
