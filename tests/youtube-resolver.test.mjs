import {test} from 'node:test';
import assert from 'node:assert/strict';

const mbid='d8814d65-e53a-4f81-9bcf-cbb2bb134214',video='abcdefgh_12';
const title='Do I Wanna Know?',artist='Arctic Monkeys';
const query='?'+new URLSearchParams({title,artist}),direct=query+'&mbid='+mbid;
// Si el enlace integrado ya falló, el servidor debe resolver fuentes externas.
const withoutCatalog='&exclude=bpOSxM0rNPM';
const row={id:mbid,title,'artist-credit':[{name:artist}],video:true};
const rel=(resource,props={})=>({type:'free streaming',url:{resource},...props});
const item=(name,channel='ArcticMonkeysVEVO',id=video)=>({
  id:{videoId:id},snippet:{title:name,channelTitle:channel,liveBroadcastContent:'none'}
});
const playable=(id,status={})=>({id,status:{privacyStatus:'public',embeddable:true,uploadStatus:'processed',...status}});
let version=0;
async function mock(t,replies=[],key='') {
  const before=process.env.SONEXO_YOUTUBE_API_KEY;
  process.env.SONEXO_YOUTUBE_API_KEY=key;
  t.after(()=>{
    if (before===undefined) delete process.env.SONEXO_YOUTUBE_API_KEY;
    else process.env.SONEXO_YOUTUBE_API_KEY=before;
  });
  const {default:handler}=await import('../api/youtube.js?case='+ ++version);
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push({url:new URL(url),options,time:Date.now()});
    const data=replies.shift();
    if (data instanceof Error) throw data;
    if (data instanceof Response) return data;
    return Response.json((await data) || {});
  });
  async function get(params=query,method='GET',headers={}) {
    const output={headers:{},setHeader(k,v){this.headers[k]=v},end(body){this.data=JSON.parse(body)}};
    await handler({method,url:'/api/youtube'+params,headers},output);
    return output;
  }
  return {calls,get,handler};
}

test('YouTube rechaza entradas no válidas y no hace consultas externas',async t=>{
  const {calls,get}=await mock(t);
  for (const suffix of ['?artist=ACDC','?artist=&title=Song',query+'&artist=x',query+'&mbid=x',
    query+'&key=xx','?artist=x&title=%00',query+'&other=1','?artist=a&title='+'z'.repeat(201),
    query+'&details=11',query+'&details=1&details=1',query+'&exclude=',query+'&exclude=short',
    query+'&exclude='+video+',',query+'&exclude='+video+'&exclude='+video,
    query+'&exclude='+Array(6).fill(video).join(','),query+'&exclude=https://youtu.be/'+video]) {
    assert.equal((await get(suffix)).statusCode,400);
  }
  assert.equal((await get(query,'POST')).statusCode,405);
  assert.equal((await get(query,'GET',{'sec-fetch-site':'cross-site'})).statusCode,403);
  assert.equal(calls.length,0);
});

test('Last Christmas busca otra ficha cuando el MBID solo ofrece los dos videos que fallaron',async t=>{
  const first='E8gmARGvPlI',second='STuLEs-QOi4',next='also_valid1';
  const song={...row,title:'Last Christmas','artist-credit':[{name:'Wham!'}]};
  const alt={...song,id:mbid.slice(0,-1)+'a'};
  const {get,calls}=await mock(t,[
    {...song,relations:[rel('https://youtu.be/'+first),rel('https://youtu.be/'+second)]},
    {recordings:[{...song,id:mbid.toUpperCase()},alt,alt]},
    {...alt,relations:[rel('https://music.youtube.com/watch?v='+first),rel('https://youtu.be/'+next)]}
  ]);
  const base='?artist=Wham!&title=Last+Christmas&mbid='+mbid;
  const result=await get(base+'&details=1&exclude='+first+'%2C'+second);
  assert.deepEqual(result.data,{id:next,candidates:[{id:next,title:song.title,channel:''}]});
  assert.equal(result.headers['Cache-Control'],'no-store');
  assert.deepEqual((await get(base)).data,{id:first,alternatives:[second,next]});
  assert.equal(calls.length,3);
  assert(calls[2].url.pathname.endsWith(alt.id));
});

test('Snowman continúa desde la lista consultada antes del error sin repetir las grabaciones',async t=>{
  const first='J_QGZspO4gg',second='AQMZT8pf1HQ',next='also_valid1';
  const song={...row,title:'Snowman','artist-credit':[{name:'Sia'}]};
  const alt={...song,id:mbid.slice(0,-1)+'a'};
  const {get,calls}=await mock(t,[
    {recordings:[song,song,alt]},
    {...song,relations:[rel('https://youtu.be/'+first),rel('https://youtu.be/'+second)]},
    {...alt,relations:[rel('https://youtu.be/'+next)]}
  ]);
  const base='?artist=Sia&title=Snowman';
  assert.deepEqual((await get(base)).data,{id:first,alternatives:[second]});
  assert.equal(calls.length,2);
  const results=await Promise.all([[first,second],[second,first],[second,first,video]].map(ids=>
    get(base+'&exclude='+ids.join(','))));
  for (const result of results) assert.deepEqual(result.data,{id:next});
  assert.deepEqual((await get(base+'&exclude='+[first,second,next])).data,{id:null});
  assert.equal(calls.length,4);
  assert(calls[2].url.pathname.endsWith(alt.id));
  assert.equal(calls[3].url.hostname,'www.theaudiodb.com');
});

