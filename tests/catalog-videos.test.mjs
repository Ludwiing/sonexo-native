import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {catalogVideoInfo,catalogVideos,orderVideoCandidates,videoIdentity} from '../src/data/youtube.js';

const albums=JSON.parse(readFileSync(new URL('../src/data/catalog.json',import.meta.url),'utf8'));

test('La edición solicitada y las palabras del título se respetan al comparar versiones',()=>{
  const song=videoIdentity('Banda','Live Forever (Remix)');
  const rows=[
    {title:'Live Forever',channel:'Banda'},
    {title:'Live Forever (Remix)',channel:'Otro grupo'},
    {title:'Live Forever (Remix) [Lyrics]',channel:'Banda'},
    {title:'Banda - Live Forever (Remix)',channel:'BandaVEVO'},
    {title:'Live Forever (Remix)',channel:'Banda - Topic'}
  ];
  assert.deepEqual(orderVideoCandidates(song,rows),[rows[4],rows[3],rows[2],rows[1],rows[0]]);
});

test('El canal del artista tiene prioridad, un video oficial acreditado precede a las letras y, entre terceros, las letras preceden a los títulos promocionales',()=>{
  const song=videoIdentity('Mi Banda','Señales');
  const plain={title:'Señales',channel:'Mi Banda - Topic'};
  const clip={title:'Mi Banda - Señales (Official Music Video)',channel:'Mi Banda'};
  for(const tag of ['Lyrics','LYRIC VIDEO','letra','Letras']){
    const lyric={title:'Mi Banda - Señales ('+tag+')',channel:'Canciones'};
    const remix={title:'Señales (Remix) '+tag,channel:'Mi Banda'};
    const wrong={title:'Mi Banda - Otro tema (Lyrics)',channel:'Mi Banda'};
    const rows=[clip,remix,wrong,lyric];
    assert.equal(orderVideoCandidates(song,rows)[0],clip);
    const label={...clip,channel:'Promociones'};
    assert.equal(orderVideoCandidates(song,[label,remix,wrong,lyric])[0],label);
    const promo={title:'Mi Banda - Señales (Estreno exclusivo)',channel:'Promociones'};
    assert.equal(orderVideoCandidates(song,[promo,remix,wrong,lyric])[0],lyric);
    assert.equal(orderVideoCandidates(song,[...rows,plain])[0],plain);
    assert.equal(rows[0],clip);
  }
});

test('Sin letras ni título breve se conserva el orden de la búsqueda',()=>{
  const song=videoIdentity('Mi Banda','Señales');
  const rows=[
    {title:'Mi Banda - Señales en concierto desde Madrid',channel:'Festival'},
    {title:'Señales (Cover)',channel:'Mi Banda'},
    {title:'Señales (Remix Lyrics)',channel:'Mi Banda'}
  ];
  assert.deepEqual(orderVideoCandidates(song,rows),rows);
  assert.deepEqual(orderVideoCandidates(song,[...rows].reverse()),[...rows].reverse());
});

test('Cada canción del catálogo local tiene videos de respaldo válidos y sin duplicados',()=>{
  for(const {artist,tracks} of albums){
    for(const title of tracks){
      const label=artist+' — '+title;
      const ids=catalogVideos(videoIdentity(artist,title));
      assert.ok(ids.length>0,label);
      assert.equal(new Set(ids).size,ids.length,label);
      for(const id of ids)assert.match(id,/^[a-zA-Z0-9_-]{11}$/,label);
    }
  }
});

test('This Dream of You conserva el orden de los videos de respaldo al quitar el sufijo Single',()=>{
  for(const title of ['This Dream of You','This Dream Of You - Single']){
    const ids=catalogVideos(videoIdentity('Martin Garrix',title));
    assert.deepEqual(ids.slice(0,2),['zzCGlkpn3Vc','e1wuXSQFbQ0']);
  }
  assert.deepEqual(catalogVideos(videoIdentity('Martin Garrix','This Dream of You (Remix)')),[]);
});

test('Las diez canciones de 2026 de Poom tienen el video oficial como primer respaldo',()=>{
  const tracks=['Timide','Sans Filtre','Imposteur','Carpe Diem','Comme un Homme',
    'Sexy','Se Taire','En Solo','Drifting',"Je t'aime encore"];
  for(const title of tracks){
    const [id]=catalogVideos(videoIdentity('Poom',title));
    assert.deepEqual(catalogVideoInfo.get(id),{title:'Poom - '+title+' (Visualizer)',channel:'Poom Music'},title);
  }
  const ids=catalogVideos(videoIdentity('POOM','Timide - Single'));
  assert.deepEqual(ids.slice(0,2),['iKEaHPCwT-Q','_g8WkBTsp_s']);
  assert.equal(catalogVideoInfo.get(ids[1]).channel,'WMG Radio');
  assert.deepEqual(catalogVideos(videoIdentity('GIMS','Timide')),[]);
  assert.deepEqual(catalogVideos(videoIdentity('Poom','Timide (KIRARA Remix)')),[]);
});
