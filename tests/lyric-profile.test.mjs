import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Frases artificiales de prueba. No se usan textos de canciones.
function setup(){
 const read=name=>readFileSync(new URL('../src/core/'+name+'.js',import.meta.url),'utf8');
 return Function(read('versions')+'\n'+read('lyric-profile')+
  '\nreturn {registerLyrics,lyricLanguage,compareLyrics,lyricRevision}')();
}
const song=(t,artist='Prueba')=>({artist,t});
const a=song('Suite uno'),b=song('Suite dos'),c=song('Suite tres');
const en='The meadow was empty when we visited the river.\nOur boat was on the river while the rain stopped.\nThe meadow was empty when we visited the river.';
const es='El río que cruza mi ciudad tiene agua clara.\nCuando cayó la lluvia, los vecinos abrieron sus paraguas.\nEl río que cruza mi ciudad tiene agua clara.';
const pa='Sade pind vich ik dukaan ae.\nMainu othe mere yaar naal gall karni ae.';

test('La detección usa el texto, incluso en punjabí transliterado, e ignora el título y las etiquetas',()=>{
 const {registerLyrics,lyricLanguage}=setup();
 for(const [i,[title,text,lang]] of [
  ['Título español',en,'en'],['English title',es,'es'],['English title',pa,'pa'],
  ['English title','ਇਸ ਕਿਤਾਬ ਵਿੱਚ ਪੰਜਾਬੀ ਦੇ ਬਹੁਤ ਸਾਰੇ ਅੱਖਰ ਹਨ','pa'],
  ['Pronombres compartidos','mera tera tere mere wahan sab hai',''],
  ['Sin pistas','[The only one with you]\nSolvent particle willow glass paper library mango',''],
  ['Coro','you you you you you you you you',''],
  ['Coro mixto','Our box was under the window when we left.\nEl tren que pasa por mi casa nunca se va.',''],
  ['Préstamo','The river. '+('Construire lentement plusieurs lanternes blanches. '.repeat(10)),'']
 ].entries()){
  const v=song(title,'Prueba '+i);
  registerLyrics(v,text);
  assert.equal(lyricLanguage(v),lang,title);
 }
});
test('La revisión y la identidad protegen ediciones remasterizadas, traducciones e instrumentales',()=>{
 const {registerLyrics,lyricLanguage,compareLyrics,lyricRevision}=setup();
 assert.equal(lyricRevision(),0);
 assert.equal(compareLyrics(a,b),null);
 assert.equal(registerLyrics({...a,t:''},en),false);
 assert.equal(registerLyrics(null,en),false);
 assert.equal(registerLyrics(a,'[Chorus]'),false);
 assert.equal(registerLyrics(a,en),true);
 assert.equal(lyricRevision(),1);
 const edition=song('Suite uno (Remastered)');
 assert.equal(lyricLanguage(edition),'en');
 assert.equal(lyricLanguage(song(a.t,'Otro')),'');
 assert.equal(registerLyrics(edition,en.toUpperCase()),false);
 assert.equal(registerLyrics(edition,'[00:21.05]'+en),false);
 assert.equal(registerLyrics(a,'  '),false);
 assert.equal(lyricRevision(),1);
 const piano=song('Suite uno (Instrumental)'),translation=song('Suite uno (Spanish Version)');
 assert.equal(registerLyrics(piano,'',true),true);
 assert.equal(registerLyrics(piano,'',true),false);
 assert.equal(registerLyrics(translation,es),true);
 assert.equal(lyricLanguage(a),'en');
 assert.equal(lyricLanguage(translation),'es');
 assert.equal(lyricLanguage(piano),'zxx');
 assert.equal(compareLyrics(a,piano),null);
 assert.equal(lyricRevision(),3);
 assert.equal(registerLyrics(a,pa),true);
 assert.equal(lyricLanguage(edition),'pa');
 assert.equal(lyricRevision(),4);
});
test('El tema común cruza idiomas y tiene más peso que compartir idioma y estructura',()=>{
 const {registerLyrics,compareLyrics}=setup();
 registerLyrics(a,en);registerLyrics(b,es);
 registerLyrics(c,'The camera was fixed when we visited the streets.\nOur truck was in the city while the car stopped.\nThe camera was fixed when we visited the streets.');
 const similar=compareLyrics(a,b),other=compareLyrics(a,c);
 assert.ok(similar>.4&&similar<1);
 assert.ok(other>=0&&other<.4);
 assert.equal(compareLyrics(b,a),similar);
 assert.ok(compareLyrics(a,a)>.999);
 assert.equal(compareLyrics(a,song('Pista desconocida')),null);
});
test('El fraseo y los versos repetidos matizan la coincidencia de vocabulario sin fabricar enlaces',()=>{
 const {registerLyrics,compareLyrics}=setup();
 registerLyrics(a,'violeta marfil nogal\námbar pizarra coral\nvioleta marfil nogal\námbar pizarra coral');
 registerLyrics(b,'Violeta, marfil nogal!\nÁmbar pizarra coral\nVioleta marfil nogal\nÁmbar pizarra coral');
 registerLyrics(c,'nogal violeta coral marfil\npizarra coral ámbar nogal\námbar marfil pizarra violeta');
 assert.ok(compareLyrics(a,b)>.999);
 assert.ok(compareLyrics(a,c)<compareLyrics(a,b));
 registerLyrics(c,'girasol linterna granate\nciprés monumento carbón\ngirasol linterna granate\nciprés monumento carbón');
 assert.ok(compareLyrics(a,c)<.4);
});
test('La caché de perfiles tiene un límite y retiene las incorporaciones recientes',()=>{
 const {registerLyrics,lyricLanguage,lyricRevision}=setup();
 for(let i=0;i<129;i++)registerLyrics(song('Pista '+i),en);
 assert.equal(lyricLanguage(song('Pista 0')),'');
 assert.equal(lyricLanguage(song('Pista 128')),'en');
 assert.equal(lyricRevision(),129);
});
