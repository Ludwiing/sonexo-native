[Sonexo](../README.md) · **Documentación** · [Historial](../CHANGELOG.md) · [Wiki](https://github.com/sr3m/sonexo/wiki) · [Índice de código](#índice-de-código) · [Abrir la app](https://www.sonexo.app/)

# Sonexo por dentro

¿Por qué una canción con un 90 % de afinidad puede quedarse sin estrella? ¿Qué conserva un enlace compartido? ¿Qué pasa si dos dispositivos guardan listas a la vez? Este manual sigue las acciones de la interfaz hasta las funciones que deciden el resultado. Los enlaces con números de línea conservan la referencia histórica a [98f81b7](https://github.com/sr3m/sonexo/tree/98f81b7fa21a75f7f28b3fcda87704464f782b32). Para comparar con cambios posteriores, abre la misma ruta en [main](https://github.com/sr3m/sonexo).

| Quiero entender | Ruta de lectura |
|---|---|
| Qué puedo hacer en la app | [Recorrido](#recorrido) · [Controles y gestos](../README.md#cómo-explorar) |
| Cómo se importa una lista y se eligen sus lunas | [De la playlist a la galaxia](#de-la-playlist-a-la-galaxia) |
| Qué se transmite a la TV | [Segunda pantalla](#segunda-pantalla) |
| De dónde vienen las canciones | [Arranque y búsqueda](#arranque-y-búsqueda) |
| Por qué se parecen | [Afinidad](#afinidad) · [Armonía y letras](#armonía-y-letras) |
| Por qué cambian las conexiones | [Mapa y cámara](#mapa-y-cámara) · [Shuffle y Loop](#shuffle-y-loop) |
| Qué sucede al escuchar y guardar | [Reproducción](#reproducción) · [Biblioteca y perfiles](#biblioteca-y-perfiles) |
| Qué trabajo se ahorra y cómo medirlo | [Rendimiento](#mediciones-de-rendimiento) · [Cámara y memoria](https://github.com/sr3m/sonexo/wiki/Mapa) |
| Qué versión está activa y cómo numerar cambios | [Control de versiones](#control-de-versiones) · [Compilación pública](https://www.sonexo.app/version.json) |
| Cómo ejecutar y modificar el proyecto | [Servidor y pruebas](#servidor-y-pruebas) · [Índice de código](#índice-de-código) |

## Recorrido

1. Abre [el ejemplo de Blinding Lights](https://www.sonexo.app/#ejemplo=blinding-lights). El enlace abre el mapa de la canción de The Weeknd. Anota la edición y los pesos si quieres repetir la comparación.
2. En **Canciones**, inspecciona la estrella y abre **Mayor afinidad**. La ficha explica qué criterios se cumplieron. Al elegir otra portada cambia el punto de referencia. Una conexión indirecta mide la relación con su padre y puede tener otro porcentaje respecto al centro.
3. En **Comparar**, fija las dos canciones. Desactiva un criterio y observa el porcentaje y el número de criterios disponibles. Vuelve a los pesos anteriores antes de comparar la posición de las portadas.
4. En **Álbumes**, haz doble clic o doble toque para ver las pistas. En **Artistas** y **Géneros**, el buscador cambia de entidad. Abre un artista para ver sus ramas y consulta sus canciones. La popularidad ayuda a ordenar los éxitos. La semejanza musical se calcula aparte.
5. Pulsa **Mezclar afinidades** para cambiar las propuestas conservando el centro. **Restaurar afinidad** recupera la selección inicial. **Affinity Loop** sí avanza de canción. Para conservar el recorrido, crea una lista de escuchas. Para conservar una vista, guarda una galaxia.

## Arranque y búsqueda

~~~mermaid
flowchart TD
  A[Inicio] --> B{¿Galaxia válida?}
  B -->|Sí| C[Reconstruir selección]
  B -->|No| D[Inicio o ejemplo de guía]
  D --> E[Búsqueda local y externa]
  E --> F[Catálogo de sesión]
  F --> G[Comparar candidatos]
  G --> H[Distribuir y dibujar]
  C --> H
  H --> I{Acción}
  I -->|Cambiar centro| G
  I -->|Escuchar| J[Cola y proveedor]
  I -->|Compartir| K[Codificar primera órbita]
~~~

**Construcción.** [build.mjs L10–101](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L10-L101) declara el orden de carga. El motor precede a la interfaz y los módulos comparten ámbito. Una declaración global repetida puede romper todo el paquete. [build.mjs L154–174](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L154-L174) prepara los recursos y comprueba la sintaxis con `Script`. Las guías públicas se generan durante la compilación. El HTML contiene los controles que los módulos enlazan al arrancar.

**Inicio.** [main.js L25–30](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js#L25-L30) inicia el ranking, intenta restaurar una galaxia antes de abrir un ejemplo, registra los cambios de fragmento y recupera el servicio y la transferencia pendiente. El arranque automático recibe la promesa del ranking. La primera canción varía entre las del Top 20. Para depurar, fija una canción en vez de comparar dos aperturas aleatorias. La página con un fragmento queda fuera del contador de visitas.

**Consulta.** En [search.js L64–78](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L64-L78), `++job` invalida el trabajo anterior y `clearTimeout` elimina la espera pendiente. El texto se limita a 140 caracteres. Si hay un atlas activo, la consulta pasa al buscador de redes. En la vista musical se muestran los resultados locales mientras llegan los externos. Sin búsqueda forzada, una sola letra no lanza la consulta remota.

En [search.js L79–109](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L79-L109) se consulta iTunes o MusicBrainz. La espera normal es de 420 ms. `dead()` detecta si cambió el trabajo o se cerró la lista. Por ejemplo, si la respuesta para «Dr» llega después de «Drake», ya no debe sustituir los resultados actuales. Cancelar el temporizador por sí solo sería insuficiente para las peticiones que ya salieron.

**Identidad.** [network.js L1–9](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L1-L9) distingue la edición que reproduce el proveedor de la clave musical usada para evitar repeticiones. En los objetos de comparación `v.a` identifica el álbum y `v.t` la pista, si existe. Al investigar un duplicado, compara tanto el identificador exacto como `keyOf(v)` y las reglas de versiones. El filtro de idioma de las canciones opera independientemente del idioma de los botones.

## De la playlist a la galaxia

[Uso paso a paso](../README.md#importar-una-playlist-de-youtube) · [Pruebas de importación](../tests/playlist-import.test.mjs)

```mermaid
flowchart TD
  A["Pegar enlace en Buscar"] --> B{"¿Tiene un ID de lista válido?"}
  B -->|Sí| C["Confirmar importación"]
  B -->|No| D["Corregir enlace o buscar música"]
  C --> E["Consultar YouTube desde el servidor"]
  E --> F["Identificar y deduplicar grabaciones"]
  F --> G["Planetas en orden de aparición"]
  G --> H["Calcular lunas y conexiones"]
```

### Entrada, privacidad y respuesta

[El buscador](../src/features/search/search.js) acepta direcciones HTTP o HTTPS de YouTube, sus variantes www, móvil y Music, y youtu.be. Para playlists convencionales requiere un único parámetro `list` de 10 a 100 letras ASCII, dígitos, guiones o guiones bajos. Rechaza puertos no estándar, credenciales y dominios ajenos. Al confirmar una playlist convencional envía únicamente el identificador a `GET /api/youtube?playlist=ID`. El servidor recibe ese ID aunque la lista sea no listada. El enlace completo y los parámetros de seguimiento quedan fuera de la solicitud. Si cambia la consulta antes de recibir los datos, se descarta la respuesta.

Para un Mix como `list=RDMM`, el importador conserva también el ID del video inicial. El servidor lee el panel de la mezcla en la página pública de reproducción. Si ese panel no ofrece varias canciones, consulta la radio pública asociada al video (`RD` seguido del ID del video). La respuesta `publicRadio` identifica esta cola como **Radio de YouTube**. Si solo puede identificar el video inicial, responde con `seedOnly`. Para identificarlo puede consultar oEmbed de YouTube y, como respaldo, Noembed con la URL pública del video. En ese caso la interfaz muestra una **Mezcla de Sonexo** con las canciones afines que encuentre.

[El servidor](../api/youtube.js) utiliza `SONEXO_YOUTUBE_API_KEY` cuando está configurada. Solicita hasta dos páginas de 50 entradas de `playlistItems`. Sin clave, o ante determinados fallos de la API, intenta leer los datos iniciales de la página pública. El lector admite las variantes móvil y de escritorio. Si no encuentra entradas, consulta el feed Atom de la lista y marca el resultado como parcial. Estos respaldos dependen del formato que entregue YouTube. El servidor no ejecuta scripts de la página. Los límites son 4 MiB de HTML, 8,5 segundos de presupuesto de consulta y 30 solicitudes de listas por minuto por instancia. La respuesta lleva `Cache-Control: no-store`.

| HTTP | Qué recibe la interfaz | Cómo comprobarlo |
|---|---|---|
| 200 | `videos` con `id`, `title` y `channel`, más `partial` | Si quedan páginas o se pierde la segunda, se conservan las entradas leídas y se avisa. |
| 400 | Parámetros inválidos | Envía `playlist` y, para un Mix con canción inicial, `seed` con el ID del video. |
| 403 / 405 | Origen rechazado o método incorrecto | Prueba desde Sonexo con GET. |
| 404 | Ninguna entrada accesible | Comprueba si la lista se puede abrir sin iniciar sesión. |
| 429 / 503 | Límite temporal o fallo de lectura | Espera antes de repetir y revisa la disponibilidad de la fuente. |

### Identidad, reproducción y afinidad

1. El servidor descarta IDs repetidos y entradas sin título o canal. El navegador reconoce títulos del tipo **Artista – Canción**, limpia etiquetas de publicación y usa el canal cuando falta un intérprete explícito. Busca coincidencias en el catálogo. Para pistas desconocidas crea una ficha de sesión con miniatura de YouTube.
2. La clave musical de [network.js](../src/features/map/network.js) conserva la primera aparición de cada grabación. El ID del video viaja en una copia de la ficha. [El reproductor](../src/services/youtube-playback.js) respeta las selecciones manuales anteriores y después prioriza el video importado. La coincidencia por texto es aproximada.
3. [La vista orbital](../src/features/account/orbit.js) recibe una colección temporal con pesos iguales. [El motor](../src/core/orbit.js) compara los planetas para dibujar enlaces y excluye sus grabaciones del conjunto de lunas. Reparte recomendaciones por rondas, aplica el filtro de idioma y exige al menos 3,2 puntos sobre 24. Una canción sin evidencia suficiente puede quedar sin lunas.
4. [La ampliación del catálogo](../src/features/account/orbit-catalog.js) consulta hasta cuatro artistas por tanda con dos solicitudes simultáneas. Para enriquecer una pista importada exige coincidencia normalizada de intérprete y título. Al recibir información nueva se recalculan conexiones conservando las lunas ya visibles.
5. Cada importación tiene una cola independiente. **En orden** copia las pistas únicas. **Ruta de afinidad** empieza al azar y favorece las vecinas pendientes más afines. **Affinity Loop** emplea el grafo de la vista. El regreso desde **Explorar** recupera la cámara y la colección en memoria. [La restauración](../src/features/player/reload.js) excluye esta vista temporal. Escuchar o marcar una pista sigue las reglas normales del perfil.

## Segunda pantalla

[Instrucciones para vincular](../README.md#sonexo-en-tv) · [Sesión](../src/features/map/tv-session.js) · [Transporte](../src/features/map/tv-link.js) · [Servidor](../server/tv-signal.js)

El receptor abre `/tv` y muestra diez dígitos. Los dispositivos derivan las claves en el navegador. El canal `/api/galaxy?tv=1` conserva temporalmente la señalización cifrada (180 segundos) y, cuando se necesita compatibilidad, el último estado cifrado (30 segundos). La clave de descifrado permanece en los extremos.

- **Mapa directo.** [tv-map.js](../src/features/map/tv-map.js) valida los datos y la cámara antes de reconstruir la escena en escritorio. Mientras está activa la vista orbital, incluidas las listas importadas, se omite la actualización del mapa.
- **Compatibilidad.** Si no se establece el canal WebRTC directo, los equipos intercambian estados cifrados a través del servidor. El mapa se actualiza con menor frecuencia. El audio y el video de la pestaña requieren otra vía.
- **Pestaña completa.** [tv-tab.js](../src/features/map/tv-tab.js) requiere conexión directa, soporte de captura y una acción explícita. Se debe elegir la pestaña de Sonexo. El audio es opcional. Si se cancela la captura, la vista de mapa sigue disponible.

Para diagnosticar, prueba primero una canción con el mapa abierto. Si ves el progreso pero faltan controles, comprueba el modo de transmisión. Si caduca el código, genera otro desde la TV. Para reproducir las pruebas ejecuta `node --test tests/tv-*.test.mjs`.

## Afinidad

El navegador calcula la afinidad con reglas y datos disponibles. Una coincidencia alta indica similitud bajo los pesos elegidos. No estima la probabilidad de que a alguien le guste una canción.

### Otro artista en Affinity Loop

Abre **Ajustar afinidad** en el mapa o en Mi Órbita. En pantallas pequeñas está en **Más opciones**. Pulsa **Aplicar** para guardar. El [panel](../src/features/settings/affinity.js) comparte el idioma, los pesos y el interruptor con ambas vistas. Guarda `affinityOtherArtist` como booleano en el navegador o en el perfil sincronizado. El valor inicial y el de **Restablecer** es `false`.

- [El selector del mapa](../src/features/player/next-in-loop.js) toma como referencia la última pista confirmada. Con **Otro artista** activo elige la conexión directa válida de mayor puntuación de otro intérprete. Si faltan alternativas, comprueba también las pistas del catálogo que quedaron fuera del primer corte por álbum.
- [Mi Órbita](../src/core/orbit.js) compara la pista actual con los planetas y las lunas de su recorrido, incluidas las ramas exteriores. Con el filtro activo gana la mayor puntuación positiva disponible de otro artista. Desactivarlo recupera el recorrido por lazos. El filtro de idioma se aplica también a los planetas guardados, que siguen visibles.
- [La identidad del artista](../src/core/versions.js) usa el crédito principal normalizado de la grabación. Las mayúsculas, las tildes y los invitados identificados con «feat.» no crean un artista nuevo. Los créditos ambiguos pueden representar grupos o colaboraciones.
- [El reproductor](../src/features/player/affinity-loop.js) descarta la precarga si cambia el destino y conserva el historial, el audio y las elecciones manuales. Si se agotan las coincidencias, el recorrido se detiene. El interruptor solo afecta a los saltos automáticos de Affinity Loop.

### De los datos al porcentaje

[affinity.js L1–10](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L1-L10) define los pesos iniciales y migra la antigua combinación predeterminada. [affinity.js L103–118](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L103-L118) construye los valores de cada pareja.

| Criterio | Peso | Cómo se obtiene |
|---|---:|---|
| Estilo | 95 | Combina el perfil de estilo con un ajuste por coincidencia de artista. Si el género pesa al menos 70 y no coincide, ciertas coincidencias genéricas se reducen a la cuarta parte. |
| Género | 90 | Coeficiente de Dice sobre géneros. Con dos conjuntos de tamaños 2 y 3 y una coincidencia, el valor es 2/5. |
| Progresión | 75 | Compara las secuencias de progresión disponibles. |
| Tempo | 60 | `exp(−ΔBPM/15)`. Con 15 BPM de diferencia aporta aproximadamente 0,368. |
| Acordes | 30 | Compara las secuencias de acordes anotadas. |
| Letra | 20 | Usa el parecido textual cuando existe y la afinidad temática como respaldo. |
| Estructura | 18 | Compara el orden de las secciones musicales. |
| Época | 8 | `max(0, 1 − Δaños/24)`. A 12 años de distancia aporta 0,5. |

Lectura de [affinity.js L119–124](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L119-L124) y [affinity.js L175–180](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L175-L180)

~~~js
 let sum=0,mass=0;
 for(const k in values){
  if(values[k]==null||!weights[k])continue;
  sum+=weights[k]*values[k];mass+=weights[k];
 }
 const score=mass?24*sum/mass:0;
~~~

- **119–120.** Se inician dos acumuladores y se recorre cada dimensión.
- **121.** Un dato ausente o un peso desactivado se omite. El valor numérico cero sí participa. Significa que se pudo comparar y no hubo similitud.
- **122.** `sum` acumula coincidencia ponderada y `mass` acumula solo los pesos utilizados.
- **124.** El cociente se lleva a la escala interna de 0 a 24. Sin masa se devuelve cero.
- **175–179.** Se separan elegibilidad, conexión y explicación. En modo detallado se redondea directamente `100 × sum / mass`. Sin evidencia el porcentaje es `null`.

**Ejemplo calculado.** Activa solo género, tempo y acordes. Supón género idéntico, diferencia de 15 BPM y acordes desconocidos. La masa es 150 y la suma es `90 + 60 × exp(−1) ≈ 112,073`. El resultado interno es 17,932 y se muestra **75 %**. Si se conocen los acordes y su similitud es cero, la masa sube a 180 y se muestra **62 %**. [Ejemplo con dos grabaciones del catálogo](../README.md#ejemplo-reproducible-con-dos-canciones).

### Del porcentaje a la estrella

1. [affinity.js L125–135](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L125-L135) exige compatibilidad de género y una señal admitida. Los umbrales incluyen acordes o progresión ≥ 0,5, forma ≥ 0,6, letra medida ≥ 0,4 o diferencia de tempo ≤ 10 BPM. La época tiene una condición especial cuando están apagados estilo, letra y género.
2. [affinity.js L162–176](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L162-L176) exige para la estrella plena al menos 12 sobre 24, dos criterios musicales sin contar la época y una señal fuerte de armonía, estilo o género. Cuando corresponde, exige evidencia de pista. La excepción `catalogOnly` admite dos ediciones externas distintas con datos escasos bajo condiciones estrictas, entre ellas estilo y género ≥ 0,75 y resultado ≥ 80 %.
3. Por eso un **90 % basado solo en género** puede producir una conexión y no calificar para la estrella llena. La estrella de contorno distingue una alternativa disponible.
4. [affinity.js L182–225](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L182-L225) reutiliza cálculos según identidad, idioma, pesos, tamaño del catálogo y revisión de letras. Al clasificar, prioriza conexión, elegibilidad y puntuación, elige una pista por disco y reserva artistas repetidos para después. Al final elimina claves repetidas y aplica el límite. Hay una vía adicional para pistas hermanas en ciertos álbumes externos o de metal.

## Armonía y letras

[harmony.js L8–41](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L8-L41) interpreta símbolos como `F#m` y `Bb`, normaliza la raíz módulo 12 y separa calidad, progresión y forma. Son anotaciones musicales. La disponibilidad de un video no implica que se conozcan sus acordes.

[harmony.js L42–54](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L42-L54) calcula la distancia de edición normalizada.

~~~js
  function similarity(a,b) {
    if(!a.length||!b.length)return null;
    const row=Array.from({length:b.length+1},(_,j)=>j);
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
~~~

La fila inicial representa insertar todos los elementos de la segunda secuencia. En cada celda se elige el menor coste entre insertar, borrar y sustituir. `old` conserva la celda superior antes de sobrescribirla y `diagonal` conserva el coste de los prefijos anteriores. Una sustitución en cuatro acordes da `1 − 1/4 = 0,75`. Para longitudes m y n, el cálculo usa tiempo O(mn) y memoria auxiliar O(n).

[harmony.js L64–94](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L64-L94) guarda resultados por pareja en mapas débiles. Para dos discos, cada pista de A busca su mejor pareja en B y viceversa. Se promedian los máximos disponibles por dimensión. Una misma pista puede ser la mejor pareja de varias otras.

[lyric-profile.js L90–115](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L90-L115) genera el perfil textual. [lyric-profile.js L144–157](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L144-L157) exige al menos tres entradas de vocabulario por lado. El coseno compara la dirección de los vectores. El vocabulario pesa 45 %, los temas 30 %, las frases 10 %, la longitud 7,5 % y la repetición 7,5 %. Las señales ausentes se excluyen del divisor. Compartir idioma no añade puntos. Este resultado alimenta **un solo criterio** de la fórmula global.

Un ejemplo útil de transposición aparece en [harmony.js L26–31](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L26-L31). `C → G` y `D → A` tienen raíces distintas, pero ambos saltos avanzan siete semitonos entre acordes mayores. La progresión conserva ese parecido aunque cambie la secuencia absoluta.

## Mapa y cámara

**Datos.** [network.js L12–40](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L12-L40) ordena los lugares disponibles por distancia euclídea al centro. Cada vecino directo recibe `parent = −1` y `depth = 0`. Cuando la propuesta procede de ListenBrainz se recalcula la afinidad local. Así el número de escuchas no termina convertido en porcentaje. La asignación visual conserva el orden de reproducción.

**Crecimiento.** [network.js L148–198](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L148-L198) prepara candidatos para las ramas y [network.js L198–260](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L198-L260) extiende el grafo. El padre registra de dónde viene cada elemento. [layout.js L1–55](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L1-L55) adapta la geometría al teléfono. [layout.js L85–150](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L85-L150) construye conexiones cruzadas, arcos y apariencia de los trazos. Si dos portadas parecen próximas al girar, consulta la ficha antes de deducir que están relacionadas.

**Proyección.** [explore3d.js L123–140](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L123-L140) transforma la posición del mapa en coordenadas de pantalla.

~~~js
 function project(x,y,z,rx=w,ry=h,offset=0){
  const side=x*cyaw+z*sy,depth=z*cyaw-x*sy;
  const up=y*cp-depth*sp,near=y*sp+depth*cp;
  const gain=1/(1-.16*near);
  return {x:w+rx*side*gain,y:cy+offset+ry*up*gain,z:near,gain};
 }
~~~

- **128.** El giro horizontal combina X y Z para obtener desplazamiento lateral y profundidad.
- **129.** La inclinación mezcla la altura con esa profundidad.
- **130.** El factor de perspectiva vale 1 en el plano central. Para `near = 1` vale aproximadamente 1,19 y para `near = −1` vale 0,86.
- **131.** Los radios y el centro convierten las coordenadas a píxeles. El retorno conserva profundidad y escala para el dibujo.

**Interacción.** [explore3d.js L246–282](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L246-L282) gestiona el enfoque y el giro. [explore3d.js L310–350](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L310-L350) inicia el dibujo de la vista. Durante un gesto rápido se reduce el trabajo visual. El historial guarda la vista y permite volver a ella. La [órbita automática](../src/features/motion/idle-orbit.js) arranca tras cinco segundos de inactividad, incluso sin reproducción o con el audio en pausa. Un solo temporizador atiende ese plazo y el de cinco segundos de reproducción de la canción central. El primero que se cumple inicia el movimiento. Solo la pista central en reproducción aporta su reloj musical. Los gestos de la cámara reinician ambos plazos. Leer la letra, mover el visor o ajustar el volumen mantiene la fase. Para aislar una caída de rendimiento, repite el mismo gesto con fondo desactivado y luego en 2D, manteniendo zoom y canción.

**Otros modos.** El atlas de artistas y géneros parte del catálogo de sesión e incluye la referencia aunque haya salido de las importaciones recientes ([musical-network.js L1–24](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L1-L24)). El mapa de álbum despliega pistas y recomendaciones por dirección. Para cambiar la lista del panel revisa `features/library/album.js`. Para cambiar su disposición revisa `features/map/album.js`.

## Mediciones de rendimiento

La comparación del 16 de diciembre de 2026 parte de [e405bf0](https://github.com/sr3m/sonexo/tree/e405bf0a8bd6d021885581c4b13945e89d2781a5) y termina en [f19cef6](https://github.com/sr3m/sonexo/tree/f19cef6bfae5fdb5062761c5c927e2ca8b35331a). [El diff completo](https://github.com/sr3m/sonexo/compare/e405bf0a8bd6d021885581c4b13945e89d2781a5...f19cef6bfae5fdb5062761c5c927e2ca8b35331a) permite separar estos resultados de los cambios posteriores en Firefox y Spotify. La [compactación anterior](https://github.com/sr3m/sonexo/commit/ed343922f6269214938ae564a0ae145ab7e82717) ya estaba presente en ambas compilaciones.

### Tiempo del motor local

Con Node.js 26.15 se añadieron 300 álbumes sintéticos de ocho pistas. Se alternó el orden de las dos revisiones, se descartaron las rondas de calentamiento y se tomó el valor central superior de los tiempos ordenados. La comparación de resultados se hizo fuera del cronómetro.

| Operación | Rondas medidas | Antes | Después | Reducción del tiempo |
| --- | ---: | ---: | ---: | ---: |
| Búsqueda local con 24 consultas distintas | 120 | 13,495 ms | 5,676 ms | 57,9 % |
| Clasificación de hasta ocho recomendaciones | 40 | 29,997 ms | 7,141 ms | 76,2 % |
| Generación de lunas cercanas y exteriores para 20 centros | 12 | 201,643 ms | 53,606 ms | 73,4 % |

El ensayo comparó los identificadores en su orden de salida, las puntuaciones, los criterios y las marcas de afinidad cuando correspondía. En otro ensayo con el catálogo inicial, generar cinco niveles del mapa pasó de 25,94 ms a 14,96 ms en 50 rondas. Estos tiempos excluyen red, descargas de carátulas, dibujo y reproducción.

| Área | Trabajo que se evita | Qué se conserva |
| --- | --- | --- |
| [Catálogo](../src/core/catalog.js) y [búsqueda](../src/features/search/local.js) | Buscar cada disco recorriendo todos los álbumes y construir la ficha de cada pista descartada. | La primera edición registrada, los créditos por pista y la búsqueda con o sin espacios. |
| [Afinidad](../src/core/affinity.js) y [letras](../src/core/lyric-profile.js) | Preparar perfiles para cada pareja y redactar explicaciones de candidatos descartados. | La misma escala, filtros de idioma y género, motivos y criterios de estrella. La siguiente tanda lee las preferencias y letras vigentes. |
| [Mi Órbita](../src/core/orbit.js) y [ramas](../src/features/map/network.js) | Ordenar toda la cola en cada salto y recalcular rasgos repetidos. | Los empates estables, las tres opciones de ruta afín y las posiciones de las ramas. |

### Dibujo y memoria

En Chromium se usó una pantalla móvil simulada de 390 × 844 con densidad 2×, la canción [Blinding Lights](https://www.sonexo.app/#ejemplo=blinding-lights), portadas de prueba y 20 canciones guardadas. Con el zoom inicial y giro automático se midieron unos 3,5 segundos en cada revisión.

| Medida | Antes | Después |
| --- | ---: | ---: |
| Veces que se dibujaron las estrellas | 101 | 13 |
| Cuadros completos del mapa | 101 | 105 |
| Nodos de la página con 234 lunas montadas | 4.027 | 3.091 |
| Manejadores de eventos con la vista abierta | 1.665 | 711 |
| Nodos de la página después de cerrar la vista | 3.367 | 988 |

El [lienzo de la órbita](../src/features/motion/orbit-surface.js) admite una copia temporal del cielo de hasta 820.000 píxeles. La reutiliza mientras el cambio visual acumulado sea pequeño. Un cambio de tamaño o tema, o la llegada de la nebulosa, actualiza el fondo. Los enlaces y haces siguen dibujándose en cada cuadro. Al salir se libera la superficie auxiliar. Si el navegador no la admite, se usa el dibujo directo.

Para comprobar la liberación de memoria se repitieron tres ciclos de apertura, descubrimiento y cierre. Se forzó la recolección de basura y se consultaron los contadores del DOM y referencias débiles a la vista. La página partía de 978 nodos. [Separar las seis texturas del Sol](../src/features/account/sun.js) permite que el navegador libere la escena anterior. Las [lunas](../src/features/account/orbit.js) comparten eventos y mantienen su nombre accesible aunque aún falte dibujar el rótulo.

Los recuentos de nodos y dibujos describen operaciones concretas. Medir el consumo en megabytes, la batería o la temperatura requiere instrumentación adicional en el equipo de destino.

### Reproducción y tareas en segundo plano

- [Affinity Loop](../src/features/player/loop-motion.js) mantiene el reloj de audio y los fundidos cuando Mi Órbita cubre el mapa. Al volver, proyecta de nuevo la posición de la pista.
- [Spotify](../src/services/spotify-playback.js) detiene el temporizador durante la pausa, recibe saltos de posición del SDK y vuelve a usar un solo reloj al reproducir. El [visor oficial](../src/services/spotify-embed.js) también permite abrir el enlace de una pista.
- [La sesión de TV](../src/features/map/tv-session.js) suspende los mensajes de cámara al ocultar la página o duplicar la pestaña completa. Cuando el mapa vuelve a estar visible se reactiva el envío si la conexión sigue abierta.
- [La cámara automática](../src/features/motion/idle-orbit.js) recupera el movimiento cuando Firefox pierde la suelta del puntero sobre un visor. El [control de imagen en imagen](../src/features/player/picture-in-picture.js) y el inicio automático dependen de las capacidades y permisos del navegador.

Para comprobar la lógica de estos cambios sin cuentas externas, ejecuta desde la raíz del repositorio los siguientes grupos de pruebas.

~~~sh
node --test tests/branch-performance.test.mjs tests/render-budget.test.mjs tests/orbit.test.mjs
node --test tests/loop-motion.test.mjs tests/spotify-playback.test.mjs tests/tv-session.test.mjs tests/idle-orbit.test.mjs
~~~

Las pruebas comprueban resultados, liberación de recursos y continuidad. Los milisegundos de la tabla son una referencia histórica y pueden cambiar entre equipos.

## Shuffle y Loop

### Reproducción en Mi Órbita

[El generador de colas](../src/core/orbit.js) elige la primera pista entre todas las canciones de la colección. Cuando hay alternativas, excluye del sorteo inicial la última canción que abrió una cola en esa pestaña. La pista excluida puede aparecer en cualquier posición posterior.

**Por afinidad** asigna a cada canción restante un tiempo aleatorio exponencial cuya tasa es su puntuación personal. Al ordenar esos tiempos de menor a mayor, cada pista tiene una probabilidad de salir proporcional a su puntuación entre las que quedan.

**Ruta de afinidad** (*Affinity path*) recalcula las tres mejores conexiones de la canción anterior entre las pendientes. Si ninguna tiene conexión, usa las tres de mayor puntuación personal. Sortea el salto con pesos iguales al cuadrado de las puntuaciones.

[Los controles de Mi Órbita](../src/features/account/orbit.js) conservan la cola al pausar o reanudar. La lista permite elegir directamente la primera pista. Al recargar la página, [la restauración de la vista](../src/features/player/reload.js) recupera la pestaña, la cámara y el sistema que se estaba explorando.

### Mezclar sin cambiar de canción

[shuffle-affinity.js L41–68](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L41-L68) selecciona sin reemplazo. Primero considera títulos nuevos, después vistos y, si faltan alternativas, parte de la vista actual.

~~~js
  while(rows.length&&selected.length<limit){
   let best=Infinity,index=0;
   for(let i=0;i<rows.length;i++){
    const {score,artist}=rows[i],uses=artists.get(artist)||0;
    const rank=-Math.log1p(-random())*(1+2*uses)**2/score**3;
    if(rank<best){index=i;best=rank}
   }
   const [next]=rows.splice(index,1);
   artists.set(next.artist,(artists.get(next.artist)||0)+1);
   selected.push(next);
~~~

Cada candidato obtiene una muestra aleatoria. Gana el menor valor. Con el mismo número aleatorio, duplicar la puntuación divide el valor por ocho. Haber elegido ya una vez al artista multiplica el valor por nueve. `splice` retira al ganador y el contador modifica el siguiente sorteo. Al final se ordenan las elegidas y se vuelve a calcular su explicación. Para una prueba repetible, pasa una función determinista en el parámetro `random` de `shuffleAffinity`.

### Avanzar sin repetir

[next-in-loop.js L2–23](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js#L2-L23) distingue las canciones visitadas de las que no se pudieron reproducir. También excluye el centro, el origen y otras versiones por clave musical. Dentro de cada grupo busca la mejor puntuación válida.

~~~js
 // Nunca se recicla una canción para prolongar una rama agotada.
 const local=strongest(direct);
 if(local)return local;
 const visibleFallback=fallback;
 return strongest(related(seed,Math.max(32,albums.length)))??visibleFallback?.v??fallback?.v;
~~~

La prioridad es una conexión directa que califique, una del catálogo ampliado que califique, la mejor alternativa visible y por último la alternativa del catálogo. El operador `??` conserva la primera opción disponible. Por eso una alternativa visible de contorno puede ceder el paso a una candidata que sí cumpla todos los criterios.

[affinity-loop.js L66–76](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L66-L76) reserva la clave **al programar** la pista. Si el usuario la salta durante la carga, sigue excluida. El historial navegable conserva hasta 80 elementos. Quitar el más antiguo de la cola no lo saca del conjunto de visitados. Sin candidato se detiene el recorrido. Los fallos consecutivos también tienen límite.

## Reproducción

En [Más](../src/features/mobile/menu.js), el perfil y Guardados tienen accesos propios. [Reproducción](../src/features/account/account.js) agrupa los ajustes y los servicios. El selector de video carga sus resultados solo cuando se abre. La transmisión de pantalla aparece en el menú si el reproductor no muestra el acceso directo.

El [reproductor](../src/features/player/transport-dock.css) agrupa las filas de transporte y herramientas en `#playerRows`. Cuando no hay video integrado, la portada ocupa su altura y queda fuera de los visores oficiales de Spotify y SoundCloud. Con YouTube integrado, `display: contents` conserva la cuadrícula original y el mismo iframe.

La [barra de servicios](../src/features/player/music-services.js) decide si existe una sesión que pueda utilizar. Si YouTube falla, el [reproductor](../src/features/player/player.js) conserva pista y cola al probar el fragmento de Apple Music. [Otro video](../src/features/player/youtube-controls.js) amplía los resultados hasta diez. La [letra](../src/features/player/lyric-reader.js) se monta debajo del visor y mantiene visible el mapa. Las referencias con números de línea de este manual corresponden a la revisión indicada en cada enlace.

El centro del mapa, la posición en la cola y el medio activo pueden diferir. Para diagnosticar «veo una canción y oigo otra», identifica primero cuál se eligió, cuál está en `queue[position]` y qué servicio está activo.

[player.js L237–260](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L237-L260) comprueba el índice, decide si corresponde video, intenta reutilizar la transición de una muestra y reinicia el audio con un identificador de solicitud. Cuando cambia la pista, una resolución tardía de la solicitud anterior debe descartarse. [player.js L375–428](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L375-L428) conecta la selección del servicio, la cola y el final de reproducción.

| Fuente | Qué ocurre al pulsar reproducir | Dónde investigar |
|---|---|---|
| Muestra | Se busca la edición y el enlace de Apple. La ruta con `play=1` puede responder con una redirección 307. | [player.js L149–190](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L149-L190) y [preview.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js) |
| Apple Music | MusicKit necesita un token de desarrollador y autorización del oyente. La edición debe estar disponible en su tienda. | [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/musickit.js), [apple-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js) y [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js) |
| Spotify | [Sign in through Spotify](#spotify-sign-in-and-playback) to play on the local browser device. Exporting playlists requires a separate permission. | [spotify.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js) y [spotify-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js) |
| YouTube | Se resuelve un identificador y el reproductor oficial confirma si puede iniciarlo. Encontrar un ID y poder insertarlo son pasos distintos. | [youtube.js L323–400](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L323-L400) y [youtube-playback.js L372–436](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L372-L436) |

Con YouTube, una elección guardada tiene prioridad. La búsqueda con clave toma candidatos de la API. Sin clave se combinan el índice incluido y enlaces públicos, con cobertura limitada. Ante un fallo previo al inicio se pueden intentar hasta cinco opciones. Una pausa voluntaria debe detener el avance. Si la búsqueda devuelve opciones pero no hay sonido, comprueba bloqueo de reproducción automática, disponibilidad regional y permisos de inserción.

[youtube-playback.js L283–342](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L283-L342) gestiona posición, salida a YouTube, minimización y visibilidad. Separar o acoplar el video conserva el visor. Cerrar el reproductor detiene la reproducción. Si al salir de la app el video queda oculto, se pausa. El enlace externo transfiere ID y tiempo al servicio. La sesión de YouTube se gestiona allí. El lector de letras y el minirreproductor pueden permanecer visibles a la vez.

### Spotify sign-in and playback

The deployment supplies `SONEXO_SPOTIFY_CLIENT_ID` at build time. Register the exact return URL `https://www.sonexo.app/` for production. Other production aliases retain the embedded player. For local tests, register a loopback URL with its exact port. Keep the client secret out of the app. Set `SONEXO_SPOTIFY_PAUSED=1` and rebuild to suspend account access and direct playlist export without disabling embedded tracks.

The [playback client](../src/services/spotify-playback.js) requests `streaming` and `user-modify-playback-state` through authorization code with PKCE. It checks the state, origin, client, tab, profile and 15-minute time limit. After authorization, the [account panel](../src/features/account/account.js) waits for the Web Playback SDK device before selecting Spotify. It restores the song, album or track link unless the listener has already moved on. The play request targets that local device. A canceled or rejected connection offers the original selection without starting another service. Playlist export requests its own permission separately.

The [Personal tier](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) requires a Premium owner and supports up to five additional authorized accounts. Before public rollout, verify the appropriate tier and seek Spotify approval for the multi-service experience under the [developer policy](https://developer.spotify.com/personal/documentation/policy). A successful OAuth redirect alone does not confirm playback access.

Run `node --test tests/spotify*.test.mjs tests/music-shortcuts.test.mjs tests/apple-playback.test.mjs` for simulated sign-in, rejection, renewal, device and playback checks. With approved access, verify a real track beyond preview length, pause, seek, reload and disconnect. The Spotify player does not feed lyrics, story audio or My Orbit listening counts.

### YouTube al cambiar de pestaña

El [control de PiP](../src/features/player/picture-in-picture.js) escucha la acción de Media Session. El [servicio de YouTube](../src/services/youtube-playback.js) también solicita la ventana al ocultarse la pestaña. [Chrome exige que el medio esté en el documento principal](https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback) para el inicio automático por Media Session. El visor de YouTube se carga en un iframe.

**Más → Reproducción** muestra **YouTube automático** y, si hay Document PiP, **Reproducción continua**. Las claves `youtubeAutoplay` y `youtubeContinuous` usan `on` por defecto. Un valor guardado de `off` se respeta. La preferencia de ventanas emergentes queda sin efecto.

El video arranca integrado. Una solicitud automática requiere que el documento esté oculto y que la pista estuviera sonando. En Chrome y Edge hay una espera de 500 ms para recibir la acción de Media Session antes de pausar el visor oculto. Firefox dispone de 850 ms para transferir el video a su PiP nativo cuando está disponible. Si la petición falla, el reproductor conserva su posición. No se usa `window.open` para el video.

Al recuperar la visibilidad, se cancela una solicitud automática pendiente o se cierra el PiP automático y se devuelve la canción al visor integrado. En Firefox también se comprueba el foco para reconocer un regreso real. El PiP solicitado expresamente sigue abierto hasta que se cierre. La cola y Affinity Loop pueden cambiar de pista en el mismo PiP.

Un bloqueo del parámetro `autoplay` antes de `onReady` deja pendiente la petición de reproducción del SDK. Si el navegador también la rechaza, Sonexo cierra el PiP bloqueado y reanuda en el visor original cuando esté visible. Si el visor responde pero queda cargando durante 14 segundos sin confirmar la reproducción, Sonexo cierra esa ventana y recupera el reproductor de la página cuando está visible. Al regresar de una ventana que nunca arrancó, conserva el volumen y el búfer originales. Al cerrar una ventana que sí reprodujo, solo sincroniza mediante `seekTo` si la posición difiere en más de 350 ms. Al cambiar de pista, reconstruye el visor en la canción actual. Una pausa manual se conserva.

[Pruebas de reproducción](../tests/youtube-playback.test.mjs) · [Pruebas de preferencias](../tests/youtube-controls.test.mjs)

## Biblioteca y perfiles

| Acción | Qué se conserva |
|---|---|
| Guardar canción | Referencia musical de la biblioteca. |
| Compartir galaxia | Centro, hasta ocho conexiones directas y sus indicadores en un enlace público. |
| Playlist similar | Hasta 15 pistas comparadas con la referencia inicial. |
| Lista de escuchas | Selección de 5, 10, 20 o 50 escuchas distintas en orden de reproducción. |
| Exportar | Referencias que el servicio puede resolver. Comprueba el total confirmado antes de repetir una exportación parcial. |

### Exportación de playlists a YouTube

[showMix](../src/features/playlist/playlist.js) pasa a [showTransfer](../src/features/playlist/transfer.js) una copia de la selección y las referencias del reproductor. La cola temporal usa los enlaces disponibles y la búsqueda pública. Guardar una lista privada requiere [configurar el cliente de Google](../README.md#enviar-a-youtube).

1. [youtubeExport](../src/services/youtube-export.js) carga Google Identity Services al abrir este destino. Al pulsar **Crear playlist privada**, abre el selector de cuenta, solicita `youtube.force-ssl` y comprueba el permiso. El acceso es temporal y nunca llega al servidor de Sonexo.
2. [playlistVideo](../src/services/youtube-playback.js) consulta el enlace elegido por el oyente, la reproducción activa, la caché y el catálogo. Para el envío directo, las pistas restantes se buscan por artista y título con `search.list`. Se conservan las posiciones originales y se valida la disponibilidad con `videos.list`.
3. Si quedan videos y el panel sigue abierto, `playlists.insert` crea una lista privada. Cada `playlistItems.insert` agrega un video después de confirmar el anterior. Un video repetido se añade una sola vez. Una vez creada, la operación continúa si cierras el panel y la página sigue activa.
4. Ante un error de red o cuota, la interfaz muestra el total confirmado y el enlace si ya existe. Revisa la lista antes de repetir el envío. Las [pruebas de exportación](../tests/youtube-export.test.mjs) usan respuestas simuladas y verifican el orden, las cancelaciones y la transferencia parcial.

### Formato de una galaxia

[galaxies.js L37–54](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L37-L54) solo admite una canción fuera de las vistas de atlas y disco. Cada arista contiene seis campos.

~~~js
 function snapshot(){
  if(!cur.t||graph.atlas||graph.disc)return;
  const edges=graph.records.filter(p=>p.depth===0&&p.v.t).slice(0,8);
  return [encodeTrack(cur),edges.map(p=>[encodeTrack(p.v),Math.round(limit(p.score||0,0,24)*1000),
   !!p.origin,!!p.starEligible,(p.criteria||[]).filter(k=>Object.hasOwn(defaultWeights,k)),p.linked!==false])];
 }
~~~

El primer campo identifica la pista. El segundo guarda milésimas de la escala interna, de 0 a 24000. Por ejemplo, 18000 representa 18/24, equivalente al 75 %. Siguen los indicadores de origen y elegibilidad, los criterios conocidos y el estado de conexión. La validación limita la cantidad de aristas y comprueba tipos y rangos.

Los enlaces anteriores serializan JSON en UTF-8 y usan Base64 compatible con URL después de `#g=`. [El cliente](../src/features/library/galaxies.js) todavía los entiende. Para compartir una galaxia nueva se envía la selección a [`/api/galaxy`](../server/galaxy-links.js). Un código de trece caracteres identifica el mapa. La ruta pública abre la app y recupera los datos antes del inicio automático. El nombre editable y la posición de las portadas en la [miniatura](../src/features/library/galaxy-cards.js) se conservan aparte del enlace.

### Dos dispositivos editan el mismo perfil

[session.js L1–25](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L1-L25) define las preferencias sincronizables. La marca local evita consultas innecesarias de invitados. La cookie HttpOnly autentica la sesión. [profiles.js L55–105](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L55-L105) deriva el verificador de contraseña mediante scrypt y devuelve al cliente el nombre, las preferencias y la revisión.

~~~mermaid
sequenceDiagram
  participant A as Dispositivo A
  participant S as Servidor
  participant B as Dispositivo B
  A->>S: Guarda tema con revisión 7
  S-->>A: Revisión 8
  B->>S: Guarda lista con revisión 7
  S-->>B: Conflicto 409
  B->>S: Lee revisión actual
  S-->>B: Preferencias y revisión 8
  alt La lista sigue igual
    B->>S: Reintenta solo la lista con revisión 8
  else La lista también cambió
    B->>B: Informa del conflicto
  end
~~~

[profiles.js L119–126](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L119-L126) comprueba la revisión y los conflictos del almacén. [session.js L40–59](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L40-L59) compara las claves pendientes con la última lectura. Si alguien cambió la misma lista, se evita reemplazarla con una copia anterior. Dos cambios dentro de una misma lista cuentan como cambios de la misma clave. El servidor local usa memoria y pierde las cuentas de prueba al reiniciar. Producción utiliza almacenamiento privado de Vercel Blob.

## Servidor y pruebas

Usa Node.js 26 LTS actualizado. Desde la raíz del repositorio, ejecuta `npm ci` y `npm run dev`. En otra terminal puedes comprobar los contratos con estas solicitudes de lectura.

~~~sh
curl -i 'http://127.0.0.1:3000/api/search?term=Blinding%20Lights'
curl -i 'http://127.0.0.1:3000/api/search?term=x'
curl -i 'http://127.0.0.1:3000/api/chart'
curl -i 'http://127.0.0.1:3000/api/artists'
~~~

El servidor local y Vercel comparten las [cabeceras de seguridad](../vercel.json). Impiden que otro sitio incruste Sonexo, restringen la información de referencia al origen y desactivan el acceso a la cámara, el micrófono y la ubicación. Los reproductores integrados siguen disponibles. El retorno de autenticación usa `no-referrer` y las respuestas de perfil y autenticación llevan `private, no-store`. Compruébalo con `node --test tests/security-headers.test.mjs tests/identity.test.mjs`.

[search.js L6–18](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L6-L18) acepta exactamente un parámetro entre `term`, `artist`, `id` y `artistId`. El texto normalizado debe tener entre 2 y 140 caracteres. La segunda consulta debe devolver 400. En [search.js L97–110](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L97-L110) una búsqueda por término pide canciones y álbumes en paralelo con `Promise.allSettled`. Si responde una sola fuente se conserva el resultado con `partial: true`. Si fallan ambas se devuelve 502. Una respuesta completa con resultados permite 60 segundos de caché pública y 300 en la CDN de Vercel.

| Ruta | Entrada y resultado | Implementación |
|---|---|---|
| /api/chart | GET. Lista global, puesto, fecha y fuente. | [chart.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js) |
| /api/artists | GET. Tres artistas y marca `snapshot` cuando se usa respaldo. | [artists.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js) |
| /api/streams | GET. Artista opcional, cifras acumuladas y fecha. | [streams.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js) |
| /api/lyrics | GET. Artista y título, álbum opcional. Un 404 indica ausencia de coincidencia. | [lyrics.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js) |
| /api/preview | GET. Artista, título y opcionalmente tienda, álbum o ID. 404 sin muestra, 502 ante error externo. | [preview.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js) |
| /api/youtube | GET. Artista y título, `details=1` para candidatos y `exclude` para retirar IDs probados. | [youtube.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js) |
| /api/musickit | GET. Token de desarrollador y caducidad. 503 si no hay firma disponible. | [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js) |
| /api/profile | POST JSON del mismo origen. Registro, inicio, lectura, actualización, cierre y eliminación de cuenta. | [profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/profile.js) y [profiles.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js) |

**Configuración.** Consulta [variables y orígenes](../README.md#configuración-del-proyecto). El ID de Spotify es público. El token web fijo de MusicKit, si se utiliza, llega al navegador. La clave privada de Apple, la de YouTube y el token de Blob pertenecen al servidor. El paquete estático por sí solo no ejecuta las rutas de la API. [Despliegue en Vercel](../README.md#despliegue-en-vercel).

**Verificación de cambios.** Ejecuta las pruebas del área y luego la suite y la compilación.

~~~sh
node --test tests/music.test.mjs tests/harmony.test.mjs tests/leader-affinity.test.mjs
node --test tests/gestures.test.mjs tests/song-zoom.test.mjs tests/3d.test.mjs
npm test
npm run build
~~~

Para una regresión de afinidad, registra la pareja, edición, pesos, idioma, datos ausentes y disponibilidad de letra. Para un problema de reproducción, indica proveedor, navegador, país y si hubo interacción previa. Las pruebas simuladas no demuestran disponibilidad real en cada país. Para cambios de pantalla comprueba teclado, toque, ambas orientaciones, ES/EN y movimiento reducido.

## Control de versiones

Sonexo numera las entregas como `mayor.importante.menor`. [El historial](../CHANGELOG.md) conserva las entregas por fecha y una lista de cambios integrados pendientes de numerar. El [comando de registro](../scripts/version.mjs) calcula los contadores desde esa lista. Una corrección repartida en varios archivos o commits cuenta una vez. Sus pruebas y documentación forman parte de la misma corrección.

| Acción | Comando de ejemplo | Efecto |
| --- | --- | --- |
| Consultar | `npm run cambio` | Muestra versión, progreso de la decena y mejoras importantes pendientes. |
| Registrar un ajuste | `npm run cambio -- menor "Corregir el foco al cerrar el buscador"` | El décimo ajuste sube el último número y abre otra decena. Las mejoras importantes se mantienen pendientes. |
| Registrar una mejora importante | `npm run cambio -- importante "Añadir una fuente de reproducción"` | Queda anotada para cerrar el siguiente conjunto de mejoras. |
| Cerrar una entrega importante | `npm run cambio -- grupo` | Al reunir varias mejoras importantes, el equipo decide cuándo cerrar el grupo. Sube el número central, reinicia el último y conserva la decena incompleta. |
| Iniciar una serie nueva | `npm run cambio -- radical "Sustituir el modelo de navegación completo"` | Sube el primer número y reinicia los demás. La entrega incluye todos los pendientes. |

Los comandos son ejemplos independientes. Una edición de texto o una revisión de la misma corrección no generan un segundo registro. El equipo clasifica el cambio por su alcance. Contar archivos o commits produciría resultados distintos al fusionar ramas.

### Cómo publicar y comprobar una entrega

1. Registra cada cambio una vez. Revisa el apartado **Pendientes de numerar** al integrar ramas. Al cambiar de versión, el comando actualiza juntos [package.json](../package.json), [package-lock.json](../package-lock.json) y el historial.
2. Actualiza el [README principal](../README.md), este manual y las páginas afectadas de la [wiki](https://github.com/sr3m/sonexo/wiki). Ejecuta `npm test` y `npm run build`. Las [pruebas de numeración](../tests/versioning.test.mjs) simulan los tres tipos de salto en archivos de prueba.
3. Publica los cambios revisados en `main`. Comprueba en [version.json](https://www.sonexo.app/version.json) que `version` y `commit` coinciden con la revisión desplegada. Al estrenar un número, crea la etiqueta `vX.Y.Z` sobre ese commit y publica sus notas en [GitHub Releases](https://github.com/sr3m/sonexo/releases). Conserva las etiquetas anteriores.
4. La wiki mantiene su propio historial. Enlaza la entrega desde su portada y verifica que las guías y los enlaces abran la revisión correcta.

La [compilación](../build.mjs) genera `version.json` como recurso estático. `pending.minor` y `pending.important` muestran los dos contadores. `commit` toma el SHA de Git que aporta Vercel o vale `null` si falta una revisión válida. `assets.js` y `assets.css` son los primeros 12 caracteres hexadecimales del SHA-256 de los archivos finales y coinciden con el parámetro `v` de sus URL.

Una pestaña que siga abierta puede conservar una edición anterior. Para identificarla consulta la etiqueta `meta[name="application-version"]` en el HTML de la página o de la TV y revisa las huellas de sus recursos. Este diagnóstico no genera solicitudes periódicas.

## Índice de código

Cada ruta abre la versión estudiada. Los enlaces de funciones llevan a su declaración. Los archivos de datos y las funciones anónimas se consultan desde la ruta del archivo. Para añadir módulos, respeta el orden de [build.mjs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs) y actualiza los enlaces de esta guía cuando cambie la lógica.

### Raíz

- [server.mjs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server.mjs)
- [build.mjs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs) · [serviceConfig](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L133) · [versionUrls](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L147) · [compile](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L154) · [headerMark](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L177) · [build](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L214)

### api/

- [profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/profile.js)
- [search.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L6) · [metadata](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L21) · [fetchRows](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L45) · [catalog](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L63) · [forget](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L73)
- [youtube.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L11) · [linkedVideo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L29) · [baseTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L47) · [nearWord](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L50) · [similarTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L60)
- [artists.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js) · [chartDate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js#L10) · [parseArtists](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js#L21) · [handler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js#L40)
- [streams.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js) · [reportDate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L9) · [parseStreams](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L22) · [fetchChart](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L59) · [handler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L69)
- [chart.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js) · [plainText](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js#L7) · [parseChart](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js#L17) · [handler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js#L54)
- [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js) · [siteOrigins](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js#L8) · [developerToken](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js#L20) · [musicKit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js#L33)
- [lyrics.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L9) · [identity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L22) · [plain](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L31) · [selectLyrics](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L39) · [lookup](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L69)
- [preview.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L10) · [song](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L25) · [fetchSongs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L40) · [songs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L57) · [resolvePreview](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L76)

### server/

- [profiles.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js) · [parse](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L29) · [throttle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L46) · [passwordHash](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L55) · [view](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L58) · [profileHandler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L60)

### src/

- [main.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js) · [openGuideExample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js#L34) · [countVisit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js#L54)

### src/core/

- [catalog.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js) · [clean](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L3) · [addAlbum](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L13) · [tempo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L37) · [item](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L44) · [makeItem](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L50)
- [storage.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js) · [read](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L1) · [save](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L11) · [restore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L20) · [pack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L21)
- [versions.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js) · [baseTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js#L19) · [leadArtist](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js#L39) · [sameRecording](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js#L67)
- [lyric-profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js) · [key](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L6) · [detect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L32) · [hash](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L78) · [bump](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L83) · [vector](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L85)
- [song-language.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js) · [index](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L27) · [code](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L74) · [explicit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L79) · [estimate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L89) · [annotated](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L102)
- [harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js) · [chord](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L8) · [parse](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L16) · [similarity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L42) · [profiles](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L57) · [pair](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L64)
- [affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js) · [initialWeights](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L2) · [validSongFilter](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L16) · [allowsSong](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L18) · [qualifies](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L44) · [metalProfile](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L52)
- [shuffle-affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js) · [shuffleAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L3) · [consider](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L11) · [scan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L24) · [pick](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L43)
- [affinity-groups.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js) · [compareGroupMatches](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L3) · [filterGroups](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L7) · [affinityGroups](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L16) · [consider](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L23) · [scan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L34)
- [musical-network.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js) · [musicNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L3) · [scan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L13) · [artistNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L35) · [neighbors](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L69) · [genreNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L110)

### src/data/

- [themes.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/themes.js) · [lyricalThemes](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/themes.js#L225) · [musicalGenres](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/themes.js#L230)
- [holiday-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/holiday-harmony.js)
- [rock-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/rock-harmony.js)
- [pop-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/pop-harmony.js)
- [latin-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/latin-harmony.js)
- [related-releases.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/related-releases.js) · [indexRelatedReleases](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/related-releases.js#L3)
- [seasonal.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/seasonal.js)
- [chart-artists.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/chart-artists.js)
- [chart-global.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/chart-global.js)
- [youtube.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js) · [videoTrackName](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js#L672) · [videoIdentity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js#L677) · [credit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js#L679)

### src/features/account/

- [account.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js) · [playbackChoice](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L6) · [currentService](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L7) · [appleSessionProblem](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L13) · [selectService](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L24) · [syncServiceLabels](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L39)
- [profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js) · [accountEntry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L1) · [profilePanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L8) · [submitProfile](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L32) · [rememberListen](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L48) · [libraryPanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L57)
- [session.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js) · [request](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L8) · [mark](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L16) · [init](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L19) · [status](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L25) · [flush](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L30)

### src/features/charts/

- [global.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js) · [validChart](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L11) · [chartBadge](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L20) · [chartTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L32) · [resolveTop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L41) · [pickChartEntry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L63)

### src/features/compare/

- [vocabulary.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/vocabulary.js) · [wordAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/vocabulary.js#L3)
- [composition.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js) · [compositionNotes](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js#L1) · [compositionEditor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js#L14) · [fields](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js#L17)
- [compare.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js) · [comparisonReport](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L1) · [comparePanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L36) · [render](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L42) · [pick](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L51) · [resultsFor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L55)

### src/features/explore3d/

- [explore3d.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js) · [orbitSample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L6) · [orbitArc](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L17) · [orbitVector](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L27) · [orbitLayer](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L33) · [mapCamera](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L123)

### src/features/library/

- [album.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/album.js) · [trackline](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/album.js#L1) · [openRecord](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/album.js#L5)
- [collection.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/collection.js) · [collection](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/collection.js#L1)
- [galaxies.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js) · [encodeTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L4) · [validTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L11) · [decodeTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L21) · [snapshot](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L37) · [valid](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L43)

### src/features/map/

- [network.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js) · [directSongMatch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L9) · [chartRoot](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L12) · [weightBand](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L61) · [initLayers](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L87) · [branchSlots](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L97)
- [layout.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js) · [phoneMap](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L1) · [phoneGeometry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L9) · [pair](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L46) · [geometry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L55) · [crossLinks](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L85)
- [album.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js) · [albumTracks](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L2) · [songBranches](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L8) · [albumLayout](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L50) · [trackButton](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L117) · [expandAlbum](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L122)
- [discovery.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js) · [discoverMore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js#L3) · [finish](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js#L11) · [load](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js#L24)
- [interactions.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js) · [cancelClick](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L5) · [beginCoverPress](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L6) · [finishCoverPress](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L12) · [chooseCover](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L16) · [doubleCover](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L23)
- [viewport.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js) · [scheduleMapTransform](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L11) · [setQuickMap](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L22) · [syncWireZoom](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L36) · [setTransform](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L49) · [orbitZoom](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L88)
- [leader-visibility.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js) · [draw](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L5) · [sync](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L15) · [update](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L32) · [watch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L38)
- [render.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js) · [box](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L1) · [lightPath](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L16) · [branchDetails](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L33) · [branchPosition](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L58) · [describeBranch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L81)
- [history.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/history.js) · [rememberView](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/history.js#L1) · [refreshViewLyrics](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/history.js#L27)
- [origin.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/origin.js) · [previousNode](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/origin.js#L2) · [keepOrigin](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/origin.js#L8)
- [navigation.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js) · [pushMapStep](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L1) · [go](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L9) · [navigate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L61) · [listen](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L62)
- [shuffle.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js) · [shuffleMemory](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L5) · [mapSelection](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L15) · [duringMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L19) · [restoreAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L22) · [refreshAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L39)
- [events.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js) · [syncFullscreenLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L55) · [syncRotationLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L64) · [dismissBranch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L78) · [previewBranch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L85) · [bounds](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L100)
- [affinity-tabs.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js) · [groupTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L3) · [groupHeading](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L6) · [groupLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L9) · [syncMapTabs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L12) · [showAffinityGroup](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L35)
- [artist-tree.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js) · [artistTreeMap](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L3) · [extendArtistTree](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L30) · [artistRankDetail](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L53) · [loadArtistTree](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L59)
- [lyric-affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js) · [refreshWhenIdle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js#L5) · [update](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js#L7) · [schedule](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js#L26)

### src/features/mobile/

- [menu.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js) · [showSearchField](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L2) · [fitSearchViewport](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L10) · [openMusicSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L26) · [dismissMusicSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L32) · [arrangeToolbar](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L53)

### src/features/motion/

- [motion.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js) · [starField](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L3) · [haloTint](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L29) · [addHalo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L36) · [sample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L54) · [nextMeteor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L92)
- [idle-orbit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js) · [simplify](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L8) · [eligible](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L13) · [stop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L19) · [reset](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L27) · [pace](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L35)

### src/features/player/

- [previews.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js) · [rememberSample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L6) · [playbackLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L11) · [sampleButton](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L15) · [longestPreview](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L23) · [mobilePreview](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L61)
- [next-in-loop.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js) · [nextInLoop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js#L2) · [strongest](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js#L6)
- [affinity-loop.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js) · [resetLoop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L7) · [confirmLoopPlayback](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L11) · [loopDirect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L15) · [loopCandidate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L20) · [syncLoop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L36)
- [loop-motion.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js) · [loopEase](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L3) · [loopEnvelope](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L7) · [loopPose](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L16) · [loopEdge](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L29) · [applyGain](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L46)
- [audio-session.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js) · [syncAudio](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L4) · [release](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L17) · [artworkLoaded](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L29) · [syncMedia](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L40) · [sync](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L75)
- [music-services.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js) · [bindMusicLinks](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L1) · [label](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L3) · [bind](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L10) · [syncMusicServices](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L34)
- [player.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js) · [cancelVideoPlan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L6) · [planNextVideo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L11) · [videoFailureText](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L24) · [cancelPreviewPlan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L41) · [setPlayerNote](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L52)
- [floating-video.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js) · [bounds](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L5) · [place](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L15) · [move](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L20) · [resize](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L25) · [cancel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L34)
- [lyric-reader.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/lyric-reader.js) · [openLyricReader](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/lyric-reader.js#L2)
- [youtube-controls.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js) · [enabled](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L6) · [set](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L7) · [start](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L8) · [begin](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L14) · [markup](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L23)

### src/features/playlist/

- [mix.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js) · [makeMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L2) · [mixCount](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L40) · [exportData](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L43) · [mixText](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L48) · [storeMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L51)
- [transfer.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js) · [downloadList](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L1) · [copyList](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L7) · [showTransfer](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L15) · [transferReport](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L45) · [resumeTransfer](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L52)
- [playlist.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/playlist.js) · [showMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/playlist.js#L1)

### src/features/search/

- [local.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js) · [musicQuery](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L3) · [searchKey](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L23) · [searchScore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L24) · [searchLocal](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L45) · [check](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L48)
- [network-search.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js) · [networkTrackCount](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L3) · [networkChoices](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L6) · [networkOption](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L20) · [sameNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L31) · [searchNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L34)
- [artist-hits.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js) · [reportFor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L6) · [credits](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L11) · [ranked](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L17) · [artistHits](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L52) · [refreshArtistHits](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L61)
- [search.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js) · [syncInput](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L4) · [closeSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L8) · [choose](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L13) · [display](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L21) · [highlight](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L51)

### src/features/settings/

- [appearance.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js) · [syncBrand](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L11) · [apply](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L19) · [controls](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L24) · [row](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L25) · [bind](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L33)
- [affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js) · [settings](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L1) · [explainLanguage](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L76) · [select](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L98) · [topMatch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L137) · [collect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L156)
- [guide.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/guide.js) · [help](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/guide.js#L1)

### src/services/

- [itunes.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/itunes.js) · [fromStore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/itunes.js#L17) · [artUrl](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/itunes.js#L37)
- [catalog.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js) · [cached](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L4) · [jsonGet](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L9) · [mobileCatalog](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L16) · [catalogRows](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L20) · [apple](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L33)
- [recommendations.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js) · [recordingId](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L1) · [neighbors](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L11) · [moreAlbums](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L37) · [acousticComparison](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L57) · [descriptors](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L72)
- [spotify.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js) · [request](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L16) · [spotify](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L30) · [authorize](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L35) · [exchange](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L48) · [findTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L57)
- [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/musickit.js) · [refreshAppleService](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/musickit.js#L3)
- [apple-export.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js) · [sdk](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L5) · [configure](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L26) · [prepare](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L40) · [normalize](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L44) · [matchTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L48)
- [apple-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js) · [remember](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L8) · [reset](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L11) · [connected](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L17) · [open](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L20) · [resume](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L66)
- [spotify-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js) · [read](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L22) · [save](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L25) · [remove](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L29) · [useClient](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L32) · [connect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L40)
- [youtube-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js) · [youtubeId](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L3) · [assign](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L26) · [cached](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L36) · [idsOf](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L40) · [needsSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L46)
- [lyrics.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/lyrics.js) · [request](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/lyrics.js#L7)

### src/shared/

- [icons.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/icons.js)
- [language.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js) · [resolveLanguage](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L2) · [tr](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L14) · [staticLabels](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L57) · [bindLink](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L59) · [bind](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L62)
- [music-terms.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/music-terms.js) · [musicTerm](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/music-terms.js#L57)
- [ui.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/ui.js)
- [artwork.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js) · [recoverArt](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L4) · [picture](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L18) · [artSources](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L23) · [loadArt](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L26)
- [rows.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js) · [notify](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L2) · [sourceName](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L3) · [row](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L4) · [fav](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L8) · [toggleSave](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L9)
- [panel.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js) · [dismiss](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js#L3) · [showPanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js#L12) · [anchor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js#L30)
