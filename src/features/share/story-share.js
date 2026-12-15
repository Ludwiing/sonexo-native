// Preparar el archivo al abrir la vista previa. Safari necesita que la llamada
// a share() se haga directamente en el gesto de compartir, sin esperar al lienzo.
const storyShare=(()=>{
 function payload(blob,name){
  try{
   if(!navigator.share||!navigator.canShare)return null;
   const files=[new File([blob],name,{type:blob.type})];
   if(navigator.canShare({files}))return {files};
  }catch{}
  return null;
 }
 async function open(model,back,copyLink){
  if(!model)return;
  const orbit=model.kind==='orbit',name='sonexo-'+(orbit?'my-orbit':'galaxy')+'.jpg';
  const styles=['Coral','Aurora','Solar'];
  const linkTip=tr('Copiar enlace público de la galaxia para el sticker de Instagram','Copy public galaxy link for the Instagram sticker');
  const caption=[model.title,model.subtitle,...(orbit?[]:model.stats),...model.highlights.map(p=>p.title+' · '+p.artist+
   (p.percent==null?'':' · '+p.percent+'%'))].join(' — ');
  showPanel(tr('Historia de Instagram','Instagram Story'),'instagram',
   '<div class="storyComposer">'+
    '<div class="storyFrame"><img hidden id="storyPreview" alt="'+esc(caption)+'"></div>'+
    '<div class="storyToolbar">'+(back?'<button id="storyBack">'+ic('prev')+tr('Volver','Back')+'</button>':'')+
    '<div id="storyStyles" role="group" aria-label="'+tr('Color de la nebulosa','Nebula color')+'">'+
     styles.map((label,i)=>'<button disabled title="'+label+'" aria-label="'+label+'" aria-pressed="false" data-style="'+i+'">'+ic('ok')+'</button>').join('')+
    '</div>'+(copyLink?'<button id="storyLink" title="'+linkTip+'" aria-label="'+linkTip+'">'+ic('copy')+tr('Enlace','Link')+'</button>':'<span>9:16</span>')+'</div>'+
    '<div class="storyActions"><button hidden disabled class="primary" id="storyShare">'+ic('share')+tr('Compartir','Share')+'</button>'+
    '<a hidden class="chip" id="storyDownload">'+ic('download')+tr('Descargar','Download')+'</a>'+
    '<button hidden class="chip" id="storyRetry">'+tr('Reintentar','Try again')+'</button></div>'+
    '<small role="status" id="storyStatus"></small>'+
    (copyLink?'<input id="storyUrl" aria-label="URL" readonly hidden>':'')+'</div>');
  const preview=$('storyPreview'),status=$('storyStatus'),send=$('storyShare'),save=$('storyDownload'),retry=$('storyRetry');
  const buttons=$('storyStyles').querySelectorAll('button');
  const active=()=>preview===$('storyPreview');
  if(back)$('storyBack').onclick=back;
  if(copyLink)$('storyLink').onclick=async()=>{
   const link=$('storyLink'),field=$('storyUrl');
   link.disabled=true;
   try{
    const manual=await copyLink();
    if(!active())return;
    field.hidden=!manual;
    if(manual){field.value=manual;field.focus();field.select()}
    status.textContent=manual?tr('Copia esta URL para el sticker de enlace.','Copy this URL for the link sticker.'):
     tr('Enlace copiado. Pégalo en el sticker de enlace de Instagram.','Link copied. Paste it into the Instagram link sticker.');
   }catch{
    status.textContent=tr('No se pudo crear el enlace. Vuelve a intentarlo.','Could not create the link. Try again.');
   }finally{link.disabled=false}
  };
  let url,render,selected=orbit?1:0;
  panelCleanup=()=>{if(url)URL.revokeObjectURL(url)};
  async function update(index){
   selected=index;
   for(const button of buttons){
    button.disabled=true;
    button.setAttribute('aria-pressed',String(+button.dataset.style===index));
   }
   save.hidden=send.hidden=retry.hidden=true;
   if(copyLink)$('storyLink').disabled=true;
   status.textContent=tr('Creando tu historia…','Creating your story…');
   try{
    render??=await storyPoster.prepare(model);
    if(!active())return;
    const blob=await render(index);
    if(!active())return;
    if(url)URL.revokeObjectURL(url);
    url=URL.createObjectURL(blob);
    preview.src=save.href=url;
    save.download=name;
    save.hidden=preview.hidden=false;
    const data=payload(blob,name);
    send.hidden=!data;
    send.disabled=!data;
    status.textContent=data?
     tr('Elige Instagram o guarda la imagen y añádela a tu historia.','Choose Instagram or save the image and add it to your story.'):
     tr('Descarga la imagen y elígela al crear una historia en Instagram.','Download the image and select it when creating an Instagram Story.');
    send.onclick=async()=>{
     if(!data||send.disabled)return;
     send.disabled=true;
     try{await navigator.share(data)}
     catch(error){
      if(error.name!=='AbortError')status.textContent=tr('No se pudo compartir. Descarga la imagen para usarla en Instagram.',
       'Could not share. Download the image to use it on Instagram.');
     }finally{send.disabled=false}
    };
   }catch{
    if(!active())return;
    preview.hidden=true;
    retry.hidden=false;
    status.textContent=tr('No se pudo crear la imagen. Inténtalo otra vez.','Could not create the image. Try again.');
   }finally{
    if(copyLink&&active())$('storyLink').disabled=false;
    for(const button of buttons)button.disabled=false;
   }
  }
  for(const button of buttons)button.onclick=()=>update(+button.dataset.style);
  retry.onclick=()=>update(selected);
  return update(selected);
 }
 return {open};
})();
