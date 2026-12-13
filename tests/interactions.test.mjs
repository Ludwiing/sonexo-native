import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const code=readFileSync(new URL('../src/features/map/interactions.js',import.meta.url),'utf8');
let time=0,timer;
const events=[];
const {chooseCover,chooseRow,doubleCover,beginCoverPress,finishCoverPress,cancelClick}=Function(
 'performance','setTimeout','clearTimeout','expandAlbum','item',code+
 '\nreturn {chooseCover,chooseRow,doubleCover,beginCoverPress,finishCoverPress,cancelClick}'
)({now:()=>time},(fn,interval)=>{timer={fn,end:time+interval}},()=>{timer=null},a=>events.push('tracks '+a),a=>a);
const wait=ms=>{
 time+=ms;
 if(timer&&timer.end<=time){const {fn}=timer;timer=null;fn()}
};
const a={id:1,a:'A'},b={id:2,a:'B'};
const click=(v,touch=false)=>chooseCover({detail:touch?0:1,pointerType:touch?'touch':'mouse'},v,()=>events.push('focus '+v.a));
const check=(...list)=>{wait(800);assert.deepEqual(events.splice(0),list)};
click(a);check('focus A');
click(a);wait(415);click(a);check('tracks A');
click(b,true);wait(405);
const down=beginCoverPress(b);
wait(105);
assert(finishCoverPress(down));check('tracks B');
click(a,true);wait(110);
const drag=beginCoverPress(a);
cancelClick();
assert(!finishCoverPress(drag));check();
click(a);wait(110);click(b);check('focus B');
doubleCover({preventDefault(){}},a);check('tracks A');
chooseRow({detail:1},a,()=>events.push('focus A'));
wait(185);chooseRow({detail:1},a,()=>events.push('focus A'));check('tracks A');
chooseRow({detail:0},a,()=>events.push('keyboard'));assert.deepEqual(events,['keyboard']);check('keyboard');
console.log('Clic, doble clic, doble toque, arrastre, cambio de objetivo y teclado correctos.');
