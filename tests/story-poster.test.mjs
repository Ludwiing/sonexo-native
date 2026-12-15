import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spanishModule} from './localized-module.mjs';

const source=['shared/ui','shared/artwork','features/share/story-poster'].map(name=>
 readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8')).join('\n');

function setup(filters=true){
 const requests=[],texts=[],images=[],exports=[],surfaces=[],depths=[];
 class Image{
  set src(url){
   this.url=url;
   requests.push({url,cors:this.crossOrigin,referrer:this.referrerPolicy});
   if(url.includes('denied'))return this.onerror();
   this.naturalWidth=this.naturalHeight=240;
   this.onload();
  }
  removeAttribute(){}
 }
 const context={
  ...(filters?{filter:'none'}:{}),
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},clearRect(){},
  save(){},restore(){},beginPath(){},arc(){},ellipse(){},setLineDash(){},clip(){},
  stroke(){},fill(){},scale(){},translate(){},rotate(){},moveTo(){},quadraticCurveTo(){},fillRect(){},
  createRadialGradient:()=>({addColorStop(){}}),createLinearGradient:()=>({addColorStop(){}}),
  measureText:value=>({width:value.length*25}),fillText:text=>texts.push(text),
  drawImage(image,x,y,width){
   images.push(image.url);
   if(this.canvas.width===1080&&image.context&&image.width<=128){
    const r=width/4;
    depths.push({r,distance:Math.hypot(x+2*r-540,y+2*r-854),opacity:this.globalAlpha,
     blur:filters?Number.parseFloat(image.context.filter.slice(5))*r/32:2*r/image.width});
   }
  }
 };
 const document={createElement(tag){
  assert.equal(tag,'canvas');
  const canvas={getContext(){return this.context},toBlob(done,type){
   exports.push([this.width,this.height,type]);done(new Blob([],{type}));
  }};
  canvas.context={...context,canvas};
  surfaces.push(canvas);
  return canvas;
 }};
 const api=spanishModule('Image','document','unique','solarLayers',source+'\nreturn storyPoster')(
  Image,document,arr=>[...new Set(arr)],[{url:'corona'},{url:'sun'}]);
 return {api,requests,texts,images,exports,surfaces,depths};
}

const track={title:'Luz azul',artist:'Grupo',art:['https://example.org/denied.jpg'],percent:null,linked:true};
const cover='https://is1-ssl.mzstatic.com/image/thumb/ex/400x400bb.jpg';
const planet={...track,title:'Río',art:[cover],percent:75,lead:true};
const galaxy={kind:'galaxy',title:track.title,subtitle:track.artist,stats:['1 conexión'],heading:'Afinidad musical',
 center:track,items:[planet],highlights:[planet]};

test('La historia exporta un JPG vertical con iniciales al bloquearse una portada, sin recargar al cambiar color',async()=>{
 const {api,requests,texts,images,exports,surfaces}=setup();
 assert.equal(requests.length,0);
 const render=await api.prepare(galaxy);
 const count=requests.length;
 for(const index of [0,2])assert.equal((await render(index)).type,'image/jpeg');
 assert.equal(requests.length,count);
 assert(requests.every(r=>r.cors==='anonymous'&&r.referrer==='no-referrer'));
 assert(!images.includes(track.art[0]));
 assert(images.includes(cover.replace('400x400','256x256')));
 assert(texts.includes('LA')&&texts.includes('75%')&&texts.includes('1 conexión'));
 assert.deepEqual(exports,Array(2).fill([1080,1920,'image/jpeg']));
 assert(surfaces.every(canvas=>canvas.width===0&&canvas.height===0));
});

test('Mi Órbita dibuja el sol propio y admite una sola canción sin inventar porcentajes',async()=>{
 const {api,images,texts}=setup();
 const render=await api.prepare({kind:'orbit',title:'Mi Órbita',subtitle:'1 canción',items:[track],
  highlights:[track],heading:'Mis canciones',stats:['1 canción']});
 await render(1);
 assert(images.includes('corona')&&images.includes('sun'));
 assert(texts.includes('Mi Órbita')&&texts.includes('1 canción')&&texts.includes('Luz azul'));
 assert(!texts.some(t=>t.includes('%')||t==='02'));
});

for(const filters of [true,false])test('La corona exterior pierde nitidez y opacidad con la distancia '+(filters?'con filtro':'sin filtro'),async()=>{
 const {api,depths,requests,surfaces,exports}=setup(filters);
 const outer=Array.from({length:16},(_,i)=>({...planet,art:[cover.replace('/ex/','/extra'+i+'/')]}));
 const render=await api.prepare({...galaxy,items:Array(8).fill(planet),outer});
 await render(0);
 assert.equal(requests.filter(r=>r.url.endsWith('160x160bb.jpg')).length,16);
 assert.equal(depths.length,16);
 depths.sort((a,b)=>a.distance-b.distance);
 for(const [i,d] of depths.entries()){
  assert.ok(d.blur>0&&d.opacity>0&&d.opacity<1);
  if(i)assert.ok(d.opacity<=depths[i-1].opacity);
 }
 assert.ok(depths.at(-1).distance>600);
 assert.ok(depths.at(-1).blur>4*depths[0].blur);
 assert.ok(surfaces.every(canvas=>canvas.width===0&&canvas.height===0));
 assert.deepEqual(exports,[[1080,1920,'image/jpeg']]);
});
