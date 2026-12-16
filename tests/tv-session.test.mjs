import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');

test('El receptor se inicia sin cargar ni reproducir la sesión local',()=>{
 const events=[];
 Function('location','indexRelatedReleases','tvSession',read('main.js'))({pathname:'/tv'},()=>{},{
  receive(){events.push('tv')}
 });
 assert.deepEqual(events,['tv']);
});
function setup(){
 const el={},calls=[],messages=[];
 for(const id of ['playerCast','tvPair','tvPin','tvStatus','tvConnect'])el[id]={setAttribute(){},focus(){}};
 let channel,sendTick;
 const link={
  available:()=>true,
  async connect({code,signal}){
   calls.push({code,signal});
   channel=Object.assign(new EventTarget(),{readyState:'open',bufferedAmount:0,send:s=>messages.push(JSON.parse(s))});
   return {channel,peer:new EventTarget(),close(){channel.readyState='closed'}};
  }
 };
 let snapshot={map:{kind:'map'},camera:[0,0,0,0]};
 const context=vm.createContext({
  location:{pathname:'/'},$:id=>el[id],window:new EventTarget(),tr:s=>s,ic:()=>'',panelVersion:1,
  document:Object.assign(new EventTarget(),{documentElement:{classList:{add(){},remove(){}}}}),
  tvLink:link,AbortController,navigator:{},notify(){},dismiss(){},panelCleanup:null,
  tvTab:{available:()=>false,create:()=>({close(){}})},setInterval(f){sendTick=f},clearInterval(){},
  tvMap:{snapshot:()=>snapshot},currentSample:null,performance:{now:()=>1000}
 });
 vm.runInContext(read('features/map/tv-session.js')+';tvSession.bind(1)',context);
 return {calls,messages,context,el,submit:code=>{
  el.tvPin.value=code;
  return el.tvPair.onsubmit({preventDefault(){}});
 },tick:()=>sendTick(),get channel(){return channel},set scene(data){snapshot=data}};
}
test('El código se valida sin enviarlo incompleto y cancelar elimina la conexión pendiente',async()=>{
 const t=setup();
 await t.submit('123');
 assert.equal(t.calls.length,0);
 const promise=t.submit('001 234 5678');
 t.context.panelCleanup();
 await promise;
 assert.equal(t.calls[0].code,'0012345678');
 assert.equal(t.calls[0].signal.aborted,true);
 assert.equal(t.channel.readyState,'closed');
});
test('Envía una escena inicial, solo cambios de cámara y ningún dato musical en la vista privada',async()=>{
 const t=setup();
 await t.submit('0012345678');
 t.tick();t.tick();
 assert.equal(t.messages[0].state.map.kind,'map');
 assert.equal(t.messages[1].state.map,undefined);
 t.tick();
 assert.equal(t.messages.length,2);
 t.context.currentSample={t:'Canción personal'};
 t.scene=null;
 t.tick();
 assert.deepEqual(t.messages.at(-1),{state:null});
 t.context.window.dispatchEvent(new Event('pagehide'));
 assert.equal(t.channel.readyState,'closed');
});

test('La cámara deja de consultar la escena durante la duplicación y con la página en segundo plano',async()=>{
 const t=setup(),running=new Set(),tab={active:false,close(){}};
 let changed;
 t.context.setInterval=fn=>{running.add(fn);return fn};
 t.context.clearInterval=fn=>running.delete(fn);
 t.context.tvTab.create=hooks=>{changed=hooks.changed;return tab};
 const visible=show=>{
  t.context.document.hidden=!show;
  t.context.document.dispatchEvent(new Event('visibilitychange'));
 };
 await t.submit('0012345678');
 assert.equal(running.size,1);
 visible(false);
 assert.equal(running.size,0);
 visible(true);visible(true);
 assert.equal(running.size,1);
 tab.active=true;changed(true);
 visible(false);visible(true);
 assert.equal(running.size,0);
 assert.equal(t.channel.readyState,'open');
 tab.active=false;changed(false);
 assert.equal(running.size,1);
 t.context.window.dispatchEvent(new Event('pagehide'));
 visible(true);
 assert.equal(running.size,0);
});
