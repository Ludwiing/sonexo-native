function compact(s){return clean(s).replace(/\s/g,'')}
function searchLocal(str,scope=albums){
 const q=clean(str),tokens=q.split(' ').filter(Boolean),c=compact(q),out=[];
 if(!q)return out;
 function check(v){
  const name=clean(v.title),artist=clean(v.artist+' '+(v.artist===v.a.artist?'':v.a.artist)),all=name+' '+artist;
  if(!tokens.every(t=>all.includes(t)) && compact(all)!==c && compact(artist+name)!==c)return;
  let score=compact(all)===c||compact(artist+name)===c?160:name===q?145:all.startsWith(q)?93:name.startsWith(q)?88:artist===q?70:artist.startsWith(q)?58:12;
  const words=all.split(' ');score+=tokens.filter(t=>words.includes(t)).length*7;
  if(!v.t)score+=q!==name&&q!==artist&&q.includes(name)?-3:11;
  score+=tokens.filter(t=>name.includes(t)).length*2;
  out.push({v,score});
 }
 for(const a of scope){check(item(a));for(const t of a.tracks)check(item(a,t))}
 return out.sort((x,y)=>y.score-x.score).map(k=>k.v);
}
