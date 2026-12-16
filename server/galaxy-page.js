import catalog from '../src/data/catalog.json' with {type:'json'};
const albums=new Map(catalog.map(album=>[album.url.split('/').pop(),album]));
export function catalogTrack(track){
 const album=albums.get(track[0]);
 return track.length===2&&album?.tracks.includes(track[1])?album:null;
}

const escape=value=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function galaxyPage(html,id,data){
 const [root]=data;
 const title=escape(root[1])+"'s Galaxy";
 const artist=root[2]||catalogTrack(root)?.artist;
 const description=escape((artist?artist+' · ':'')+'Explore similar songs on Sonexo.');
 const url='https://www.sonexo.app/'+id,image=url+'/preview.jpg';
 const metadata=`<title>${title}</title>
    <meta name="description" content="${description}">
    <meta name="robots" content="noindex">
    <link rel="canonical" href="${url}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Sonexo">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${description}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="760">
    <meta property="og:image:alt" content="${title} · Sonexo">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${description}">
    <meta name="twitter:image" content="${image}">`;
 // Never interpret a title as HTML, replacement syntax or a closing script.
 const payload=JSON.stringify(data).replaceAll('<','\\u003c');
 return html.replace(/<meta\s+name="description"[^>]*>|<link rel="canonical"[^>]*>|<meta property="og:[^>]*>|<script type="application\/ld\+json">[\s\S]*?<\/script>/g,'')
  .replace(/<title>[^<]*<\/title>/,()=>metadata)
  .replace('</head>',()=>`<script type="application/json" id="sharedGalaxy" data-code="${id}">${payload}</script>\n  </head>`);
}
