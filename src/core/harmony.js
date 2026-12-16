// Una ficha representa un fragmento armónico y una forma simplificada.
// Dos ediciones con títulos distintos pueden tener arreglos diferentes.
const harmony = (() => {
  const builtIn = new Map(), custom = new Map();
  const key = v => clean(v.artist)+'|'+clean(v.t||v.title);
  const sections = {I:'intro',V:'verso',P:'preestribillo',C:'estribillo',B:'puente',S:'instrumental',O:'cierre',R:'refrán',D:'drop'};
  const notes = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  function chord(symbol) {
    const m = /^([A-G])([#b]?)(maj|min|dim|aug|sus[24]?|m|M|°|ø|\+)?((?:add)?(?:2|4|5|6|7|9|11|13))?(?:\/[A-G][b#]?)?$/.exec(symbol);
    if (!m) throw Error(tr('Revisa el acorde «','Check the chord “')+symbol+tr('». Usa cifrado como C, F#m, Bb o G7.','”. Use notation such as C, F#m, Bb or G7.'));
    const root = (notes[m[1]]+(m[2]==='#'?1:m[2]==='b'?-1:0)+12)%12;
    const types = {maj:'M',min:'m','°':'dim','+':'aug',sus:'sus4'};
    const quality = types[m[3]]||m[3]||(m[4]==='5'?'5':'M');
    return {root,quality};
  }
  function parse(chords='',form='') {
    const tokens = value => value.trim().split(/[\s,|·→–—-]+/).filter(Boolean);
    const symbols = tokens(chords.replaceAll('♭','b').replaceAll('♯','#'));
    const parts = tokens(form.toUpperCase());
    if (symbols.length>48||parts.length>48) throw Error(tr('Usa hasta 48 acordes o secciones.','Use up to 48 chords or sections.'));
    if (symbols.length===1) throw Error(tr('Escribe al menos dos acordes o deja el campo vacío.','Enter at least two chords or leave the field blank.'));
    if (parts.length===1||parts.some(s=>!Object.hasOwn(sections,s))) throw Error(tr('Indica la estructura con dos o más códigos separados por espacios.','Use at least two section codes separated by spaces.'));
    const sequence=symbols.map(chord);
    // Las transiciones conservan la cualidad y el intervalo módulo 12. Por
    // ejemplo C→Am y D→Bm son el mismo movimiento en tonalidades diferentes.
    const progression=sequence.slice(1).map(({root,quality},i)=>{
      const prev=sequence[i];
      return prev.quality+':'+((root-prev.root+12)%12)+':'+quality;
    });
    return {chords:symbols.join(' '),form:parts.join(' '),parts,progression,
      sequence:sequence.map(({root,quality})=>root+':'+quality)};
  }

  for(const entry of [...holidayHarmony,...rockHarmony,...popHarmony,...latinHarmony])
    builtIn.set(key(entry),{...parse(entry.chords,entry.form),sources:entry.sources});
  const stored=read('harmony',{});
  for(const [k,row] of Object.entries(stored)) {
    try { custom.set(k,parse(row.chords,row.form)) } catch {} // Ignorar una ficha dañada.
  }

  // Distancia de edición normalizada. Se conservan orden y repeticiones.
  const distanceRow=new Uint8Array(49);
  function similarity(a,b) {
    if(!a.length||!b.length)return null;
    // parse limita las secuencias a 48 elementos. La fila solo se utiliza
    // durante esta comparación síncrona y no forma parte del resultado.
    const row=distanceRow;
    for(let j=0;j<=b.length;j++)row[j]=j;
    for(let i=1;i<=a.length;i++){
      let diagonal=row[0];row[0]=i;
      for(let j=1;j<=b.length;j++){
        const old=row[j];
        row[j]=Math.min(row[j-1]+1,old+1,diagonal+Number(a[i-1]!==b[j-1]));
        diagonal=old;
      }
    }
    return 1-row[b.length]/Math.max(a.length,b.length);
  }
  let index=new WeakMap(),memo=new WeakMap();
  const get=v=>custom.get(key(v))||builtIn.get(key(v));
  function profiles(v) {
    const cached=index.get(v);
    if(cached && (v.t||cached.trackList===v.a.tracks&&cached.length===v.a.tracks.length))return cached.list;
    const list=v.t?[get(v)].filter(Boolean):v.a.tracks.map(t=>get(item(v.a,t))).filter(Boolean);
    index.set(v,{list,trackList:v.a.tracks,length:v.a.tracks.length});
    return list;
  }
  function pair(a,b) {
    let results=memo.get(a);
    if(!results)memo.set(a,results=new WeakMap());
    const cached=results.get(b);
    if(cached)return cached;
    const result={
      chords:similarity(a.sequence,b.sequence),
      progression:similarity(a.progression,b.progression),
      structure:similarity(a.parts,b.parts)
    };
    results.set(b,result);
    // La distancia es simétrica, también al recorrer un par de álbumes.
    let reverse=memo.get(b);
    if(!reverse)memo.set(b,reverse=new WeakMap());
    reverse.set(a,result);
    return result;
  }
  const absent={chords:null,progression:null,structure:null};
  function compare(v,w) {
    const a=profiles(v);
    if(!a.length)return absent;
    const b=profiles(w);
    if(!b.length)return absent;
    if(a.length===1&&b.length===1)return pair(a[0],b[0]);
    // Álbumes: promedio de las mejores parejas en las dos direcciones.
    const result={};
    for(const field of Object.keys(absent)){
      const best=(left,right)=>left.map(x=>{
        let n=null;
        for(const y of right){
          const value=pair(x,y)[field];
          if(value!==null&&(n===null||n<value))n=value;
        }
        return n;
      }).filter(n=>n!==null);
      const scores=best(a,b).concat(best(b,a));
      result[field]=scores.length?scores.reduce((s,n)=>s+n,0)/scores.length:null;
    }
    return result;
  }
  function update(changes) {
    // Validar el par completo antes de modificar una ficha.
    const rows=changes.map(({v,chords,form})=>[key(v),parse(chords,form)]);
    for(const [k,row] of rows) {
      const original=builtIn.get(k);
      if((!row.chords&&!row.form)||(row.chords===original?.chords&&row.form===original?.form))custom.delete(k);
      else custom.set(k,row);
    }
    memo=new WeakMap();index=new WeakMap();neighborsCache.clear();
    weights={...weights}; // invalida también las vistas del historial
    return save('harmony',Object.fromEntries([...custom].map(([k,{chords,form}])=>[k,{chords,form}])));
  }
  return {get,compare,profiles,parse,update,sections,count:builtIn.size};
})();
