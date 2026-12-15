import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {guides} from './content.mjs';

const origin = 'https://www.sonexo.app';
const examples = {
  'bachata-rosa': ['Bachata Rosa', 'Juan Luis Guerra 4.40'],
  'obsesion': ['Obsesión', 'Aventura'],
  'blinding-lights': ['Blinding Lights', 'The Weeknd'],
  'ojitos-lindos': ['Ojitos Lindos', 'Bad Bunny, Bomba Estéreo'],
  'aventura': ['Aventura'],
  'the-weeknd': ['The Weeknd'],
  'bachata': ['Bachata']
};

function render(guide, lang, css) {
  const t = (es, en) => lang === 'es' ? es : en;
  const other = t('en','es');
  const page = guide[lang];
  const url = origin + page.path;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    url, name: page.title, description: page.description,
    inLanguage: lang, isPartOf: {'@id': origin + '/#website'}
  };
  const choices = guide.examples.map(id => {
    const [name, credits] = examples[id];
    const kind = id === 'bachata' ? t('Género','Genre') : t('Artista','Artist');
    return `<a href="/#ejemplo=${id}">
        <span class="record" aria-hidden="true"></span>
        <span>${name}<small>${credits || kind}</small></span>
        <span class="arrow" aria-hidden="true">↗</span>
      </a>`;
  });
  const sections = page.sections.map(([heading, content], index) => `<section>
      <h3><span aria-hidden="true">0${index+1}</span>${heading}</h3>
      <p>${content}</p>
    </section>`);
  const related = guides.filter(g => g !== guide).map(g =>
    `<a href="${g[lang].path}">${g[lang].label} <span aria-hidden="true">→</span></a>`);
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#090a10">
  <title>${page.title} | sonexo</title>
  <meta name="description" content="${page.description}">
  <link rel="canonical" href="${url}">
  <link rel="alternate" hreflang="es" href="${origin}${guide.es.path}">
  <link rel="alternate" hreflang="en" href="${origin}${guide.en.path}">
  <link rel="alternate" hreflang="x-default" href="${origin}${guide.es.path}">
  <link rel="icon" type="image/png" sizes="192x192" href="/assets/sonexo-192.png">
  <link rel="icon" type="image/svg+xml" href="/assets/sonexo-header.svg">
  <link rel="stylesheet" href="${css}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Sonexo">
  <meta property="og:title" content="${page.title}">
  <meta property="og:description" content="${page.description}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${origin}/assets/sonexo-512.png">
  <script type="application/ld+json">${JSON.stringify(schema)}</script>
</head>
<body>
  <header>
    <a class="brand" href="/">
      <img src="/assets/sonexo-header.svg" width="38" height="38" alt="">
      <img src="/assets/sonexo-wordmark.svg" width="102" height="17" alt="Sonexo">
    </a>
    <a href="${guide[other].path}" hreflang="${other}" lang="${other}">${t('English','Español')}</a>
    <a class="open" href="/">${t('Abrir mapa','Open map')} <span aria-hidden="true">↗</span></a>
  </header>
  <main>
    <div class="hero">
      <div>
        <div class="tag">${t('Guías de Sonexo','Sonexo guides')}</div>
        <h1>${page.title}</h1>
        <p>${page.intro}</p>
      </div>
      <nav class="mix" aria-label="${t('Ejemplos','Examples')}">
        <h2>${t('Prueba en el mapa','Try it on the map')}</h2>
        ${choices.join('\n        ')}
      </nav>
    </div>
    <article>
      <h2>${page.heading}</h2>
      ${sections.join('\n      ')}
      <aside>
        <h3>${page.note[0]}</h3>
        <p>${page.note[1]}</p>
      </aside>
    </article>
  </main>
  <footer>
    <h2>${t('Más guías','More guides')}</h2>
    ${related.join('\n    ')}
  </footer>
</body>
</html>
`;
}

export function guideFiles() {
  const css = readFileSync(new URL('./guide.css', import.meta.url),'utf8');
  const hash = createHash('sha256').update(css).digest('hex').slice(0,12);
  const files = {'assets/guide.css': css};
  // El mismo listado genera las páginas y el sitemap. Se omiten búsquedas y sesiones.
  const urls = [origin + '/'];
  for (const guide of guides) {
    for (const lang of ['es','en']) {
      const {path} = guide[lang];
      urls.push(origin + path);
      files[path.slice(1) + '.html'] = render(guide, lang, '/assets/guide.css?v=' + hash);
    }
  }
  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(url => '  <url><loc>' + url + '</loc></url>').join('\n')}
</urlset>
`;
  return files;
}
