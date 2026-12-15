import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as next} from 'node:timers/promises';
import {localizedModule} from './localized-module.mjs';
import {compile} from '../build.mjs';

const code=readFileSync(new URL('../src/services/youtube-export.js',import.meta.url),'utf8');
const clientId='1234567890-testing.apps.googleusercontent.com';
const scope='https://www.googleapis.com/auth/youtube.force-ssl';
const a='A1234567890',b='B1234567890',c='C1234567890';
const song=(title,id)=>({title,artist:'Artista',id,t:title});
const list=(...tracks)=>({title:'Sábado & domingo',tracks});
const result=(payload,status=200)=>({ok:status===200,status,json:async()=>payload});
const error=(reason,status=403)=>result({error:{errors:[{reason}]}},status);
const videos=ids=>result({items:ids.map(id=>({id,status:{uploadStatus:'processed',privacyStatus:'public'}}))});
function setup({onRequest,grant,language='es',available=true}={}){
 const calls=[],reports=[],scripts=[],approvals=[];
 const google={accounts:{oauth2:{
  initTokenClient(opts){
   approvals.push(opts);
   return {requestAccessToken(){
    if(grant)grant(opts);
    else opts.callback({access_token:'token-for-test-only',scope});
   }};
  },
  hasGrantedAllScopes:(r,s)=>r.scope===s
 }}};
 const window=available?{google}:{};
 const env={window,document:{head:{append:el=>scripts.push(el)},createElement:()=>({remove(){}})},
  youtubePlayback:{playlistVideo:v=>v.id||'',failedIds:()=>[],candidates:async v=>{v.id=v.resolved}},
  async fetch(raw,init){
   const url=new URL(raw),method=url.pathname.split('/').at(-1);
   const params=Object.fromEntries(url.searchParams),body=init.body&&JSON.parse(init.body);
   const call={url,method,params,body,init};
   calls.push(call);
   const override=await onRequest?.(call);
   if(override)return override;
   if(method==='search')return result({items:[]});
   if(method==='videos')return videos(params.id.split(',').reverse());
   return result({id:method==='playlists'?'PL_private-1':'playlist-item'});
  }};
 const api=localizedModule({language},...Object.keys(env),code+'\nreturn youtubeExport')(...Object.values(env));
 const start=(data,active=()=>true)=>api.start(data,clientId,e=>reports.push(e),active);
 return {api,calls,reports,start,approvals,google,window,scripts};
}

test('Solo el ID web público puede entrar en el paquete de Sonexo',t=>{
 const before={...process.env};
 const names=['SONEXO_YOUTUBE_CLIENT_ID','SONEXO_YOUTUBE_API_KEY','SONEXO_YOUTUBE_CLIENT_SECRET'];
 t.after(()=>{for(const key of names)if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key]});
 process.env.SONEXO_YOUTUBE_CLIENT_ID=clientId;
 process.env.SONEXO_YOUTUBE_API_KEY='test-private-server-key';
 process.env.SONEXO_YOUTUBE_CLIENT_SECRET='test-private-google-secret';
 const js=compile()['assets/sonexo.js'];
 assert(js.includes(clientId));
 assert(!js.includes('test-private-'));
 process.env.SONEXO_YOUTUBE_CLIENT_ID='test-private-google-secret';
 assert.throws(()=>compile(),/ID público/);
});

test('Google se prepara una vez al abrir el panel y permite reintentar si la carga falla',async()=>{
 const {api,scripts,google,window,approvals}=setup({available:false});
 assert.equal(scripts.length,0);
 const first=api.prepare();
 assert.equal(api.prepare(),first);
 assert.equal(scripts[0].src,'https://accounts.google.com/gsi/client');
 scripts[0].onerror();
 assert.equal(await first,false);
 const pending=api.prepare();
 window.google=google;scripts[1].onload();
 assert.equal(await pending,true);
 assert.equal(approvals.length,0);
});

