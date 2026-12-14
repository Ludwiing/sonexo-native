// El orden de la edición se conserva. Cada rama tiene su propio origen musical.
function albumTracks(album){
 return album.tracks.map((title,i)=>{
  const v=item(album,title);
  return {v,number:i+1,reasons:[album.durations?.[i],v.bpm?v.bpm+' BPM':''].filter(Boolean)};
 });
}
function songBranches(tracks,album){
 const used=new Set(tracks.map(p=>keyOf(p.v))),suggestions=new Map(),artists=new Map();
 // Reserva primero la pareja de mayor puntuación, antes de diversificar artistas.
 const choices=tracks.map(({v},i)=>({i,matches:related(v,Math.max(32,tracks.length*3)).filter(m=>m.v.a.id!==album.id&&!used.has(keyOf(m.v)))}));
 choices.sort((a,b)=>a.matches.length-b.matches.length||b.matches[0]?.score-a.matches[0]?.score);
 let strongest=null;
 for(const {i,matches} of choices)for(const m of matches){
  if(qualifies(m)&&(!strongest||m.score>strongest.m.score))strongest={i,m};
 }
 if(strongest){
  const {i,m}=strongest;
  suggestions.set(i,m);used.add(keyOf(m.v));artists.set(m.v.artist,1);
 }
 const adjusted=(v,score)=>score/(1+.16*(artists.get(v.artist)||0));
 for(const {i,matches} of choices){
  if(suggestions.has(i))continue;
  let best,top=0;
  for(const m of matches){
   if(used.has(keyOf(m.v)))continue;
   const score=adjusted(m.v,m.score);
   if(score>top){best=m;top=score}
  }
  // related elige una pista por disco. Si esas pistas ya se asignaron a
  // otras ramas, comparar las restantes de los mismos discos afines.
  if(!best){
   const parent=tracks[i].v;
   let alternate;
   for(const {v:{a}} of matches)for(const title of a.tracks){
    if(/^(intro|skit|outro)\b/i.test(title))continue;
    const v=branchItem(a,title);
    if(used.has(keyOf(v))||!allowsSong(parent,v))continue;
    const score=adjusted(v,linkedScore(parent,v));
    if(score>top){alternate=v;top=score}
   }
   if(alternate)best=match(parent,alternate);
  }
  if(!best)continue;
  suggestions.set(i,best);used.add(keyOf(best.v));
  artists.set(best.v.artist,(artists.get(best.v.artist)||0)+1);
 }
 return suggestions;
}
function albumLayout(w,h,tracks,relatedByTrack,root){
 const n=tracks.length,slim=w<750||h<530||n>24||(n>16&&(h<710||w<1080));
 const compact=h<720||n>16||w<980;
 const cx=w/2,cy=h/2-(compact?31:41);
 const centerSize=Math.round(Math.min(w*(slim?.225:.142),h*(compact?.141:.173),166));
 const center={x:cx,y:cy-(slim?17:31),s:centerSize,l:Math.min(w*(slim?.33:.219),295)};
 const shortDisc=h<500&&phoneMap(w,h);
 if(shortDisc){
  center.y=Math.round(h/2-(h<128?21:33));
  center.s=Math.round(Math.min(w*.21,h*.28,88));
  center.l=Math.floor(w*.34);
 }
 const g={cx,cy:center.y,size:center.s,label:center.l,shortDisc};
 const records=[],frontier=[],decor=[];
 const rows=Math.ceil(n/2);
 const pad=compact?60:78;
 const outerY=Math.max((h-2*pad)/2-(compact?13:14),n*6.4);
 const innerY=outerY-(compact?94:111);
 const tablet=slim&&w>=750&&h>=530;
 const span=shortDisc?h*.68:Math.max(h-(h<510?125:tablet?222:182),(rows-1)*27);
 for(let i=0;i<n;i++){
  const angle=2*Math.PI*(i+(n%2?0:.5))/n-Math.PI/2;
  const dx=Math.cos(angle),dy=Math.sin(angle);
  let x,y,s,l,ox,oy,os,ol,discAngle;
  if(slim){
   // Dos arcos conservan el orden horario sin amontonar números en los polos.
   const side=i<rows?1:-1,k=i<rows?i:n-1-i,length=i<rows?rows:n-rows;
   const t=length>1?2*k/(length-1)-1:0;
   x=cx+side*w*(.282-.14*t*t);y=h/2-10+span*t/2;
   ox=cx+side*w*(.439-.03*t*t);oy=y+6*t;
   s=limit(Math.floor(span/rows*.51),20,36);
   os=Math.min(43,w*.091,s*1.3);ol=Math.min(110,w*.174,2*Math.min(ox,w-ox)-10);
   l=Math.min(148,w*.243);
   if(shortDisc){
    // Reservar el eje vertical para la portada, el título y la lista.
    // En un sencillo la pista y su vecina comparten el diámetro horizontal.
    const pivot=rows===1?center.y:h/2;
    discAngle=side>0?t*.78:Math.PI-t*.78;
    x=cx+side*w*(.285-.041*t*t);y=pivot+span*t*.5;
    ox=cx+side*w*(.425-.034*t*t);oy=pivot+span*t*.59;
    s=limit(Math.floor(span/rows*.78),16,35);
    os=Math.min(w*.093,s*1.09,37);
    l=w*.18;
   }
  }else{
   const rate=Math.sin(Math.PI/Math.max(3,n))*2;
   const ix=w*.246,oxr=w*.418;
   s=limit(Math.round(Math.min(innerY*rate*.56,w*.036,n>16?37:44)),26,44);
   os=limit(Math.round(Math.min(outerY*rate*.49,w*.045,n>16?48:60)),30,60);
   x=cx+ix*dx;y=cy+innerY*dy;
   ox=cx+oxr*dx;oy=cy+outerY*dy;
   // Evita los controles de navegación si una portada cae en una esquina.
   if(ox<414+os/2||ox>w-247-os/2)oy=Math.max(oy,(w<1000?68:80)+os/2);
   oy=Math.min(oy,h-(compact?98:124)-os/2);
   l=Math.min(188,w*.173,Math.max(78,ix*rate*.94));
   ol=Math.min(188,w*.153,Math.max(94,oxr*rate*.91),2*Math.min(ox,w-ox)-10);
  }
  const base={...tracks[i],parent:-1,x:Math.round(x),y:Math.round(y),s:Math.round(s),l:Math.round(l),depth:0};
  if(shortDisc)base.discAngle=discAngle;
  records.push(base);
  if(relatedByTrack.has(i)){
   decor.push({...relatedByTrack.get(i),parent:i,x:Math.round(ox),y:Math.round(oy),s:Math.round(os),l:Math.round(ol),depth:0,suggestion:true});
  }
 }
 for(const p of decor){frontier.push(records.length);records.push(p)}
 return {g,tight:slim&&span/(rows-1)<48,center,root,w,h,records,depth:0,frontier:frontier.length?frontier:records.map((_,i)=>i),slim,compact,disc:true,trackCount:n};
}
function trackButton(p,i){
 const v=p.v,number=String(p.number).padStart(2,'0');
 return '<div class="node trackPoint" data-i="'+i+'" style="--s:'+p.s+'px;--lw:'+p.l+'px;left:'+p.x+'px;top:'+p.y+'px;--delay:'+(Math.min(i,16)*21)+'ms"><div class="unit"><button class="coverlink" aria-label="'+esc(tr('Pista ','Track ')+number+' · '+v.title+' · '+v.artist)+'"><span class="indexDisc">'+number+'</span><span class="label"><strong>'+esc(v.title)+'</strong></span></button>'+sampleButton(v)+'</div></div>';
}
let suggestionCache;
async function expandAlbum(v){
 cancelClick();
 const a=v.a;
 if(!a.complete){
  const id=++renderId;opening={a,id};
  closeSearch(true);dismiss();$('query').blur();
  notify(tr('Buscando las canciones de ','Finding tracks on ')+a.title+'…',9000);
  try{
   await fetchTracks(a);
   if(id!==renderId)return;
   $('toast').hidden=true;
  }catch{
   if(id!==renderId)return;
   $('toast').hidden=true;
   if(!a.tracks.length){openRecord(v,'failed');return}
   notify(tr('Solo se pudieron cargar algunas pistas. Puedes reintentar desde la lista.','Only some tracks loaded. Try again from the track list.'),4000);
  }finally{
   if(opening?.id===id)opening=null;
  }
 }
 if(!a.tracks.length){notify(tr('No hay canciones disponibles para esta edición.','No tracks are available for this edition.'));return}
 go(item(a),true,null,true);
}