test('Filtra antes de limitar a cinco y comparte la cuota de YouTube entre exclusiones arbitrarias',async t=>{
  const ids=Array.from({length:11},(_,i)=>'abcde_fg'+String(i).padStart(3,'0'));
  const {get,calls}=await mock(t,[
    {items:ids.map(id=>item(title,artist,id))},{items:ids.map(id=>playable(id))}],'test-key');
  const [full,filtered]=await Promise.all([get(),get(query+'&exclude='+ids.slice(0,5).join(','))]);
  assert.deepEqual(full.data,{id:ids[0],alternatives:ids.slice(1,5)});
  assert.deepEqual(filtered.data,{id:ids[5],alternatives:ids.slice(6,10)});
  for (const id of ids) assert.equal((await get(query+'&exclude='+id)).statusCode,200);
  assert.equal(calls.length,2);
  assert.equal(calls.filter(c=>c.url.pathname.endsWith('/search')).length,1);
});
test('Un MBID permite un vínculo exacto, comparte solicitudes y nunca devuelve la URL',async t=>{
  const links=[rel('https://youtube.com.evil.test/watch?v='+video),
    rel('https://youtu.be/abcdefgh_13',{ended:true}),rel('https://www.youtube.com/watch?v=abcdefgh_14',{type:'other'}),
    rel('https://music.youtube.com/watch?v='+video+'&list=123')];
  const {calls,get}=await mock(t,[{...row,relations:links}]);
  const results=await Promise.all([get(direct),get(direct)]);
  for (const response of [...results,await get(direct)]) assert.deepEqual(response.data,{id:video});
  assert.equal(calls.length,1);
  const {url,options}=calls[0];
  assert.equal(url.pathname,'/ws/2/recording/'+mbid);
  assert.equal(url.searchParams.get('inc'),'artist-credits url-rels recording-rels');
  assert.match(options.headers['User-Agent'],/sonexo.app/);
});
test('Sin clave busca el videoclip en MusicBrainz y valida el crédito al consultar sus vínculos',async t=>{
  const {get,calls}=await mock(t,[{recordings:[row]},{
    ...row,'artist-credit':[{name:'Otra banda'}],relations:[rel('https://youtu.be/'+video)]}]);
  assert.deepEqual((await get(query+withoutCatalog)).data,{id:null});
  assert.equal(calls.length,3);
  assert.equal(calls[2].url.hostname,'www.theaudiodb.com');
  assert.match(calls[0].url.searchParams.get('query'),/video:true/);
  assert.ok(calls[1].time-calls[0].time>=1000);
});
test('La búsqueda oficial pide videos insertables por relevancia sin limitar la categoría ni exponer la clave',async t=>{
  const {get,calls}=await mock(t,[{items:[
    item(title,'Otra banda','abcdefg-123'),item(title+' (Live at Glastonbury)',artist,'abcdefg-124'),
    item(title+' (Remix)',artist,'abcdefg-125'),item(title+' (Cover)',artist,'abcdefg-126'),
    item(title,artist,'not-an-id'),item(artist+' – '+title+' (Official Video)')]},{items:[playable(video)]}],'dummy-key');
  const out=await get();
  assert.deepEqual(out.data,{id:video});
  assert.ok(!JSON.stringify(out).includes('dummy-key'));
  const {url,options}=calls[0];
  assert.equal(url.hostname,'www.googleapis.com');
  assert.ok(!url.href.includes('dummy-key'));
  assert.equal(url.searchParams.get('videoEmbeddable'),'true');
  assert.equal(url.searchParams.get('videoSyndicated'),'true');
  assert.equal(url.searchParams.has('videoCategoryId'),false);
  assert.equal(url.searchParams.get('order'),'relevance');
  assert.equal(options.headers['X-Goog-Api-Key'],'dummy-key');
  assert.equal(options.redirect,'error');
});
test('No filtra errores de los proveedores ni agota la cuota durante una ráfaga',async t=>{
  const {get,calls}=await mock(t,[new Error('dummy-key'),new Error('dummy-key')],'dummy-key');
  const out=await get();
  assert.deepEqual(out.data,{id:null});
  assert.ok(!JSON.stringify(out).includes('dummy-key'));
  await get();
  assert.equal(calls.length,3);
  assert.equal(calls[2].url.hostname,'www.theaudiodb.com');
});
test('Respeta el plazo de MusicBrainz antes de buscar más alternativas tras una respuesta 429',async t=>{
  const {get,calls}=await mock(t,[new Response(null,{status:429,headers:{'Retry-After':'30'}})]);
  assert.deepEqual((await get(direct+withoutCatalog+'&details=1')).data,{id:null});
  assert.deepEqual((await get(query+withoutCatalog)).data,{id:null});
  assert.deepEqual(calls.map(c=>c.url.hostname),['musicbrainz.org','www.theaudiodb.com','en.wikipedia.org','es.wikipedia.org']);
});
test('Las peticiones concurrentes tienen presupuesto por fuente y por instancia',async t=>{
  const {get,calls}=await mock(t,[],'dummy-key');
  const results=await Promise.all(Array.from({length:15},(_,i)=>get(query+i)));
  assert.ok(results.every(r=>r.data.id===null));
  assert.equal(calls.filter(c=>c.url.hostname==='www.googleapis.com').length,8);
  assert.equal(calls.filter(c=>c.url.hostname==='musicbrainz.org').length,2);
  assert.equal(calls.filter(c=>c.url.hostname==='www.theaudiodb.com').length,3);
});

