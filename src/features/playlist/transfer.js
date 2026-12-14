function downloadList(data){
 const file=new Blob([mixText(data)+'\n'],{type:'text/plain;charset=utf-8'});
 const url=URL.createObjectURL(file),a=document.createElement('a');
 a.href=url;a.download=(clean(data.title)||'sonexo')+'.txt';
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
async function copyList(data){
 try{await navigator.clipboard.writeText(mixText(data));notify(tr('Lista copiada. Pégala en la opción de texto de Soundiiz.','Playlist copied. Paste it into the text import option in Soundiiz.'))}
 catch{
  const field=$('copyText');if(!field)return;
  field.hidden=false;field.value=mixText(data);field.focus();field.select();
  notify(tr('Copia el texto seleccionado.','Copy the selected text.'));
 }
}
function showTransfer(service,data,original){
 const apple=service==='apple',name=apple?'Apple Music':'Spotify';
 const configured=apple?!!services.appleToken:!!services.spotifyId;
 const detail='<div class="instructions transfer"><h3>'+esc(data.title)+'</h3><p>'+mixCount(data.tracks.length)+tr(' para ',' for ')+name+'</p>'+
 (configured?'<button class="primary" id="transferDirect">'+tr('Crear playlist privada en ','Create a private playlist on ')+name+'</button><p>'+tr('Autoriza tu cuenta para buscar las canciones y guardar las coincidencias.','Authorize your account to find songs and save the matches.')+'</p>':'')+
 '<div role="status" id="exportResult"></div><h3>'+tr('Transferir con Soundiiz','Transfer with Soundiiz')+'</h3>'+
 '<ol><li>'+tr('Copia la lista o descarga el archivo de texto.','Copy the playlist or download the text file.')+'</li><li>'+tr('En Soundiiz elige ','In Soundiiz, choose ')+'<b>'+tr('Importar playlist','Import playlist')+'</b>'+tr(' y pega el texto o sube el archivo.',' and paste the text or upload the file.')+'</li><li>'+tr('Revisa las canciones y elige ','Review the songs and choose ')+'<b>'+name+'</b>'+tr(' como destino. Conecta tu cuenta para terminar.',' as the destination. Connect your account to finish.')+'</li></ol>'+
 '<div class="exportBtns"><button class="chip" id="copyList">'+ic('copy')+tr('Copiar lista','Copy playlist')+'</button><button class="chip" id="downloadList">'+ic('download')+tr('Archivo TXT','TXT file')+'</button></div><textarea hidden id="copyText" readonly aria-label="'+tr('Canciones para copiar','Songs to copy')+'"></textarea>'+
 '<a class="'+(configured?'chip':'primary')+'" href="https://soundiiz.com/webapp" rel="noreferrer noopener" target="_blank">'+tr('Abrir Soundiiz ↗','Open Soundiiz ↗')+'</a>'+
 '<p class="note">'+tr('Solo se transfiere la lista de títulos y artistas. La disponibilidad puede variar según tu región.','Only song titles and artist names are transferred. Availability varies by region.')+'</p>'+
 '<button id="backToMix" class="smallLink">'+tr('Volver a mi playlist','Back to my playlist')+'</button></div>';
 showPanel(tr('Enviar a ','Send to ')+name,'mix',detail);
 $('copyList').onclick=()=>copyList(data);$('downloadList').onclick=()=>downloadList(data);
 $('backToMix').onclick=()=>{const list=original||savedMix();if(list)showMix(list);else dismiss()};
 if(!configured){
  if(apple&&services.appleServer){
   const version=panelVersion;
   refreshAppleService().then(ok=>{if(ok&&panelVersion===version)showTransfer(service,data,original)});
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
 if(ev.url&&/^https:\/\/(music\.apple\.com|open\.spotify\.com)\//.test(ev.url))el.insertAdjacentHTML('beforeend',' '+anchor(ev.url,tr('Abrir playlist ↗','Open playlist ↗')));
 if($('transferDirect'))$('transferDirect').disabled=ev.status!=='error'||!!ev.url;
}
function resumeTransfer(){
 let shown=false;
 spotifyExport.resume((ev,data)=>{
  if(!shown&&data){showTransfer('spotify',data);shown=true}
  transferReport(ev);
 });
}
