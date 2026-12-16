import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import youtube from '../api/youtube.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const id='PL1234567890';
async function call(query){
 const res={setHeader(){},end(body){this.data=JSON.parse(body)}};
 await youtube({method:'GET',url:'/api/youtube?'+query},res);
 return res;
}
test('YouTube pagination, video order and omissions',async t=>{
 const old=process.env.SONEXO_YOUTUBE_API_KEY;
 t.after(()=>{if(old===undefined)delete process.env.SONEXO_YOUTUBE_API_KEY;else process.env.SONEXO_YOUTUBE_API_KEY=old});
 process.env.SONEXO_YOUTUBE_API_KEY='fixture';
 const video=n=>({snippet:{title:'Track '+n,videoOwnerChannelTitle:'Artist',resourceId:{videoId:String(n).padStart(11,'0')}}});
 const mock=t.mock.method(globalThis,'fetch',async url=>{
  const params=new URL(url).searchParams;
  assert.equal(params.get('playlistId'),id);
  const second=params.get('pageToken')==='next';
  return Response.json({items:second?[video(1),video(2)]:[video(1),{}],nextPageToken:'next'});
 });
 assert.equal((await call('playlist=bad')).statusCode,400);
 assert.equal((await call('playlist='+id+'&artist=a')).statusCode,400);
 assert.equal(mock.mock.callCount(),0);
 const result=await call('playlist='+id);
 assert.equal(result.statusCode,200);
 assert.equal(result.data.partial,true);
 assert.deepEqual(result.data.videos.map(v=>v.title),['Track 1','Track 2']);
 assert.equal(mock.mock.callCount(),2);
 delete process.env.SONEXO_YOUTUBE_API_KEY;
 const row={playlistVideoRenderer:{videoId:'abcdefghijk',title:{simpleText:'One'},shortBylineText:{runs:[{text:'Artist'}]}}};
 const contents=[{playlistVideoListRenderer:{contents:[row,{continuationItemRenderer:{}}]}}];
 const sectionListRenderer={contents:[{itemSectionRenderer:{contents}}]};
 const tabs=[{tabRenderer:{content:{sectionListRenderer}}}];
 const page={contents:{twoColumnBrowseResultsRenderer:{tabs}}};
 mock.mock.mockImplementation(async()=>new Response('<script>var ytInitialData = '+JSON.stringify(page)+';</script>'));
 const fallback=await call('playlist='+id);
 assert.equal(fallback.data.videos[0].title,'One');
 assert.equal(fallback.data.partial,true);
 const mobile={contents:{singleColumnBrowseResultsRenderer:{tabs:[{tabRenderer:{content:row}}]}}};
 mock.mock.mockImplementation(async()=>new Response('<script>var ytInitialData = '+JSON.stringify(mobile)+';</script>'));
 assert.equal((await call('playlist='+id)).data.videos[0].id,'abcdefghijk');
 mock.mock.mockImplementation(async url=>new Response(url.includes('/feeds/')?
  '<feed><entry><yt:videoId>abcdefghijk</yt:videoId><title>A &amp; B</title><author><name>Artist</name></author></entry></feed>':'<html></html>'));
 const feed=await call('playlist='+id);
 assert.equal(feed.data.videos[0].title,'A & B');
 assert.equal(feed.data.partial,true);
});