test('Crea una lista privada, resuelve solo pistas desconocidas y conserva el orden pese a respuestas tardías',async()=>{
 const {calls,reports,start,approvals}=setup({async onRequest({method,params}){
  if(method!=='search')return;
  if(params.q==='Dos Artista')await next();
  return result({items:[{id:{videoId:'invalid'}},{id:{videoId:'UPCOMING123'},snippet:{liveBroadcastContent:'upcoming'}},
   {id:{videoId:params.q==='Dos Artista'?b:c}},{id:{videoId:a}}]});
 }});
 const data=list(song('Uno',a),song('Dos'),song('Tres'),song('Repetida',a));
 const done=start(data);
 assert.equal(approvals.length,1);
 assert.equal(approvals[0].client_id,clientId);
 assert.equal(approvals[0].scope,scope);
 assert.equal(approvals[0].include_granted_scopes,false);
 await done;
 assert.deepEqual(calls.map(c=>c.method),['search','search','videos','playlists','playlistItems','playlistItems','playlistItems']);
 assert.deepEqual(calls[3].body,{snippet:{title:data.title},status:{privacyStatus:'private'}});
 assert.equal(calls[3].params.part,'snippet,status');
 assert.deepEqual(calls.slice(4).map(c=>c.body),[a,b,c].map(videoId=>({
  snippet:{playlistId:'PL_private-1',resourceId:{kind:'youtube#video',videoId}}
 })));
 for(const {init,url,body} of calls){
  assert.equal(init.headers.Authorization,'Bearer token-for-test-only');
  assert.equal(init.method,body?'POST':'GET');
  assert.equal(init.credentials,'omit');
  assert.equal(init.redirect,'error');
  assert.equal(url.origin,'https://youtube.googleapis.com');
  assert(!url.href.includes('token-for-test-only'));
 }
 assert(!JSON.stringify(reports).includes('token-for-test-only'));
 assert.equal(reports.at(-1).status,'success');
 assert.equal(reports.at(-1).playlistId,'PL_private-1');
 assert.deepEqual(reports.at(-1).skipped,[data.tracks[3]]);
 assert.match(reports.at(-1).message,/3 de 4/);
});

test('La cola temporal conserva la primera aparición, descarta vínculos inválidos y no pide cuenta',async()=>{
 const {api,approvals,calls,scripts}=setup({available:false});
 const data=list(song('Uno',b),{...song('Dos'),resolved:a},song('Tres',b),song('Cuatro','bad?x=1'),song('Cinco'));
 const {ids,skipped}=await api.queue(data.tracks,()=>{},()=>true);
 assert.deepEqual(ids,[b,a]);
 assert.deepEqual(skipped,data.tracks.slice(2));
 assert.deepEqual([...approvals,...calls,...scripts],[]);
});

test('Sin permiso, al cerrar la ventana o al abandonar el panel no se escribe nada',async()=>{
 for(const grant of [o=>o.callback({error:'access_denied'}),o=>o.callback({access_token:'denied',scope:'other'}),
  o=>o.error_callback({type:'popup_closed'}),o=>o.error_callback({type:'popup_failed_to_open'})]){
  const {calls,reports,start}=setup({grant});
  await start(list(song('Uno',a)));
  assert.deepEqual(calls,[]);assert.equal(reports.at(-1).status,'error');
 }
 let open=true;
 const {calls,start}=setup({onRequest(){open=false}});
 await start(list(song('Uno',a)),()=>open);
 assert.deepEqual(calls.map(c=>c.method),['videos']);
});

test('No guarda una playlist vacía si no hay resultados o si los videos ya no están disponibles',async()=>{
 for(const id of [a,null]){
  const {calls,reports,start}=setup({onRequest:({method})=>method==='videos'?videos([]):null});
  await start(list(song('Ausente',id)));
  assert.equal(calls.length,1);
  assert.equal(calls[0].init.method,'GET');
  assert.equal(reports.at(-1).status,'error');
  assert.match(reports.at(-1).message,/No se creó/);
 }
});

