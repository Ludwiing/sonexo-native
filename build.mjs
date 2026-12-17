import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {guideFiles} from './guides/render.mjs';
import {pending} from './scripts/version.mjs';
import {Script} from 'node:vm';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';

const source = file => readFileSync(new URL('./src/' + file, import.meta.url), 'utf8');

// El motor se comparte con las pruebas y se evalúa antes de crear la interfaz.
export const engineFiles = [
  'data/themes.js',
  'core/catalog.js',
  'core/storage.js',
  'core/versions.js',
  'core/lyric-profile.js',
  'core/song-language.js',
  'data/holiday-harmony.js',
  'data/rock-harmony.js',
  'data/pop-harmony.js',
  'data/latin-harmony.js',
  'core/harmony.js',
  'core/affinity.js',
  'features/map/network.js',
  'features/map/layout.js',
  'features/map/album.js',
  'core/shuffle-affinity.js',
  'core/affinity-groups.js',
  'core/musical-network.js',
];

const scripts = [
  ...engineFiles,
  'shared/icons.js',
  'shared/language.js',
  'shared/music-terms.js',
  'shared/ui.js',
  'shared/artwork.js',
  'shared/rows.js',
  'services/itunes.js',
  'services/catalog.js',
  'services/recommendations.js',
  'features/map/discovery.js',
  'features/map/interactions.js',
  'features/player/previews.js',
  'features/player/next-in-loop.js',
  'features/player/affinity-loop.js',
  'features/player/loop-motion.js',
  'features/player/audio-session.js',
  'services/spotify-embed.js',
  'services/soundcloud.js',
  'features/library/soundcloud.js',
  'features/player/music-services.js',
  'features/player/player.js',
  'data/related-releases.js',
  'data/seasonal.js',
  'data/chart-artists.js',
  'data/chart-global.js',
  'features/charts/global.js',
  'features/map/viewport.js',
  'features/map/leader-visibility.js',
  'features/map/render.js',
  'features/map/history.js',
  'features/map/origin.js',
  'features/map/navigation.js',
  'features/map/shuffle.js',
  'features/map/events.js',
  'features/map/affinity-tabs.js',
  'features/map/artist-tree.js',
  'shared/panel.js',
  'features/library/album.js',
  'features/library/collection.js',
  'features/settings/appearance.js',
  'features/settings/affinity.js',
  'features/settings/guide.js',
  'services/spotify.js',
  'services/musickit.js',
  'services/apple-export.js',
  'services/apple-playback.js',
  'services/spotify-playback.js',
  'data/youtube.js',
  'features/player/floating-video.js',
  'features/player/picture-in-picture.js',
  'services/youtube-playback.js',
  'services/youtube-export.js',
  'services/lyrics.js',
  'features/player/lyric-reader.js',
  'features/map/lyric-affinity.js',
  'features/account/account.js',
  'features/player/youtube-controls.js',
  'features/playlist/mix.js',
  'features/playlist/transfer.js',
  'features/playlist/playlist.js',
  'features/compare/vocabulary.js',
  'features/compare/composition.js',
  'features/compare/compare.js',
  'features/motion/orbit-surface.js',
  'features/motion/motion.js',
  'features/explore3d/explore3d.js',
  'features/search/local.js',
  'features/search/network-search.js',
  'features/search/artist-hits.js',
  'features/search/search.js',
  'features/map/display.js',
  'features/mobile/menu.js',
  'features/motion/idle-orbit.js',
  'features/library/galaxy-layout.js',
  'features/library/galaxies.js',
  'features/library/galaxy-cards.js',
  'features/account/profile.js',
  'features/account/orbit-catalog.js',
  'features/account/orbit-layout.js',
  'features/account/orbit.js',
  'features/account/solar-texture.js',
  'features/account/sun.js',
  'features/share/story-data.js',
  'features/share/story-poster.js',
  'features/share/story-audio.js',
  'features/share/story-video.js',
  'features/share/story-share.js',
  'features/player/player-tools.js',
  'features/player/reload.js',
  'features/map/tv-link.js',
  'features/map/tv-map.js',
  'features/map/tv-tab.js',
  'features/map/tv-session.js',
  'main.js',
  'shared/update-notice.js',
];

