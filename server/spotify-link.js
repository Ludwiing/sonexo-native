import {createHash, randomBytes} from 'node:crypto';
import {CompactEncrypt, compactDecrypt} from 'jose';

const scopes=['streaming','user-modify-playback-state'];
const accounts='https://accounts.spotify.com';
const sha=value=>createHash('sha256').update(value).digest();
const random=()=>randomBytes(32).toString('base64url');

// The allowlist belongs to the server. Never trust a provider or profile
// supplied by the browser, including during a callback or a token renewal.
export function spotifyConfig(row,origin,local){
  const client=process.env.SONEXO_SPOTIFY_CLIENT_ID?.trim();
  const key=process.env.SONEXO_SPOTIFY_LINK_KEY;
  if(!/^[a-z0-9]{32}$/i.test(client||'')||!/^[a-f0-9]{64}$/.test(key||''))return;
  if(!row.googleLink&&row.provider!=='google')return;
  if(sha(row.name.toLowerCase()).toString('hex')!==process.env.SONEXO_SPOTIFY_PROFILE_SHA256)return;
  if(local?!/^http:\/\/(127\.0\.0\.1|\[::1\]):\d+$/.test(origin):origin!=='https://www.sonexo.app')return;
  return {client,key:Buffer.from(key,'hex'),uri:origin+'/'};
}

async function exchange(client,params){
  const res=await fetch(accounts+'/api/token',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(6500),body:new URLSearchParams({client_id:client,...params})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok){
    if(data.error==='invalid_grant')return {error:'expired'};
    if(res.status===429)return {error:'limit'};
    return {error:'provider'};
  }
  if((params.code||data.scope!=null)&&!scopes.every(s=>data.scope?.split(' ').includes(s)))return {error:'scope'};
  const refresh=data.refresh_token||params.refresh_token;
  if(!data.access_token||!refresh||!(data.expires_in>0))return {error:'provider'};
  return {refresh,access:data.access_token,until:Date.now()+data.expires_in*1000};
}

async function seal(key,credentials){
  return new CompactEncrypt(Buffer.from(JSON.stringify(credentials)))
    .setProtectedHeader({alg:'dir',enc:'A256GCM'}).encrypt(key);
}

export async function spotifyAction({config,id,row,session,body,save,send}){
  const {client,uri,key}=config;
  const {action,state,code}=body;
  const fail=error=>send(error==='limit'?429:422,{error});
  if(action==='spotifyBegin'){
    const flow={state:'sx-play-'+random(),verifier:random(),at:Date.now()};
    session.spotifyFlow=flow;
    await save();
    const query=new URLSearchParams({client_id:client,response_type:'code',redirect_uri:uri,
      state:flow.state,scope:scopes.join(' '),show_dialog:'true',code_challenge_method:'S256',
      code_challenge:sha(flow.verifier).toString('base64url')});
    return send(200,{state:flow.state,url:accounts+'/authorize?'+query});
  }
  if(action==='spotifyUnlink'){
    delete row.spotify;
    for(const s of row.sessions)delete s.spotifyFlow;
    await save();
    return send(200,{linked:false});
  }
  let tokens,label=row.spotify?.label;
  if(action==='spotifyLink'){
    const flow=session.spotifyFlow;
    if(!flow||state!==flow.state||Date.now()-flow.at>=900000||typeof code!=='string'||!code||code.length>4096)
      return fail('expired');
    tokens=await exchange(client,{grant_type:'authorization_code',code,redirect_uri:uri,code_verifier:flow.verifier});
    if(tokens.error)return fail(tokens.error);
    // Spotify can authorize a redirect but deny the first API call for
    // accounts outside the app's permitted users.
    const me=await fetch('https://api.spotify.com/v1/me',{redirect:'error',signal:AbortSignal.timeout(3500),
      headers:{Authorization:'Bearer '+tokens.access}});
    if(!me.ok)return fail(me.status===403?'denied':me.status===429?'limit':'provider');
    const user=await me.json();
    const account=user.account_id||user.id;
    if(typeof account!=='string'||!account)return fail('provider');
    tokens.account=account;
    label=String(user.display_name||'Spotify').slice(0,80);
    delete session.spotifyFlow;
  }else{
    if(!row.spotify)return fail('expired');
    let saved;
    try{
      const {plaintext}=await compactDecrypt(row.spotify.secret,key,{keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM']});
      saved=JSON.parse(Buffer.from(plaintext).toString());
    }catch{return fail('expired')}
    if(saved.id!==id||saved.client!==client)return fail('expired');
    if(saved.until>Date.now()+60000&&body.rejectedUntil!==saved.until)
      return send(200,{access:saved.access,until:saved.until,label,linked:true});
    tokens=await exchange(client,{grant_type:'refresh_token',refresh_token:saved.refresh});
    if(tokens.error){
      if(tokens.error==='expired'){delete row.spotify;await save()}
      return fail(tokens.error);
    }
    tokens.account=saved.account;
  }
  row.spotify={label,secret:await seal(key,{...tokens,id,client})};
  await save();
  return send(200,{access:tokens.access,until:tokens.until,label,linked:true});
}
