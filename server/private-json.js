import {get} from '@vercel/blob';

// El SDK se autentica ante Blob. La marca adicional permite al firewall
// distinguir estas lecturas internas de una visita con navegador.
export function readPrivateJson(pathname){
  if(!/^(?:profiles\/v1\/[a-f0-9]{64}|public-galaxies\/v1\/g[A-Za-z0-9_-]{12})\.json$/.test(pathname)){
    throw Error('Invalid private document path');
  }
  const reader=process.env.SONEXO_BLOB_READER;
  // Mantener el ETag de los bytes originales en perfiles comprimibles.
  return get(pathname,{access:'private',useCache:false,headers:{
    'Accept-Encoding':'identity',...(reader?{'x-sonexo-reader':reader}:{})
  }});
}
