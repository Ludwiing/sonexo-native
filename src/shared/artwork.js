const palettes=['7c42ab f75352','e56039 9d3222','e6a181 54559b','2874ab e87533','f3955f 9c4249','101214 222231','54accb eebe6d','17191c bba683','ce2d37 761526','e9952a 264a50','353332 995232','a08d84 281c15','f48355 2aa6b4','1f683d 648b26','e0bbaa 382f42','ee6c88 5449b1','e97c40 221b27','f9a122 d558a1','c3312a 381312','20577d 1b2030','3483ae f9947e','31324a 63596b','1d4875 e06587','242d7c d12c39','bf896d 4f5761','2152a1 f03e13','c47927 181c25','ef6876 6d3f9b','676275 131324','8297a0 353844','4a3636 151216','d1d1d1 1b1b1b'];
const noArt=new Set(),readyArt=new Map();
let alternativeArt;
async function recoverArt(a,img){
 if(a.i==null||navigator.onLine===false){img.remove();return}
 try{
  if(!alternativeArt)alternativeArt=apple('lookup',{id:SEED.map(r=>r.id).join(','),entity:'album',limit:1}).then(rows=>{
   const dict=new Map();
   for(const r of rows)if(r.artworkUrl100&&r.collectionId)dict.set(String(r.collectionId),artUrl(r));
   return dict;
  });
  const src=(await alternativeArt).get(a.id);
  if(validUrl(src)&&!noArt.has(src)){img.onerror=()=>{noArt.add(src);img.remove()};img.src=src}
  else img.remove()
 }catch{img.remove()}
}

function picture(a){
 const n=a.i??(Array.from(a.title).reduce((s,c)=>s+c.charCodeAt(0),0)%palettes.length);
 const [p,c]=palettes[n].split(' ');
 return '<span class="art v'+(n%4)+'" aria-hidden="true" data-art="'+esc(a.id)+'" style="--c1:#'+p+';--c2:#'+c+'"><span class="substitute"><small>'+esc(a.artist)+'</small><b>'+esc(a.title)+'</b></span></span>';
}
function artSources(a){
 return unique([readyArt.get(a.id),a.cover,a.group&&'https://coverartarchive.org/release-group/'+a.group+'/front-250',a.mbid&&'https://coverartarchive.org/release/'+a.mbid+'/front-250']).filter(u=>validUrl(u)&&!noArt.has(u));
}
function loadArt(root=document){
 for(const node of root.querySelectorAll('[data-art]:not([data-loaded])')){
  const a=byId.get(node.dataset.art);if(!a)continue;
  node.dataset.loaded='yes';
  const opts=artSources(a);
  const img=document.createElement('img');img.alt='';img.draggable=false;img.referrerPolicy='no-referrer';img.decoding='async';
  if(root.id==='matches'||root.id==='playerArt')img.loading='lazy';
  img.onload=()=>{
   img.className='ready';
   if(readyArt.get(a.id)===img.src)return;
   readyArt.set(a.id,img.src);
   audioSessionControls.artworkLoaded(a);
  };
  img.onerror=()=>{noArt.add(img.src);if(opts.length)img.src=opts.shift();else recoverArt(a,img)};
  node.append(img);if(opts.length)img.src=opts.shift();else if(root.id!=='playerArt')recoverArt(a,img)
 }
}
