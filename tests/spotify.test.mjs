import {spanishModule} from './localized-module.mjs';
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';

const code=readFileSync(new URL('../src/services/spotify.js', import.meta.url), 'utf8');
const create=spanishModule('services','fetch','crypto','location','sessionStorage','history',code+'\nreturn spotifyExport');
const client='a'.repeat(32),scope='playlist-modify-private',origin='https://sonexo.example/';
const song={artist:'Rosalía',title:'Saoko',album:'Motomami'};
const list={title:'Sonexo · Prueba',tracks:[song,song,{artist:'Otro',title:'Sin coincidencia'}]};
function fixture(){
 const data=new Map(),events=[],requests=[];
 let login;
 const location=new URL(origin);
 location.assign=url=>login=new URL(url);
 const history={replaceState:(_,__,path)=>location.href=new URL(path,origin).href};
 const storage={setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k),removeItem:k=>data.delete(k)};
 const report=(event,playlist)=>events.push({...event,playlist});
 const track=(id,album='Motomami')=>({name:'SAOKO',artists:[{name:'ROSALIA'}],uri:'spotify:track:'+id,album:{name:album}});
 const options={tokenScope:scope,failAdd:false};
 const fetch=async(url,init)=>{
  const u=new URL(url);
  requests.push({url:u,init});
  if(u.href==='https://accounts.spotify.com/api/token')return Response.json({access_token:'mock',expires_in:3600,scope:options.tokenScope});
  if(u.pathname==='/v1/search'){
   const q=u.searchParams.get('q');
   const items=q==='track:saoko artist:rosalia'?[
    {...track('wrongArtist'),artists:[{name:'Rosalía Band'}]},
    {...track('wrongTitle'),name:'Saoko - live'},
    {...track('notPlayable'),is_playable:false},track('wrongRelease','Otras'),track('ok')
   ]:q.startsWith('track:test')?[{...track(q.split(' ')[0].slice(6)),name:q.split(' ')[0].slice(6)}]:[];
   return Response.json({tracks:{items}});
  }
  if(u.pathname==='/v1/me/playlists')return Response.json({id:'listID'},{status:201});
  if(u.pathname==='/v1/playlists/listID/items')return options.failAdd?
   Response.json({},{status:429,headers:{'Retry-After':'30'}}):Response.json({snapshot_id:'1'},{status:201});
  throw Error('Ruta inesperada');
 };
 const load=()=>create({spotifyId:client},fetch,webcrypto,location,storage,history);
 async function redirect(playlist=list){
  await load().start(playlist,client,report);
  assert.equal(login.origin+login.pathname,'https://accounts.spotify.com/authorize');
  const q=login.searchParams;
  assert.equal(q.get('redirect_uri'),origin);
  assert.equal(q.get('client_id'),client);
  assert.equal(q.get('scope'),scope);
  assert.equal(q.get('code_challenge_method'),'S256');
  assert(!q.has('code_verifier'));
  location.href=origin+'?code=example&state='+q.get('state');
  return q;
 }
 return {load,redirect,location,events,requests,report,options,data};
}
{
 const {load,redirect,events,requests,location,report,data}=fixture();
 assert.equal(await load().resume(report),null);
 location.pathname='/g123456789012';
 const q=await redirect();
 const app=load();
 assert.deepEqual(await app.resume(report),list);
 assert(app.connected());
 assert.equal(data.size,0);
 assert.equal(location.href,origin);
 const [exchange,a,b,createCall,addCall]=requests;
 assert.equal(requests.length,5);
 const params=exchange.init.body;
 assert.equal(params.get('grant_type'),'authorization_code');
 assert.equal(params.get('code'),'example');
 assert.equal(params.get('redirect_uri'),origin);
 assert(!params.has('client_secret'));
 assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'),q.get('code_challenge'));
 for(const call of [a,b,createCall,addCall]){
  assert.equal(call.url.origin,'https://api.spotify.com');
  assert.equal(call.init.headers.Authorization,'Bearer mock');
 }
 assert.equal(a.url.searchParams.get('limit'),'10');
 assert.equal(createCall.init.method,'POST');
 assert.deepEqual(JSON.parse(createCall.init.body),{name:list.title,public:false});
 assert.equal(addCall.init.method,'POST');
 assert.deepEqual(JSON.parse(addCall.init.body).uris,['spotify:track:ok']);
 assert.equal(events.at(-1).status,'success');
 assert.equal(events.at(-1).url,'https://open.spotify.com/playlist/listID');
 assert.match(events.at(-1).message,/1 de 3/);
 location.search='?code=replay&state='+q.get('state');
 assert.equal(await app.resume(report),null);
 assert.equal(requests.length,5);
 const lots={...list,tracks:Array.from({length:101},(_,i)=>({...song,title:'test'+i}))};
 await app.start(lots,client,report);
 assert.deepEqual(requests.slice(-2).map(r=>JSON.parse(r.init.body).uris.length),[100,1]);
}
for(const mode of ['state','decline','scope','noMatch','addError']){
 const {load,redirect,events,requests,location,report,options}=fixture();
 const q=await redirect(mode==='noMatch'?{...list,tracks:list.tracks.slice(2)}:list);
 if(mode==='state')location.search='?state=sonexo_wrong&code=invalid';
 if(mode==='decline')location.search='?state='+q.get('state')+'&error=access_denied';
 if(mode==='scope')options.tokenScope='playlist-read-private';
 if(mode==='addError')options.failAdd=true;
 await load().resume(report);
 assert.equal(events.at(-1).status,'error',mode);
 assert.equal(location.search,'');
 if(mode==='state'||mode==='decline')assert.equal(requests.length,0);
 if(mode!=='addError')assert.equal(requests.filter(r=>r.init.method==='POST'&&r.url.origin==='https://api.spotify.com').length,0);
 else{
  assert.match(events.at(-1).message,/30 s/);
  assert.equal(events.at(-1).url,'https://open.spotify.com/playlist/listID');
  assert.equal(requests.length,5);
 }
}
{
 const {load,events,report,location,data}=fixture();
 await load().start(list,'',report);
 assert.match(events.at(-1).message,/no está disponible/);
 location.href='http://localhost:3000/';
 await load().start(list,client,report);
 assert.match(events.at(-1).message,/no está disponible/);
 assert.equal(data.size,0);
}
console.log('Spotify · pruebas con respuestas simuladas de PKCE, permisos, búsqueda y exportación privada correctas.');
