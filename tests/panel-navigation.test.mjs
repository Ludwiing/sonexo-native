import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const source=readFileSync(new URL('../src/shared/panel.js',import.meta.url),'utf8');
function setup(){
 const noop=()=>{},nodes={},clicks={},header={};
 const document={querySelector:()=>header};
 const $=id=>nodes[id]??={id,dataset:{},isConnected:true,focus(){document.activeElement=this},
  setAttribute:noop,replaceChildren:noop,addEventListener(type,fn,capture){clicks[capture?'capture':type]=fn}};
 const panel=$('panel'),overlay=$('backdrop');
 overlay.hidden=true;
 panel.contains=()=>true;
 panel.querySelector=selector=>$(selector);
 document.activeElement=$('mobileMore');
 const env={$,document,app:{},streaming:null,youtubePlayback:{},tr:es=>es,ic:()=>'',esc:s=>s,
  closeSearch:noop,cancelClick:noop,loadArt:noop,syncPlayer:noop,resumeLanguage:noop};
 const api=Function(...Object.keys(env),source+'\nreturn {showPanel,dismiss,cleanup:fn=>panelCleanup=fn}')(...Object.values(env));
 const more=()=>api.showPanel('Más','more','',{reopen:more});
 const playback=()=>api.showPanel('Reproducción','music','',{reopen:playback});
 const video=()=>api.showPanel('YouTube','youtube','');
 const trigger=button=>clicks.capture({target:{closest:()=>button}});
 return {...api,$,document,panel,overlay,more,playback,video,trigger,back:()=>$('panelBack').onclick()};
}

test('Volver restaura cada nivel, su posición y el botón que abrió el submenú',()=>{
 const {$,document,panel,more,playback,video,trigger,back,cleanup}=setup();
 more();
 assert.doesNotMatch(panel.innerHTML,/id="panelBack"/);
 $('details').scrollTop=140;
 trigger({dataset:{action:'musicAccount'}});
 playback();
 playback(); // Restauración de la sesión del proveedor.
 assert.match(panel.innerHTML,/id="panelBack" aria-label="Volver atrás"/);
 $('details').scrollTop=48;
 trigger($('changeTrackVideo'));
 video();
 let released=0;
 cleanup(()=>released++);
 assert.equal(document.activeElement.id,'panelBack');
 back();
 assert.equal(released,1);
 assert.match(panel.innerHTML,/Reproducción/);
 assert.equal($('details').scrollTop,48);
 assert.equal(document.activeElement.id,'changeTrackVideo');
 back();
 assert.match(panel.innerHTML,/Más/);
 assert.doesNotMatch(panel.innerHTML,/id="panelBack"/);
 assert.equal($('details').scrollTop,140);
 assert.equal(document.activeElement.id,'[data-action="musicAccount"]');
});

test('Cerrar descarta todos los niveles y una apertura directa comienza sin flecha',()=>{
 const {$,document,overlay,panel,more,playback,video,back}=setup();
 more();playback();video();
 $('cross').onclick();
 assert.equal(overlay.hidden,true);
 assert.equal(document.activeElement.id,'mobileMore');
 playback();
 assert.doesNotMatch(panel.innerHTML,/id="panelBack"/);
 video();back();
 assert.match(panel.innerHTML,/Reproducción/);
 assert.doesNotMatch(panel.innerHTML,/id="panelBack"/);
});
