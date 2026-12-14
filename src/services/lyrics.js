// El lector, el comparador y el mapa comparten una cola. El texto completo
// solo se conserva en memoria para las últimas doce consultas de la pestaña.
const getLyrics=(()=>{
 const cache=new Map(),pending=new Map();
 let tail=Promise.resolve(),pauseUntil=0,nextRequest=0;
 const error=status=>Object.assign(new Error('lyrics_unavailable'),{status});
 async function request(key,stale){
  const wait=nextRequest-Date.now();
  if(wait>0)await delay(wait);
  if(stale())return null;
  if(Date.now()<pauseUntil)throw error(429);
  const url=location.hostname.endsWith('.chatgpt.site')?'https://sonexo-music.vercel.app/api/lyrics':'./api/lyrics';
  const response=await fetch(url+'?'+key,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9500)});
  if(response.status===429||response.status===503){
   const seconds=Number(response.headers.get('Retry-After'))||60;
   pauseUntil=Date.now()+Math.max(1,seconds)*(1000+Math.random()*150);
  }
  let row=null;
  if(response.status!==404){
   if(!response.ok)throw error(response.status);
   const r=await response.json();
   if(typeof r?.lyrics!=='string'||typeof r.instrumental!=='boolean'||r.lyrics.length>64000||(!r.instrumental&&!r.lyrics.trim())||
    !/^https:\/\/lrclib\.net\/api\/get\/\d+$/.test(r.source))throw error(502);
   row={lyrics:r.lyrics,instrumental:r.instrumental===true,source:r.source};
  }
  if(cache.size>=12)cache.delete(cache.keys().next().value);
  cache.set(key,{row,expires:Date.now()+600000});
  return row;
 }
 return async function getLyrics(v,stale=()=>false){
  if(!v?.t||!v.artist||stale())return null;
  const q=new URLSearchParams({artist:v.artist,title:v.t});
  if(v.a?.title)q.set('album',v.a.title);
  const key=q.toString(),hit=cache.get(key);
  let row;
  if(hit&&hit.expires>Date.now())row=hit.row;
  else{
   let entry=pending.get(key);
   if(!entry){
    entry={waiting:[]};
    pending.set(key,entry);
    entry.job=tail.then(()=>request(key,()=>entry.waiting.every(fn=>fn()))).finally(()=>{
     pending.delete(key);
     nextRequest=Date.now()+320;
    });
    tail=entry.job.catch(()=>{});
   }
   entry.waiting.push(stale);
   row=await entry.job;
  }
  if(stale())return null;
  if(row&&registerLyrics(v,row.lyrics,row.instrumental)&&typeof scheduleLyricAffinity==='function')scheduleLyricAffinity.changed(v);
  return row;
 };
})();
