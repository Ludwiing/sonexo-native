function accountEntry(){
 return '<button class="profileEntry" id="openProfile">'+ic('account')+'<span><b>'+
  esc(profileSession.name||tr('Mi perfil','My profile'))+'</b><small>'+
  (profileSession.name?tr('Galaxias y playlists','Galaxies and playlists'):tr('Iniciar sesión o crear cuenta','Sign in or create account'))+
  '</small></span>'+ic('next')+'</button>';
}

function profilePanel(register=false){
 const user=profileSession.name;
 if(user)return libraryPanel();
 const heading=register?tr('Crear cuenta','Create account'):tr('Iniciar sesión','Sign in');
 const action=register?'register':'login';
 showPanel(tr('Mi perfil','My profile'),'account','<div class="libraryPanel">'+
  '<h3>'+heading+'</h3><p>'+tr('Guarda tus galaxias, playlists, favoritos y ajustes de Sonexo para abrirlos en otro dispositivo.',
   'Save your galaxies, playlists, favorites and Sonexo settings across devices.')+'</p>'+
  '<form id="authForm"><label>'+tr('Usuario','Username')+
  '<input required name="username" autocomplete="username" autocapitalize="none" spellcheck="false" pattern="[a-zA-Z0-9_\\-]{3,32}" minlength="3" maxlength="32"></label>'+
  '<label>'+tr('Contraseña','Password')+'<input required type="password" name="password" autocomplete="'+(register?'new':'current')+'-password" minlength="12" maxlength="128"></label>'+
  (register?'<small>'+tr('Usa entre 3 y 32 letras sin acentos, números, guion o guion bajo. Elige una contraseña de al menos 12 caracteres y guárdala. No hay recuperación por correo.',
   'Use 3–32 letters, numbers, dashes or underscores. Keep your password of at least 12 characters safe. Email recovery is unavailable.')+'</small>':'')+
  '<button class="primary" type="submit">'+heading+'</button></form><small id="authMsg" role="status"></small>'+
  '<button class="chip" id="switchAuth">'+(register?tr('Ya tengo cuenta','I have an account'):tr('Crear cuenta','Create account'))+'</button>'+
  '<button class="smallLink" id="localLibrary">'+tr('Mis guardados en este dispositivo','Saved on this device')+'</button></div>');
 $('switchAuth').onclick=()=>profilePanel(!register);
 $('localLibrary').onclick=()=>libraryPanel();
 $('authForm').onsubmit=e=>{
  e.preventDefault();
  const form=e.currentTarget;
  submitProfile(action,{name:form.elements.username.value,password:form.elements.password.value},form.querySelector('button'));
 };
}
async function submitProfile(action,params,button){
 const msg=$('authMsg');
 button.disabled=true;
 msg.textContent=tr('Un momento…','One moment…');
 try{await profileSession.change(action,params)}
 catch(e){
  button.disabled=false;
  msg.textContent=e.status===409?tr('Ese usuario ya existe.','Username already taken.'):
   e.status===401?tr('Revisa el usuario y la contraseña.','Check your username and password.'):
   e.status===429?tr('Espera un minuto antes de reintentar.','Wait a minute before retrying.'):
   tr('No se pudo completar. Verifica la conexión y vuelve a intentar.','Could not complete this action. Check your connection and try again.');
 }
}