test('TheAudioDB exige artista, canción y enlace seguro y comparte el respaldo entre peticiones',async t=>{
  const song={strArtist:artist,strTrack:title,strMusicVid:'https://youtu.be/'+video};
  const {get,calls}=await mock(t,[{recordings:[]},{track:[
    {...song,strArtist:'Otra banda',strMusicVid:'https://youtu.be/also_valid1'},
    {...song,strTrack:title+' (Live)',strMusicVid:'https://youtu.be/also_valid1'},
    {...song,strMusicVid:'https://www.youtube.com.example.org/watch?v=also_valid1'},
    song,{...song,strMusicVid:'https://www.youtube.com/watch?v='+video}
  ]}]);
  const [brief,details]=await Promise.all([get(query+withoutCatalog),get(query+withoutCatalog+'&details=1')]);
  assert.deepEqual(brief.data,{id:'also_valid1',alternatives:[video]});
  assert.deepEqual(details.data,{...brief.data,candidates:[{id:'also_valid1',title:title+' (Live)',channel:''},
    {id:video,title,channel:''}]});
  assert.deepEqual((await get(query+withoutCatalog+','+video)).data,{id:'also_valid1'});
  assert.equal(calls.length,2);
  const {url,options}=calls[1];
  assert.equal(url.origin+url.pathname,'https://www.theaudiodb.com/api/v1/json/123/searchtrack.php');
  assert.deepEqual(Object.fromEntries(url.searchParams),{s:'arctic monkeys',t:'do i wanna know'});
  assert.equal(options.redirect,'error');assert.ok(options.signal);
});

test('El respaldo no restituye un video rechazado por YouTube y no recibe la clave del servidor',async t=>{
  const secondary='also_valid1';
  const {get,calls}=await mock(t,[{items:[item(title),item(title,artist,secondary)]},
    {items:[playable(video,{embeddable:false}),playable(secondary)]},
    {track:[video,secondary,'another_id2'].map(id=>({strArtist:artist,strTrack:title,strMusicVid:'https://youtu.be/'+id}))}
  ],'private-test-key');
  assert.deepEqual((await get()).data,{id:secondary});
  assert.equal(calls.length,2);
  assert.deepEqual((await get(query+'&exclude='+secondary)).data,{id:'another_id2'});
  assert.equal(calls[2].url.hostname,'www.theaudiodb.com');
  assert.ok(!JSON.stringify(calls[2]).includes('private-test-key'));
  assert.equal(calls.length,3);
});

test('Sin clave acepta enlaces alternativos de la grabación correcta y permite solo Sites como origen externo',async t=>{
  const {get,calls}=await mock(t,[{...row,relations:[
    rel('https://youtu.be/'+video),rel('https://www.youtube.com/watch?v='+video),
    rel('https://music.youtube.com/watch?v=also_valid1'),rel('https://www.youtube.com/embed/another_id2')
  ]}]);
  const headers={'sec-fetch-site':'cross-site',origin:'https://sonexo.chatgpt.site'};
  const r=await get(direct,'GET',headers);
  assert.equal(r.headers['Access-Control-Allow-Origin'],headers.origin);
  assert.deepEqual(r.data,{id:video,alternatives:['also_valid1','another_id2']});
  for(const origin of ['https://otherchatgpt.site','https://sonexo.chatgpt.site.evil','http://sonexo.chatgpt.site'])
    assert.equal((await get(direct,'GET',{...headers,origin})).statusCode,403);
  assert.equal(calls.length,1);
});
test('Con details=1 comparte la consulta breve y describe cada vínculo de MusicBrainz sin inventar el canal',async t=>{
  const {get,calls}=await mock(t,[{...row,relations:[
    rel('https://youtu.be/'+video),rel('https://music.youtube.com/watch?v=also_valid1'),
    rel('https://www.youtube.com/watch?v='+video),rel('https://youtu.be/hidden_id01',{ended:true})
  ]}]);
  const [brief,details]=await Promise.all([get(direct),get(direct+'&details=1')]);
  assert.deepEqual(brief.data,{id:video,alternatives:['also_valid1']});
  assert.deepEqual(details.data,{id:video,alternatives:['also_valid1','bpOSxM0rNPM'],candidates:[
    {id:video,title,channel:''},{id:'also_valid1',title,channel:''},{id:'bpOSxM0rNPM',title,channel:''}
  ]});
  assert.deepEqual((await get(direct+'&details=1')).data,details.data);
  assert.equal(calls.length,1);
});
test('A igualdad de título prefiere el canal del artista tras verificar disponibilidad',async t=>{
  const other='also_valid1',unlisted='not_listed1',upcoming='forthcoming',label='Band & Label';
  const {get,calls}=await mock(t,[{items:[
    item(artist+' - '+title,'Band &amp; Label',other),
    item(title,artist,unlisted),item(title,artist,upcoming),item(title+' (Official Video)',artist)
  ]},{items:[
    {...playable(video),snippet:{title:artist+' – '+title,channelTitle:artist}},
    {...playable(upcoming),snippet:{title,channelTitle:artist,liveBroadcastContent:'upcoming'}},
    playable(other),playable(unlisted,{privacyStatus:'unlisted'})
  ]}],'dummy-key');
  const result=await get(direct+'&details=1');
  assert.deepEqual(calls.map(c=>c.url.hostname),['www.googleapis.com','www.googleapis.com']);
  assert.match(calls[1].url.searchParams.get('fields'),/snippet\(title,channelTitle,liveBroadcastContent\)/);
  assert.deepEqual(result.data,{id:video,alternatives:[other],candidates:[
    {id:video,title:artist+' – '+title,channel:artist},
    {id:other,title:artist+' - '+title,channel:label}
  ]});
  assert.deepEqual((await get(direct)).data,{id:video,alternatives:[other]});
  assert.equal(calls.length,2);
});

