// Solo el widget oficial reproduce audio. La biblioteca guarda metadatos
// públicos y enlaces, nunca archivos de audio ni tokens de SoundCloud.
const soundcloudPlayback=(()=>{
 let loading,current;
 const text=(v,n=180)=>typeof v==='string'?v.trim().slice(0,n):'';
 function publicLink(value){
  try{
   const u=new URL(value);
   if(u.protocol!=='https:'||u.port||u.username||u.password||u.searchParams.has('secret_token'))return '';
   const path=u.pathname.replace(/\/$/,'');
   if(u.hostname==='on.soundcloud.com'&&/^\/[\w-]+$/.test(path))return u.origin+path;
   if(!['soundcloud.com','www.soundcloud.com','m.soundcloud.com'].includes(u.hostname)||
      !/^\/[\w-]+\/(?:sets\/)?[\w-]+$/.test(path)||/^\/(search|discover|you|settings|stream|charts)\//.test(path))return '';
   return 'https://soundcloud.com'+path;
  }catch{return ''}
 }
 function record(sound){
  const url=publicLink(sound?.permalink_url),title=text(sound?.title),artist=text(sound?.user?.username);
  const id=/^soundcloud:tracks:(\d{1,18})$/.exec(sound?.urn)?.[1]||String(sound?.id);
  if(!url.startsWith('https://soundcloud.com/')||url.includes('/sets/')||!title||!artist||
     sound.sharing==='private'||sound.secret_token||!/^\d{1,18}$/.test(id))return;
  const cover=text(sound.artwork_url||sound.user.avatar_url,500);
  return {id,url,title,artist,genre:text(sound.genre,70),
   year:parseInt(/^\d{4}/.exec(sound.created_at)?.[0])||0,
   cover:/^https:\/\/[\w-]+\.sndcdn\.com\//.test(cover)?cover:''};
 }
 function sdk(){
  if(window.SC?.Widget)return Promise.resolve(window.SC.Widget);
  if(!loading)loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   const fail=()=>{clearTimeout(timer);script.remove();loading=null;reject(Error('SoundCloud'))};
   const timer=setTimeout(fail,12000);
   script.src='https://w.soundcloud.com/player/api.js';
   script.onerror=fail;
   script.onload=()=>{clearTimeout(timer);if(window.SC?.Widget)resolve(window.SC.Widget);else fail()};
   document.head.append(script);
  });
  return loading;
 }
 function mount(Widget,host,resource){
  const frame=document.createElement('iframe');
  const params=new URLSearchParams({url:resource,auto_play:'false',color:'#ff5500',show_artwork:'true',show_user:'true'});
  frame.src='https://w.soundcloud.com/player/?'+params;
  frame.title='SoundCloud';frame.allow='autoplay';frame.referrerPolicy='strict-origin';
  host.replaceChildren(frame);
  const widget=Widget(frame),events=[];
  return {widget,on(name,fn){
   const key=Widget.Events[name];events.push(key);widget.bind(key,fn);
  },dispose(){
   for(const key of events)widget.unbind(key);
   frame.remove();
  }};
 }
 async function inspect(input,host,signal){
  const url=publicLink(input);
  if(!url)throw Error('link');
  const [Widget,response]=await Promise.all([sdk(),fetch('https://soundcloud.com/oembed?format=json&url='+encodeURIComponent(url),
   {credentials:'omit',signal,referrerPolicy:'no-referrer'})]);
  if(!response.ok)throw Error('link');
  const data=await response.json();
  // Nunca insertar HTML de un tercero ni aceptar su URL de iframe directamente.
  const src=new URL(/\bsrc=["']([^"']+)["']/i.exec(data.html)?.[1]);
  const resource=src.searchParams.get('url')?.replace(/^http:/,'https:')
   .replace(/\/(tracks|playlists)\/soundcloud:\1:(\d+)$/, '/$1/$2');
  if(src.origin!=='https://w.soundcloud.com'||!/^https:\/\/api\.soundcloud\.com\/(tracks|playlists)\/\d+$/.test(resource))throw Error('link');
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
   const view=mount(Widget,host,resource);
   function finish(rows){
    signal.removeEventListener('abort',cancel);
    view.dispose();
    if(rows?.length)resolve(rows);
    else reject(Error('unavailable'));
   }
   const cancel=()=>finish();
   signal.addEventListener('abort',cancel,{once:true});
   view.on('ERROR',cancel);
   view.on('READY',()=>view.widget.getSounds(sounds=>{
    const tracks=Array.isArray(sounds)?sounds.map(record).filter(Boolean):[];
    finish(tracks);
   }));
  });
 }
 function stop(){
  const run=current;
  if(!run)return;
  current=null;clearTimeout(run.timer);
  run.view?.dispose();
  $('soundcloudFrame').hidden=true;
 }
 async function play(v,cb){
  stop();
  const id=/^sc-(\d{1,18})$/.exec(v.a.id)?.[1],url=publicLink(v.a.url);
  if(!id||!url)throw Error('SoundCloud');
  const run=current={url},Widget=await sdk();
  if(current!==run)return;
  const host=$('soundcloudFrame');
  host.hidden=false;
  const view=run.view=mount(Widget,host,'https://api.soundcloud.com/tracks/'+id);
  const widget=run.widget=view.widget;
  const on=(name,fn)=>view.on(name,data=>{if(current===run&&!run.ended)fn(data)});
  const fail=()=>{if(current===run){stop();cb.error(tr('SoundCloud no pudo reproducir esta pista.','SoundCloud could not play this track.'))}};
  run.timer=setTimeout(fail,15000);
  on('ERROR',fail);
  on('READY',()=>{
   clearTimeout(run.timer);
   widget.getDuration(ms=>{if(current===run&&ms>0)run.duration=ms});
   cb.ready('Pulsa ▶ en SoundCloud','Press ▶ in SoundCloud');
   widget.play();
  });
  on('PLAY',()=>{if(!run.playing){run.playing=true;cb.playing()}});
  on('PAUSE',()=>{if(run.playing){run.playing=false;cb.pause()}});
  function progress({currentPosition,relativePosition}){
   const f=run.duration?currentPosition/run.duration:relativePosition;
   if(Number.isFinite(f))cb.progress(limit(f,0,1),(run.duration||0)/1000);
  }
  on('PLAY_PROGRESS',progress);
  on('SEEK',progress);
  on('FINISH',()=>{run.ended=true;cb.ended()});
 }
 function getVolume(){
  const run=current;
  if(!run?.widget)return;
  return new Promise(resolve=>run.widget.getVolume(n=>resolve(current===run&&Number.isFinite(n)?n/100:undefined)));
 }
 function setVolume(n){
  if(!current?.widget||!Number.isFinite(n))return false;
  current.widget.setVolume(Math.round(limit(n,0,1)*100));return true;
 }
 return {service:'soundcloud',publicLink,record,inspect,play,stop,getVolume,setVolume,
  get url(){return current?.url||''},
  pause:()=>current?.widget?.pause(),resumeAudio:()=>current?.widget?.play(),
  seek(f){if(current?.duration&&Number.isFinite(f))current.widget.seekTo(Math.round(limit(f,0,1)*current.duration))}};
})();
