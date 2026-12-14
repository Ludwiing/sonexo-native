// «De» o «by» puede separar un título del artista y también formar parte
// del nombre. Conservar siempre la consulta literal como primera opción.
function musicQuery(str){
 const q=clean(str);
 const joined=q.replace(/^(.+) (?:de|por|by) (.+)$/,'$1 $2');
 return {q,joined,compact:q.replace(/ /g,''),tokens:q.split(' '),words:joined.split(' ')};
}
function searchScore(v,{q,joined,compact,tokens,words}){
 const name=clean(v.title),artist=clean(v.artist),both=name+' '+artist;
 const all=v.t&&v.a.artist!==v.artist?both+' '+clean(v.a.artist):both;
 const reverse=artist+' '+name;
 let score=0;
 if(both===q||reverse===q||name===q)score=600;
 else if(both===joined||reverse===joined||both.replace(/ /g,'')===compact||reverse.replace(/ /g,'')===compact)score=550;
 else if(artist===q)score=500;
 else if(name.startsWith(q))score=400;
 else if(both.startsWith(q)||reverse.startsWith(q))score=360;
 else if(tokens.every(t=>all.includes(t)))score=300;
 else if(joined!==q&&words.every(t=>all.includes(t)))score=250;
 if(!score)return 0;
 const parts=all.split(' ');
 return score+words.filter(t=>parts.includes(t)).length*3+(v.a.i!=null?2:0)+(!v.t?1:0);
}
function searchLocal(str,scope=albums){
 const query=musicQuery(str),out=[];
 if(!query.q)return [];
 function check(v){
  const score=searchScore(v,query);
  if(score)out.push({v,score});
 }
 for(const a of scope){check(item(a));for(const t of a.tracks)check(item(a,t))}
 return out.sort((x,y)=>y.score-x.score).map(k=>k.v);
}
