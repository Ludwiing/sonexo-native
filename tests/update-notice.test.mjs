import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compile} from '../build.mjs';

const source=readFileSync(new URL('../src/shared/update-notice.js',import.meta.url),'utf8');

test('La versión pública identifica el HTML compilado con las URL de JS y CSS',()=>{
 const files=compile();
 const version=files['version.txt'];
 assert.match(version,/^[a-f0-9]{12}$/);
 const tag=`\n    <meta name="sonexo-version" content="${version}">`;
 const html=files['index.html'];
 assert.ok(html.includes(tag));
 assert.equal(createHash('sha256').update(html.replace(tag,'')).digest('hex').slice(0,12),version);
 assert.ok(files['assets/sonexo.js'].indexOf(source)>files['assets/sonexo.js'].indexOf('tvSession.receive();'));
});

function setup(){
 const events={},elements={updateNotice:{hidden:true},updateLater:{},updateNow:{},live:{},
  updateTitle:{textContent:'Actualización disponible'},updateMessage:{textContent:'Recarga la página.'}};
 const state={now:0,current:'123456789abc',version:'123456789abc',requests:[],reloads:0,ok:true};
 const addEventListener=(name,fn)=>{events[name]=fn};
 const env={
  $:id=>elements[id],window:{addEventListener},navigator:{onLine:true},
  document:{addEventListener,hidden:false,querySelector:()=>({content:state.current})},
  location:{reload(){state.reloads++}},Date:{now:()=>state.now},
  setInterval(fn,ms){events.tick=()=>{state.now+=ms;return fn()}},
  fetch:async(url,options)=>{
   state.requests.push({url,options});
   if(state.error)throw Error('Sin red');
   return {ok:state.ok,text:async()=>state.version};
  }
 };
 Function(...Object.keys(env),source)(...Object.values(env));
 return {events,elements,state,env,notice:elements.updateNotice};
}

test('Solo una versión distinta y válida permite recargar y se respeta Más tarde',async()=>{
 const {events,elements,state,notice}=setup();
 await events.tick();
 assert.equal(state.requests[0].url,'/version.txt');
 assert.equal(state.requests[0].options.cache,'no-store');
 assert.equal(notice.hidden,true);
 state.version='abcdef012345';
 await events.tick();
 assert.equal(notice.hidden,false);
 assert.match(elements.live.textContent,/Actualización disponible/);
 elements.updateLater.onclick();
 for(let i=0;i<14;i++)await events.tick();
 assert.equal(notice.hidden,true);
 await events.tick();
 assert.equal(notice.hidden,false);
 elements.updateLater.onclick();
 state.version='abcdef012346';
 await events.tick();
 assert.equal(notice.hidden,false);
 assert.equal(state.reloads,0);
 elements.updateNow.onclick();
 assert.equal(state.reloads,1);
 state.version=state.current;
 await events.tick();
 assert.equal(notice.hidden,true);
});

test('Ignora errores, pausas en segundo plano y comprobaciones simultáneas',async()=>{
 const {events,env,state,notice}=setup();
 env.document.hidden=true;
 await events.tick();
 env.document.hidden=false;
 env.navigator.onLine=false;
 await events.visibilitychange();
 assert.equal(state.requests.length,0);
 env.navigator.onLine=true;
 state.version='<html>Portal</html>';
 await Promise.all([events.online(),events.visibilitychange(),events.pageshow({persisted:true})]);
 assert.equal(state.requests.length,1);
 assert.equal(notice.hidden,true);
 state.version='aabbccddeeff';
 state.ok=false;
 await events.tick();
 assert.equal(notice.hidden,true);
 state.ok=true;
 state.error=true;
 await events.tick();
 assert.equal(notice.hidden,true);
 state.error=false;
 state.now+=20_000;
 await events.visibilitychange();
 assert.equal(notice.hidden,false);
 events.offline();
 assert.equal(notice.hidden,true);
 await events.online();
 assert.equal(notice.hidden,false);
});