test('Sin clave prueba la siguiente ficha si la primera no contiene el videoclip',async t=>{
  const next={...row,id:mbid.slice(0,-1)+'3',video:false};
  const {get,calls}=await mock(t,[{recordings:[next,row]},row,
    {...next,relations:[rel('https://www.youtube.com/watch?v='+video)]}]);
  assert.deepEqual((await get()).data,{id:video});
  assert.equal(calls.length,3);
  assert.match(calls[0].url.searchParams.get('query'),/video:false/);
  assert(calls[1].url.pathname.endsWith(row.id));
});
test('Verifica privacidad e inserción por lotes y prioriza el título breve del canal del artista',async t=>{
  const ids=['abcde_fg001','abcde_fg002','abcde_fg003','abcde_fg004','abcde_fg005','abcde_fg006','abcde_fg007'];
  const {get,calls}=await mock(t,[{items:[
    item(artist+' - '+title,'Discográfica',ids[0]),item(title,'Arctic Monkeys - Topic',ids[1]),
    ...ids.slice(2).map(id=>item(artist+' - '+title+' (Official Music Video) [4K]',artist,id))
  ]},{items:[
    playable(ids[0]),playable(ids[1]),playable(ids[2],{privacyStatus:'private'}),
    playable(ids[3],{embeddable:false}),playable(ids[4],{privacyStatus:'unlisted'}),
    {...playable(ids[5]),contentDetails:{contentRating:{ytRating:'ytAgeRestricted'}}},playable(ids[6])
  ]}],'dummy-key');
  assert.deepEqual((await get()).data,{id:ids[1],alternatives:[ids[6],ids[0]]});
  assert.equal(calls.length,2);
  assert.equal(calls[1].url.pathname,'/youtube/v3/videos');
  assert.equal(calls[1].url.searchParams.get('id').split(',').length,7);
});
test('Reconoce parámetros separados de la ruta en adaptadores de servidor y acentos del crédito',async t=>{
  const {handler,calls}=await mock(t,[{...row,title:"God’s Plan",'artist-credit':[{name:'Drake'}],relations:[rel('https://youtu.be/'+video)]}]);
  const result={setHeader(){},end(body){this.data=JSON.parse(body)}};
  await handler({url:'/api/youtube',query:{title:"God's Plan",artist:'Drake',mbid},method:'GET'},result);
  assert.equal(result.statusCode,200);assert.equal(result.data.id,video);
  await handler({url:'/api/youtube',query:{title:['X','Y'],artist:'Drake'},method:'GET'},result);
  assert.equal(result.statusCode,400);assert.equal(calls.length,1);
});

test('El servidor recupera ambas referencias de Drake aunque no haya vínculos externos',async t=>{
  const {get,calls}=await mock(t,[{recordings:[]}]);
  const title='Laugh Now Cry Later (feat. Lil Durk)';
  const base='?'+new URLSearchParams({artist:'Drake',title});
  const result=await get(base+'&details=1');
  const ids=['JFm7YDVlqnI','zbWpjizpJfI'];
  assert.deepEqual(result.data,{id:ids[0],alternatives:[ids[1]],candidates:ids.map(id=>({id,title,channel:''}))});
  assert.deepEqual((await get(base+'&exclude='+ids[0])).data,{id:ids[1]});
  assert.deepEqual((await get(base+'&exclude='+ids.join(','))).data,{id:null});
  assert.equal(calls.length,2);
  assert.equal(calls[1].url.searchParams.get('t'),'laugh now cry later');
});

test('Las búsquedas públicas separan al invitado y aceptan otra versión del mismo intérprete',async t=>{
  const guest='Invitado';
  const song={strArtist:'Grupo',strTrack:'Mi tema',strMusicVid:'https://youtu.be/'+video};
  const {get,calls}=await mock(t,[{recordings:[]},{track:[
    {...song,strTrack:'Mi tema (feat. Otro)',strMusicVid:'https://youtu.be/also_valid1'},
    {...song,strTrack:'Mi tema (feat. Invitado) (Live)',strMusicVid:'https://youtu.be/another_id2'},song]}]);
  const search=(artist,title)=>get('?'+new URLSearchParams({artist,title}));
  assert.deepEqual((await search('Grupo','Mi tema (feat. '+guest+')')).data,{id:'another_id2',alternatives:[video]});
  assert.deepEqual((await search('Grupo ft. '+guest,'Mi tema')).data,{id:'another_id2',alternatives:[video]});
  assert.equal(calls.length,2);
  assert.deepEqual(Object.fromEntries(calls[1].url.searchParams),{s:'grupo',t:'mi tema'});
});

test('Drake inicia el video oficial antes que un remix con título más corto',async t=>{
  const {get,calls}=await mock(t,[{items:[
    item('Drake - Laugh Now Cry Later (Remix) ft. Lil Durk','DrakeVEVO','also_valid1'),
    item('Drake - Laugh Now Cry Later (Official Music Video) ft. Lil Durk','DrakeVEVO',video)
  ]},{items:[playable(video),playable('also_valid1')]}],'test-key');
  const base='?artist=Drake&title=Laugh+Now+Cry+Later+%28feat.+Lil+Durk%29';
  const result=await get(base);
  assert.equal(calls[0].url.searchParams.get('q'),'drake laugh now cry later');
  assert.equal(calls[1].url.searchParams.get('id'),'also_valid1,'+video);
  assert.deepEqual(result.data,{id:video,alternatives:['also_valid1']});
  const details=await get(base+'&details=1');
  assert.deepEqual(details.data.candidates.map(row=>row.id),[video,'also_valid1']);
  assert.equal(calls.length,2);
});

