import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import {galaxyCurve,galaxyLayout} from '../src/features/library/galaxy-layout.js';
import {catalogTrack} from './galaxy-page.js';

const nebula=readFileSync(new URL('../src/assets/nebula-soft.webp',import.meta.url));
const limit=2*1024*1024;
async function cover(url,fetchImage){
 if(!url)return;
 // Only bundled catalog URLs or validated Apple thumbnails. Never follow redirects.
 const response=await fetchImage(url,{redirect:'error',signal:AbortSignal.timeout(2400)});
 if(!response.ok||Number(response.headers.get('content-length'))>limit){
  await response.body?.cancel();
  return;
 }
 const chunks=[];
 let bytes=0;
 for await(const chunk of response.body){
  if((bytes+=chunk.length)>limit)return;
  chunks.push(chunk);
 }
 const raw=Buffer.concat(chunks);
 const kind=raw.toString('hex',0,4);
 if(!kind.startsWith('ffd8ff')&&kind!=='89504e47'&&kind!=='52494646')return;
 return sharp(raw,{limitInputPixels:16000000}).resize(300,300).jpeg({quality:88}).toBuffer();
}

export async function galaxyImage(data,card,fetchImage=fetch){
 const [root,edges]=data,tracks=[root,...edges.map(e=>e[0])];
 const {points,lead}=galaxyLayout(data,card),color=card?.color||'#fa2848';
 const requests=new Map();
 const images=await Promise.all(tracks.map(track=>{
  const url=track[5]?'https://'+track[5].replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i,'/300x300bb.$1'):catalogTrack(track)?.cover;
  if(!requests.has(url))requests.set(url,cover(url,fetchImage).catch(()=>null));
  return requests.get(url);
 }));
 const svg=[`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="760" viewBox="0 0 240 152">
 <defs>
  <radialGradient id="shade"><stop stop-color="#11122b" stop-opacity=".23"/><stop offset="1" stop-color="#04050a" stop-opacity=".79"/></radialGradient>
  <radialGradient id="glow"><stop offset=".6" stop-color="${color}" stop-opacity=".32"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>
 </defs>
 <rect width="240" height="152" fill="url(#shade)"/>
 <ellipse cx="120" cy="76" rx="97" ry="54" stroke="#fff" stroke-opacity=".2" stroke-dasharray="3 4" fill="none"/>`];
 for(let i=0;i<130;i++)svg.push(`<circle cx="${i*73%240}" cy="${(i*43+i*i)%152}" r="${.18+i%4*.08}" fill="#dae9ff" opacity=".55"/>`);
 edges.forEach((edge,i)=>{
  if(edge[5])svg.push(`<path d="${galaxyCurve(points[0],points[i+1])}" stroke="${lead===i+1?'#ffd372':color}" stroke-width="${lead===i+1?4:2.5}" fill="none"/>`);
 });
 // Draw the center last, as in the panel when two covers overlap.
 for(const i of [...edges.map((_,j)=>j+1),0]){
  const [x,y]=points[i],r=!i?27.6:i===lead?18:14.4;
  const img=images[i],hue=(tracks[i][1].codePointAt(0)*27+i*59)%360;
  if(!i)svg.push(`<circle cx="${x}" cy="${y}" r="42" fill="url(#glow)"/>`);
  svg.push(`<circle cx="${x}" cy="${y}" r="${r+.45}" fill="#090913" stroke="${!i?color:i===lead?'#ffcc60':'#545461'}" stroke-width="${!i||i===lead?1.2:.55}"/>`);
  if(img){
   svg.push(`<clipPath id="c${i}"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath>
    <image x="${x-r}" y="${y-r}" width="${2*r}" height="${2*r}" clip-path="url(#c${i})" xlink:href="data:image/jpeg;base64,${img.toString('base64')}"/>`);
  }else{
   svg.push(`<linearGradient id="p${i}" x2="1" y2="1"><stop stop-color="hsl(${hue},58%,61%)"/><stop offset="1" stop-color="hsl(${(hue+90)%360},58%,22%)"/></linearGradient>
    <circle cx="${x}" cy="${y}" r="${r}" fill="url(#p${i})"/>`);
  }
 }
 svg.push('</svg>');
 const jpeg=await sharp(nebula).resize(1200,760).flatten({background:'#0c0d16'})
  .composite([{input:Buffer.from(svg.join(''))}]).jpeg({quality:86}).toBuffer();
 return {jpeg,complete:images.every(Boolean)};
}
