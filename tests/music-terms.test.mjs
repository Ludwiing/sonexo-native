import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
const load=Function('tr',read('shared/music-terms.js')+'\nreturn musicTerm');

test('Cambiar de idioma traduce etiquetas y motivos sin cambiar los datos originales',()=>{
 let locale='es';
 const musicTerm=load((es,en)=>locale==='es'?es:en);
 const reasons=['letra · amor no correspondido','Misma progresión','Música navideña',
  'bajo melódico','perfil rítmico','escuchas en común','conexión de origen',
  'mismo álbum','misma tonalidad','118 BPM','ListenBrainz','__proto__','constructor'];
 assert.deepEqual(reasons.map(musicTerm),reasons);
 locale='en';
 assert.deepEqual(reasons.map(musicTerm),['lyrics · unrequited love','Same progression','Christmas music',
  'melodic bass','rhythmic profile','shared listening sessions','original connection',
  'same album','same key','118 BPM','ListenBrainz','__proto__','constructor']);
 assert.equal(musicTerm('Letra · Esperanza'),'Lyrics · Hope');
 assert.equal(musicTerm('pop latino'),'Latin pop');
 assert.equal(musicTerm('r&b'),'R&B');
 locale='es';
 assert.deepEqual(reasons.map(musicTerm),reasons);
});

test('Cada término del catálogo local tiene traducción o se usa igual en inglés',()=>{
 const musicTerm=load((es,en)=>en);
 const all=Function('SEED',['data/themes.js','data/seasonal.js','core/catalog.js'].map(read).join('\n')+`
  for(const a of seasonalTracks)addAlbum({...a,topicTrack:a.tracks[0]});
  return new Set(albums.flatMap(a=>[...a.tags,...musicalGenres(a),
   ...a.tracks.flatMap(t=>[...lyricalThemes(a,t),...item(a,t).profile])]));
 `)(JSON.parse(read('data/catalog.json')));
 const shared=new Set(['art rock','bachata','blues rock','britpop','country','dance pop','disco',
  'dream pop','electropop','experimental','flamenco','funk','hip hop','house','humor','indie pop',
  'indie rock','lo-fi','merengue','metalcore','new wave','rap','nostalgia','piano','pop','pop rock','post punk',
  'rock','rock and roll','rockabilly','salsa','shoegaze','soul','synth pop','tropical']);
 assert.deepEqual([...all].filter(term=>!shared.has(term)&&musicTerm(term)===term),[]);
});