test('This Dream of You prefiere la versión del artista incluso si falla la segunda consulta',async t=>{
  const ids=['zzCGlkpn3Vc','e1wuXSQFbQ0','nV2_ehKrjHg'];
  const {get,calls}=await mock(t,[{items:[
    item('Martin Garrix - This Dream Of You (Lyrics)','WaveMusic',ids[0]),
    item('Martin Garrix - This Dream Of You','Colorave Records',ids[1]),
    item('This Dream Of You','Martin Garrix',ids[2])
  ]},new Error('timeout')],'test-key');
  const query='?artist=Martin+Garrix&title=This+Dream+of+You&details=1';
  const {data}=await get(query);
  assert.equal(data.id,ids[2]);
  assert.deepEqual(data.alternatives,[ids[1],ids[0]]);
  assert.equal(data.candidates[0].channel,'Martin Garrix');
  assert.equal((await get(query+'&exclude='+ids[2])).data.id,ids[1]);
  assert.equal(calls.length,2);
});

test('Acepta versiones de otros canales, deduplica y conserva las exclusiones de reproducción',async t=>{
  const ids=Array.from({length:9},(_,i)=>'abcde_fg00'+i);
  const live=title+' (Live at Glastonbury)',acoustic=artist+' - '+title+' (Acoustic)';
  const {get,calls}=await mock(t,[{items:[
    item(live,artist,ids[0]),item(acoustic,'Festival',ids[1]),item(acoustic,'Festival',ids[1]),
    item(live,artist,ids[2]),item(live,artist,ids[3]),item(live,artist,ids[4]),
    item(live,'Otra banda',ids[5]),item('Another song',artist,ids[6]),
    item(acoustic+' REACTION','Channel',ids[7]),item(live,artist,'bad'),
    item(live,artist,ids[8])
  ]},{items:[
    playable(ids[0]),playable(ids[1]),playable(ids[2],{embeddable:false}),
    playable(ids[3],{privacyStatus:'private'}),
    {...playable(ids[4]),contentDetails:{contentRating:{ytRating:'ytAgeRestricted'}}},
    {...playable(ids[8]),snippet:{liveBroadcastContent:'upcoming'}}
  ]},{track:[{strArtist:artist,strTrack:title,strMusicVid:'https://youtu.be/'+ids[0]}]}],'test-key');
  const suggestions=[{id:ids[0],title:live,channel:artist},{id:ids[1],title:acoustic,channel:'Festival'}];
  const [full,filtered,brief]=await Promise.all([
    get(query+'&details=1'),get(query+'&details=1&exclude='+ids[0]),get(query)
  ]);
  assert.deepEqual(brief.data,{id:ids[0],alternatives:[ids[1]]});
  assert.deepEqual(full.data,{id:ids[0],alternatives:[ids[1]],candidates:suggestions});
  assert.deepEqual(filtered.data,{id:ids[1],candidates:suggestions.slice(1)});
  assert.deepEqual((await get(query+'&details=1&exclude='+ids.slice(0,2))).data,{id:null});
  assert.equal(calls.length,3);
  assert.deepEqual(calls[1].url.searchParams.get('id').split(','),ids);
});

test('Sin clave, los datos ya verificados con oEmbed permiten iniciar la versión en vivo',async t=>{
  const live=title+' (Live)';
  const {get,calls}=await mock(t,[{recordings:[]},{track:[]},
    {query:{pages:[{extlinks:[{url:'https://youtu.be/'+video}]}]}},
    {title:live,author_name:artist}]);
  const base=query+withoutCatalog+'&details=1';
  assert.deepEqual((await get(base)).data,{id:video,candidates:[{id:video,title:live,channel:artist}]});
  assert.deepEqual((await get(query+withoutCatalog+','+video+'&details=1')).data,{id:null});
  assert.equal(calls.length,4);
});

test('Sigue la relación de videoclip desde la grabación de audio y vuelve a validar su identidad',async t=>{
  const clip='badb489a-5609-4ec8-9c7a-f2c54f23afd1';
  const link={type:'music video',direction:'forward',recording:{id:clip}};
  const {get,calls}=await mock(t,[
    {...row,video:false,relations:[link,link]},
    {...row,id:clip,relations:[rel('https://youtu.be/'+video)]}
  ]);
  assert.deepEqual((await get(direct+withoutCatalog)).data,{id:video});
  assert.equal(calls.length,2);
  assert(calls[1].url.pathname.endsWith(clip));
});

test('Wikipedia solo amplía la lista sin clave y confirma como máximo dos IDs únicos con oEmbed',async t=>{
  const link=id=>({url:'https://www.youtube.com/watch?v='+id});
  const pages=[{index:2,extlinks:[link('another_id2')]},{index:1,extlinks:[
    {url:'https://www.youtube.com.evil.test/watch?v='+video},link('also_valid1'),link('also_valid1'),
    {url:'https://www.youtube.com/watch?v='+video+'&v=another_id2'},link(video)
  ]}];
  const {get,calls}=await mock(t,[{recordings:[]},{track:[]},{query:{pages}},
    {title,author_name:'Otra banda'},{title,author_name:artist,html:'<script>unsafe</script>'}]);
  const base=query+withoutCatalog;
  assert.deepEqual((await get(base)).data,{id:null});
  assert.equal(calls.length,2);
  const results=await Promise.all([get(base+'&details=1'),get(base+'&details=1')]);
  for(const r of results)assert.deepEqual(r.data,{id:video,candidates:[{id:video,title,channel:artist}]});
  assert.deepEqual((await get(base+','+video+'&details=1')).data,{id:null});
  assert.equal(calls.length,5);
  assert.equal(calls[2].url.origin+calls[2].url.pathname,'https://en.wikipedia.org/w/api.php');
  assert.equal(calls[2].url.searchParams.get('gsrsearch'),'do i wanna know arctic monkeys');
  assert.match(calls[2].options.headers['User-Agent'],/sonexo.app/);
  assert.deepEqual(calls.slice(3).map(c=>c.url.searchParams.get('url')),[link('also_valid1').url,link(video).url]);
  for(const {url,options} of calls.slice(3)){
    assert.equal(url.origin+url.pathname,'https://www.youtube.com/oembed');
    assert.equal(options.redirect,'error');
    assert.ok(options.signal);
  }
});

