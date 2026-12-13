function downloadList(data){
 const file=new Blob([mixText(data)+'\n'],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(file),a=document.createElement('a');
 a.href=url;a.download=(clean(data.title)||'sonexo')+'.txt';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function copyList(data){
 try{await navigator.clipboard.writeText(mixText(data));notify('Lista copiada. Pégala en la opción de texto de Soundiiz.')}
 catch{
  const field=$('copyText');if(!field)return;
  field.hidden=false;field.value=mixText(data);field.focus();field.select();
  notify('Copia el texto seleccionado.');
 }
}
function showTransfer(service,data){
 const apple=service==='apple',name=apple?'Apple Music':'Spotify';
 const configured=apple?!!services.appleToken:!!services.spotifyId;
 const detail='<div class="instructions transfer"><h3>'+esc(data.title)+'</h3><p>'+data.tracks.length+' canciones para '+name+'</p>'+
 (configured?'<button class="primary" id="transferDirect">Crear playlist privada en '+name+'</button><p>Autoriza tu cuenta para buscar las canciones y guardar las coincidencias.</p>':'')+
 '<div role="status" id="exportResult"></div><h3>Transferir con Soundiiz</h3>'+
 '<ol><li>Copia la lista o descarga el archivo de texto.</li><li>En Soundiiz elige <b>Importar playlist</b> y pega el texto o sube el archivo.</li><li>Revisa las canciones y elige <b>'+name+'</b> como destino. Conecta tu cuenta para terminar.</li></ol>'+
 '<div class="exportBtns"><button class="chip" id="copyList">'+ic('copy')+'Copiar lista</button><button class="chip" id="downloadList">'+ic('download')+'Archivo TXT</button></div><textarea hidden id="copyText" readonly aria-label="Canciones para copiar"></textarea>'+
 '<a class="'+(configured?'chip':'primary')+'" href="https://soundiiz.com/webapp" rel="noreferrer noopener" target="_blank">Abrir Soundiiz ↗</a>'+
 '<p class="note">Solo se transfiere la lista de títulos y artistas. La disponibilidad puede variar según tu región.</p>'+
 '<button id="backToMix" class="smallLink">Volver a mi playlist</button></div>';
 showPanel('Enviar a '+name,'mix',detail);
 $('copyList').onclick=()=>copyList(data);$('downloadList').onclick=()=>downloadList(data);
 $('backToMix').onclick=()=>{const list=savedMix();if(list)showMix(list);else dismiss()};
 if(!configured){
  if(apple&&services.appleServer){
   const version=panelVersion;
   refreshAppleService().then(ok=>{if(ok&&panelVersion===version)showTransfer(service,data)});
  }
  return;
 }
 if(apple)appleExport.prepare(services.appleToken);
 const current=panelVersion;
 $('transferDirect').onclick=()=>{
  $('transferDirect').disabled=true;
  const update=ev=>{if(panelVersion===current)transferReport(ev);else if(ev.status!=='progress')notify(ev.message,5000)};
  if(apple)appleExport.start(data,services.appleToken,update);
  else spotifyExport.start(data,services.spotifyId,update);
 };
}
function transferReport(ev){
 const el=$('exportResult');
 if(!el){notify(ev.message,4800);return}
 el.textContent=ev.message;
 if(ev.url&&/^https:\/\/(music\.apple\.com|open\.spotify\.com)\//.test(ev.url))el.insertAdjacentHTML('beforeend',' '+anchor(ev.url,'Abrir playlist ↗'));
 if($('transferDirect'))$('transferDirect').disabled=ev.status!=='error'||!!ev.url;
}
function resumeTransfer(){
 let shown=false;
 spotifyExport.resume((ev,data)=>{
  if(!shown&&data){showTransfer('spotify',data);shown=true}
  transferReport(ev);
 });
}
