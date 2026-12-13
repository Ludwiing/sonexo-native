import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = readFileSync(new URL('../src/core/versions.js', import.meta.url), 'utf8');
const {sameRecording, recordingKey} = Function(source + '\nreturn {sameRecording, recordingKey}')();
const song = (title, artist = 'Aventura', albumArtist = artist) =>
  ({title, t: title, artist, a: {artist: albumArtist, title: 'Mi álbum'}});

test('Las variantes de la misma canción comparten identidad sin cambiar el título', () => {
  const original = song('Obsesión');
  const versions = [
    'Obsesión (Live)', 'Obsesión - Live at Madison Square Garden, 2007',
    'Obsesion [En Vivo en Santo Domingo]', 'Obsesión — En directo',
    'Obsesión - Ao Vivo', 'Obsesión (Acústico)', 'Obsesión (Versión de estudio)',
    'Obsesión (Studio Version)', 'Obsesión (Demo)', 'Obsesión - Alternate Take 3',
    'Obsesión (English Remix)', 'Obsesión (Club Mix) [Clean]',
    'Obsesión - 2023 Remaster', 'Obsesión (Remastered 2020)',
    'Obsesión (Deluxe Edition)', 'OBSESIÓN (feat. Invitado) - Radio Edit',
    'Obsesión (con Ana) [Live from NYC]', 'Obsesión ft. Ana', 'Obsesión (with Ana)',
    'Obsesión Live at the Apollo', 'Obsesión - Live - Nueva York',
  ];
  for (const title of versions) {
    const other = song(title);
    assert(sameRecording(original, other), title);
    assert(sameRecording(other, original), title);
    assert.equal(other.title, title);
    assert.equal(recordingKey(original), recordingKey(other));
  }
});

test('Se aceptan invitados, pero no una versión de otro artista', () => {
  const base = song('Burbujas de Amor', 'Juan Luis Guerra');
  for (const artist of ['Juan Luis Guerra feat. Ana', 'Juan Luis Guerra y su Orquesta',
    'Juan Luis Guerra ft. Ana', 'Juan Luis Guerra & Ana']) {
    assert(sameRecording(base, song('Burbujas de Amor (Live)', artist, 'Juan Luis Guerra')), artist);
  }
  assert(sameRecording(base, song('Burbujas de Amor (feat. Ana)', 'Juan Luis Guerra & Ana')));
  assert(sameRecording(base, song('Burbujas de Amor - feat. Ana', 'Juan Luis Guerra & Ana')));
  assert(sameRecording(song('Thunder Road', 'Bruce Springsteen'),
    song('Thunder Road (Live)', 'Bruce Springsteen & The E Street Band')));
  assert(!sameRecording(base, song('Burbujas de Amor (En vivo)', 'Otro intérprete')));
  assert(!sameRecording(song('One', 'Earth, Wind & Fire'), song('One', 'Earth')));
});

test('No se pierden títulos distintos ni subtítulos narrativos', () => {
  for (const [a, b] of [
    ['Live Forever', 'Forever'], ['Live Forever', 'Live'], ['Long Live', 'Long'],
    ['9:15 (Nueve & Quince)', '9:15'], ['Sober II (Melodrama)', 'Sober II'],
    ['Song (Part 2)', 'Song'], ['Forever - Live Forever', 'Forever'],
    ['Song (Original Sin)', 'Song'], ['Song (Studio 54)', 'Song'],
    ['Let It Happen', 'Let It Be'], ['Obsesión', 'Obsesión II']
  ]) assert(!sameRecording(song(a), song(b)), a);
  assert(sameRecording(song('Live Forever'), song('Live Forever (Live at Wembley)')));
  assert(sameRecording(song('9:15 (Nueve & Quince)'), song('9:15 (Nueve & Quince) [Live]')));
});

test('Los datos incompletos y los álbumes no coinciden por accidente', () => {
  const album = {...song('Obsesión'), t: ''};
  assert.equal(recordingKey(album), '');
  for (const empty of [album, null, {}, {title: 'Obsesión'}, {artist: 'Aventura'}])
    assert(!sameRecording(empty, empty));
  assert(sameRecording(song('Obsesión'), {title: 'Obsesión', a: {artist: 'Aventura'}}));
});
