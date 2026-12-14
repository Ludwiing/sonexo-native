import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {spanishModule} from './localized-module.mjs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const script=[...engineFiles,'services/lyrics.js'].map(read).join('\n');
// Texto artificial. Cada prueba usa su propio reloj, catálogo y caché.
const text='The printer was idle when we checked the counter.\nOur office had a spare cartridge for the machine.';
const row={lyrics:text,instrumental:false,source:'https://lrclib.net/api/get/234'};
const song={t:'Pista + 1',artist:'Dúo & Trío',a:{title:'Edición #2'}};
const other={...song,t:'Pista + 2'};
const ok=()=>Response.json(row);
function setup(reply=ok,hostname='sonexo.app'){
 let now=1000;
 const calls=[],writes=[];
 const advance=ms=>{now+=ms};
 const storage={getItem:()=>null,setItem:(...args)=>writes.push(args)};
 const env={
  SEED:JSON.parse(read('data/catalog.json')),matchMedia:()=>({matches:true}),
  localStorage:storage,sessionStorage:storage,location:{hostname},
  Date:class extends Date{static now(){return now}},delay:async ms=>advance(ms),
  fetch:async(url,options)=>{
   calls.push({url,options,at:now});
   return reply(calls.length);
  }
 };
 const api=spanishModule(...Object.keys(env),script+`
  return {getLyrics,lyricLanguage,lyricRevision,compareLyrics,songLanguage,allowsSong,
   addAlbum,item,match,related,pack,normalized,same:()=>affinityLanguage='same'};
 `)(...Object.values(env));
 return {...api,calls,writes,advance};
}

test('El lector y el mapa comparten una petición sin anular al consumidor vigente',async()=>{
 const {getLyrics,calls,lyricRevision}=setup();
 let stale=false;
 const first=getLyrics(song,()=>stale);
 const second=getLyrics({...song});
 stale=true;
 assert.deepEqual(await Promise.all([first,second]),[null,row]);
 assert.deepEqual(await getLyrics(song),row);
 assert.equal(calls.length,1);
 assert.equal(lyricRevision(),1);
 await getLyrics({...song,a:{title:'Edición distinta'}});
 assert.equal(calls.length,2);
 assert.ok(calls[1].at-calls[0].at>=320);
});

test('Una tarea obsoleta en cola no pide datos y una respuesta tardía no cambia el perfil',async()=>{
 let finish,started;
 const pending=new Promise(resolve=>finish=resolve);
 const ready=new Promise(resolve=>started=resolve);
 const {getLyrics,calls,lyricRevision}=setup(()=>{started();return pending});
 let stale=false;
 const first=getLyrics(song,()=>stale);
 await ready;
 const second=getLyrics(other,()=>stale);
 stale=true;
 finish(ok());
 assert.deepEqual(await Promise.all([first,second]),[null,null]);
 assert.equal(await getLyrics(other,()=>true),null);
 assert.equal(calls.length,1);
 assert.equal(lyricRevision(),0);
});

test('Una búsqueda sin resultado se recuerda diez minutos y los errores se pueden reintentar',async()=>{
 const {getLyrics,calls,advance,lyricRevision}=setup(n=>
  n===1?new Response(null,{status:404}):n===2?new Response(null,{status:502}):ok());
 assert.equal(await getLyrics(song),null);
 advance(599999);
 assert.equal(await getLyrics(song),null);
 assert.equal(calls.length,1);
 assert.equal(lyricRevision(),0);
 advance(2);
 await assert.rejects(getLyrics(song),{status:502});
 assert.deepEqual(await getLyrics(song),row);
 assert.equal(calls.length,3);
});

test('La caché del texto expulsa la primera de trece canciones distintas',async()=>{
 const {getLyrics,calls}=setup();
 const songs=Array.from({length:13},(_,i)=>({...song,t:'Caso '+i}));
 for(const track of songs)await getLyrics(track);
 await getLyrics(songs.at(-1));
 assert.equal(calls.length,13);
 await getLyrics(songs[0]);
 assert.equal(calls.length,14);
});

