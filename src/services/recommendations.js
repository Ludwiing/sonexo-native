async function recordingId(v,dead){
 const known=v.a.ids?.[clean(v.t)];if(uuid(known))return known;
 const song=clean(v.t.split(/\s+\(feat\./i)[0]),who=clean(v.artist);
 const data=await mb('recording',{query:'recording:"'+song+'" AND artist:"'+who+'"',limit:12},dead);
 const rows=(data.recordings||[]).filter(r=>clean(r.title)===song&&clean(artistName(r['artist-credit'])).includes(who));
 const pick=rows.find(r=>r.releases?.some(x=>clean(x.title)===clean(v.a.title)))||rows[0];
 if(!uuid(pick?.id))throw Error('unmapped');
 (v.a.ids||={})[clean(v.t)]=pick.id;return pick.id;
}
const algo='session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30_top_n_listeners_1000';
async function neighbors(v,dead){
 const id=await recordingId(v,dead);if(dead())return [];
 const url='https://labs.api.listenbrainz.org/similar-recordings/json?'+new URLSearchParams({algorithm:algo,recording_mbids:id});
 const rows=await cached(url,()=>jsonGet(url,9500));
 if(!Array.isArray(rows)||dead())return [];
 const found=[],seen=new Set([clean(v.artist)]),recordings=new Set([id]),titles=new Set([affinityKey(v)]);
 // Cuando faltan puntuaciones se conserva el orden que entregó ListenBrainz.
 for(const r of rows.slice().sort((a,b)=>(Number(b.score)||0)-(Number(a.score)||0))){
  const name=r.artist_credit_name, t=r.recording_name;
  if(!name||!t||!uuid(r.recording_mbid)||!r.release_name||!uuid(r.release_mbid)||seen.has(clean(name)))continue;
  const key=affinityKey({artist:name,t});
  if(recordings.has(r.recording_mbid)||titles.has(key))continue;
  if(r.reference_mbid&&id!==r.reference_mbid)continue;
  const cover=uuid(r.caa_release_mbid)&&r.caa_id?'https://coverartarchive.org/release/'+r.caa_release_mbid+'/'+r.caa_id+'-250.jpg':'';
  const a=albumFromMB({artist:name,title:r.release_name,release:r.release_mbid,cover,origin:'lb'});
  if(!a||a.id===v.a.id)continue;
  if(!a.complete&&!a.tracks.includes(t))a.tracks.push(t);
  (a.ids||={})[clean(t)]=r.recording_mbid;
  const candidate=item(a,t);
  if(!allowsSong(v,candidate))continue;
  recordings.add(r.recording_mbid);titles.add(key);
  found.push({v:candidate,score:Number(r.score)||0,reasons:['escuchas en común','ListenBrainz']});seen.add(clean(name));if(found.length===12)break;
 }
 if(!found.some(m=>m.score>0))found.forEach((m,i)=>m.score=found.length-i);
 return found;
}
async function moreAlbums(v,seq){
 const dead=()=>seq!==renderId;
 try{
  await fetchTracks(v.a);
  if(dead())return;
  let matches=related(v);
  if(matches.length<4){
   const who=clean(v.a.artist);
   const data=await mb('release',{query:'artist:"'+who+'" AND primarytype:album AND status:official',limit:45},dead);
   if(dead())return;
   for(const r of data.releases||[]){
    const artist=artistName(r['artist-credit']);
    if(clean(artist)===who)albumFromMB({artist,title:r.title,year:r.date,release:r.id,group:r['release-group']?.id,tags:r.tags});
   }
   matches=related(v);
  }
  if(!dead()&&matches.length){active=matches;draw(false)}
 }catch{}
}
// Amplía las conexiones de escucha con los descriptores publicados de esas mismas grabaciones.
async function acousticComparison(seed,candidates,dead){
 const id=await recordingId(seed,dead);
 if(dead())return [];
 const pairs=candidates.map(m=>[m,m.v.a.ids?.[clean(m.v.t)]]).filter(([,i])=>uuid(i));
 if(!pairs.length)return [];
 const ids=unique([id,...pairs.map(p=>p[1])]).slice(0,25);
 const query=new URLSearchParams({recording_ids:ids.join(';'),features:'rhythm.bpm;rhythm.onset_rate;rhythm.danceability;lowlevel.dynamic_complexity;tonal.key_key;tonal.key_scale'});
 const url='https://acousticbrainz.org/api/v1/low-level?'+query;
 const data=await cached(url,async()=>{
  const now=Date.now(),at=Math.max(waitlist.get('ab')||0,now);
  waitlist.set('ab',at+1100);if(at>now)await delay(at-now);
  if(dead())throw Error('cancelled');
  return jsonGet(url,9000);
 });
 if(dead())return [];
 function descriptors(key){
  const obj=data[data.mbid_mapping?.[key]||key]?.['0'];
  if(!obj?.rhythm||!(obj.rhythm.bpm>0))return null;
  return {bpm:obj.rhythm.bpm,onsets:obj.rhythm.onset_rate,dance:obj.rhythm.danceability,dynamic:obj.lowlevel?.dynamic_complexity,key:obj.tonal?.key_key,scale:obj.tonal?.key_scale}
 }
 const center=descriptors(id);if(!center)return [];
 const output=[];
 for(const [entry,key] of pairs){
  const ref=descriptors(key);if(!ref)continue;
  let ratio=Math.abs(Math.log2(ref.bpm/center.bpm));if(ratio>.75)ratio=Math.abs(ratio-1)+.12;
  let sum=2*Math.exp(-5*ratio),mass=2;
  for(const [k,scale] of [['onsets',2],['dance',.55],['dynamic',2]]){
   if(!Number.isFinite(ref[k])||!Number.isFinite(center[k]))continue;
   sum+=Math.exp(-Math.abs(ref[k]-center[k])/scale);mass++;
  }
  if(mass<3)continue;
  const sameKey=ref.key&&ref.key===center.key&&ref.scale&&ref.scale===center.scale;
  if(ref.key&&center.key){mass+=.35;if(sameKey)sum+=.35}
  output.push({...entry,score:sum/mass,seedBpm:Math.round(center.bpm),reasons:[Math.round(ref.bpm)+' BPM',sameKey?'misma tonalidad':'perfil rítmico','AcousticBrainz']});
 }
 return output.sort((a,b)=>b.score-a.score);
}

// Las consultas de expansión se hacen en segundo plano. Se reservan llamadas
// para el buscador y la lista completa de cada álbum.
