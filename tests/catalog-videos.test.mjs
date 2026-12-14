import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {catalogVideoInfo,catalogVideos,videoIdentity} from '../src/data/youtube.js';

const albums=JSON.parse(readFileSync(new URL('../src/data/catalog.json',import.meta.url),'utf8'));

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