test('Playlist songs are distinct planets and recommendations exclude all centers',()=>{
 const search=read('src/features/search/search.js');
 const engine=read('build.mjs').split('export const engineFiles = [')[1].split('];')[0];
 const source=[read('src/core/orbit.js').replace('export function','function'),
  ...Array.from(engine.matchAll(/'([^']+)'/g),m=>read('src/'+m[1])),
  read('src/features/search/local.js'),search.slice(search.indexOf('function youtubePlaylistLink'),search.indexOf('function playlistPrompt')),
  '({youtubePlaylistLink,playlistTracks,orbitGroups,orbitSongSystems,keyOf,orbitBonds})'].join('\n');
 const api=runInNewContext(source,{URL,SEED:JSON.parse(read('src/data/catalog.json')),matchMedia:()=>({matches:false})});
 for(const host of ['www.youtube.com','music.youtube.com','youtu.be']){
  assert.equal(api.youtubePlaylistLink('https://'+host+'/watch?v=abc&list='+id+'&si=secret').id,id);
 }
 assert.equal(api.youtubePlaylistLink('https://youtube.com.example.org/?list='+id),null);
 const seed='3C6avhvxXI4';
 const url='www.youtube.com/watch?v='+seed+'&list=RDMM&start_radio=1';
 for(const link of [url,'https://'+url,'https://'+url.replaceAll('&','\\&'),
    url.replace('www.','m.'),url.replace('www.','music.'),'https://youtu.be/'+seed+'?list=RDMM']){
  assert.deepEqual({...api.youtubePlaylistLink(link)},{id:'RDMM',seed});
 }
 assert.deepEqual({...api.youtubePlaylistLink('https://youtube.com/playlist?list=RD'+seed)},{id:'RD'+seed,seed});
 for(const link of ['youtube.com/playlist?list=RDMM',url+'&v='+seed,url+'&list=RDMM',url.replace(seed,'bad'),url.replace('youtube.com','youtube.com.evil.test')]){
  assert.equal(api.youtubePlaylistLink(link),null);
 }
 const [realSeed]=api.playlistTracks([{id:seed,title:'La honda (Official Lyrics) |  Envueltos en su presencia',channel:'Envueltos en Su Presencia'}]);
 assert.equal(realSeed.title,'La honda');
 assert.equal(realSeed.artist,'Envueltos en Su Presencia');
 const songs=api.playlistTracks(['Let It Happen','Let It Happen (Official Audio)','The Less I Know The Better','New Artist - New Song'].map((title,i)=>({title,channel:'Tame Impala - Topic',id:'0000000000'+i})));
 assert.equal(songs.length,3);
 assert.equal(songs[0].playlistVideo,'00000000000');
 assert.equal(songs[2].artist,'New Artist');
 const groups=api.orbitGroups('songs',songs.map(v=>({key:api.keyOf(v),v,imported:true,score:3})));
 assert.ok(api.orbitBonds(groups).length);
 const systems=api.orbitSongSystems(groups);
 assert.ok(systems.get(0).near.length);
 for(const {near,outer} of systems.values())for(const moon of [...near,...outer])assert.ok(!groups.some(g=>g.key===moon.key));
});

test('Import sends only the playlist ID and ignores stale results',async()=>{
 const search=read('src/features/search/search.js');
 const control={},opened=[],requests=[];
 let resolve;
 const context={
  job:1,$:()=>control,tr:es=>es,display(){},notify(){},
  playlistTracks:videos=>videos,
  myOrbit:{importPlaylist:songs=>opened.push(songs)},
  jsonGet:url=>{requests.push(url);return new Promise(done=>{resolve=done})}
 };
 const prompt=runInNewContext(search.slice(search.indexOf('function playlistPrompt'),search.indexOf('function search(force'))+';playlistPrompt',context);
 prompt({id},1);
 const first=control.onclick();
 context.job++;
 resolve({videos:['stale']});
 await first;
 assert.deepEqual(opened,[]);
 prompt({id},2);
 const next=control.onclick();
 resolve({videos:['active']});
 await next;
 assert.deepEqual(opened,[['active']]);
 assert.ok(requests.every(url=>url==='/api/youtube?playlist='+id));
});

test('Import panel validates links, retries, prevents double submits and ignores a closed panel',async()=>{
 const search=read('src/features/search/search.js');
 const controls={playlistUrl:{focus(){},select(){},setAttribute(){},removeAttribute(){}},
  createPlaylistGalaxy:{},playlistStatus:{},playlistImportForm:{}};
 const input=controls.playlistUrl,opened=[],requests=[];
 let resolve,reject;
 const context={URL,$:key=>controls[key],panelVersion:0,ic:()=>'',tr:es=>es,notify(){},
  showPanel:()=>++context.panelVersion,playlistTracks:videos=>videos,
  myOrbit:{importPlaylist:songs=>opened.push(songs)},
  jsonGet:url=>{requests.push(url);return new Promise((ok,fail)=>{resolve=ok;reject=fail})}};
 const show=runInNewContext(search.slice(search.indexOf('function youtubePlaylistLink'),search.indexOf('function playlistTracks'))+
  search.slice(search.indexOf('async function importYouTubePlaylist'),search.indexOf('function search(force'))+';showPlaylistImport',context);
 const submit=()=>controls.playlistImportForm.onsubmit({preventDefault(){}});
 show();
 input.value='https://example.org/?list='+id;
 submit();
 assert.equal(requests.length,0);
 assert.match(controls.playlistStatus.textContent,/list=/);
 input.value='https://music.youtube.com/playlist?list='+id+'&si=secret';
 input.oninput();
 const failed=submit();
 submit();
 assert.deepEqual(requests,['/api/youtube?playlist='+id]);
 reject(Error('HTTP 404'));
 await failed;
 assert.equal(input.readOnly,false);
 assert.match(controls.playlistStatus.textContent,/accesibles/);
 const stale=submit();
 context.panelVersion++;
 resolve({videos:['old']});
 await stale;
 assert.deepEqual(opened,[]);
 controls.createPlaylistGalaxy={};
 show();
 const next=submit();
 resolve({videos:['new']});
 await next;
 assert.deepEqual(opened,[['new']]);
});


