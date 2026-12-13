// Firma exclusivamente en Node. Las claves de Apple nunca pasan al cliente.
import {createPrivateKey,sign} from 'node:crypto';

const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const lifetime=24*60*60;
const identifier=/^[A-Z0-9]{10}$/;

function siteOrigins(env) {
 const sites=(env.SONEXO_MUSICKIT_ORIGINS ||
  'https://www.sonexo.app,https://sonexo.app,https://sonexo-music.vercel.app').split(',').map(s=>s.trim());
 if(!env.VERCEL)sites.push('http://127.0.0.1:'+(env.PORT||'3000'));
 return [...new Set(sites)].map(site=>{
  const url=new URL(site);
  if(url.origin!==site || (url.protocol!=='https:' && !(url.protocol==='http:'&&url.hostname==='127.0.0.1')))
    throw Error('Origen de MusicKit incorrecto');
  return site;
 });
}

export function developerToken(env,now=Math.floor(Date.now()/1000)) {
 const {SONEXO_MUSICKIT_TEAM_ID:team,SONEXO_MUSICKIT_KEY_ID:id,SONEXO_MUSICKIT_PRIVATE_KEY:key}=env;
 if(!identifier.test(team)||!identifier.test(id)||!key)throw Error('Configuración de MusicKit incompleta');
 const privateKey=createPrivateKey(key.replace(/\\n/g,'\n'));
 if(privateKey.asymmetricKeyType!=='ec'||privateKey.asymmetricKeyDetails?.namedCurve!=='prime256v1')
  throw Error('Se requiere una clave P-256 de MusicKit');
 const exp=now+lifetime;
 const body=encode({alg:'ES256',kid:id})+'.'+encode({iss:team,iat:now,exp,origin:siteOrigins(env)});
 const signature=sign('sha256',Buffer.from(body),{key:privateKey,dsaEncoding:'ieee-p1363'});
 return {token:body+'.'+signature.toString('base64url'),expires:exp};
}

let current;
export default function musicKit(req,res) {
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 if(req.method!=='GET'){
  res.setHeader('Allow','GET');
  res.writeHead(405).end();
  return;
 }
 try{
  if(!current || current.expires<Date.now()/1000+3600) current=developerToken(process.env);
  res.end(JSON.stringify(current));
 }catch{
  res.writeHead(503).end(JSON.stringify({available:false}));
 }
}