test('Wikipedia queda fuera de las consultas con clave',async t=>{
  const {get,calls}=await mock(t,[{items:[]},{recordings:[]},{track:[]}],'private-test-key');
  assert.deepEqual((await get(query+'&details=1')).data,{id:null});
  assert.equal(calls.length,3);
  assert.equal(calls[2].url.hostname,'www.theaudiodb.com');
});

test('Un 429 de Wikipedia suspende esa fuente para otras canciones',async t=>{
  const {get,calls}=await mock(t,[new Response(null,{status:429}),{track:[]},
    new Response(null,{status:429}),{track:[]}]);
  for(const name of ['Tema uno','Tema dos']){
    const data=await get('?'+new URLSearchParams({title:name,artist,details:1}));
    assert.deepEqual(data.data,{id:null});
  }
  assert.deepEqual(calls.map(c=>c.url.hostname),[
    'musicbrainz.org','www.theaudiodb.com','en.wikipedia.org','www.theaudiodb.com'
  ]);
});

test('El plazo de Wikipedia se cuenta desde el inicio de la consulta e incluye oEmbed',async t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  const wiki={then(resolve){
    now+=6401;
    resolve({query:{pages:[{extlinks:[{url:'https://youtu.be/'+video}]}]}});
  }};
  const {get,calls}=await mock(t,[{recordings:[]},{track:[]},wiki,{title,author_name:artist}]);
  assert.deepEqual((await get(query+withoutCatalog+'&details=1')).data,{id:null});
  assert.equal(calls.length,3);
  assert.equal(calls[2].url.hostname,'en.wikipedia.org');
});

test('Arkangel abre las dos opciones de Thornhill sin esperar servicios externos',async t=>{
  const {get,calls}=await mock(t);
  const {data}=await get('?artist=Thornhill&title=Arkangel&details=1');
  assert.equal(calls.length,0);
  assert.equal(data.id,'ew04Md9YUvk');
  assert.deepEqual(data.alternatives,['87DbU_dHJTg']);
});

test('El catálogo y la búsqueda conservan las opciones al cambiar las etiquetas de publicación',async t=>{
  const {get,calls}=await mock(t);
  for(const [artist,title,ids] of [
    ['Thornhill','Arkangel (Official Music Video)',['ew04Md9YUvk','87DbU_dHJTg']],
    ['Thornhill','Arkangel - Single',['ew04Md9YUvk','87DbU_dHJTg']],
    ['Thornhill','Arkangel [Video Oficial]',['ew04Md9YUvk','87DbU_dHJTg']],
    ['Thornhill','Where We Go When We Die',['Z3zUGj8LjrU','0e1aT6iqTMg']],
    ['Thornhill','Lily & The Moon',['FFNBfP_5G98','LFJIJkdDDLs']],
    ['Thornhill','Coven',['WJKd8P9duPM','o61kuLoUOIs','jKi_YG4gkOo']],
    ['Drake','Jumpman (feat. Future)',['drprt4Dft7Y','v4pblQ90_OY']],
    ['Drake','Laugh Now Cry Later (feat. Lil Durk) - Single',['JFm7YDVlqnI','zbWpjizpJfI']],
    ['Drake','Laugh Now Cry Later [Official Audio] ft. Lil Durk',['JFm7YDVlqnI','zbWpjizpJfI']]
  ]){
    const {data}=await get('?'+new URLSearchParams({artist,title,details:1}));
    assert.deepEqual(data.candidates.map(c=>c.id),ids);
  }
  assert.equal(calls.length,0);
});

test('Acepta ediciones similares pero distingue títulos, intérpretes e invitados',async t=>{
  const {get,calls}=await mock(t,[new Response(null,{status:429})]);
  for(const title of ['Arkangel (Live) - Single','Arkangel (Remix) [Official Video]','Arkangel (Acoustic) [Official Audio]']){
    const {data}=await get('?'+new URLSearchParams({artist:'Thornhill',title,details:1}));
    assert.equal(data.id,'ew04Md9YUvk');
  }
  for(const title of ['Single','Arkangel Single','Arkangel (Instrumental) - Single',
    'Arkangel ft. Otro - En Directo','Arkangel ft. Otro - Acústico','Arkangel ft. Otro - Karaoke']){
    const {data}=await get('?'+new URLSearchParams({artist:'Thornhill',title,details:1}));
    assert.equal(data.id,null);
    assert.equal(data.candidates,undefined);
  }
  assert.match(calls[0].url.searchParams.get('query'),/recording:\(single\)/);
  const title='Laugh Now Cry Later (feat. Otro) - Single';
  assert.deepEqual((await get('?'+new URLSearchParams({artist:'Drake',title,details:1}))).data,{id:null});
});

test('Un MBID que aporta un único enlace conserva la otra opción del catálogo y respeta exclusiones',async t=>{
  const first='87DbU_dHJTg',second='ew04Md9YUvk';
  const {get,calls}=await mock(t,[{...row,title:'Arkangel [Official Audio]',
    'artist-credit':[{name:'Thornhill'}],relations:[rel('https://youtu.be/'+first)]}]);
  const base='?artist=Thornhill&title=Arkangel&details=1&mbid='+mbid;
  const result=await get(base);
  assert.deepEqual(result.data.candidates.map(c=>c.id),[first,second]);
  assert.deepEqual((await get(base+'&exclude='+second)).data.candidates.map(c=>c.id),[first]);
  assert.equal(calls.length,1);
});

