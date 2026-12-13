const escapes={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>escapes[x]);
const limit=(n,lo,hi)=>Math.max(lo,Math.min(hi,n)), cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const validUrl=u=>/^https:\/\/[a-zA-Z0-9.-]+\//.test(u||'');
const safeUrl=u=>validUrl(u)?esc(u):'';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
