import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../src/features/map/display.js',import.meta.url),'utf8');
function setup(touch){
 const viewport={content:'width=device-width,initial-scale=1'};
 const buttons={displayToggle:{},displaySelect:{},displayList:{replaceChildren(){},append(el){this.item=el}}};
 const target={label:'TV',width:1920,height:1080};
 const events={},view={width:393,scale:1};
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
 const mode=vm.runInNewContext(script+';displayMode',{window,document,navigator:{userAgent:'',maxTouchPoints:touch},
  $:id=>buttons[id],tr:s=>s,ic:()=>'',dismiss(){},showPanel:()=>1,panelVersion:1});
 mode.open();
 return {viewport,buttons,events,view,document,target,mode};
}
test('La vista de escritorio responde al giro y restaura el viewport móvil',()=>{
 const {viewport,buttons,events,view,mode}=setup(5);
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
