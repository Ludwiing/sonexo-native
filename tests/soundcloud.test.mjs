import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate as tick} from 'node:timers/promises';
import {spanishModule} from './localized-module.mjs';

const source=['shared/ui','services/soundcloud','features/library/soundcloud'].map(path=>
 readFileSync(new URL('../src/'+path+'.js',import.meta.url),'utf8')).join('\n');
const link='https://soundcloud.com/forss/flickermood';
const sound={id:293,permalink_url:link,title:'Flickermood',user:{username:'Forss'},genre:'Electrónica',created_at:'2003-01-01'};
const track={a:{id:'sc-293',url:link}};
function setup({store=new Map(),resource='http://api.soundcloud.com/tracks/293'}={}){
 const nodes={},widgets=[],calls=[],events=[],requests=[];
 const $=id=>nodes[id]??={hidden:true,value:'',setAttribute(k,v){this[k]=v},isConnected:true,replaceChildren(child){this.child=child}};
 const document={createElement:tag=>({tag,remove(){this.removed=true}})};
 function Widget(frame){
  const handlers={};
  const widget={frame,handlers,bind:(k,f)=>handlers[k]=f,unbind:k=>delete handlers[k],
   getSounds:fn=>widget.results=fn,getDuration:fn=>fn(240000),
   getVolume:fn=>fn(65),setVolume:n=>calls.push(['volume',n]),
   play:()=>calls.push('play'),pause:()=>calls.push('pause'),seekTo:ms=>calls.push(['seek',ms])};
  widgets.push(widget);return widget;
 }
 Widget.Events=new Proxy({},{get:(_,key)=>key});
 const env={$,document,window:{SC:{Widget}},read:(key,d)=>store.get(key)??d,save:(key,v)=>store.set(key,v),
  fetch:async(url,opts)=>{requests.push({url,opts});return {ok:true,json:async()=>({
   html:'<iframe src="https://w.soundcloud.com/player/?url='+encodeURIComponent(resource)+'&amp;show_user=true"></iframe>'
  })}},
  showPanel:()=>1,panelVersion:1,panel:{},MutationObserver:class{observe(){}disconnect(){}},
  anchor:()=>'',ic:()=>'',dismiss(){},resetLoop(){},playAt:i=>calls.push(['playAt',i]),
  addAlbum:a=>a,item:(a,t)=>({a,t}),clean:value=>value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')};
 const api=spanishModule(...Object.keys(env),'let queue,queueId;'+source+
  '\nreturn {service:soundcloudPlayback,library:soundcloudLibrary,queue:()=>queue}')(...Object.values(env));
 const cb=Object.fromEntries(['ready','playing','progress','ended','error','pause'].map(k=>[k,(...args)=>events.push([k,...args])]));
 return {...api,cb,$,widgets,calls,events,requests};
}
test('SoundCloud acepta enlaces públicos y quita el rastreo sin dar acceso a perfiles ni enlaces privados',()=>{
 const {service,widgets,requests}=setup();
 assert.equal(service.publicLink(link+'?utm_source=test#t=30'),link);
 assert.equal(service.publicLink('https://m.soundcloud.com/artist/sets/name/'),'https://soundcloud.com/artist/sets/name');
 assert.equal(service.publicLink('https://on.soundcloud.com/abc123?x=y'),'https://on.soundcloud.com/abc123');
 for(const bad of ['http://soundcloud.com/a/b','https://soundcloud.com.evil.test/a/b','https://me@soundcloud.com/a/b',
  'https://soundcloud.com/search/sounds','https://soundcloud.com/forss',link+'/s-secret',link+'?secret_token=s-test'])
  assert.equal(service.publicLink(bad),'');
 assert.equal(service.record({...sound,sharing:'private'}),undefined);
 assert.equal(service.record({...sound,id:undefined,urn:'soundcloud:tracks:12345678901'}).id,'12345678901');
 assert.equal(widgets.length+requests.length,0);
});
test('Una playlist se importa en orden, sin duplicados ni pistas privadas, y vuelve a abrirse sin pedir datos',async()=>{
 const store=new Map(),{$,library,widgets,queue,requests,calls}=setup({store,resource:'https://api.soundcloud.com/playlists/124'});
 library.open(track);
 assert.equal($('playSoundCloud')['aria-expanded'],'true');
 $('scURL').value='https://soundcloud.com/test/sets/set1';
 const done=$('scImport').onsubmit({preventDefault(){}});
 await tick();
 const [w]=widgets;
 assert.equal(requests[0].opts.credentials,'omit');
 assert.equal(new URL(w.frame.src).searchParams.get('url'),'https://api.soundcloud.com/playlists/124');
 w.handlers.READY();
 w.results([sound,sound,{...sound,id:300,sharing:'private'},{...sound,id:301,title:'Dos',permalink_url:'https://soundcloud.com/test/dos'}]);
 await done;
 assert(w.frame.removed);
 assert.deepEqual(queue().map(x=>x.a.id),['sc-293','sc-301']);
 assert.deepEqual(calls,[['playAt',0]]);
 const loaded=setup({store});
 assert.equal(loaded.library.list('forss electronica').length,2);
 assert.equal(loaded.library.list('dos')[0].id,'301');
 assert.equal(loaded.requests.length,0);
 loaded.library.open(track);
 loaded.$('scRows').onclick({target:{closest:s=>s==='[data-sc-remove]'?{dataset:{scRemove:'0'}}:null}});
 assert.deepEqual(setup({store}).library.list().map(t=>t.id),['301']);
});
test('El importador rechaza HTML ajeno y cancela el widget de un panel descartado',async()=>{
 const bad=setup({resource:'https://bad.example/tracks/293'});
 await assert.rejects(bad.service.inspect(link,bad.$('host'),new AbortController().signal));
 assert.equal(bad.widgets.length,0);
 const {service,$,widgets}=setup(),controller=new AbortController();
 const pending=service.inspect(link,$('host'),controller.signal);
 await tick();controller.abort();await assert.rejects(pending);
 assert(widgets[0].frame.removed);
});
test('El widget comunica la posición y los controles en las unidades de Sonexo y descarta eventos antiguos',async()=>{
 const {service,$,widgets,calls,cb,events}=setup();
 await service.play(track,cb);
 const [w]=widgets;
 assert.equal(new URL(w.frame.src).origin,'https://w.soundcloud.com');
 w.handlers.READY();w.handlers.PLAY();w.handlers.PLAY_PROGRESS({currentPosition:60000});
 assert.deepEqual(events.at(-1),['progress',.25,240]);
 assert.equal(await service.getVolume(),.65);
 service.setVolume(.3);service.seek(.75);service.pause();w.handlers.PAUSE();service.resumeAudio();
 assert.deepEqual(calls,['play',['volume',30],['seek',180000],'pause','play']);
 const late=w.handlers.PLAY;
 w.handlers.FINISH();w.handlers.FINISH();
 assert.equal(events.filter(([k])=>k==='ended').length,1);
 await service.play(track,cb);late();
 assert(w.frame.removed);assert.equal(events.at(-1)[0],'ended');
 widgets[1].handlers.ERROR();
 assert.equal(events.at(-1)[0],'error');
 assert($('soundcloudFrame').hidden);
});