// El historial de escuchas se alimenta de PLAYING, nunca de la navegación.
// Solo la playlist que se guarda expresamente se sincroniza con la cuenta.
function rememberListen(v){
 if(!v?.t)return;
 const history=read('heard');
 const single=galaxies.encodeTrack(v);
 if(!galaxies.validTrack(single))return;
 const key=keyOf(v);
 if(history.at(-1)?.key===key)return;
 save('heard',[...history.slice(-49),{key,track:single}]);
}
function libraryPanel(){
 const user=profileSession.name;
 const lists=read('playlists'),maps=read('galaxies');
 const heard=read('heard').filter(e=>galaxies.validTrack(e.track));
 const entries=(list,kind)=>list.map(({title,data,tracks},i)=>
  '<div class="libraryRow"><button data-open-'+kind+'="'+i+'">'+ic(kind==='map'?'rotate':'mix')+
  '<span><b>'+esc(title)+'</b><small>'+(tracks?mixCount(tracks.length):data[1].length+tr(' conexiones',' connections'))+
  '</small></span></button><button class="icon" aria-label="'+tr('Quitar ','Remove ')+esc(title)+'" data-remove-'+kind+'="'+i+'">'+ic('x')+'</button></div>').join('');
 const account=user?'<div class="libraryRow"><b>'+esc(user)+'</b><small id="syncNote" role="status"></small><button class="smallLink" id="syncNow">'+tr('Sincronizar','Sync')+'</button></div>':accountEntry();
 const details=user?'<button class="chip" id="logout">'+tr('Cerrar sesión','Sign out')+'</button>'+
  '<details><summary>'+tr('Eliminar cuenta','Delete account')+'</summary>'+
  '<form id="removeProfile"><label>'+tr('Para borrar tus datos de forma permanente, confirma tu contraseña.','Confirm your password to permanently delete your data.')+
  '<input name="password" required type="password" autocomplete="current-password" minlength="12" maxlength="128"></label>'+
  '<button class="chip" type="submit">'+tr('Eliminar mi cuenta y mis datos','Delete my account and data')+'</button></form></details><small id="authMsg" role="status"></small>':'';
 showPanel(tr('Mi biblioteca','My library'),'bookmark','<div class="libraryPanel">'+account+
  '<h3>'+tr('Mis galaxias','My galaxies')+'</h3>'+(entries(maps,'map')||'<small>'+tr('Pulsa Compartir en un mapa de canciones para guardarlo.','Tap Share on a song map to save it.')+'</small>')+
  '<h3>'+tr('Mis playlists','My playlists')+'</h3>'+entries(lists,'list')+
  '<form id="makeHistory"><label>'+tr('Crear con mis últimas escuchas','Create from recently played')+
  '<input name="title" required maxlength="80" value="'+tr('Mi recorrido','My journey')+' '+(lists.length+1)+'"></label>'+
  '<label>'+tr('Canciones recientes','Recent songs')+'<select name="count">'+[5,10,20,50].map(n=>
   '<option value="'+n+'" '+(n===10?'selected':'')+'>'+tr('Últimas ','Last ')+n+'</option>').join('')+'</select></label>'+
  '<small>'+tr('Canciones disponibles','Songs available')+' · '+new Set(heard.map(e=>e.key)).size+'</small>'+
  '<button type="submit" class="primary" '+(!heard.length?'disabled':'')+'>'+ic('mix')+tr('Crear playlist','Create playlist')+'</button></form>'+
  '<button class="chip" id="goSaved">'+ic('bookmark')+tr('Canciones y álbumes guardados','Saved songs and albums')+'</button>'+details+'</div>');
 if(user){
  profileSession.status();
  $('syncNow').onclick=async()=>{await profileSession.flush();profileSession.status()};
  $('logout').onclick=e=>submitProfile('logout',{},e.currentTarget);
  $('removeProfile').onsubmit=e=>{
   e.preventDefault();
   submitProfile('delete',{password:e.currentTarget.elements.password.value},e.currentTarget.querySelector('button'));
  };
 }else $('openProfile').onclick=()=>profilePanel();
 $('goSaved').onclick=()=>collection('saved');
 const showList=list=>showMix({title:list.title,collectionId:list.id,tracks:list.tracks.map(galaxies.decodeTrack)});
 $('makeHistory').onsubmit=e=>{
  e.preventDefault();
  const fields=e.currentTarget.elements;
  const recent=new Map();
  for(const {key,track} of heard){
   recent.delete(key);recent.set(key,track);
  }
  const tracks=[...recent.values()].slice(-Number(fields.count.value));
  if(!tracks.length)return;
  const list={id:crypto.randomUUID(),title:fields.title.value.trim()||tr('Mi recorrido','My journey'),tracks};
  if(save('playlists',[list,...lists]))showList(list);
  else notify(tr('No se pudo guardar la playlist.','Could not save the playlist.'));
 };
 for(const [kind,rows,key] of [['map',maps,'galaxies'],['list',lists,'playlists']]){
  for(const el of panel.querySelectorAll('[data-open-'+kind+']')){
   const row=rows[+el.getAttribute('data-open-'+kind)];
   el.onclick=()=>kind==='map'?galaxies.open(row.data):showList(row);
  }
  for(const el of panel.querySelectorAll('[data-remove-'+kind+']')){
   el.onclick=()=>{
    const index=+el.getAttribute('data-remove-'+kind);
    save(key,rows.filter((_,i)=>i!==index));libraryPanel();
   };
  }
 }
}