test('TheAudioDB inicia una versión en vivo sin confundir temas con el mismo prefijo',async t=>{
  const live=title+' (Live in London)';
  const track=(strTrack,id)=>({strArtist:artist,strTrack,strMusicVid:'https://youtu.be/'+id});
  const {get,calls}=await mock(t,[{recordings:[]},{track:[
    track(live,video),track(title+' More','also_valid1'),track(title+' (Remix)','another_id2')
  ]},{query:{pages:[{extlinks:[{url:'https://youtu.be/'+video}]}]}},{title,author_name:artist}]);
  const base=query+withoutCatalog;
  const suggestions=[{id:video,title:live,channel:''},{id:'another_id2',title:title+' (Remix)',channel:''}];
  assert.deepEqual((await get(base+'&details=1')).data,{id:video,alternatives:['another_id2'],candidates:suggestions});
  assert.deepEqual((await get(base+','+video+'&details=1')).data,{id:'another_id2',candidates:suggestions.slice(1)});
  assert.deepEqual((await get(base)).data,{id:video,alternatives:['another_id2']});
  assert.equal(calls.length,2);
});

test('Una reedición sin video reproduce el original y respeta los descartes',async t=>{
  const {get}=await mock(t,[new Response(null,{status:429})]);
  const base='?'+new URLSearchParams({artist:'Thornhill',title:'Arkangel (2024 Remaster)'});
  const {data}=await get(base+'&details=1&exclude=ew04Md9YUvk');
  assert.deepEqual(data,{id:'87DbU_dHJTg',candidates:[{id:'87DbU_dHJTg',title:'Arkangel (2024 Remaster)',channel:''}]});
  assert.equal((await get(base)).data.id,'ew04Md9YUvk');
  assert.deepEqual((await get('?artist=Other&title=Arkangel+%28Live%29&details=1')).data,{id:null});
  assert.equal((await get('?artist=Thornhill&title=Arkangel+Live&details=1')).data.id,'ew04Md9YUvk');
});

test('Las alternativas de This Dream of You se identifican aun sin clave ni red',async t=>{
  const {get,calls}=await mock(t);
  const {data}=await get('?title=This+Dream+of+You&artist=Martin+Garrix&details=1');
  assert.deepEqual(data.candidates.map(x=>x.channel),['Martin Garrix - Topic','Colorave Records','WaveMusic']);
  assert.equal(data.candidates[0].id,data.id);
  assert.equal(calls.length,0);
});

const channel='UCEmpKqsVvBTVohFVV-JUZnw';
const artistIndex=(...rows)=>({results:{bindings:rows}});
const withChannel={channel:{value:channel}};
const entry=(id,title,owner=channel,type='watch?v=')=>'<entry><yt:videoId>'+id+'</yt:videoId>'+
  '<yt:channelId>'+owner+'</yt:channelId><title>'+title+'</title>'+
  '<link rel="alternate" href="https://www.youtube.com/'+type+id+'"/><author><name>Poom Music</name></author></entry>';
const poom='?artist=Poom&artistId=418130355&details=1&title=';
test('El canal de un artista resuelve varias pistas sin catálogo y prioriza el título breve',async t=>{
  const first='58viYVe--2k',second='P9aDibfo7_E';
  const feed='<feed>'+entry('invalid1234','Poom - Toi et Moi (Visualizer)',channel,'shorts/')+
    entry('wrongOwner1','Poom - Toi et Moi','UC'+'a'.repeat(22))+
    entry('reaction123','Poom - Toi et Moi (reaction)')+
    entry('other_song1','Poom - Toi et Moi Toujours')+
    entry('bad','Poom - Toi et Moi')+entry(first,'Poom - Toi et Moi (Official video)')+
    entry(first,'Toi et Moi')+entry(video,'Toi et Moi (Official Audio)')+
    entry(second,'Poom − Adagio (Official Video)')+'</feed>';
  const {get,calls}=await mock(t,[artistIndex({channel:{value:'https://example.org'}},withChannel),new Response(feed)]);
  const [a,b]=await Promise.all([get(poom+'Toi+et+Moi'),get(poom+'Adagio')]);
  assert.deepEqual(a.data,{id:video,alternatives:[first],candidates:[
    {id:video,title:'Toi et Moi (Official Audio)',channel:'Poom Music'},
    {id:first,title:'Poom - Toi et Moi (Official video)',channel:'Poom Music'}]});
  assert.equal(b.data.id,second);
  assert.equal((await get(poom+'Toi+et+Moi&exclude='+first)).data.id,video);
  assert.equal(calls.length,2);
  assert.equal(calls[0].url.origin,'https://query.wikidata.org');
  assert.match(calls[0].url.searchParams.get('query'),/wdt:P2850 "418130355"/);
  assert.equal(calls[1].url.href,'https://www.youtube.com/feeds/videos.xml?channel_id='+channel);
  assert(calls.every(c=>c.options.redirect==='error'&&c.options.signal));
});

test('Una canción antigua con enlace directo omite el feed y descarta títulos e IDs no válidos',async t=>{
  const {get,calls}=await mock(t,[artistIndex(withChannel,
    {name:{value:'Adagio (Live)'},video:{value:'other_song1'}},
    {name:{value:'Adagio'},video:{value:'https://example.org'}},
    {name:{value:'Adagio'},video:{value:video}})]);
  assert.deepEqual((await get(poom+'Adagio')).data,{id:'other_song1',alternatives:[video],candidates:[{id:'other_song1',title:'Adagio (Live)',channel:''},{id:video,title:'Adagio',channel:''}]});
  assert.equal(calls.length,1);
});