const styles = [
  'styles/base.css',
  'features/map/network.css',
  'styles/controls.css',
  'features/playlist/playlist.css',
  'features/compare/compare.css',
  'styles/responsive.css',
  'features/player/loop-motion.css',
  'features/motion/motion.css',
  'features/explore3d/explore3d.css',
  'features/account/account.css',
  'features/charts/global.css',
  'features/mobile/mobile.css',
  'features/player/youtube.css',
  'features/player/lyric-reader.css',
  'styles/spotify.css',
  'features/map/affinity-tabs.css',
  'features/search/network-search.css',
  'styles/header.css',
  'features/settings/appearance.css',
  'styles/appearance.css',
  'features/mobile/compact.css',
  'features/mobile/nodes.css',
  'features/account/profile.css',
  'features/library/galaxy-cards.css',
  'features/player/music-services.css',
  'features/player/floating-video.css',
  'features/player/lyric-dock.css',
  'features/player/transport-dock.css',
  'features/account/orbit.css',
  'features/map/display.css',
  'features/map/tv.css',
  'features/share/story.css',
  'styles/update-notice.css',
];

// Todo lo que se incluya aquí será público en el navegador.
function serviceConfig() {
  // Keep embeds available while Spotify sign-in is suspended.
  const spotifyId = process.env.SONEXO_SPOTIFY_PAUSED === '1' || process.env.SONEXO_SPOTIFY_PROFILE_SHA256 ? '' : process.env.SONEXO_SPOTIFY_CLIENT_ID || '';
  const appleToken = process.env.SONEXO_MUSICKIT_WEB_TOKEN || '';
  if (spotifyId && !/^[a-zA-Z0-9]{32}$/.test(spotifyId))
    throw Error('ID público de Spotify incorrecto');
  if (appleToken && !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(appleToken))
    throw Error('Se requiere un JWT web de MusicKit');
  const appleServer = Boolean(process.env.SONEXO_MUSICKIT_TEAM_ID &&
    process.env.SONEXO_MUSICKIT_KEY_ID && process.env.SONEXO_MUSICKIT_PRIVATE_KEY);
  const youtubeSearch=true;
  const youtubeClientId = process.env.SONEXO_YOUTUBE_CLIENT_ID?.trim() || '';
  if (youtubeClientId && !/^\d+(?:-[\w-]+)?\.apps\.googleusercontent\.com$/.test(youtubeClientId))
    throw Error('Se requiere el ID público del cliente web de Google');
  return {spotifyId, appleToken:appleServer?'':appleToken, appleServer, youtubeSearch, youtubeClientId};
}

// Cada URL cambia solo cuando cambia el archivo al que apunta.
const fingerprint = data => createHash('sha256').update(data).digest('hex').slice(0, 12);
function versionUrls(text, files) {
  return text.replace(/"\.\/(assets\/[^"]+|manifest\.webmanifest|favicon\.ico)"/g, (_, path) => {
    return '"./' + path + '?v=' + fingerprint(files[path]) + '"';
  });
}

