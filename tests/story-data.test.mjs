import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineFiles} from '../build.mjs';
import {localizedModule} from './localized-module.mjs';

const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
function setup(language='es'){
 const source=[...engineFiles,'shared/ui.js','shared/artwork.js','features/playlist/mix.js',
  'features/library/galaxies.js','features/share/story-data.js'].map(read).join('\n');
 return localizedModule({language},'SEED','matchMedia',[source,
  read('core/orbit.js').replace('export function','function'),
  'return {storyData,related,item,match,orbitRanking,orbitGroups,songs:SEED.map(a=>item(a,a.tracks[0]))}'
 ].join('\n'))(JSON.parse(read('data/catalog.json')),()=>({matches:false}));
}

test('La historia conserva el centro y la estrella del mapa, sin alterar el orden de reproducción',()=>{
 const {storyData,related,songs,match}=setup();
 const root=songs[0],edges=related(root),original=edges.slice();
 const story=storyData.galaxy(root,edges,{lead:3});
 assert.equal(story.kind,'galaxy');
 assert.equal(story.title,root.title);
 assert.equal(story.subtitle,root.artist);
 assert.equal(story.center.seedId,root.a.id);
 assert.equal(story.center.art[0],root.a.cover);
 assert.equal(story.items.length,8);
 assert.deepEqual(story.highlights,story.items.slice(0,3));
 assert.equal(story.highlights[0].title,edges[2].v.title);
 assert.equal(story.highlights[0].percent,match(root,edges[2].v,true).percent);
 assert.equal(story.items.filter(p=>p.lead).length,1);
 assert.equal(story.stats[0],'8 conexiones');
 assert.deepEqual(edges,original);
});

test('La afinidad usa la escala del proveedor y excluye versiones repetidas y orígenes sin vínculo',()=>{
 const {storyData,songs:[root,a,b,c],match}=setup('en');
 const story=storyData.galaxy(root,[{v:root,score:500},{v:b,score:0,origin:true,linked:false},
  {v:a,score:.857,seedBpm:120},{v:a,score:.8,seedBpm:120},{v:c,score:20,depth:1}]);
 assert.equal(story.heading,'Acoustic affinity');
 assert.equal(story.stats[0],'1 connection');
 assert.deepEqual(story.highlights.map(p=>p.percent),[86]);
 assert.equal(story.items.length,2);
 assert.equal(story.items[1].linked,false);
 assert.equal(story.items[1].percent,null);
 const local=storyData.galaxy(root,[{v:b,score:500,reasons:['ListenBrainz']}]);
 assert.equal(local.highlights[0].percent,match(root,b,true).percent);
 assert.deepEqual(storyData.galaxy(root,[]).highlights,[]);
});

test('Un título sin portada ni evidencia musical no recibe una afinidad inventada',()=>{
 const {storyData,item}=setup();
 const song=title=>item({id:title,title,artist:'Grupo',tracks:[title],tags:[],cover:'data:text/plain,privado'},title);
 const story=storyData.galaxy(song('Luna'),[{v:song('Sol'),score:1800}]);
 assert.deepEqual(story.center.art,[]);
 assert.deepEqual(story.items[0].art,[]);
 assert.equal(story.items[0].percent,null);
 assert.deepEqual(story.stats,['1 conexión','1 artista']);
});

test('Mi Órbita conserva el orden y el total completo sin divulgar registros de actividad',()=>{
 const {storyData,songs,orbitRanking,orbitGroups}=setup();
 const ranked=orbitRanking([],songs.slice(0,12));
 Object.assign(ranked[0],{plays:124,searches:88,key:'private',liked:true});
 const groups=orbitGroups('songs',ranked);
 const story=storyData.orbit('songs',groups,ranked);
 assert.equal(story.title,'Mi Órbita');
 assert.equal(story.center,null);
 assert.equal(story.stats[0],'12 canciones');
 assert.equal(story.items.length,8);
 assert.deepEqual(story.highlights.map(p=>p.title),groups.slice(0,3).map(g=>g.name));
 assert.ok(story.items.every(p=>p.percent===null&&p.art.length<=2));
 assert.doesNotMatch(JSON.stringify(story),/plays|searches|private|liked|bookmark|members|score/);
 assert.equal(storyData.orbit('songs',[],[]),null);
});

test('Las pestañas personales muestran sus propios grupos, incluso con un único álbum guardado',()=>{
 const {storyData,songs,item,orbitRanking,orbitGroups}=setup('en');
 const album=item(songs[0].a);
 const story=storyData.orbit('albums',orbitGroups('albums',[],[album]),[]);
 assert.equal(story.subtitle,'1 album · 1 artist');
 assert.equal(story.highlights[0].title,album.title);
 const ranked=orbitRanking([],songs.slice(0,2));
 for(const kind of ['artists','genres']){
  const groups=orbitGroups(kind,ranked);
  const data=storyData.orbit(kind,groups,ranked);
  assert.equal(data.title,'My Orbit');
  assert.equal(data.stats[1],'2 songs');
  assert.equal(data.items[0].title,groups[0].name);
  assert.equal(data.items[0].artist,groups[0].members.length===1?'1 song':'2 songs');
 }
});
