import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import chart from './api/chart.js';
import lyrics from './api/lyrics.js';
import streams from './api/streams.js';
import artists from './api/artists.js';
import storyAudio from './api/story-audio.js';
import preview from './api/preview.js';
import search from './api/search.js';
import musicKit from './api/musickit.js';
import youtube from './api/youtube.js';
import {galaxyHandler} from './server/galaxy-links.js';
import {withTvSignal,localSignals} from './server/tv-signal.js';
import {profileHandler,identityCallback} from './server/profiles.js';
import {compile} from './build.mjs';

const port = Number(process.env.PORT || 3000);
const dev = process.argv.includes('--dev');
// Compartir con Vercel las cabeceras generales sin aplicar la caché de producción.
const config = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'));
const commonHeaders = config.headers.find(rule => rule.source === '/(.*)').headers;
const types = {
  html: 'text/html; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
  ico: 'image/x-icon',
  webmanifest: 'application/manifest+json',
};
let files = compile();
// El servidor local de desarrollo no escribe en cuentas de producción.
const links=new Map();
const galaxy=withTvSignal(galaxyHandler({
 async load(id){return links.get(id)},
 async create(id,json){links.set(id,json)}
},()=>files['index.html']),localSignals(),{local:true});
const users=new Map();
const accountStore={
  async load(id){return structuredClone(users.get(id))},
  async write(id,data,etag){
    if(users.get(id)?.etag!==etag)throw Error('already exists');
    users.set(id,{data,etag:(etag||0)+1});
  },
  async remove(id,etag){
    if(users.get(id)?.etag!==etag)throw Error('precondition failed');
    users.delete(id);
  }
};
const profile=profileHandler(accountStore,true);
const callback=identityCallback(accountStore,true);

const server = createServer((req, res) => {
  for (const {key, value} of commonHeaders) res.setHeader(key, value);
  const path = req.url.split('?')[0];
  if (path === '/api/galaxy') return galaxy(req,res);
  if (path === '/api/auth') return callback(req,res);
  if (path === '/api/profile') return profile(req, res);
  if (path === '/api/chart') return chart(req, res);
  if (path === '/api/lyrics') return lyrics(req, res);
  if (path === '/api/streams') return streams(req, res);
  if (path === '/api/artists') return artists(req, res);
  if (path === '/api/story-audio') return storyAudio(req, res);
  if (path === '/api/preview') return preview(req, res);
  if (path === '/api/search') return search(req, res);
  if (path === '/api/musickit') return musicKit(req, res);
  if (path === '/api/youtube') return youtube(req, res);
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  const shared=path.match(/^\/(g[A-Za-z0-9_-]{12})(\/preview\.jpg)?$/);
  const key = shared?'index':path.slice(1) || 'index';
  const file = Object.hasOwn(files, key + '.html') ? key + '.html' : key;
  if (!Object.hasOwn(files, file)) return res.writeHead(404).end();
  if (dev && (file.endsWith('.html') || file === 'version.json')) {
    try { files = compile(); }
    catch (error) {
      console.error(error);
      return res.writeHead(500, {'Content-Type':'text/plain; charset=utf-8'}).end(error.message);
    }
  }
  if(shared){
    req.query={[shared[2]?'image':'page']:shared[1]};
    return galaxy(req,res);
  }
  const type = types[file.split('.').pop()];
  res.writeHead(200, {'Content-Type': type, 'Cache-Control':'no-store'});
  res.end(files[file]);
});
server.listen(port, '127.0.0.1', () =>
  console.log('Sonexo en http://127.0.0.1:' + server.address().port));