export function compile({minify=false, commit=process.env.VERCEL_GIT_COMMIT_SHA}={}) {
  const {version} = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const changes = pending(readFileSync(new URL('./CHANGELOG.md', import.meta.url), 'utf8'), version);
  // Mantener la versión local legible. En producción calcular las huellas
  // después de compactar para que correspondan a los bytes publicados.
  const transform = minify && createRequire(import.meta.url)('esbuild').transformSync;
  const compact = (code, loader='js') => minify ? transform(code, {
    loader, charset:'utf8', target:'esnext', minify:true, legalComments:'inline'
  }).code : code;
  const catalog = JSON.parse(source('data/catalog.json'));
  if (!catalog.every(a => a.title && a.artist && a.tracks?.length && a.tags?.length &&
    (!a.tempos || a.tempos.length === a.tracks.length))) {
    throw Error('Metadatos de álbum incompletos');
  }
  const bundle = files => files.map(file => {
    const code=source(file);
    // El catálogo de videos se importa también desde la función de Vercel.
    return '/* ' + file + ' */\n' + (['data/youtube.js','features/library/galaxy-layout.js'].includes(file) ? code.replace(/^export \{[^}]+\};$/m,'') : code);
  }).join('\n');
  // El codificador solo se descarga al crear un video. Conservar el aviso
  // MPL del paquete y distribuir el módulo separado del código de Sonexo.
  const media = readFileSync(new URL('./node_modules/mediabunny/dist/bundles/mediabunny.min.mjs', import.meta.url));
  const solarWorker = compact(source('features/account/solar-texture.js') + `
const textures=drawSolarLayers((w,h)=>new OffscreenCanvas(w,h)).map(layer=>layer.transferToImageBitmap());
self.postMessage(textures,textures);`);
  new Script(solarWorker, {filename:'solar-worker.js'});
  const config = serviceConfig();
  const js = compact([
    "(async () => {\n'use strict';",
    `const loadStoryMedia=()=>import("/assets/mediabunny.js?v=${fingerprint(media)}");`,
    `const solarWorkerUrl="/assets/solar-worker.js?v=${fingerprint(solarWorker)}";`,
    bundle(['core/orbit.js']).replace('export function applyOrbit','function applyOrbit'),
    bundle(['features/account/session.js']),
    'const SEED = ' + JSON.stringify(catalog) + ';',
    'const spotifyTracks = ' + JSON.stringify(JSON.parse(source('data/spotify-tracks.json'))) + ';',
    'const streamSources = ' + JSON.stringify(JSON.parse(source('data/stream-reports.json'))) + ';',
    'const services = ' + JSON.stringify(config) + ';',
    // Production OAuth is registered only for the canonical origin.
    process.env.VERCEL_ENV==='production' && config.spotifyId
      ? "if(location.origin!=='https://www.sonexo.app')services.spotifyId='';" : '',
    bundle(scripts),
    '})();',
  ].join('\n'));
  new Script(js, {filename: 'sonexo.js'});
  // La pestaña y la cabecera usan la misma onda blanca que los PNG de inicio.
  const logo = source('assets/sonexo-squircle.svg');
  function headerMark(svg) {
    return svg.replace('viewBox="0 0 330 330"', 'viewBox="-14 -14 358 358"')
      .replace(/    <mask [\s\S]*?<\/mask>\n/, '')
      .replace(' mask="url(#network)"', '')
      .replace('</svg>', '  <use xlink:href="#wave" color="#ffffff"/>\n</svg>');
  }
  const green = logo.replace('#ff714f', '#73f6a1').replace('#ff354b', '#1ed760').replace('#ed0b45', '#06ab50');
  // Un azul más profundo en el centro mantiene nítida la onda blanca a 16 px.
  const neon = logo.replace('#ff714f', '#29e5de').replace('#ff354b', '#4787fb').replace('#ed0b45', '#aa79ff');
  const files = {
    'robots.txt': source('robots.txt'),
    'privacidad.html': source('privacidad.html'),
    ...guideFiles(),
    'favicon.ico': readFileSync(new URL('./src/assets/favicon.ico', import.meta.url)),
    'assets/sonexo-squircle.svg': logo,
    'assets/sonexo.svg': logo,
    'assets/sonexo-green.svg': green,
    'assets/sonexo-header.svg': headerMark(logo),
    'assets/sonexo-header-green.svg': headerMark(green),
    'assets/sonexo-header-neon.svg': headerMark(neon),
    'assets/sonexo-wordmark.svg': source('assets/sonexo-wordmark.svg'),
    ...Object.fromEntries([
      'apple-touch-icon.png', 'sonexo-192.png', 'sonexo-512.png', 'sonexo-maskable.png',
      'nebula-soft.webp', 'nebula-mist.webp',
    ].map(name => {
      const path = 'assets/' + name;
      return [path, readFileSync(new URL('./src/' + path, import.meta.url))];
    })),
    'assets/sonexo.css': compact(bundle(styles),'css'),
    'assets/sonexo.js': js,
    'assets/solar-worker.js': solarWorker,
    'assets/mediabunny.js': media,
  };
  // Respaldo para los accesos que buscan el icono de Apple en la raíz.
  files['apple-touch-icon.png'] = files['assets/apple-touch-icon.png'];
  files['manifest.webmanifest'] = versionUrls(source('manifest.webmanifest'), files);
  // La pestaña conserva su versión. El diagnóstico público se consulta
  // a demanda y distingue despliegues aunque compartan número de versión.
  files['index.html'] = versionUrls(source('index.html'), files)
    .replace('<head>', '<head>\n    <meta name="application-version" content="' + version + '">');
  const revision = fingerprint(files['index.html']);
  files['version.txt'] = revision;
  files['index.html'] = files['index.html'].replace('<head>', `<head>\n    <meta name="sonexo-version" content="${revision}">`);
  files['version.json'] = JSON.stringify({
    version,
    commit: typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit) ? commit : null,
    pending: {minor:changes.minors, important:changes.important},
    assets: {js:fingerprint(js), css:fingerprint(files['assets/sonexo.css'])},
  }, null, 2) + '\n';
  // cleanUrls resuelve /tv directamente, sin reescribir a /index.html.
  files['tv.html'] = files['index.html'].replace('<head>', '<head>\n    <meta name="robots" content="noindex">');
  return files;
}

export function build() {
  const files = compile({minify:true});
  const dist = new URL('./dist/', import.meta.url);
  for (const [file, content] of Object.entries(files)) {
    const destination = new URL(file, dist);
    mkdirSync(new URL('.', destination), {recursive: true});
    writeFileSync(destination, content);
  }
  console.log('Sonexo · ' + Object.keys(files).length + ' archivos en ' + fileURLToPath(dist));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) build();