test('Cuota agotada antes de crear o durante la transferencia muestra Soundiiz y conserva el ID original',async()=>{
 for(const after of [false,true]){
  const {calls,start,reports}=setup({onRequest:({method,body})=>{
   if(after?body?.snippet?.resourceId?.videoId===b:method==='playlists')return error('quotaExceeded');
  }});
  const data=list(song('Uno',a),song('Dos',b),song('Tres',c));
  await start(data);
  const end=reports.at(-1);
  assert.equal(end.status,'error');assert.match(end.message,/Soundiiz/);
  assert.equal(end.playlistId,after?'PL_private-1':'');
  assert.equal(calls.filter(c=>c.method==='playlists').length,1);
  assert.equal(calls.filter(c=>c.method==='playlistItems').length,after?2:0);
  if(after){assert.match(end.message,/1 de 3/);assert.deepEqual(end.skipped,data.tracks.slice(1))}
 }
});

test('Elimina del recuento un video retirado durante la exportación y continúa con el siguiente',async()=>{
 const {calls,start,reports}=setup({language:'en',onRequest:({body})=>{
  if(body?.snippet?.resourceId?.videoId===b)return error('videoNotFound',404);
 }});
 const data=list(song('Uno',a),song('Dos',b),song('Tres',c));
 await start(data);
 assert.equal(calls.length,5);
 assert.match(reports.at(-1).message,/2 of 3/);
 assert.deepEqual(reports.at(-1).skipped,[data.tracks[1]]);
});

test('No reintenta una creación incierta ni acepta una URL disfrazada de ID',async()=>{
 for(const fail of [()=>{throw Error('offline')},()=>result({id:'javascript:bad'})]){
  const {calls,reports,start}=setup({onRequest:({method})=>method==='playlists'?fail():null});
  await start(list(song('Uno',a)));
  assert.equal(calls.length,2);
  assert.match(reports.at(-1).message,/Revisa tu biblioteca/);
  assert(!reports.at(-1).playlistId);
 }
});

test('Dos pulsaciones no duplican la autorización ni la escritura',async()=>{
 const {calls,start,approvals}=setup();
 const data=list(song('Uno',a));
 await Promise.all([start(data),start(data)]);
 assert.equal(approvals.length,1);
 assert.equal(calls.filter(c=>c.method==='playlists').length,1);
});

const transfer=readFileSync(new URL('../src/features/playlist/transfer.js',import.meta.url),'utf8');
function shareSetup(tracks){
 const {api,approvals}=setup();
 const ui={shareQueueStatus:{hidden:true},shareYouTubeQueue:{replaceWith(link){ui.link=link;delete ui.shareYouTubeQueue}}};
 const share=Function('$','youtubeExport','makeMix','document','tr','ic',transfer+'\nreturn shareAffinityQueue')(
  id=>ui[id],api,(_,edges,max)=>({tracks:tracks.slice(0,max)}),
  {createElement:()=>({})},es=>es,()=> '');
 return {ui,approvals,run:()=>share(song('Base'),[])};
}
test('Compartir completa 20 videos únicos en orden sin pedir acceso a Google',async()=>{
 const tracks=Array.from({length:30},(_,i)=>song('Tema '+i,'V'+String(i).padStart(10,'0')));
 const expected=tracks.slice(2,22).map(v=>v.id);
 tracks[0].id='';tracks[1].id=tracks[2].id;
 const {run,ui,approvals}=shareSetup(tracks);
 await run();
 assert.equal(ui.link.href,'https://www.youtube.com/watch_videos?video_ids='+expected.join(','));
 assert.equal(approvals.length,0);
});
test('Compartir muestra la cantidad disponible, permite reintentar y descarta resultados al cerrar',async()=>{
 const one=shareSetup([song('Uno',a)]);
 await one.run();
 assert.equal(one.ui.link.href,'https://www.youtube.com/watch?v='+a);
 assert.match(one.ui.shareQueueStatus.textContent,/1 de 20/);
 const none=shareSetup([]);
 await none.run();
 assert.equal(none.ui.shareYouTubeQueue.disabled,false);
 const closed=shareSetup([song('Uno',a)]);
 const pending=closed.run();delete closed.ui.shareYouTubeQueue;
 await pending;
 assert.equal(closed.ui.link,undefined);
});
