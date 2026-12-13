import {readFileSync} from 'node:fs';

// Los módulos aislados omiten el arranque del navegador. Inyectar el idioma
// permite cambiar de vista sin tocar el entorno global ni recargar los datos.
const terms = Function('tr', readFileSync(new URL('../src/shared/music-terms.js', import.meta.url), 'utf8') + '\nreturn musicTerm');
export function localizedModule(locale, ...args) {
  const tr = (es, en) => locale.language === 'en' ? en : es;
  return Function('tr', 'musicTerm', ...args).bind(undefined, tr, terms(tr));
}
export const spanishModule = localizedModule.bind(null, {language:'es'});