test('El artista de una ficha verificada de MusicBrainz permite buscar su canal',async t=>{
  const artistMbid='ce6f348b-42d5-4e3b-b5ef-41ed82112812';
  const {get,calls}=await mock(t,[
    {id:mbid,title:'Adagio','artist-credit':[{name:'Poom',artist:{id:artistMbid}}]},
    {recordings:[]},artistIndex(withChannel),new Response(entry(video,'Poom - Adagio'))]);
  const {data}=await get('?artist=Poom&title=Adagio&mbid='+mbid);
  assert.equal(data.id,video);
  assert(calls[2].url.searchParams.get('query').includes('wdt:P434 "'+artistMbid+'"'));
});

test('Un índice no disponible no impide obtener el enlace de otra fuente',async t=>{
  const {get,calls}=await mock(t,[new Response(null,{status:429}),{recordings:[]},
    {track:[{strArtist:'Poom',strTrack:'Adagio',strMusicVid:'https://youtu.be/'+video}]}]);
  assert.equal((await get(poom+'Adagio')).data.id,video);
  assert.equal(calls.length,3);
  for(const value of ['0','-123','null','12%22a','1&artistId=2','1234567890123456'])
    assert.equal((await get(query+'&artistId='+value)).statusCode,400);
  assert.equal(calls.length,3);
});

test('La búsqueda de YouTube conserva prioridad y comparte cuota aunque cambie el identificador del artista',async t=>{
  const {get,calls}=await mock(t,[{items:[item('Toi et Moi','Poom')]},{items:[playable(video)]}],'test');
  assert.equal((await get(poom+'Toi+et+Moi')).data.id,video);
  assert.equal((await get('?artist=Poom&title=Toi+et+Moi')).data.id,video);
  assert.equal(calls.length,2);
  assert(calls.every(c=>c.url.origin==='https://www.googleapis.com'));
});

test('Acepta acentos, palabras invertidas y errores tipográficos en un catálogo público sin clave',async t=>{
 const {get}=await mock(t,[{recordings:[]},{track:[
  {strArtist:'Mi banda',strTrack:'Mi secreot canción',strMusicVid:'https://youtu.be/'+video},
  {strArtist:'Mi banda',strTrack:'Canción mi secreto (en vivo)',strMusicVid:'https://youtu.be/also_valid1'},
  {strArtist:'Otra banda',strTrack:'Mi canción secreto',strMusicVid:'https://youtu.be/another_id2'}
 ]}]);
 assert.deepEqual((await get('?artist=Mi+banda&title=Mi+cancion+secreto')).data,{id:video,alternatives:['also_valid1']});
});

test('La búsqueda pública prioriza una coincidencia del catálogo y conserva el orden entre empates',async t=>{
  const render=id=>({videoRenderer:{videoId:id,title:{runs:[{text:'Versión '},{text:'en vivo'}]},ownerText:{simpleText:'Otra cuenta'}}});
  const contents=[{adSlotRenderer:{}},render(video),render(video),render('987654321ab')];
  const main={sectionListRenderer:{contents:[{itemSectionRenderer:{contents}}]}};
  const page={contents:{twoColumnSearchResultsRenderer:{primaryContents:main}}};
  const {get,calls}=await mock(t,[new Response('<script>var ytInitialData = '+JSON.stringify(page)+';</script>')]);
  const params='?artist=Capinera&title=Il+volo&details=1&search=1';
  const {data}=await get(params);
  assert.equal(calls[0].url.searchParams.get('search_query'),'Il volo Capinera');
  assert.equal(data.id,'CtAsw1pXWBw');
  assert.equal(data.candidates[1].title,'Versión en vivo');
  assert.deepEqual(data.alternatives,[video,'987654321ab']);
  assert.equal((await get(params+'&exclude='+video+',CtAsw1pXWBw')).data.id,'987654321ab');
  assert.equal(calls.length,1);
});

test('La búsqueda pública compara el título breve antes de limitar la lista a diez videos',async t=>{
  const render=(videoId,title)=>({videoRenderer:{videoId,title:{simpleText:title},ownerText:{simpleText:'Drake'}}});
  const contents=Array.from({length:10},(_,i)=>render('video_0000'+i,'Drake - Make Them Cry (Official Audio)'));
  contents.unshift(render('other_song1','Make Them Pay'));
  contents.push(render(video,'Make Them Cry'));
  const main={sectionListRenderer:{contents:[{itemSectionRenderer:{contents}}]}};
  const page={contents:{twoColumnSearchResultsRenderer:{primaryContents:main}}};
  const {get,calls}=await mock(t,[new Response('<script>var ytInitialData = '+JSON.stringify(page)+';</script>')]);
  const params='?artist=Drake&title=Make+Them+Cry&details=1&search=1';
  const {data}=await get(params);
  assert.equal(data.id,video);
  assert.equal(data.candidates.length,10);
  assert.deepEqual(data.candidates.map(row=>row.id),[video,...data.alternatives]);
  assert.equal((await get(params+'&exclude='+video)).data.id,'video_00000');
  assert.equal(calls.length,1);
});

test('Il volo sigue disponible si la búsqueda pública falla',async t=>{
  const {get}=await mock(t,[new Response('',{status:403})]);
  assert.equal((await get('?artist=Capinera&title=Il+volo&details=1&search=1')).data.id,'CtAsw1pXWBw');
});