test('Retry-After bloquea peticiones para otras pistas tras respuestas 429 o 503',async()=>{
 for(const status of [429,503]){
  const {getLyrics,calls,advance}=setup(n=>n===1?
   new Response(null,{status,headers:{'Retry-After':'12'}}):ok());
  await assert.rejects(getLyrics(song),{status});
  advance(11000);
  await assert.rejects(getLyrics(other),{status:429});
  assert.equal(calls.length,1);
  advance(3000);
  assert.deepEqual(await getLyrics(other),row);
  assert.equal(calls.length,2);
 }
});

test('Solo se envían los datos públicos de la canción y el texto no se guarda con ella',async()=>{
 for(const [hostname,route] of [['sonexo.app','./api/lyrics'],['demo.chatgpt.site','https://sonexo-music.vercel.app/api/lyrics']]){
  const {getLyrics,calls,writes,pack,normalized}=setup(ok,hostname);
  const track={...song,token:'test-only',a:{...song.a,id:'abc',url:'https://example.org/album'}};
  await getLyrics(track);
  assert.equal(calls.length,1);
  const [{url,options}]=calls;
  const query=new URLSearchParams({artist:song.artist,title:song.t,album:song.a.title});
  assert.equal(url,route+'?'+query);
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.body,undefined);
  assert.equal(options.headers,undefined);
  assert.deepEqual(writes,[]);
  assert.equal(normalized.has(text),false);
  assert.ok(!JSON.stringify([track,pack(track)]).includes('cartridge'));
 }
});

test('Una respuesta inválida no contamina los perfiles ni bloquea una consulta válida posterior',async()=>{
 const invalid=[{...row,source:'https://lrclib.net.example.org/api/get/234'},
  {...row,lyrics:' '},{...row,lyrics:'x'.repeat(64001)},{...row,lyrics:42}];
 const {getLyrics,lyricRevision}=setup(n=>Response.json(invalid[n-1]??row));
 for(const _ of invalid)await assert.rejects(getLyrics(song),{status:502});
 assert.equal(lyricRevision(),0);
 assert.deepEqual(await getLyrics(song),row);
});

test('Las letras recibidas actualizan el idioma, la similitud y los vecinos de la red',async()=>{
 const pa='Sade pind vich ik dukaan ae. Mainu othe mere yaar naal gall karni ae.';
 const api=setup(n=>Response.json(n===3?{...row,lyrics:pa}:n===4?{...row,lyrics:'',instrumental:true}:row));
 function external(id,t){
  const album=api.addAlbum({id,artist:'Artista '+id,title:'Disco '+id,tracks:[t],tags:['hip hop','urbano','bajo']});
  return api.item(album,t);
 }
 const a=external('A','Alpha'),b=external('B','Beta'),c=external('C','One Love'),d=external('D','Delta');
 api.same();
 const links=()=>api.related(a,100).map(m=>m.v.id);
 assert.equal(api.match(a,b,true).lyricScore,undefined);
 assert.ok(!links().includes(b.id));
 await api.getLyrics(a);
 assert.equal(api.compareLyrics(a,b),null);
 await api.getLyrics(b);
 const result=api.match(a,b,true);
 assert.ok(result.lyricScore>.99);
 assert.equal(result.values.lyrics,api.compareLyrics(a,b));
 assert.ok(result.criteria.includes('lyrics'));
 assert.ok(links().includes(b.id));
 assert.equal(api.songLanguage(c,true),'');
 await api.getLyrics(c);
 assert.equal(api.songLanguage(c,true),'pa');
 assert.ok(!api.allowsSong(a,c));
 assert.ok(!links().includes(c.id));
 await api.getLyrics(d);
 assert.equal(api.lyricLanguage(d),'zxx');
 assert.equal(api.compareLyrics(a,d),null);
 assert.ok(!api.allowsSong(a,d));
});