test('Mix imports only the visible watch queue and falls back to verified seed metadata',async t=>{
 const seed='3C6avhvxXI4',second='abcdefghijk',query='playlist=RDMM&seed='+seed;
 const row=id=>({playlistPanelVideoRenderer:{videoId:id,title:{simpleText:'Song '+id},longBylineText:{runs:[{text:'Artist'}]}}});
 const contents=[row(seed),row(seed),{playlistPanelVideoWrapperRenderer:{primaryRenderer:row(second)}}];
 const main={twoColumnWatchNextResults:{playlist:{playlist:{contents}},secondaryResults:row('xxxxxxxxxxx')}};
 const mock=t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url,'https://www.youtube.com/watch?v='+seed+'&list=RDMM&start_radio=1');
  return new Response('<script>var ytInitialData = '+JSON.stringify({contents:main})+';</script>');
 });
 for(const invalid of ['playlist=RDMM','playlist='+id+'&seed='+seed,query+'&seed='+seed,query+'&si=extra','playlist=RDMM&seed=short']){
  assert.equal((await call(invalid)).statusCode,400);
 }
 assert.equal(mock.mock.callCount(),0);
 const mix=await call(query);
 assert.equal(mix.statusCode,200);
 assert.deepEqual(mix.data.videos.map(v=>v.id),[seed,second]);
 assert.equal(mix.data.partial,true);
 mock.mock.mockImplementation(async url=>{
  const panel=new URL(url).searchParams.get('list')==='RD'+seed?contents:[row(seed)];
  const data={contents:{twoColumnWatchNextResults:{playlist:{playlist:{contents:panel}}}}};
  return new Response('<script>var ytInitialData = '+JSON.stringify(data)+';</script>');
 });
 const radio=await call(query);
 assert.equal(radio.data.publicRadio,true);
 assert.deepEqual(radio.data.videos.map(v=>v.id),[seed,second]);
 mock.mock.mockImplementation(async url=>{
  if(!url.startsWith('https://noembed.com/embed?'))return new Response('',{status:403});
  assert.equal(new URL(url).searchParams.get('url'),'https://www.youtube.com/watch?v='+seed);
  return Response.json({title:'Seed song',author_name:'Artist'});
 });
 const fallback=await call(query);
 assert.equal(fallback.statusCode,200);
 assert.equal(fallback.data.seedOnly,true);
 assert.deepEqual(fallback.data.videos,[{id:seed,title:'Seed song',channel:'Artist'}]);
 mock.mock.mockImplementation(async()=>Response.json({error:'unavailable'}));
 assert.equal((await call(query)).statusCode,404);
});

test('Mix opened from search sends both IDs and labels locally generated tracks',async()=>{
 const search=read('src/features/search/search.js');
 const control={},opened=[],requests=[];
 const first={title:'First',a:{origin:'catalog'}},neighbor={title:'Second'};
 const context={URL,job:1,$:()=>control,tr:es=>es,display(){},notify(){},
  jsonGet:async url=>{requests.push(url);return {seedOnly:true,videos:[first]}},
  playlistTracks:videos=>videos,related:seed=>{assert.equal(seed,first);return [{v:neighbor}]},
  myOrbit:{importPlaylist:(songs,source)=>opened.push({songs:[...songs],source})}};
 const code=search.slice(search.indexOf('function youtubePlaylistLink'),search.indexOf('function playlistTracks'))+
  search.slice(search.indexOf('function playlistPrompt'),search.indexOf('function showPlaylistImport'));
 runInNewContext(code+";playlistPrompt(youtubePlaylistLink('www.youtube.com/watch?v=3C6avhvxXI4&list=RDMM&start_radio=1'),1)",context);
 await control.onclick();
 assert.deepEqual(requests,['/api/youtube?playlist=RDMM&seed=3C6avhvxXI4']);
 assert.deepEqual(opened,[{songs:[first,neighbor],source:'sonexo'}]);
});
