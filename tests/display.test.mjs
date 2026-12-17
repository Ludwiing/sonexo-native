import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../src/features/map/display.js',import.meta.url),'utf8');
function setup(touch,userAgent='',mediaDevices,device={}){
 let html;

 const viewport={content:'width=device-width,initial-scale=1'};
 const buttons={mirrorLaunch:{},mirrorTab:{},mirrorStatus:{},displayToggle:{},displaySelect:{},displayList:{replaceChildren(){},append(el){this.item=el}}};
 const target={label:'TV',width:1920,height:1080};
 const notices=[],events={},view={width:393,scale:1};
 const document={
  querySelector:()=>viewport,fullscreenEnabled:true,createElement:()=>({}),
  documentElement:{classList:{add(){},remove(){}},requestFullscreen({screen}){
   document.fullscreenElement=this;
   document.target=screen;
  }},
  addEventListener(k,fn){events[k]=fn}
 };
 const window={visualViewport:view,addEventListener(k,fn){events[k]=fn},
  getScreenDetails:async()=>({screens:[target]})};
 const mode=vm.runInNewContext(script+';displayMode',{window,document,navigator:{userAgent,mediaDevices,maxTouchPoints:touch,...device},
  $:id=>buttons[id],notify:text=>notices.push(text),tr:s=>s,ic:()=>'',dismiss(){},showPanel:(title,icon,body)=>{html=body;return 1},panelVersion:1,panelCleanup:null});
 mode.open();
 return {viewport,buttons,events,view,document,target,mode,html,notices};
}
test('Transmitir ofrece la vista de escritorio solo en teléfonos y tabletas, incluido iPadOS en modo Mac',()=>{
 for(const [agent,touch,device,visible] of [
  ['Macintosh',0,{platform:'MacIntel'},false],['Windows NT 10.0; Win64; x64; Touch',10,{},false],
  ['Linux x86_64',0,{},false],['Android TV',0,{},false],
  ['iPhone',5,{},true],['iPad',5,{},true],['Macintosh',5,{platform:'MacIntel'},true],
  ['Linux; Android 14; Pixel Tablet',10,{},true],['Android 15; Mobile',5,{},true],
  ['Mobile',5,{userAgentData:{mobile:true}},true]
 ]){
  const {html,buttons}=setup(touch,agent,undefined,device);
  assert.equal(html.includes('id="displayToggle"'),visible,agent);
  assert.equal(html.includes('gira el dispositivo'),visible,agent);
  assert.equal(typeof buttons.displayToggle.onclick==='function',visible,agent);
  assert.ok(html.includes('id="displaySelect"')&&html.includes('AirPlay'),agent);
 }
});
test('La vista de escritorio responde al giro y restaura el viewport móvil',()=>{
 const {viewport,buttons,events,view,mode}=setup(5,'iPhone');
 buttons.displayToggle.onclick();
 assert.match(viewport.content,/width=1440/);
 view.width=852;
 events.resize();
 assert.ok(viewport.content.includes(String(852/1440)));
 mode.open();
 buttons.displayToggle.onclick();
 events.resize();
 assert.equal(viewport.content,'width=device-width,initial-scale=1');
});
test('Solo se envía la ventana al monitor que el usuario selecciona',async()=>{
 const {buttons,document,target}=setup(0);
 await buttons.displaySelect.onclick();
 assert.equal(document.target,undefined);
 await buttons.displayList.item.onclick();
 assert.equal(document.target,target);
});
test('Si el navegador rechaza el monitor, no queda una vista de escritorio sin botón de salida',async()=>{
 const {buttons,document,notices,viewport}=setup(10,'Windows NT; Touch');
 let active=false;
 document.documentElement.classList={add(){active=true},remove(){active=false}};
 document.documentElement.requestFullscreen=async()=>{throw Error('denied')};
 await buttons.displaySelect.onclick();
 await buttons.displayList.item.onclick();
 assert.equal(active,false);
 assert.equal(viewport.content,'width=device-width,initial-scale=1');
 assert.deepEqual(notices,['No se pudo abrir el monitor seleccionado.']);
});
test('Se prioriza el método del sistema y siempre hay alternativas sin captura web',()=>{
 for(const [agent,first] of [['Windows NT','Windows · Miracast'],['Android','Android · Smart View'],['iPhone','AirPlay'],['Linux','Otras pantallas · HDMI / USB-C']]){
  const {html}=setup(0,agent);
  assert.ok(html.includes('<details open><summary>'+first));
  assert.ok(html.includes('Google Cast'));
  assert.ok(!html.includes('id="mirrorTab"'));
 }
});
test('Cancelar el selector permite volver a intentarlo sin abrir ventanas',async()=>{
 const {buttons}=setup(0,'Windows',{getDisplayMedia:async()=>{throw Error('cancel')}});
 await buttons.mirrorTab.onclick();
 assert.equal(buttons.mirrorTab.disabled,false);
 assert.equal(buttons.mirrorLaunch.hidden,true);
});
test('Se descarta una pantalla completa y se libera la pestaña al detener la captura',async()=>{
 let stopped=0,surface='monitor';
 const track={stop(){stopped++},getSettings:()=>({displaySurface:surface}),addEventListener(){}};
 const {buttons}=setup(0,'Linux',{getDisplayMedia:async options=>{
  assert.equal(options.audio,false);
  return {getVideoTracks:()=>[track],getTracks:()=>[track]};
 }});
 await buttons.mirrorTab.onclick();
 assert.equal(stopped,1);
 assert.equal(buttons.mirrorLaunch.hidden,true);
 surface='browser';
 await buttons.mirrorTab.onclick();
 assert.equal(buttons.mirrorLaunch.hidden,false);
 await buttons.mirrorTab.onclick();
 assert.equal(stopped,2);
 assert.equal(buttons.mirrorLaunch.hidden,true);
});
