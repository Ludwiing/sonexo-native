// Similitud del vocabulario por frecuencia de palabras. El texto solo vive
// en los campos de este panel y nunca se envía a catálogos externos.
function wordAffinity(textA,textB){
 const tokens=text=>{
  const words=new Map();
  for(const word of (text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').match(/[\p{L}\p{N}]+/gu)||[])){
   if(!word)continue;
   words.set(word,(words.get(word)||0)+1);
  }
  return words;
 };
 const a=tokens(textA),b=tokens(textB);
 if(!a.size||!b.size)return null;
 const norm=m=>Math.sqrt([...m.values()].reduce((s,n)=>s+n*n,0));
 let product=0;
 for(const [w,n] of a)product+=n*(b.get(w)||0);
 return Math.min(1,product/(norm(a)*norm(b)));
}
