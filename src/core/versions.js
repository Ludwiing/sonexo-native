// Identidad para recomendaciones. No modifica los títulos, las ediciones ni los
// identificadores que el reproductor necesita para abrir la grabación exacta.
const {recordingKey, affinityKey, primaryArtistKey} = (() => {
  const cache = new WeakMap();
  const fold = text => String(text || '').normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f'’]/g, '').replace(/\s+/g, ' ').trim();
  const words = text => text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const guest = /^(?:feat(?:uring)?|ft|with|con|w\/)\.?\s+(.+)$/;
  const feature = /\s+(?:feat(?:uring)?|ft)\.?\s+.+$/;
  const live = /^(?:live(?: (?:at|from|in|on|with|for|session|version|recording|concert|acoustic|unplugged|edit|[12]\d{3})\b.*)?|en (?:vivo|directo)\b.*|ao vivo\b.*)$/;
  const edition = /^(?:\d{4} )?(?:re ?master(?:ed|izado|izada)?|deluxe|anniversary|bonus track|explicit|clean|mono|stereo|demo|maqueta|unplugged|acoustic|acustic[oa]|instrumental|a cappella|acapella|sped up|slowed|re recorded|(?:alternative |alternate )?take \d+|version|edicion)\b/;
  const session = /^(?:(?:original |extended )?(?:studio|estudio|single|album|radio)(?: recording| session| cut)?|original|alternate|alternativ[ao]|extended|reverb)$/;
  const mix = /(?:^| )(?:re ?mix|mezcla|mix|edit|version|edition|remaster(?:ed)?|dub|demo|unplugged|acoustic|acustic[oa])(?: \d{4})?$/;
  const modifier = value => {
    const tag = words(value);
    return live.test(tag) || edition.test(tag) || session.test(tag) || mix.test(tag) ||
      /^(?:karaoke|cover|originally (?:performed|recorded) by|in the style of|al estilo de)\b/.test(tag);
  };

  function baseTitle(title, guests) {
    // Solo se recortan indicaciones reconocibles. «Live Forever» y subtítulos
    // como «9:15 (Nueve & Quince)» conservan sus palabras significativas.
    let base = title.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, (whole, round, square) => {
      const tag = (round || square || '').trim();
      const credit = tag.match(guest);
      if (credit) guests.push(words(credit[1]));
      return credit || modifier(tag) ? ' ' : whole;
    }).trim();
    const parts = base.split(/\s+[-–—|/]\s*|[–—]\s*/);
    const suffix = parts.findIndex((part, i) => i > 0 && (modifier(part) || guest.test(part)));
    if (suffix > 0 && guest.test(parts[suffix])) guests.push(words(parts[suffix].match(guest)[1]));
    if (suffix > 0) base = parts.slice(0, suffix).join(' ');
    const credit = base.match(feature);
    if (credit) guests.push(words(credit[0].trim().replace(guest, '$1')));
    base = base.replace(feature, '').trim()
      .replace(/\s+(?:live (?:at|from|in|on)\b.*|en (?:vivo|directo)\b.*|ao vivo\b.*|(?:\d{4} )?remaster(?:ed)?(?: \d{4})?|(?:acoustic|studio|live|album|radio|single|original) (?:version|edit)|remix|unplugged)$/, '');
    return words(base) || words(title);
  }

  function leadArtist(artist, albumArtist, guests) {
    const lead = artist.replace(/\s+[(\[]?(?:feat(?:uring)?|ft|with|con|w\/)\.?\s+.+$/, '')
      .replace(/\s+(?:y su|(?:and|&) (?:his|her)) (?:orquesta|banda|band|orchestra)\b.*$/, '')
      .replace(/\s+(?:and|&) the .+ (?:band|orchestra)$/, '');
    // Una coma o un «&» también puede ser parte de un nombre de grupo.
    // Solo se recorta la segunda firma si hay un crédito que lo confirma.
    const duo = lead.match(/^(.+?)(?:\s*,\s*|\s+(?:&|x|and|y)\s+)(.+)$/);
    if (duo && (words(duo[1]) === words(albumArtist) || guests.includes(words(duo[2]))))
      return words(duo[1]);
    return words(lead);
  }

  function identity(v) {
    if (!v || typeof v !== 'object' || v.t === '') return;
    const title = v.t || v.title, artist = v.artist || v.a?.artist, albumArtist = v.a?.artist;
    if (!title || !artist) return;
    const prior = cache.get(v);
    if (prior && prior.title === title && prior.artist === artist && prior.albumArtist === albumArtist)
      return prior;
    const guests = [];
    const name = baseTitle(fold(title), guests);
    const who = leadArtist(fold(artist), fold(albumArtist), guests);
    const key = who && name ? who + '|' + name : '';
    const entry = {title, artist, albumArtist, key, name, who};
    cache.set(v, entry);
    return entry;
  }

  // En una lista de afinidad reservar un solo lugar por título base. Los
  // créditos pueden cambiar entre un sencillo, una recopilación y el álbum.
  // La identidad de la grabación sigue distinguiendo a los intérpretes.
  return {
    primaryArtistKey: v => identity(v)?.who || '',
    recordingKey: v => identity(v)?.key || '',
    affinityKey: v => (v.t && identity(v)?.name) || keyOf(v)
  };
})();

function sameRecording(a, b) {
  const key = recordingKey(a);
  return key !== '' && key === recordingKey(b);
}
