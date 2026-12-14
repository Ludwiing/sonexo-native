function read(key,def=[]){
 try{
  if(typeof profileSession!=='undefined'&&profileSession.name&&key!=='chart'){
   if(profileSession.sync(key))return profileSession.value(key)??def;
   const storage=(key==='lastVideo'||key==='soundcloudLibrary')?localStorage:sessionStorage;
   return JSON.parse(storage.getItem(profileSession.prefix()+key))??def;
  }
  return JSON.parse(localStorage.getItem('sonexo.v1.'+key))??def;
 }catch{return def}
}
function save(key,data){
 try{
  if(typeof profileSession!=='undefined'&&profileSession.name&&key!=='chart'){
   if(profileSession.sync(key))profileSession.set(key,data);
   else ((key==='lastVideo'||key==='soundcloudLibrary')?localStorage:sessionStorage).setItem(profileSession.prefix()+key,JSON.stringify(data));
  }else localStorage.setItem('sonexo.v1.'+key,JSON.stringify(data));
  return true;
 }catch{return false}
}
function restore({a,t,extra}){const rec=byId.get(a)||(extra&&addAlbum(extra));return rec?item(rec,t):null}
function pack(v){return {a:v.a.id,t:v.t,extra:v.a.i==null?v.a:undefined}}
let saved=read('saved').map(restore).filter(Boolean),recent=read('recent').map(restore).filter(Boolean);
