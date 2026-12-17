// Se inicia después de main.js, que sale antes en la pantalla receptora de TV.
(()=>{
 const current=document.querySelector('meta[name="sonexo-version"]')?.content;
 const notice=$('updateNotice');
 if(!current||!notice)return;
 let pending,postponed,remindAt=0,checking=false,lastCheck=-Infinity;
 $('updateNow').onclick=()=>{
  if(navigator.onLine!==false)location.reload();
 };
 $('updateLater').onclick=()=>{
  postponed=pending;
  remindAt=Date.now()+30*60_000;
  notice.hidden=true;
 };

 async function check(){
  if(document.hidden||navigator.onLine===false||checking||Date.now()-lastCheck<15_000)return;
  checking=true;
  lastCheck=Date.now();
  try{
   const response=await fetch('/version.txt',{
    cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10_000)
   });
   if(!response.ok)return;
   const version=(await response.text()).trim();
   if(!/^[a-f0-9]{12}$/.test(version)||navigator.onLine===false)return;
   pending=version;
   if(version===current||(version===postponed&&Date.now()<remindAt)){
    notice.hidden=true;
   }else if(notice.hidden){
    notice.hidden=false;
    $('live').textContent=$('updateTitle').textContent+'. '+$('updateMessage').textContent;
   }
  }catch{
   // Una conexión intermitente no debe interrumpir la reproducción.
  }finally{
   checking=false;
  }
 }
 setInterval(check,120_000);
 document.addEventListener('visibilitychange',check);
 window.addEventListener('pageshow',event=>{if(event.persisted)check()});
 window.addEventListener('offline',()=>{notice.hidden=true;lastCheck=-Infinity});
 window.addEventListener('online',check);
})();
