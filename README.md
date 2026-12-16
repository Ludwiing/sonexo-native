<p align="center">
  <a href="https://www.sonexo.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="src/assets/sonexo-readme-dark.svg">
      <img src="src/assets/sonexo-readme-light.svg" alt="Sonexo" width="800">
    </picture>
  </a>
</p>
<p align="center"><em>Everything sounds connected.</em></p>

<p align="center">
  <strong>Inicio</strong> &nbsp; · &nbsp;
  <a href="docs/README.md"><strong>📖 Documentación</strong></a> &nbsp; · &nbsp;
  <a href="docs/README.md#afinidad">Algoritmos</a> &nbsp; · &nbsp;
  <a href="docs/README.md#índice-de-código">Índice de código</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Versiones</a> &nbsp; · &nbsp;
  <a href="https://github.com/sr3m/sonexo/wiki">Wiki</a> &nbsp; · &nbsp;
  <a href="https://www.sonexo.app/">Abrir Sonexo ↗</a>
</p>

**Sonexo es un proyecto de código abierto (open source) para explorar la música como una red de afinidades.** Puedes explorar canciones, álbumes, artistas y géneros. Las conexiones entre grabaciones explican qué comparten, desde el tempo hasta la secuencia de acordes. Puedes seguirlas a mano o dejar que **Affinity Loop** escoja el siguiente salto.

Desarrollado por [sr3m](https://github.com/sr3m) con asistencia de **Codex GPT 6.3-Astra**. El motor de recomendaciones usa cálculos reproducibles en el navegador. No envía consultas a un modelo generativo para decidir la siguiente canción.

[Abrir Sonexo](https://www.sonexo.app/) · [Licencia MIT](LICENSE) · [Ejecución local](#ejecutarlo-con-nodejs) · [Guía](#cómo-explorar) · [Contribuir](#cómo-contribuir)

| Si quieres saber… | Empieza aquí |
| --- | --- |
| Cómo convertir una lista de YouTube en una galaxia | [Importar una playlist](#importar-una-playlist-de-youtube) · [Guía técnica](docs/README.md#de-la-playlist-a-la-galaxia) |
| Cómo usar otra pantalla | [Sonexo en TV](#sonexo-en-tv) |
| Cómo cambiar el idioma, navegar y escuchar | [Idioma y navegación](#idioma-y-navegación) · [Cómo explorar](#cómo-explorar) |
| Cuándo se actualiza la lista y qué falta en el catálogo | [Fuentes y cobertura](#de-dónde-salen-los-datos) · [Privacidad](#almacenamiento-y-privacidad) |
| De dónde sale un 86 % de afinidad | [Fórmula y pesos](#cómo-se-calcula-la-afinidad) · [Ejemplo reproducible](#ejemplo-reproducible-con-dos-canciones) |
| Cómo se escogen las ramas y se mueve la cámara | [Modos de descubrimiento](#modos-de-descubrimiento) · [Motor del mapa](#motor-del-mapa) |
| Por qué una canción se oye como fragmento | [Reproducción y cuentas](#reproducción-y-cuentas) · [Configuración](#configuración-del-proyecto) |
| Cómo modificar o desplegar la aplicación | [Arquitectura](#organización-del-proyecto) · [API](#api-del-servidor) · [Pruebas](#pruebas-y-diagnóstico) |

## Qué cambió en la versión 1.1.0

Al escribir en **Buscar**, Sonexo descarta las pistas que no coinciden antes de preparar sus fichas. Al alejar el mapa, calcula una sola vez los datos musicales que varias comparaciones necesitan. La estrella y los motivos de afinidad se conservan.

En **Mi Órbita**, los controles de las lunas comparten eventos. Abrir la ficha **Siguiente** conserva el giro de los planetas. Al cerrar Mi Órbita, el navegador puede liberar la escena anterior. Durante el giro automático, Sonexo reutiliza el cielo cuando las estrellas apenas se han desplazado. Las portadas, las conexiones y las luces siguen moviéndose.

| Operación medida | Antes | Después |
| --- | ---: | ---: |
| Buscar en el catálogo local | 13,50 ms | 5,68 ms |
| Elegir hasta ocho recomendaciones | 30,00 ms | 7,14 ms |
| Calcular las lunas de 20 canciones con descubrimiento | 201,64 ms | 53,61 ms |

La comparación añadió 2.400 pistas sintéticas al catálogo. Coincidieron las canciones, el orden y las puntuaciones comprobadas. Son tiempos del cálculo local. La conexión, el dispositivo y el servicio de audio también influyen en la experiencia.

[Cómo se midió](docs/README.md#mediciones-de-rendimiento) · [Cámara y rendimiento](https://github.com/sr3m/sonexo/wiki/Mapa) · [Spotify](#spotify) · [Video en Firefox](#videos-de-youtube) · [Historial de cambios](CHANGELOG.md)

## Guías para descubrir música

| Español | English |
| --- | --- |
| [Apps para descubrir música](https://www.sonexo.app/apps-para-descubrir-musica) | [Music discovery apps](https://www.sonexo.app/en/music-discovery-apps) |
| [Buscar canciones similares](https://www.sonexo.app/canciones-similares) | [Find similar songs](https://www.sonexo.app/en/find-similar-songs) |
| [Explorar artistas similares](https://www.sonexo.app/artistas-similares) | [Explore similar artists](https://www.sonexo.app/en/similar-artists) |

Las guías se pueden leer sin JavaScript. Los ejemplos abren directamente el mapa de la canción, el artista o el género en la app. La compilación genera el HTML y el [sitemap](https://www.sonexo.app/sitemap.xml) a partir de [las mismas rutas](guides/content.mjs).

## Idioma y navegación

La [cabecera](src/styles/header.css) centra los modos entre la marca y los botones circulares. Puedes leer el nombre de cada acción al pasar el cursor, pulsarla o enfocarla con el teclado. Según el espacio disponible, algunas acciones pasan a **Más opciones**, la lupa despliega el buscador y el selector **Tipo de mapa** reúne las cuatro vistas. En un teclado, pulsa `/` para buscar. El campo busca artistas en **Artistas**, géneros en **Géneros** y títulos o intérpretes en los mapas de canciones y álbumes. La cabecera es transparente. En teléfonos, las cuatro vistas comparten la barra redondeada inferior. **Buscar** tiene su propio botón circular a la derecha. **Más** queda arriba.

El selector de idioma de la cabecera o de **Más opciones** permite usar español, inglés o el idioma del dispositivo. En modo automático se toma el primer idioma compatible de las preferencias del navegador. Si ninguno coincide, Sonexo abre en español. La selección manual se conserva en este navegador cuando el almacenamiento local está disponible. Cambiar de idioma no interrumpe la música ni cambia las puntuaciones o los nombres del catálogo.

**Language and zoom.** Use the language selector in the header or under **More options** to select English, Spanish or **Device language**. The map keeps its zoom when you pick a new song or Affinity Loop moves to the next one. On touch screens, pinch with two fingers. The zoom percentage is hidden. Tap **Center map** to reset.

Las portadas son **Circulares** por defecto. Para verlas con esquinas redondeadas, selecciona **Cuadradas** en **Ajustar afinidad → Portadas**. El navegador recuerda tu elección. En el mismo panel puedes elegir el tema **Clásico** o **Neón**. La opción clásica usa el rojo de Sonexo o el verde de Spotify si ese servicio está activo. Neón usa cian para las conexiones directas y violeta para las secundarias. La afinidad destacada sigue en dorado. Cambiar estas opciones conserva el mapa, la música, los pesos y la cámara.

En 2D y en 3D, el mapa centra la nueva canción con el mismo zoom. El historial restaura la vista guardada de cada paso. En el teléfono puedes pellizcar con dos dedos para cambiar el zoom. Para restablecer la vista, abre **Más opciones** y pulsa **Volver al centro**.

## Ejecutarlo con Node.js

Usa la última actualización de Node.js 26 LTS y npm. Si usas nvm, ejecuta `nvm install` en la carpeta del repositorio para seleccionar la versión indicada en [`.nvmrc`](.nvmrc). El servidor local conserva las cuentas de prueba en memoria hasta que lo reinicies.

```sh
git clone https://github.com/sr3m/sonexo.git
cd sonexo
npm ci
npm start
```

Abre [http://127.0.0.1:3000/](http://127.0.0.1:3000/). El mapa, la comparación local y el cálculo de afinidades funcionan sin configurar cuentas. Las consultas externas y el audio requieren conexión.

| Comando desde la raíz | Función |
| --- | --- |
| `npm start` | Abre el servidor en [127.0.0.1:3000](http://127.0.0.1:3000/). Usa Ctrl+C para detenerlo. |
| `npm run dev` | Vuelve a leer las fuentes al recargar la página. Reinicia si cambias el servidor o el script de compilación. |
| `npm test` | Comprueba el mapa, el cálculo de afinidad, el ranking, las interacciones y la reproducción. Simula los servicios que necesitan cuenta. |
| `npm run cambio` | Muestra la versión y cuántos cambios menores e importantes quedan por agrupar. |
| `npm audit` | Consulta los avisos de seguridad de las dependencias instaladas. Añade `--omit=dev` para limitar la revisión a producción. |
| `npm run build` | Crea el HTML, los estilos, JavaScript y los recursos de identidad e instalación en `dist/`. |

Puedes cambiar el puerto con la variable de entorno `PORT`. Para conservar la actualización de ambas listas usa el servidor Node o Vercel. La salida estática por sí sola contiene ediciones de respaldo.

## Añadir Sonexo a la pantalla de inicio

En Safari para iPhone o iPad, abre https://www.sonexo.app, pulsa Compartir y elige **Añadir a pantalla de inicio**. Deja activa la opción de abrir como app web si aparece. En Android, usa **Añadir a pantalla de inicio** o **Instalar aplicación** desde el menú de Chrome. Los accesos ya creados pueden conservar el icono anterior. Añade el nuevo y verifica que funcione antes de retirar el anterior. La aplicación requiere conexión.

La cabecera y la pestaña del navegador usan el mismo SVG con la [onda orbital](src/assets/sonexo-squircle.svg) y sus cuatro extremos en blanco. En **Neón** el fondo del logo pasa de cian a violeta. Al volver a **Clásico** recupera el rojo de Sonexo o el verde si Spotify está activo. Para navegadores sin soporte de iconos SVG, `src/assets/favicon.ico` incluye el símbolo blanco sobre rojo a 16, 32, 48 y 64 píxeles. Los iconos de inicio de iOS y Android muestran la misma onda blanca sobre el degradado rojo. En Android, la variante adaptable deja margen para los recortes del sistema. El [nombre en minúsculas](src/assets/sonexo-wordmark.svg) usa seis letras vectoriales propias. El navegador aplica el color de texto mediante una máscara y conserva «sonexo» como texto si el motor no admite máscaras. Al cambiar el dibujo, actualiza también los PNG de inicio, el ICO y las dos versiones blancas del logotipo para GitHub.

## Cómo explorar

Al abrir el buscador de canciones y álbumes con el campo vacío, verás las diez últimas canciones que elegiste al buscar, de la más reciente a la más antigua. **Borrar búsquedas recientes** vacía solo esa lista. Si aún no has elegido ninguna canción o borras la lista, aparece el **Top 20 global de Spotify** con la fecha de la edición disponible en Sonexo.

Para una búsqueda por artista, Sonexo incluye sus éxitos cuando hay un informe de escuchas. Entre coincidencias de texto equivalentes prioriza las reproducciones publicadas y el Top 20. Cuando faltan cifras se guía por el orden del proveedor. Escribir título y artista permite buscar una grabación concreta.

### Compartir y guardar galaxias

Pulsa **Compartir**, junto al marcador de la canción. Puedes guardar la galaxia con el nombre sugerido o escribir otro. **Tu música** reúne canciones guardadas y miniaturas de galaxias. Usa el lápiz para cambiar un nombre. En **Guardados** también puedes volver a abrir el mapa.

Cada enlace público usa una ruta corta como `sonexo.app/g…`. [El servidor](server/galaxy-links.js) verifica la canción central, hasta ocho conexiones de su primera órbita y los indicadores de afinidad. Guarda esa selección en Vercel Blob y devuelve el mismo código si recibe el mismo mapa. Cualquiera que tenga el enlace puede abrirlo. El nombre privado y la miniatura permanecen en la biblioteca. Los enlaces antiguos con `#g=` siguen funcionando. Las pruebas de desarrollo usan memoria local y los códigos duran hasta reiniciar Node.

En **Más → Mi perfil** o **Tu música → Mi perfil** puedes crear una cuenta de Sonexo con usuario y contraseña. Guarda la contraseña en un gestor, ya que no hay recuperación por correo. Desde la biblioteca puedes abrir o quitar mapas y playlists y eliminar tu cuenta. Elige 5, 10, 20 o 50 canciones para crear una playlist con las últimas escuchas distintas, en orden de reproducción.

### Compartir imágenes y videos en redes

En el reproductor, pulsa **Compartir → Imagen o video para redes**. Para compartir **Mi Órbita**, abre la pestaña que prefieras y pulsa el icono de compartir junto a la lista. La galaxia abre con **Solar**, el rojo anaranjado de Sonexo. Mi Órbita abre con **Aurora**. Puedes cambiar entre ambos colores y **Coral**.

La galaxia conserva la canción central y muestra hasta ocho conexiones directas. Cada rama puede incluir hasta doce canciones relacionadas distintas, con un máximo de 96 en total. Las afinidades entre las canciones principales también pueden generar enlaces cruzados. La red y el polvo estelar comparten la misma inclinación. La profundidad de campo mantiene la portada central nítida y difumina las canciones que se alejan del plano de enfoque. Las estrellas doradas marcan las afinidades destacadas de cada rama. La lista inferior muestra hasta tres títulos, artistas y sus porcentajes cuando hay datos. En **Mi Órbita** se mantienen el sol, las conexiones entre favoritas y los totales de la colección. Las sugerencias quedan fuera de esos totales. El nombre de cuenta y los contadores personales de actividad se omiten.

- **Imagen** genera un JPG vertical de 1080 × 1920. Cuando una portada no está disponible para la exportación, aparece un planeta con iniciales.
- **Video · 15 s** hace girar las portadas y la espiral en sentido antihorario con un acercamiento gradual del 6 %. El centro y los textos permanecen fijos mientras se destacan las canciones de la lista por turnos.
- **Exportar sin audio** viene marcado en la galaxia y en **Mi Órbita**. Puedes pulsar **Crear video sin audio** de inmediato, sin esperar una búsqueda de música. Si vas a añadirla en otra aplicación, usa **Copiar título** antes de crear el video.
- Para incluir música, desmarca **Exportar sin audio**. Sonexo busca el fragmento en este navegador y luego en su catálogo de audio autorizado para video. Si lo encuentra, lo añade y puedes escucharlo con ▶. En la galaxia busca la canción central. En **Mi Órbita** usa la canción en reproducción si pertenece al mapa o la primera de la lista.
- También puedes elegir un archivo propio o autorizado con **Añadir audio**. Esto activa el sonido y te permite ajustar el inicio del fragmento. Con **Recordar este fragmento en este dispositivo**, Sonexo conserva hasta 15 segundos en este navegador y perfil al crear el video con audio. Recupera el recorte cuando vuelves a pedir sonido para la misma canción, artista y álbum. Para borrarlo, pulsa **×** junto al audio recuperado.
- Con sonido, pulsa **Crear video de 15 s**. Sonexo no graba el audio del reproductor ni de los servicios de streaming. Si el fragmento está en silencio o falta la pista de audio en la grabación, la aplicación avisa y permite volver a intentarlo.

Mantén Sonexo en primer plano hasta que termine la exportación. Puedes cancelar, ver el resultado y volver a editar. Con un codificador compatible con WebCodecs, Sonexo genera 450 fotogramas a 30 fps. Si recurre a MediaRecorder, la fluidez depende del dispositivo. El archivo se guarda en MP4 o WebM según el navegador, a 720 × 1280 en móviles o equipos con pocos recursos y a 1080 × 1920 en los demás.

El administrador puede configurar `SONEXO_STORY_CLIPS` en el servidor con un arreglo JSON de entradas `{"artist":"…","title":"…","album":"…","url":"https://…"}`. Cada entrada debe identificar una sola edición y apuntar a un archivo público de hasta 4 MiB alojado en Sonexo o en Vercel Blob público. Incluye únicamente audio con permiso para distribuirlo, recortarlo, sincronizarlo con videos y compartirlo en redes. Las entradas configuradas deben admitir este uso sin créditos adicionales. La búsqueda de audio para video es independiente de las muestras de reproducción de Apple y Spotify.

Para conservar una copia en el iPhone, pulsa **Guardar en Fotos** y elige **Guardar imagen** o **Guardar video** en el menú de iOS. En Android, pulsa **Guardar** y elige la galería si está disponible. Si el navegador no ofrece esa opción, **Descargar** guarda el archivo.

Elige **Instagram**, **WhatsApp**, **X**, **Facebook** o **TikTok** y confirma la aplicación en el menú del dispositivo. Si la aplicación no aparece o el navegador no permite compartir archivos, usa **Descargar** y carga el archivo desde la aplicación si admite su formato. Tú confirmas la publicación.

En la vista previa de la galaxia, solo **Enlace** crea una URL pública para pegar en una publicación o historia. **Mi Órbita** se comparte como imagen o video, sin generar un enlace público a tu colección.

### Importar una playlist de YouTube

1. En YouTube o YouTube Music, copia el enlace de una playlist pública o no listada. También sirve el enlace de un video dentro de la lista si incluye `list=`.
2. En [Sonexo](https://sonexo.app/), abre **Más → Tu música → Importar playlist de YouTube**, pega la dirección y pulsa **Crear galaxia**. El mismo botón aparece en **Mi biblioteca → Mis playlists** y al abrir una playlist personal o similar. También puedes pegar la dirección directamente en **Buscar** y pulsar **Enter**.
3. El sol **Playlist** identifica la lista. Cada planeta corresponde a una grabación y las lunas son recomendaciones externas. Acércate para explorar un planeta o aléjate para recorrer las conexiones de varios.
4. Abre **Ver lista** para revisar los resultados. **En orden** respeta la primera aparición de cada canción. **Ruta de afinidad** reordena las canciones de la lista. **Affinity Loop** también puede seguir las recomendaciones de la galaxia.

También puedes pegar el enlace de un **YouTube Mix**, incluido `watch?v=…&list=RDMM&start_radio=1`. Sonexo importa las canciones que YouTube muestra públicamente. Si YouTube reserva la cola para tu sesión, Sonexo intenta abrir la **Radio de YouTube** de esa canción. Si solo está disponible la canción inicial, abre una **Mezcla de Sonexo** y busca canciones afines a partir de ella.

Por ejemplo, si una lista incluye dos videos de la misma grabación y otra canción, verás dos planetas cuando el motor reconozca la coincidencia. Las lunas quedan fuera de la cola **En orden**. Al reproducir con YouTube, un enlace elegido manualmente tiene prioridad sobre el video importado.

La vista es temporal. Puedes entrar a una canción con **Explorar** y regresar a la galaxia durante la sesión. Si cierras la vista o recargas, vuelve a pegar el enlace. La importación por sí sola no marca favoritos ni crea una lista en tu cuenta. Para crear una lista en YouTube, consulta [Enviar a YouTube](#enviar-a-youtube).

Sonexo procesa hasta 100 videos por importación. **Lista parcial** indica que quedan páginas o se interrumpió la lectura. Las listas privadas, los videos ocultos o eliminados y las entradas sin datos suficientes pueden quedar fuera. Los títulos ambiguos pueden producir errores de identificación. YouTube decide si cada video admite reproducción integrada.

### Sonexo en TV

Abre [sonexo.app/tv](https://sonexo.app/tv) en el navegador del televisor. Con ambos equipos en la misma red Wi-Fi, abre **Sonexo en TV** en el dispositivo de control, introduce los diez dígitos y pulsa **Vincular TV**.

| Qué quieres mostrar | Cómo hacerlo |
|---|---|
| Mapa de una canción o álbum y progreso | La TV reconstruye el mapa en formato de escritorio. Si falla el enlace directo, el modo de compatibilidad transmite actualizaciones cifradas cada pocos segundos. |
| Mi Órbita, una playlist importada o todos los controles | Con conexión directa y un navegador compatible, pulsa **Mostrar la pestaña completa** y elige la pestaña de Sonexo. El audio es opcional y debes habilitarlo también en la TV. |
| La pantalla sin usar navegador en la TV | Usa la duplicación del sistema con un receptor compatible. La vinculación por código requiere abrir la página de TV. |

Al compartir la pestaña se ve todo su contenido. Pulsa **Volver al mapa de TV** para dejar de capturar o **Desconectar TV** para terminar la sesión. [Detalles de conexión y diagnóstico](docs/README.md#segunda-pantalla).

### Mi Órbita

En [**My Orbit (Mi Órbita)**](https://github.com/sr3m/sonexo/wiki/Mi-Orbita), tú eres el Sol. Cada canción que atraes a tu sistema es un planeta y las canciones afines pueden aparecer como lunas. Cada planeta gira a tu alrededor, pero **la órbita que da nombre a esta vista es la tuya**. Es el camino que recorres por el universo musical de Sonexo con las canciones que te acompañan.

> *Tu gravedad. Tu trayectoria. Tu música.*  
> *Your gravity. Your journey. Your music.*

Para abrir **Mi Órbita**, pulsa el icono dorado de una persona rodeada por una órbita. En el ordenador tiene su propio botón circular a la izquierda del cubo **3D**. En el teléfono está a la izquierda de los tres puntos. Pasa el puntero por la portada de la canción o tócala para mostrar el corazón. Marcar una canción con Me gusta o guardarla la incorpora de inmediato.

Con la sesión iniciada, una canción también entra automáticamente al comenzar la **reproducción 21**, sin marcar el corazón ni añadirla a Guardados. Las búsquedas influyen en el orden de las canciones que ya están en tu órbita. Pausar y reanudar la misma reproducción cuenta como una sola escucha.

También puedes marcar canciones desde el buscador. Al pasar el puntero sobre un resultado, la nota musical cambia a un corazón. En pantallas táctiles el corazón está siempre visible. Pulsa el corazón para añadir o quitar el Me gusta sin abrir la canción ni cerrar los resultados.

Cuanto mayor sea tu puntuación personal para una canción, más cerca girará del Sol. Si varias empatan, se distribuyen en el orden de la lista. Los lazos azules conectan canciones que guardaste o marcaste con Me gusta y que comparten rasgos musicales. La vista general muestra hasta dos lazos por canción. Para ver todas sus conexiones, pasa el puntero por la portada, mantenla pulsada o enfócala con el teclado.

Ambos modos empiezan con una canción al azar de toda tu órbita y reproducen cada pista una sola vez. Si tienes varias canciones, cada cola nueva en la misma sesión empieza con una distinta de la que abrió la anterior. Al pausar y reanudar se conserva el orden.

- **Por afinidad** mezcla el resto de las canciones y da más probabilidades de sonar antes a las de mayor puntuación personal.
- **Ruta de afinidad** (*Affinity path*) elige la siguiente entre las tres canciones pendientes más afines a la anterior. Si no hay conexiones, usa las tres con mayor puntuación personal. Cada sorteo de la ruta pondera esas puntuaciones al cuadrado.

Cuando empieza una canción en **Mi Órbita**, un resplandor destaca la portada y la cámara la sigue mientras gira. Al pausar, la órbita sigue girando y el zoom se queda fijo. Al recargar la pestaña se recuperan la vista y el encuadre. En las otras pestañas enfoca el álbum, el artista o el género correspondiente. Puedes mover el mapa o cambiar el zoom para explorar libremente hasta que empiece otra canción.

**Otro artista** está en **Ajustar afinidad**, también dentro de **Mi Órbita**. En el teléfono entra por **Más opciones**. Activa el interruptor y pulsa **Aplicar** para que Affinity Loop elija la canción más afín de otro artista principal. Por ejemplo, si suena Tame Impala y las dos primeras opciones son otra canción suya y una de MGMT, sonará MGMT. En el salto siguiente se excluye a MGMT y Tame Impala vuelve a ser elegible. La opción viene desactivada.

El mapa y Mi Órbita comparten los preajustes, los ocho pesos, el idioma y el interruptor. Puedes cambiarlos mientras escuchas música. **Siguiente** se actualiza sin interrumpir la pista. Si elegiste una canción manualmente, se respeta tu elección y el filtro vuelve a actuar desde esa canción. Si no hay otra coincidencia válida, el recorrido termina.

**Affinity Loop (∞)** inicia un recorrido desde la barra de Mi Órbita o desde el reproductor. Si la canción actual pertenece a tu órbita, se conserva el progreso. En otro caso, comienza por la primera de tu lista. Se abre **Canciones** y un contorno dorado señala la siguiente pista. Con el filtro de artista desactivado, Sonexo elige entre los lazos y las lunas más afines, vuelve por conexiones ya recorridas sin repetir canciones y deja las ramas exteriores para el final. Al agotarse el recorrido se detiene. Pulsa ∞ otra vez para desactivarlo y seguir escuchando la canción actual.

En **Canciones**, las lunas giran en elipses alrededor de cada canción desde la vista inicial. Cada grupo muestra cinco sugerencias cuando hay suficientes coincidencias. Gana una luna al llegar a cinco escuchas, otra al llegar a 21 y una más si la mejor afinidad alcanza el 80 %. Sonexo descarta las canciones personales y las versiones repetidas. Si faltan opciones, busca más música de los artistas relacionados cuando hay conexión y el ahorro de datos está desactivado.

La estrella dorada identifica la sugerencia más afín de cada grupo. Si la evidencia musical es limitada, la estrella aparece delineada. Pulsa una luna para ver la canción de origen y el porcentaje de afinidad. Puedes escucharla, marcarla con Me gusta o abrir su mapa.

Toca una canción para ampliar su sistema. En el borde inferior de la portada, **Explorar** abre el mapa de esa canción y **Reproducir** inicia la escucha. Pulsa **Descubrir** para ver más afinidades y toca el sol de **Mi Órbita** para volver. Para explorar la canción que está sonando, usa el icono dorado a la izquierda del corazón en el reproductor. Si vienes de Mi Órbita, pulsa **Volver a Mi Órbita** debajo de las pestañas para recuperar tu encuadre sin interrumpir la reproducción.

En la vista general, aléjate o pulsa **Descubrir**. Tus canciones conservan sus lunas y estrellas. De cada **Me gusta** nacen canciones afines con sus propias lunas. Cada generación se calcula a partir de la canción anterior. Si todavía no has marcado ningún corazón, las ramas nacen de las demás canciones de tu órbita. Según las coincidencias disponibles, la nebulosa puede mostrar hasta cinco generaciones y 120 canciones adicionales en total.

Algunas portadas muy cercanas o lejanas aparecen como círculos de luz. Pasa el puntero por uno o enfócalo con el teclado para ver la portada e iluminar la ruta hasta tu canción. Toca una canción para consultar su afinidad con la que la precede. El corazón la añade a Mi Órbita.

En colecciones grandes la cámara prioriza hasta 24 grupos a la vez. Desplaza el mapa o enfoca otra canción para explorar otras zonas. Las pestañas Álbumes, Géneros y Artistas mantienen sus propias sugerencias.

Mi Órbita usa los mismos gestos y controles de cámara que los demás mapas. En el teléfono, abre **Más → Vista** para cambiar entre 2D y 3D, girar, acercar o centrar el mapa. Para desplazar el mapa, arrastra con **Girar** desactivado, desliza dos dedos en la pantalla o usa las flechas del teclado. **Descubrir** conserva el encuadre al cambiar el zoom. Toca el sol o pulsa **0** para volver al centro. Tras cinco segundos de inactividad, las portadas empiezan a girar suavemente si tienes activado el movimiento. Al salir vuelves al encuadre del mapa anterior.

La barra de Mi Órbita reúne **Por afinidad**, **Ruta de afinidad** y la lista. Para abrir **Guardados**, entra en **Más → Tu música**. Cambiar de pestaña conserva la cola. Un álbum guardado aparece en Álbumes sin incorporar automáticamente todas sus canciones.

La [puntuación personal](src/core/orbit.js) suma 6 puntos por Me gusta o 3 si solo guardaste la canción, dos veces el logaritmo en base 2 de uno más el número de escuchas y el logaritmo en base 2 de uno más el número de búsquedas. En **Mi perfil → Actividad de Mi Órbita** puedes borrar los recuentos sin perder tus Me gusta.

#### Configurar los proveedores de identidad

El [servidor](server/identity.js) habilita el botón oficial de Google con `SONEXO_GOOGLE_CLIENT_ID` y los orígenes web autorizados. Si defines también `SONEXO_GOOGLE_CLIENT_SECRET`, usa el flujo de código con PKCE. Apple necesita `SONEXO_APPLE_SERVICE_ID`, `SONEXO_APPLE_TEAM_ID`, `SONEXO_APPLE_KEY_ID` y `SONEXO_APPLE_PRIVATE_KEY` de Sign in with Apple. Registra el retorno HTTPS en `/api/auth` en cada dominio utilizado para el flujo de código. Mantén las claves privadas exclusivamente en el servidor. El acceso a Sonexo y los permisos de reproducción son independientes. El servidor de desarrollo conserva cuentas en memoria durante el proceso.

Para añadir Google a una cuenta existente, inicia sesión con tu método habitual y abre **Mi perfil → Vincular cuenta de Google**. Confirma la contraseña de Sonexo o usa una sesión de Apple iniciada en los últimos diez minutos. Elige una cuenta de Google que todavía no tenga un perfil de Sonexo. Ambos accesos comparten la misma biblioteca y se conserva el método original para eliminar la cuenta. Los perfiles existentes se mantienen separados.


1. Al abrir Sonexo o pulsar el logo aparece una canción aleatoria del **Top 20 mundial de Spotify**. Pulsa la insignia para ver la clasificación completa.
2. Busca una canción, artista o álbum. En la red, un clic centra la portada. Con el dedo, el primer toque sobre una canción afín muestra su ficha y el siguiente sobre la misma portada la lleva al centro. La reproducción continúa. Un doble clic o doble toque en un álbum despliega las pistas numeradas, cada una con una recomendación cuando hay datos suficientes.
3. Arrastra para moverte y aléjate para descubrir nuevas ramas. En un álbum, cada pista y su recomendación comparten la misma dirección. Las vistas [Artistas y Géneros](#explorar-por-género-y-artista) abren sus propios mapas. Pulsa un artista para desplegar su árbol o el botón **Canciones** para consultar la lista.
4. Las conexiones directas más afines ocupan los lugares más próximos al centro en la vista frontal. Cuanto mayor es la afinidad, más grueso y visible es el enlace. Al alejar el mapa se afina para reducir los cruces visuales. Al pasar el cursor, usar Tab o tocar una canción indirecta puedes consultar la afinidad con el centro y con la canción de su rama. La estrella y la línea dorada identifican la mejor conexión directa. Si ninguna canción cumple todos los requisitos de la estrella llena, la mejor opción disponible se marca con una estrella de contorno. Pulsa **Mayor afinidad** para ver los motivos y hasta cinco alternativas con sus porcentajes.
5. En **Comparar**, elige dos canciones o dos álbumes. Puedes cambiar ambos títulos. Los resultados se separan por criterio y muestran cuántos intervienen. Ajusta su importancia con el botón de controles del mapa.
6. Pulsa ▶ para escuchar. Para escuchar un disco desde la primera pista, pulsa **Ver álbum** en el reproductor y luego **Reproducir álbum**. Si saltas a otra pista con ▶, Sonexo continúa en orden hasta la última. **Playlist similar** prepara hasta 15 pistas con su porcentaje respecto al título de partida, evita duplicados, permite quitar canciones y cambiar el nombre. La última selección queda en **Guardados**.
7. Con una canción en el centro, pulsa **Mezclar afinidades** para renovar las recomendaciones sin interrumpir la reproducción. También está en el menú del celular. La mezcla favorece las canciones afines que todavía no has visto y la variedad de artistas. Conserva la canción central, el origen y los pesos elegidos. Cambia la selección mediante un sorteo ponderado, sin reentrenar un modelo ni alterar las puntuaciones. **Restaurar afinidad** recupera las conexiones originales incluso después de varias mezclas. **Mapa anterior** retrocede una mezcla. En el celular también puedes restaurar desde **Más opciones**.
8. Activa **∞ Affinity Loop** para que cada pista sea el punto de partida del salto siguiente. Sonexo prioriza las conexiones directas con varios criterios en común. Si solo quedan coincidencias de un criterio, la estrella de contorno indica la siguiente canción. Se excluyen el origen, las pistas ya programadas en esa sesión y sus otras versiones. Cuando se agotan las ramas visibles se amplía la búsqueda. El recorrido termina si no hay más candidatas o tras diez fallos seguidos. Puedes pausar, avanzar, retroceder entre las últimas 80 canciones o desactivar el recorrido. Las exclusiones duran toda la sesión.
9. Para elegir el próximo salto, pasa el cursor por otra portada del mapa o tócala una vez y pulsa **Siguiente en cola**. Con el teclado, enfoca la portada y pulsa **Mayús + Intro**. La canción actual sigue sonando. Cuando termine, se reproducirá la elegida y Affinity Loop buscará la siguiente a partir de ella. Puedes sustituir la elección o pulsar **×** en la fila dorada del reproductor para volver al modo automático. Si escuchas una pista suelta, **Siguiente en Affinity Loop** activa el recorrido. En un álbum o playlist de varias pistas, activa **∞** primero para salir del orden de la lista.

### Navegación en 3D

La primera visita abre el mapa en **3D** con **Girar** activo. El mapa gira cuando arrastras. Desactiva Girar para desplazar la cámara o pulsa 3D para volver a la vista plana. Sonexo conserva ambas preferencias por separado. En el teléfono, las flechas para retroceder y avanzar aparecen junto al logo cuando has visitado más de un mapa. A la derecha están **Afinidad** cuando hay una sugerencia, **Mi Órbita** y **Más opciones**. Este menú reúne **Vista 3D**, **Girar al arrastrar** y **Volver al centro**. El giro está disponible en 3D. La barra inferior reúne **Álbumes**, **Canciones**, **Géneros**, **Artistas** y **Buscar**. El buscador ajusta la lista al espacio sobre el teclado. El video empieza en el lugar de la portada. Al ampliarlo ocupa una fila sobre el reproductor en vertical y una columna lateral en horizontal. El mapa adapta la cantidad de portadas y el tamaño de las acciones al espacio disponible. En tabletas y ordenadores, el visor flota a la derecha y puedes moverlo sin reducir el área del mapa. Las portadas y los enlaces pasan por detrás de los menús.

En 2D y 3D hay una nébula difuminada, polvo y estrellas. Al alejar el mapa, aparece una capa tenue de humo y las portadas reflejan suavemente el color de su paleta. En 2D se suavizan las capas muy comprimidas. En 3D el foco se sitúa en el plano central. Las imágenes que se acercan mucho a la cámara y las alejadas se desenfocan con una transición gradual. La portada central, la estrella, la selección y los nombres siguen nítidos. En gestos rápidos el filtro se suspende hasta que la cámara se estabiliza. El zoom por sí solo no reduce la opacidad de la carátula. El fondo y el humo comparten dos texturas pequeñas y se detienen durante los gestos. En **3D** las órbitas tenues dibujan brazos en espiral. Las portadas más lejanas pierden opacidad y la canción central mira siempre al frente. El polvo galáctico sigue el movimiento de la cámara. Puedes desactivar las estrellas fugaces y el resto de la animación en **Ajustar afinidad → Animar el fondo y las conexiones**.

Las [órbitas](src/features/motion/idle-orbit.js) empiezan a girar tras cinco segundos sin interactuar con Sonexo, incluso sin audio o en pausa. Si suena la canción central, también arrancan tras cinco segundos de reproducción sin mover la cámara. Se aplica el primer plazo que se cumpla. Los anillos exteriores tardan más en completar la vuelta. El giro arranca de forma gradual y varía suavemente con el tempo. Cada planeta sigue su propio recorrido. La galaxia se expande una vez por canción y llega a su máxima amplitud a la mitad. Vuelve al encuadre inicial tres segundos antes del final, al inicio del fundido de Affinity Loop. En fragmentos muy breves se reserva como máximo el último 20 %. Adelantar o retroceder suaviza el cambio de encuadre. Si la música está pausada, la apertura se conserva mientras continúa la rotación de fondo. Este movimiento funciona en 2D y 3D, incluso con un fragmento. Abrir o desplazar la letra, mover el visor y ajustar el volumen mantienen la animación en curso. Al desplazar, girar o ampliar el mapa manualmente, el movimiento se interrumpe y se reanuda a los cinco segundos. En la vista de pistas y en los árboles de géneros y artistas solo se mueve la cámara para mantener el orden. La animación se suspende al abrir la búsqueda, abrir un diálogo o activar la reducción de movimiento.

Al cambiar de pestaña o pasar la aplicación a segundo plano, se detienen las órbitas, las luces, el fondo y el movimiento de Afinidad. La cámara descarta los fotogramas pendientes. Al volver a la misma canción, el giro continúa desde el ángulo guardado y la apertura se ajusta con suavidad al tiempo de reproducción. La pausa visual es independiente del audio y de la ventana de video flotante.

| Acción | Control |
| --- | --- |
| Desplazarte libremente | Desactiva **Girar** y arrastra con el botón izquierdo o con un dedo. En el trackpad desliza dos dedos. Con la rueda pulsada puedes desplazarte incluso en modo **Girar**. |
| Girar 360° en ambos ejes | Arrastra con el botón derecho o activa **Girar** y arrastra con el mouse o un dedo. Mayús invierte el modo del botón izquierdo. También puedes girar dos dedos en pantalla o deslizar dos dedos en el trackpad con **Girar** o Alt. El giro evita seleccionar portadas. |
| Cambiar el zoom | Usa la rueda o pellizca con dos dedos. El zoom sigue el puntero o el centro del gesto y permite acercarte hasta el 400 %. |
| Volver al centro | En móvil, abre **Más opciones** y pulsa **Volver al centro**. En pantallas grandes, pulsa **Centrar mapa**, el porcentaje o el nivel. |

### Transiciones de Affinity Loop

La portada elegida viaja hacia el centro durante la reproducción. Se prepara la siguiente muestra de audio cuando faltan seis segundos y el ahorro de datos está desactivado. En los últimos tres segundos se cruzan los dos fragmentos con curvas de potencia constante. La salida espera a que comience la entrada. El segundo reproductor conserva su posición al ocupar el centro. Con volumen físico bloqueado, reproducción simultánea denegada o ahorro de datos, se reutiliza la salida original. El navegador o la red pueden introducir una pausa. Apple Music, Spotify y YouTube gestionan la reproducción en sus propios reproductores y las transiciones son secuenciales. En la pausa se congela, al buscar una posición se desplaza con ella y al final sustituye la portada anterior. Si un tema no se puede reproducir, se prueba otro desde el último que sí sonó. Al desactivar el movimiento o usar la opción de movimiento reducido del sistema, las conexiones que cumplen los criterios conservan la indicación dorada sin la animación.

## De dónde salen los datos

**La insignia de inicio muestra el puesto de la canción y el día de la lista mundial de Spotify y la de Artistas identifica la semana de Billboard.** El buscador y el mapa pueden incorporar grabaciones en línea durante la sesión. Las fichas editoriales incluidas cambian al publicar una nueva versión. Por eso una canción recién encontrada puede tener portada y fragmento, pero carecer de tempo, acordes o temas de letra.

### El Top 20 mundial al abrir Sonexo

[El navegador](src/features/charts/global.js) elige al azar una canción entre las disponibles en los 20 primeros puestos. El sorteo se hace en cada dispositivo. Cada canción aparece una vez por ronda, aunque cambie de puesto. Al empezar otra ronda se evita la última canción de la anterior. Volver a la app desde segundo plano mantiene la sesión actual.

[`/api/chart`](api/chart.js) lee la [lista diaria de Spotify publicada por Kworb](https://kworb.net/spotify/country/global_daily.html). El navegador puede reutilizar la respuesta cinco minutos. Vercel puede servirla una hora y hasta una hora adicional mientras la renueva. Si la lista llega incompleta, se usa la última edición válida o la [copia incluida](src/data/chart-global.js) con su fecha original.

Si una canción sigue en el Top 20, solo se actualizan el puesto y la fecha de la insignia. Una edición nueva no interrumpe una reproducción ni una exploración en curso. Las fichas nuevas se consultan de una en una en iTunes y se reutilizan en las próximas visitas.

### Los tres artistas de Billboard

Desde una canción, **Artistas** abre el mapa del intérprete y **Géneros** abre el de su estilo. Vuelve a pulsar la pestaña activa para ir al índice general. En la vista general de artistas, [Sonexo](src/features/map/affinity-tabs.js) abre el primer puesto de [Billboard Artist 100](https://www.billboard.com/charts/artist-100/). La flecha junto a **Canciones** recorre los tres puestos. La insignia enlaza con la fuente e indica el puesto y la semana. La edición de respaldo del **12 de diciembre de 2026** incluye a Olivia Rodrigo, Morgan Wallen y Ella Langley. La palabra **archivo** identifica una edición guardada.

[El servidor](api/artists.js) consulta la lista semanal con un límite de cuatro segundos. Comprueba la fecha, los puestos del 1 al 3 y que los tres nombres sean distintos. Si falla la consulta o llega una edición anterior, conserva el último corte válido de esa instancia. El navegador puede reutilizar la respuesta cinco minutos. Vercel puede conservar una respuesta verificada seis horas y servirla una hora más mientras la actualiza. El respaldo tiene una vigencia de cinco minutos en la caché de Vercel.

Si cambia la lista, la interfaz busca en iTunes al intérprete que falte. Para cambiar automáticamente el centro, debe poder identificar sus canciones y seguir en la vista inicial de ese puesto, sin búsquedas, paneles ni desplazamientos en curso. El puesto de Billboard determina el punto de partida. Las conexiones dependen de las canciones disponibles y de tus ajustes.

### Fotos de artistas

En **Artistas**, el centro del **Top 10**, los resultados de artista en **Buscar** y **Mi Órbita → Artistas**, Sonexo muestra la foto de perfil que ofrece el catálogo. Abre **Canciones** y pulsa la foto junto al nombre para visitar el perfil de origen. Las canciones y los álbumes conservan sus propias carátulas. Si falta la imagen o hay dudas al identificar al artista se muestran sus iniciales.

[El servidor](server/artist-portrait.js) usa el perfil público de Spotify cuando conoce su identificador. Si conoce el ID de Apple Music, prueba esa ficha antes de Deezer. Cuando solo dispone del nombre, busca una coincidencia exacta en Deezer y después en el directorio de Apple. No hace falta vincular una cuenta. Los servicios pueden usar fotos distintas o mantener una foto anterior. La aplicación no dispone de la fecha en que se tomó cada foto.

[El navegador](src/shared/artwork.js) solicita retratos visibles, comparte resultados entre vistas y limita las consultas simultáneas a tres, o una con ahorro de datos. Las respuestas positivas se reutilizan hasta 12 horas por capa de caché y las negativas durante 15 minutos. Las historias de artistas pueden reutilizar fotos ya resueltas cuando el origen permite dibujarlas en el lienzo.

### Cobertura de esta versión

| Datos incluidos | Alcance y procedencia |
| --- | --- |
| [Catálogo base](src/data/catalog.json) | 32 álbumes de 1990 a 2026 con 426 pistas. Cada registro relaciona artista, año, etiquetas, títulos en orden, enlaces de edición y portada. Las duraciones y los tempos disponibles siguen el orden del disco. |
| [Perfiles por pista](src/core/catalog.js) y [temas de letra](src/data/themes.js) | 270 pistas con etiquetas específicas de estilo o instrumentación y 343 con temas de letra. Las etiquetas son editoriales. [Siete canciones de temporada](src/data/seasonal.js) amplían el conjunto inicial a 433 pistas. |
| [Fichas del top 3](src/data/chart-artists.js) | Al abrir los mapas de artistas o géneros se incorporan cuatro grabaciones por cada uno de los tres artistas de respaldo. Cada ficha indica el disco y la canción a la que corresponden los temas de letra. |
| Tempo | 334 estimaciones de BPM en el catálogo base. El campo `tempoSource` enlaza la edición de [GetSongBPM](https://getsongbpm.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) o [SongData.io](https://songdata.io/). Un cero indica que falta el dato. |
| Composición | 37 fragmentos de acordes y 34 estructuras simplificadas con fuentes por canción en las fichas de [rock](src/data/rock-harmony.js), [pop](src/data/pop-harmony.js), [música latina](src/data/latin-harmony.js) y [temporada](src/data/holiday-harmony.js). |

### Qué se consulta durante una sesión

- **Búsqueda de música.** En las vistas de álbumes y canciones el [buscador](src/features/search/search.js) muestra coincidencias locales de inmediato. A partir de dos caracteres normalizados, tras 420 ms sin escribir, consulta hasta 40 canciones y 20 álbumes en iTunes de EE. UU. En móvil, [la API de búsqueda](api/search.js) reúne ambas consultas y permite abrir discos sin que iOS redirija a la aplicación Música. En escritorio se usa como respaldo. El buscador prioriza título y artista en ambos órdenes, admite separadores como «de» y muestra las coincidencias en grupos de 20. Si ninguna coincide con toda la consulta, prueba MusicBrainz. También puedes cambiar de fuente. El [adaptador](src/services/catalog.js) reúne los resultados por artista, título y tipo, y completa las pistas de una edición cuando se necesitan. Las etiquetas que [se infieren del género](src/services/itunes.js) son aproximaciones.
- **Exploración.** Al [alejar el mapa de canciones o álbumes](src/features/map/discovery.js), Sonexo busca más grabaciones de artistas de las ramas cercanas. El navegador comparte solicitudes idénticas y reutiliza respuestas en memoria. Limita las consultas directas a iTunes a 18 por minuto y separa las de MusicBrainz por al menos 1,12 segundos. Si se agota el catálogo disponible, un título puede reaparecer en otra rama.
- **Otras recomendaciones.** [Escuchas en común](src/services/recommendations.js) consulta ListenBrainz por identificador de grabación de MusicBrainz. También puede activarse para [una canción externa con menos de cinco conexiones](src/features/map/navigation.js). **Comparar sonido** reordena candidatos con mediciones disponibles de AcousticBrainz, como tempo, ataques, dinámica y tonalidad. La [guía de Sonexo](src/features/settings/guide.js) identifica este catálogo como un archivo histórico con recopilación hasta 2022. Sin mediciones comparables no hay resultado acústico.
- **Portadas, fragmentos y videos.** Las [portadas](src/shared/artwork.js) se solicitan a sus fuentes o a Cover Art Archive. Si fallan, queda una carátula con texto. [`/api/preview`](api/preview.js) busca muestras en Apple y puede redirigir la reproducción a su servidor. Para YouTube se priorizan los enlaces personales y las [referencias incluidas](src/data/youtube.js). [`/api/youtube`](api/youtube.js) busca enlaces en MusicBrainz y, si hay clave, en YouTube. Ambos servicios pueden reutilizar resultados positivos durante 15 minutos en el servidor. La disponibilidad depende de la edición, la región y el proveedor.

### Almacenamiento y privacidad

Al explorar como invitado, los guardados permanecen en el navegador. Una cuenta de Sonexo guarda sus propios favoritos, galaxias, playlists, enlaces de video elegidos y ajustes de personalización en un almacén privado. El historial reciente de la cuenta queda en la pestaña. Mi Órbita sincroniza tus Me gusta y los contadores por grabación de escuchas y resultados seleccionados. Lee el [aviso de privacidad](https://www.sonexo.app/privacidad). El último enlace para retomar un video se muestra durante 24 horas mientras siga disponible en el dispositivo.

El servidor usa scrypt con sal aleatoria y una cookie de sesión HttpOnly de 30 días. Borrar la cuenta requiere la contraseña o confirmar la identidad con el proveedor de acceso. Las credenciales de servicios de música se administran por separado.

El navegador utiliza las siguientes claves cuando el almacenamiento está disponible. Las claves de [`localStorage`](src/core/storage.js) llevan el prefijo `sonexo.v1.`. Las de `sessionStorage` figuran completas y corresponden a la sesión de la pestaña.

| Almacenamiento | Claves | Uso |
| --- | --- | --- |
| Local | `theme`, `covers` | Paleta y forma de las portadas en este navegador. |
| Local | `language`, `stillMap`, `weights`, `affinityPreset`, `affinityLanguage`, `affinityOtherArtist` | Idioma automático o elegido, preferencia de movimiento y perfil con sus pesos de afinidad. |
| Local | `saved`, `recent`, `lastMix` | Guardados, hasta 50 mapas recientes y última playlist con nombre, referencia y pistas. Las referencias externas pueden incluir metadatos del álbum para reconstruir la vista. |
| Local para invitados, sesión de pestaña para cuentas | `recentSearches` | Hasta diez canciones seleccionadas tras escribir en el buscador. Se guarda la ficha de la canción y se descarta el texto de la consulta. |
| Local | `chart`, `chartRotation`, `harmony` | Última lista global, canciones que ya han aparecido en la ronda y correcciones personales de acordes y estructura. |
| Local | `mapDimension`, `mapDrag`, `youtubeAutoplay` | Vista y gesto del mapa e inicio automático de YouTube. |
| Local | `playService`, `applePlayback`, `youtubeVideos` | Servicio elegido, indicador para intentar recuperar la sesión de Apple Music y hasta 200 asociaciones manuales de canción y video. |
| Sesión | `sonexo.playback.pkce`, `sonexo.playback.session`, `sonexo.playback.client` | Estado y verificador de autorización, tokens de acceso y renovación y vencimiento para [reproducir con Spotify](src/services/spotify-playback.js). |
| Sesión | `sonexo.spotify.pending.v1` | [Exportación a Spotify](src/services/spotify.js) guarda la lista y los datos de autorización pendientes durante la redirección. |

Las consultas en línea pueden enviar texto de búsqueda, títulos, artistas e identificadores a los servicios correspondientes. Las letras pegadas en [Comparar](src/features/compare/vocabulary.js) se procesan en el dispositivo y se descartan al cerrar el panel. Sonexo guarda referencias a las grabaciones. Los archivos de audio y video se reproducen desde sus proveedores.

## Cómo se calcula la afinidad

**Un 86 % indica cuánto coinciden dos títulos en los criterios que Sonexo pudo comparar.** La cifra depende de los datos de cada edición y de los pesos elegidos. No predice la probabilidad de que te guste una canción. En **Comparar** puedes ver cuántos criterios intervinieron y cuánto aportó cada uno.

El mapa predeterminado, el comparador y los porcentajes de las playlists usan [el mismo cálculo local](src/core/affinity.js). El navegador aplica reglas explícitas sobre metadatos y fichas musicales. Con los mismos datos y ajustes, el resultado es reproducible y simétrico. Escuchar una canción o mezclar sugerencias no entrena el modelo.

### Pesos y datos disponibles

Cada criterio aporta una similitud $s_i$ entre 0 y 1. Su peso $w_i$ se ajusta entre 0 y 100. El conjunto $D$ incluye los criterios con peso positivo y datos comparables en ambos títulos.

$$
\text{Afinidad} = 100\,\frac{\sum_{i\in D}w_i s_i}{\sum_{i\in D}w_i}
$$

Sonexo redondea el porcentaje al mostrarlo. Para ordenar conserva la precisión del cálculo en una escala interna de 0 a 24. **Un dato ausente queda fuera del promedio. Un dato medido con coincidencia cero sí cuenta.** Si no hay criterios comparables, el comparador muestra un guion.

| Criterio | Peso inicial | Qué mide |
| --- | ---: | --- |
| Estilo e instrumentos | 95 | Etiquetas de estilo del álbum y rasgos de la pista, como guitarra rítmica o sintetizadores retro. Excluye las etiquetas ya usadas como género y la categoría «otros». |
| Género | 90 | Coincidencia entre los géneros asignados a los discos. |
| Ritmo y tempo | 60 | $e^{-\Delta\text{BPM}/15}$, con la diferencia absoluta en pulsos por minuto. Para un álbum se usa la mediana redondeada de al menos cuatro tempos disponibles. |
| Letra | 20 | Similitud de letras disponibles o coincidencia de etiquetas editoriales. En los álbumes del catálogo inicial se toman hasta cuatro temas frecuentes. |
| Época | 8 | $\max(0,1-\Delta\text{años}/24)$, con la diferencia absoluta entre los años de publicación. |
| Secuencia de acordes | 30 | Orden de las raíces y los tipos de acorde. |
| Progresión armónica | 75 | Cambios de intervalo entre raíces y tipos de acorde en cada transición. |
| Estructura | 18 | Orden y repetición de secciones como versos y estribillos. |

Para comparar etiquetas se usa el coeficiente de Sørensen-Dice. Se duplica el número de etiquetas compartidas y se divide entre la suma de los tamaños de los dos conjuntos. Si ambos tienen cuatro géneros y tres coinciden, el resultado es 2 × 3 / (4 + 4) = 0,75.

El componente de estilo combina un 53 % de las etiquetas del disco y un 47 % del perfil de la pista cuando ambos son comparables. Si solo hay perfiles comparables, usa esos perfiles. Si solo se pueden comparar etiquetas, usa su valor completo cuando ambas pistas carecen de perfil y el 65 % si solo una lo tiene. La similitud final de estilo es el 90 % de esa base más 0,10 si coincide el artista. El artista por sí solo no aporta un valor cuando falta la base.

Los pesos son relativos. Duplicarlos todos sin superar el límite deja intacto el porcentaje. En [Ajustar afinidad](src/features/settings/affinity.js), elige un perfil o mueve un control para pasar a **Manual**. Un peso de cero desactiva el criterio. Debe quedar al menos uno activo. Los cambios de pesos se guardan al pulsar **Aplicar al mapa**. **Restablecer** recupera el perfil **Original** en el panel. **Restaurar afinidad** recupera la selección anterior a Mezclar afinidades.

| Perfil | Estilo | Género | Tempo | Letra | Época | Acordes | Progresión | Estructura |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 95 | 90 | 60 | 20 | 8 | 30 | 75 | 18 |
| Ritmo | 50 | 45 | 100 | 10 | 5 | 10 | 20 | 30 |
| Armonía | 35 | 25 | 20 | 5 | 5 | 85 | 100 | 60 |
| Letra | 35 | 40 | 15 | 100 | 10 | 10 | 20 | 10 |
| Estilo | 100 | 85 | 25 | 10 | 15 | 10 | 20 | 10 |

El [filtro de idioma musical](src/core/song-language.js) es independiente de la traducción de la interfaz. En **Ajustar afinidad**, elige cualquier idioma, el mismo de la pista de referencia, español, inglés o cualquiera de estos dos. La selección se guarda en el navegador. Se usan el idioma declarado, las versiones identificadas, una tabla por grabación y el análisis de letras disponibles. Un título escrito en inglés no basta para aceptar una pista como inglesa. Por ejemplo, el filtro distingue grabaciones en punyabí de Shubh aunque lleven títulos en inglés. La detección puede fallar con poco texto, transliteraciones o canciones multilingües. Las instrumentales y las pistas sin idioma conocido se omiten con un filtro activo. El ajuste general las admite.

Los perfiles cambian las comparaciones entre canciones, entre álbumes y entre los repertorios de dos artistas. El árbol de géneros conserva su organización editorial.

### Ejemplo reproducible con dos canciones

Selecciona **The Scientist** de *A Rush of Blood to the Head* y **Trouble** de *Parachutes*, ambas de Coldplay. Con las ediciones del catálogo incluido, los pesos iniciales y sin fichas personalizadas, Sonexo obtiene **86 %**.

| Criterio | Cálculo | Aporte ponderado |
| --- | --- | ---: |
| Estilo e instrumentos | Dos etiquetas de disco en común entre conjuntos de dos y tres, perfiles de pista idénticos y mismo artista. La similitud es 0,9 × (0,53 × 0,8 + 0,47 × 1) + 0,1 = 0,9046. | 85,937 |
| Género | Coinciden los cuatro géneros. | 90,000 |
| Ritmo y tempo | 74 frente a 70 BPM. La similitud es $e^{-4/15}$. | 45,956 |
| Temas de la letra | Comparten «arrepentimiento» entre tres temas de cada canción. | 6,667 |
| Época | 2002 frente a 2000. La similitud es 1 − 2/24. | 7,333 |

La edición incluida de *Trouble* carece de ficha de composición. Quedan cinco criterios con peso total 95 + 90 + 60 + 20 + 8 = 273. El cálculo da 100 × 235,893 / 273 ≈ 86,41 %. Una ficha nueva puede cambiar el resultado al incorporar información adicional.

<details>
<summary>Reproducir el cálculo con Node.js desde la raíz del repositorio</summary>

El ejemplo carga los mismos archivos y el mismo catálogo que las pruebas, sin consultar servicios externos ni leer las preferencias de tu navegador.

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { engineFiles } from './build.mjs'
import { spanishModule } from './tests/localized-module.mjs'

const read = file => readFileSync('./src/' + file, 'utf8')
const catalog = JSON.parse(read('data/catalog.json'))
const source = [...engineFiles.map(read), 'return {item, match, weights}'].join('\n')
const engine = spanishModule('SEED', 'matchMedia', source)
const { item, match, weights } = engine(catalog, () => ({matches: false}))
const song = title => item(catalog.find(a =>
  a.artist === 'Coldplay' && a.tracks.includes(title)), title)
const result = match(song('The Scientist'), song('Trouble'), true)

console.table(Object.entries(result.values).map(([criterion, similarity]) => ({
  criterion, similarity, weight: similarity == null ? 0 : weights[criterion]
})))
console.log(result.mass, result.percent) // 273 86
JS
```

</details>

### Cómo interpretar los acordes y la estructura

En **Comparar → Canciones → Ver o editar acordes y estructura** puedes consultar las fuentes de una ficha o añadir la tuya. Sonexo usa una sección representativa transcrita y una forma simplificada. No extrae automáticamente los acordes del audio ni mide la duración de cada sección.

[El motor de composición](src/core/harmony.js) calcula cada similitud como $1-d/\max(m,n)$, donde $m$ y $n$ son las longitudes de las secuencias y $d$ es la distancia de edición. Insertar, eliminar o sustituir un elemento cuesta una unidad.

- **Secuencia.** Agrupa notas enarmónicas, como `C#` y `Db`, y simplifica extensiones e inversiones.
- **Progresión.** Compara los intervalos entre raíces módulo 12 y la cualidad del acorde de salida y llegada. En el catálogo, *Poker Face* de Lady Gaga usa `G#m E B F#` y *Physical* de Dua Lipa usa `Am F C G`. Las raíces cambian en las cuatro posiciones, pero las tres transiciones conservan los mismos intervalos y tipos de acorde. El resultado es 0 % en secuencia y 100 % en progresión.
- **Estructura.** Una forma como `I V P C V P C B C O` conserva las repeticiones. Los códigos son I (intro), V (verso), P (preestribillo), C (estribillo), B (puente), S (instrumental), O (cierre), R (refrán) y D (drop).

Cada campo admite de 2 a 48 elementos o puede quedar vacío. Para recuperar la ficha original, vacía ambos campos de la canción y pulsa **Guardar y recalcular**. Los cambios se conservan en este navegador si dispone de almacenamiento local.

Al comparar álbumes, para cada métrica de composición se busca la mejor coincidencia de cada pista de A en B y luego de cada pista de B en A. Se promedian los resultados disponibles de ambas direcciones. Varias pistas pueden compartir su mejor pareja. Conviene revisar la cobertura, ya que una única pareja con ficha puede determinar toda la similitud armónica de dos discos.

En escritorio, arrastra una esquina inferior de la ventana de letras para redimensionarla. Con el video separado, cambia el tamaño de todo el conjunto. Cada vista recuerda su tamaño durante la sesión. Usa las flechas con la esquina enfocada para ajustar el tamaño o haz doble clic para restablecerlo.

### Qué ocurre al comparar letras

Pulsa **Letra** en el reproductor para abrir el [lector](src/features/player/lyric-reader.js). El [servidor](api/lyrics.js) consulta [LRCLIB](https://lrclib.net/) por título e intérprete y contrasta la edición con el álbum. Prefiere una coincidencia exacta y descarta versiones incompatibles. El lector mantiene los saltos de línea y enlaza la fuente. Si la pista es instrumental, falta la letra o el proveedor está temporalmente indisponible, explica lo sucedido.

El [mapa](src/features/map/lyric-affinity.js) aparece primero con los datos que tiene el navegador. Si el criterio Letra está activo y hay letra para el centro, consulta hasta tres recomendaciones directas, u ocho con peso de 80 o más. Con un filtro de idioma activo también puede buscar la letra central para resolver el idioma. El ahorro de datos del navegador desactiva la carga automática del mapa cuando esa señal está disponible. Al comparar un par de canciones con Letra activo se consultan ambas. Las solicitudes comparten una [cola](src/services/lyrics.js) y envían título, artista y nombre del álbum a la API de Sonexo. La pestaña reutiliza hasta doce resultados durante diez minutos y conserva hasta 128 perfiles en memoria. Los textos completos no se escriben en el almacenamiento local.

El [análisis](src/core/lyric-profile.js) omite marcas de sección, normaliza el texto y compara vectores de frecuencias logarítmicas mediante coseno. El vocabulario aporta 45 %, las familias temáticas de un diccionario multilingüe 30 %, los pares contiguos de palabras 10 %, la longitud media de los versos 7,5 % y la repetición de versos 7,5 %. Se normaliza por la suma de componentes disponibles. Una coincidencia de al menos 40 % aporta un criterio de letra. El idioma por sí solo no suma puntos. Si una letra falta o no tiene suficientes palabras útiles, se utilizan las etiquetas editoriales disponibles. Los resultados cambian a medida que se conocen más letras y el mapa espera hasta que termina el gesto para recalcularlos.

En **Comparar mis textos**, el [comparador de vocabulario](src/features/compare/vocabulary.js) convierte el texto a minúsculas, elimina marcas de acentuación y cuenta las palabras. El coseno entre los dos vectores de frecuencias sustituye la similitud temática en ese informe. Las palabras frecuentes tienen más influencia y el orden no cuenta. Dos textos pueden compartir vocabulario y expresar ideas distintas. El navegador procesa los textos sin guardarlos ni enviarlos a un servicio externo.

### Cuándo aparece una conexión y cuándo recibe la estrella

Con el peso de género en 70 o más, los instrumentos genéricos compartidos entre géneros distintos aportan menos al estilo. El mapa y el bucle mantienen el metal y sus subgéneros dentro de su familia. Baja el control de género para explorar conexiones más amplias. El [catálogo complementario](src/data/related-releases.js) incluye temas de Thornhill, Loathe, Spiritbox, Invent Animate y ERRA.

Una puntuación alta con poca información puede ser frágil. El mapa aplica filtros adicionales antes de destacar una recomendación.

1. **Conexión.** Se exige una puntuación positiva y al menos una señal activa. Sirven una etiqueta común de estilo, perfil, género o letra, una diferencia de hasta 10 BPM, una secuencia o progresión de al menos 50 %, o una estructura de al menos 60 %. También puede bastar compartir artista si el estilo es comparable y está activo. Una diferencia de hasta cinco años basta por sí sola únicamente con época activa y estilo, letra y género desactivados.
2. **Estrella llena.** Se exige al menos 50 % de afinidad antes de redondear y dos criterios musicales coincidentes. Estilo e instrumentos cuentan juntos. El año y el nombre del artista no suman criterios musicales independientes. Además, debe haber una coincidencia de estilo de al menos 40 %, de género de al menos 50 % o de secuencia o progresión de al menos 50 %.
3. **Evidencia de la pista.** Entre canciones, si está activo alguno de los controles de tempo, letra o composición, se pide además una señal de pista. Puede ser una diferencia de hasta 10 BPM, un rasgo de perfil compartido con estilo activo, al menos 25 % en temas de la letra, 50 % en secuencia o progresión, u 80 % en estructura. Solo se consideran criterios habilitados.
4. **Estimación de catálogo.** Dos canciones de distintos lanzamientos externos pueden recibir la estrella sin esa señal de pista si ninguna tiene perfil instrumental y tampoco se pueden comparar el tempo, los acordes, la progresión ni la estructura. El estilo y el género tienen que alcanzar al menos un 75 % cada uno y el total debe llegar al 80 %. La ficha identifica la estimación basada en datos del catálogo.

La estrella se mantiene vinculada al primer grupo de conexiones aunque te alejes. Si ninguna cumple las condiciones de la estrella llena, el mapa de canciones señala con una estrella de contorno la conexión directa válida con mayor puntuación positiva. El porcentaje no cambia. Sin conexiones válidas, la estrella queda sin asignar. Al desplegar un álbum, la estrella corresponde a la mejor pareja entre una pista numerada y su sugerencia. En Affinity Loop destaca la siguiente candidata elegible. Las alternativas del detalle usan siempre el mismo origen que la ganadora.

### Cómo se filtran las versiones de una canción

[El filtro de versiones](src/core/versions.js) construye una clave con artista principal y título normalizados. Reconoce indicaciones como «Live», «En vivo», «Acoustic», «Remastered» y varios créditos de invitados. Las recomendaciones, playlists y Affinity Loop usan esa clave para evitar repeticiones. La búsqueda y el reproductor conservan la identidad de cada edición. El filtro depende de los metadatos y puede omitir una variante publicada con otro título o agrupar arreglos distintos.

### Por qué cambia la red al seguir una conexión

Aunque la afinidad local de A con B sea igual a la de B con A, sus competidoras cambian. Al buscar canciones, Sonexo elige primero una candidata por disco, prioriza las que cumplen los requisitos de la estrella y ordena por puntuación dentro de cada grupo. Alterna artistas antes de repetirlos y conserva hasta ocho conexiones directas. Al seguir una rama entre títulos del mismo tipo, **Origen** conserva el enlace de vuelta incluso si queda fuera de los primeros puestos. Affinity Loop excluye ese origen del próximo salto.

En **Escuchas en común**, ListenBrainz aporta las candidatas y Sonexo vuelve a calcular su afinidad local para ubicar las portadas y mostrar el porcentaje. En **Afinidad acústica**, el [comparador acústico](src/services/recommendations.js) reordena las candidatas con mediciones disponibles de AcousticBrainz. El tempo pesa el doble que cada medida de ataques, facilidad de baile o complejidad dinámica. La tonalidad tiene un peso de 0,35 cuando se conocen ambas claves y puntúa si coinciden clave y modo. Se necesitan tempo y al menos otra medida rítmica o dinámica. Ese porcentaje se identifica como acústico y responde a una escala distinta. La estrella llena sigue exigiendo evidencia musical local.

## Modos de descubrimiento

Cada pestaña define qué representan los nodos del mapa. Puedes recorrer géneros o artistas mientras sigue sonando una canción. La mezcla cambia la selección de recomendaciones y el recorrido automático cambia la canción de referencia en cada paso.

### Explorar por género y artista

[Los mapas de Géneros y Artistas](src/features/map/affinity-tabs.js) se abren directamente en la red. La cabecera conserva el nombre de la pestaña y el centro muestra la entidad elegida. Una conexión lleva a otro nodo del mismo tipo. El historial conserva esos pasos. **Sorpréndeme** escoge otro nodo con canciones disponibles. Al alejarte, aparecen primero las conexiones directas que no cabían en pantalla. El mapa de géneros sigue abriendo generaciones sin repetir nodos.

**Géneros.** El [árbol editorial](src/core/musical-network.js) empieza por familias. Por ejemplo, recorre **Música latina → Música tropical → Bachata → Bachata urbana**. Desde **Rock** puedes seguir **Post-rock** como derivado y luego saltar a **Shoegaze** como género afín. Las ramas indican el tipo de relación. Su peso organiza la vista y carece de significado porcentual.

Cada familia reúne las canciones de sus subgéneros. Una pista puede pertenecer a varias familias. Un enlace lateral no añade canciones a otro género. La clasificación usa los géneros declarados por el catálogo, etiquetas editoriales y datos específicos de la pista. En resultados de iTunes se evita asignar subgéneros a partir de las etiquetas de estilo que el comparador infiere de una categoría amplia.

El [buscador contextual](src/features/search/network-search.js) reconoce nombres y alias de géneros en ambos idiomas sin distinguir acentos. Pulsa el centro para buscar entre las canciones por título, artista o disco. Puedes reproducir una pista o abrir su mapa. Si el género está vacío, el panel ofrece ramas con música y permite buscar grabaciones en MusicBrainz. Se examinan hasta 30 resultados. Se exige que la etiqueta normalizada coincida exactamente con el género y se descartan las etiquetas con recuento de votos cero o negativo. La asociación se guarda por pista en `trackGenres` y se conserva entre ediciones de la misma grabación.

**Artistas.** Puedes recorrer los tres puestos de Billboard, seguir un intérprete relacionado o buscar por nombre. El buscador muestra resultados locales y, a partir de dos caracteres sin una coincidencia exacta, consulta iTunes tras 550 ms de inactividad. La carátula del nodo pertenece a uno de sus discos. El número de canciones corresponde al repertorio disponible en la sesión.

#### Reproducciones y top de cada artista

Al pulsar un artista, o **Top 10** debajo del intérprete actual, se despliega un [árbol](src/features/map/artist-tree.js). El orden se lee de izquierda a derecha, por filas de dos, cuatro y cuatro portadas. El número indica la posición y las líneas entre puestos organizan la vista. **Artistas afines** vuelve a su red. Al alejar el mapa, cada canción busca una conexión musical propia. Si dos pistas proponen el mismo tema, la de mayor afinidad elige primero y la otra busca una alternativa. Solo se dibujan conexiones con candidatos válidos. La estrella distingue la afinidad musical, independientemente del número de reproducciones.

Las listas de géneros y artistas ordenan las canciones por reproducciones acumuladas en **Spotify a nivel mundial**, recogidas por [Kworb](https://kworb.net/spotify/songs.html). Un género clasifica las grabaciones identificadas en su rama. El total excluye las demás plataformas. Las canciones sin un recuento verificable quedan al final de la lista y fuera de los puestos numerados.

Cuando hay menos de diez puestos verificados, el árbol se completa con los lanzamientos más recientes del artista disponibles en el catálogo y en los resultados de iTunes. Si faltan todas las cifras, **Canciones recientes** muestra hasta diez temas distintos. Se usa la fecha de la canción o, si solo se conoce el año, el del disco. Las pistas sin fecha quedan al final. Al tocar una portada puedes consultar la fecha disponible.

El [servidor](api/streams.js) consulta el informe mundial o el de un artista registrado. El informe mundial lleva la fecha de consulta UTC y los informes individuales conservan la fecha publicada por Kworb. El navegador reutiliza las consultas durante una hora. Un [archivo de respaldo](src/data/stream-reports.json) contiene cifras fechadas de 37 intérpretes. Al abrir el árbol se [contrastan los títulos y los créditos](src/features/search/artist-hits.js) con el catálogo e iTunes para obtener ediciones y portadas. Si se desconoce el disco se omite su enlace. Estos datos no constituyen un contador en vivo.

El [motor de perfiles](src/core/musical-network.js) recorre el catálogo inicial y los lanzamientos externos más recientes con un presupuesto de 1.600 entradas, contando pistas y discos. Excluye introducciones, interludios etiquetados como *skit*, cierres y versiones duplicadas. Conserva los créditos de cada pista y agrupa una colaboración bajo su intérprete principal cuando coincide con la firma del disco.

Para comparar dos artistas, Sonexo toma hasta seis canciones de cada uno, alterna discos y da prioridad a pistas con tempo, rasgos instrumentales o ficha de composición. Compara cada pareja mediante `linkedScore` y considera cero los enlaces ausentes. Para cada canción de A elige el mejor resultado entre las de B y promedia esos máximos. Repite en sentido inverso y promedia ambas medias con el mismo peso. Así, si los promedios son 70 % y 60 %, la afinidad es 65 % en ambas direcciones.

La explicación muestra rasgos compartidos de la mejor pareja. En **Artistas**, la estrella requiere una media mínima de 50 % y al menos dos criterios musicales en esa pareja, sin contar la época. El detalle da acceso al artista y hasta cinco alternativas. El resultado puede cambiar al incorporar más pistas.

### Mezclar afinidades y restauración

[El selector aleatorio](src/core/shuffle-affinity.js) descarta la canción inicial, su álbum, el origen y las entradas sin relación musical. Recorre el catálogo incluido y una parte acotada del catálogo consultado en la sesión. Si necesita alternativas, [el controlador](src/features/map/shuffle.js) puede consultar ListenBrainz y recalcular las candidaturas con los mismos criterios.

Para llenar $k$ espacios se toman como máximo los $8k$ primeros títulos nuevos. Se exige al menos el 70 % de la puntuación del último puesto de la primera tanda de tamaño $k$, o del último disponible si hay menos de $k$. Para cada candidato se genera un número uniforme $U$ entre cero y uno, se cuenta cuántas veces $a$ ya se eligió a ese artista y se calcula una prioridad a partir de su puntuación $s$.

$$
q = -\log(1-U)\frac{(1+2a)^2}{s^3}
$$

En cada ronda se selecciona el menor $q$ y se retira la canción elegida. El algoritmo agota primero las opciones inéditas y recupera candidatas anteriores si faltan títulos. La memoria guarda hasta 48 combinaciones de referencia y pesos. Al mezclar por primera vez se guarda la selección original. Una nueva mezcla conserva esa copia. **Restaurar afinidad** vuelve a ella y **Mapa anterior** retrocede un paso.

### Affinity Loop y las cinco alternativas

1. [El controlador de la sesión](src/features/player/affinity-loop.js) distingue la canción confirmada de una candidata que aún se está cargando. Comparte la próxima elección con el indicador, la animación y la cola de audio.
2. [La selección del siguiente salto](src/features/player/next-in-loop.js) busca la conexión elegible más fuerte de la primera capa. Excluye la referencia, el origen, las grabaciones ya programadas y los intentos fallidos. Si es necesario amplía el conjunto de candidatos antes de aceptar una coincidencia de menor evidencia.
3. En [el detalle de la estrella](src/features/settings/affinity.js), el porcentaje compara la canción ganadora con el origen de su propia rama. Las siguientes cinco filas usan **esa misma referencia**. Se excluyen repeticiones y, durante el recorrido, las candidatas ya visitadas o no disponibles. Una selección pequeña puede mostrar menos de cinco.
4. Al escoger una alternativa pasa al centro conservando la escala. Consultar su mapa no equivale a pulsar ▶. Durante el recorrido automático, la portada que acaba de sonar sirve de origen para el nuevo mapa.

## Motor del mapa

Sonexo representa cada portada mediante un botón HTML y cada enlace mediante una curva SVG. Ambas capas comparten el plano `#plane`. La cámara 3D proyecta posiciones en JavaScript y reutiliza los mismos elementos, de modo que el foco, los eventos del reproductor y la identificación de las canciones funcionan en ambas vistas.

### Estado del grafo

[network.js](src/features/map/network.js) separa la referencia musical `graph.root` de su geometría `graph.center`. Los índices de `graph.records` enlazan el modelo con los atributos `data-i` de las portadas y `data-line` de los trazos.

| Campo | Función |
| --- | --- |
| `records[i]` | Contiene el elemento musical `v`, su padre `parent` (−1 para la raíz), nivel `depth`, coordenadas locales `x, y`, tamaño `s`, ancho de etiqueta `l` y datos de la relación. |
| `bands[d]`, `leaders[d]` | Guardan los índices de la capa y de su mejor vínculo elegible. Un líder −1 indica que ningún vínculo cumple los requisitos. |
| `shown`, `links` | Registran a qué profundidad apareció cada título y cada pareja. `relationId` ordena las dos claves para reconocer el enlace en ambos sentidos. |
| `mounted` | Asocia cada nivel visible con su grupo HTML y su grupo SVG. Desmontarlo libera los elementos y conserva los registros para reconstruir la vista. |

[origin.js](src/features/map/origin.js) recupera el padre de la portada elegida cuando ambos elementos son del mismo tipo. Si la relación de regreso carece de datos suficientes, conserva el origen con `linked: false` y puntuación cero. [history.js](src/features/map/history.js) conserva hasta cinco grafos sin sus elementos visuales dentro de un historial de hasta 80 pasos. [navigation.js](src/features/map/navigation.js) reutiliza el grafo si coinciden dimensiones y pesos de afinidad.

### Distribución y crecimiento

[layout.js](src/features/map/layout.js) reserva hasta ocho posiciones iniciales según la pantalla. En [network.js](src/features/map/network.js), `chartRoot` ordena esos espacios por distancia al centro y reparte las relaciones directas de mayor a menor puntuación. Reduce además el radio de las más fuertes hasta un 19 % en pantallas amplias y un 9 % si el ancho es de 680 px o menos o la altura es inferior a 580 px. Los empates conservan los huecos disponibles. La distancia expresa orden relativo en la vista frontal, sin equivalencia fija entre píxeles y puntos porcentuales.

En [album.js](src/features/map/album.js), las pistas numeradas y sus recomendaciones comparten el nivel cero. Cada recomendación apunta al índice de su pista. `songBranches` reserva primero la mejor pareja elegible, excluye títulos ya asignados y penaliza repetir artistas. `albumLayout` conserva el orden de la edición mediante dos elipses o dos arcos laterales cuando falta espacio.

Al alejar la cámara, `extendChart` propone entre 5 y 11 posiciones por capa en pantallas de menos de 681 px de ancho y entre 7 y 19 en las demás. La disponibilidad y las colisiones pueden reducir el resultado. Para cada origen, `branchOptions` evalúa candidatos con `linkedScore` y mantiene una lista ordenada de tamaño máximo `posiciones − 1 + 7`. Así puede revisar siete alternativas libres incluso si las posiciones anteriores consumieron los primeros títulos. La selección favorece títulos y enlaces nuevos, penaliza la distancia al padre y la repetición de artistas. Solo después calcula `match` con los detalles del vínculo elegido. En las ramas exteriores del mapa plano, cuando varias pistas comparten origen, la de mayor puntuación recibe el hueco más cercano a ese origen. Al revisar títulos antiguos, se omite calcular el perfil de los que ya no pueden superar el corte de selección.

[discovery.js](src/features/map/discovery.js) busca material adicional por artista en iTunes y recurre a MusicBrainz si hace falta. Evita consultas simultáneas de descubrimiento y descarta respuestas si cambia el grafo. Cuando se agotan los candidatos, el mapa puede reutilizar títulos que llevan más de ocho niveles ausentes. Si tampoco encuentra relaciones válidas, detiene la expansión.

### Enlaces, estrella y porcentajes

`weightBand` calcula la intensidad visual dentro de cada capa mediante `(score − mínimo) / (máximo − mínimo)`. Si todos empatan, usa 1. Esta intensidad ajusta el tamaño de la portada. Para los enlaces musicales, `wireAppearance` utiliza la puntuación de cada pareja normalizada de 0 a 1. El grosor aumenta con el cuadrado de la afinidad y la opacidad con su potencia 1,5. El zoom modula ambos valores. Un vínculo directo con el centro recibe más grosor y contraste que cualquier conexión secundaria, aunque las dos estén en la misma órbita. Las ramas secundarias y los cruces pierden opacidad más rápidamente a medida que se comprimen las capas. En el mapa de géneros se usa la intensidad relativa de la relación editorial. `routes` dibuja curvas cúbicas para las ramas habituales y cuadráticas para el álbum desplegado. `crossLinks` admite hasta dos conexiones laterales por nodo y descarta los segmentos que cruzarían una portada.

En [render.js](src/features/map/render.js), `branchDetails` compara cada enlace con su padre inmediato. En una rama indirecta del mismo tipo que el centro, salvo en el álbum desplegado, la ficha destaca primero la afinidad con la referencia central y luego indica la afinidad con el origen de la rama. Por ejemplo, en una cadena A → B → C, C podría tener un 10 % con A y un 81 % con B. Un vínculo fuerte entre B y C no desplaza la estrella de A. Las pistas numeradas muestran su posición en el disco. Para AcousticBrainz se multiplica la puntuación acústica por 100.

`showLeader` usa la primera capa. Si se desmonta al alejar la cámara, la ganadora sigue accesible en una miniatura junto al centro. Cuando el zoom recorta la estrella o la portada central la tapa en 3D, el botón **Mayor afinidad** muestra una miniatura de la ganadora. Affinity Loop señala la siguiente canción de su recorrido y excluye el origen.

### Cámara y proyección

[viewport.js](src/features/map/viewport.js) usa un nivel continuo `L`. La escala local de la capa `d` es `0.73 ** (max(0, L) − d)`. Al aumentar un nivel, la capa anterior se reduce al 73 % y la nueva queda a escala natural. Por debajo de cero se amplía el plano completo, hasta 2,4× en 2D o 4× en 3D. El zoom alrededor de un punto `p` actualiza la traslación `t` con `p − (p − t) × razónDeEscalas`. En 2D se limita el desplazamiento y se amortigua al alejarse.

`cameraDepth` estima el nivel visible a partir de la escala y el desplazamiento. `showBranches` mantiene montados ese nivel y hasta seis anteriores. Si un padre queda fuera de la ventana, la primera capa visible conecta visualmente con el centro y conserva su índice de padre para calcular afinidades. Cambiar de canción conserva el zoom. `inheritedLevel` permite mantenerlo aunque la nueva canción tenga menos conexiones.

En [explore3d.js](src/features/explore3d/explore3d.js), `orbitLayer` ordena los puntos por ángulo y desplaza cada anillo 0,52 radianes por nivel. Para las conexiones directas se calcula una vez la distancia proyectada con la cámara frontal, se reservan las direcciones más próximas para las afinidades altas y se interpola el radio de la guía. Durante el giro los nodos conservan su sitio en la órbita. La perspectiva puede cambiar las distancias aparentes en pantalla. Las recomendaciones de un álbum comparten ángulo con su pista y ocupan el anillo exterior. `mapCamera` aplica giro e inclinación, acentúa el relieve cerca de la vista de canto y usa el factor de perspectiva `1 / (1 − 0.16 × z)`. La profundidad determina tamaño, opacidad, orden de apilado y prioridad de las etiquetas.

Para mantener las conexiones al girar, `render` elimina las matrices de escala 2D y calcula una posición proyectada por índice. Usa ese mismo resultado para las portadas y ambos extremos de cada curva. Las conexiones secundarias y las portadas de anillos lejanos pierden intensidad de forma gradual. La estrella y el foco mantienen su contraste. Los haces de luz siguen el trazado SVG mediante `offset-path` incluso al girar o ampliar el mapa. Al salir de 3D se recuperan los trazados originales.

### Gestos y presupuesto de renderizado

[events.js](src/features/map/events.js) registra los punteros por `pointerId`. El arrastre normal empieza a los 6 px. Con dos dedos calcula traslación por el cambio del punto medio, zoom por el cociente de distancias y giro por la diferencia angular, con una zona muerta de 0,12 radianes. En Safari convierte las escalas absolutas en incrementos y evita aplicar dos veces un gesto ya descrito por los punteros. El filtrado de clics sintéticos evita seleccionar una portada después de arrastrar.

`scheduleMapTransform` agrupa eventos continuos mediante `requestAnimationFrame`. Durante el movimiento se genera a lo sumo una capa nueva por cuadro. Un desplazamiento puro reutiliza las curvas. En un pellizco rápido sin cambio de ángulo ni Affinity Loop activo, la vista 3D aplica una matriz por grupo HTML y SVG hasta la proyección definitiva. [motion.js](src/features/motion/motion.js) reutiliza hasta seis haces de luz en escritorio, cuatro en móvil y tres en equipos de menor capacidad o mapas densos. La luz dorada marca la mejor afinidad. Los demás haces se reparten entre las dos últimas capas visibles y eligen al azar una rama libre al terminar cada recorrido. Sus salidas están escalonadas y sus tiempos de viaje varían con el tempo, sin consultas adicionales. La cámara adapta la frecuencia de dibujo al tiempo de respuesta de la pantalla. En móvil, el mapa apunta a 30 actualizaciones por segundo y comparte el reloj de los haces. Mi Órbita puede alcanzar 60 durante la reproducción y apunta a 30 con video o en reposo. El zoom automático se calcula por separado cada 100 ms de animación en la vista 3D móvil. Los mapas densos, el ahorro de datos, la inactividad prolongada sin audio y los retrasos de renderizado reducen la frecuencia. Si se acumulan retrasos, pausa las animaciones de fondo y simplifica los filtros. Las portadas y los haces siguen moviéndose. Cuando se recupera la fluidez o el usuario toca el mapa, se restablecen los efectos. Se detiene al ocultar la pestaña y respeta las preferencias de movimiento reducido y ahorro de datos. El fondo móvil conserva el paralaje sin animar permanentemente las texturas grandes. La proyección reutiliza las propiedades de estilo y geometría que permanecen iguales entre dos cuadros. Al alejarse, los enlaces mantienen un mínimo de grosor y contraste. Los que parten del centro son más intensos y la mejor afinidad mantiene su estrella dorada.

En los arrastres táctiles y en redes densas de cuatro capas visibles o más, la vista rápida aplaza el trazado de las guías orbitales y el ajuste de opacidad de los enlaces. Las conexiones principales siguen a las portadas. Al terminar el gesto se recupera el detalle. Con rueda o panel táctil, la pausa que cierra una ráfaga es de 130 ms. El [halo de color](src/features/motion/motion.css) acompaña el desenfoque al ocultarse las etiquetas. Al hacer clic en una canción en modo Girar, pasa al frente sin perder la escala. Desplazar el puntero durante el gesto permite girar sin seleccionar una canción.

Las pruebas de [expansión](tests/branch-performance.test.mjs), [proyección](tests/3d.test.mjs) y [gestos](tests/gestures.test.mjs) cubren el orden de los candidatos, la coincidencia de los extremos SVG con las portadas y la agrupación de eventos. Se ejecutan con `node --test tests/branch-performance.test.mjs tests/3d.test.mjs tests/gestures.test.mjs`.

## Reproducción y cuentas

El marcador del reproductor permite guardar la canción que suena o la galaxia visible con su nombre y sus conexiones. Si la pista ya está guardada, puedes quitarla sin borrar las galaxias.

Al recargar una pestaña con audio activo, Sonexo recupera la galaxia y solicita la reproducción desde la posición anterior. El navegador puede pedir otro toque en ▶. Si pausas o cierras el reproductor antes de recargar, se mantiene el inicio habitual. La recuperación se guarda solo en esa pestaña, por separado para cada perfil.

Pulsa ▶ en una canción para escucharla o en un álbum para recorrer sus pistas en orden. En **Tu música** eliges el servicio que usará el [reproductor](src/features/player/player.js) para el mapa, las playlists y Affinity Loop. La barra identifica la fuente junto al artista. El [panel de cuentas](src/features/account/account.js) recuerda el servicio elegido en este navegador e intenta recuperar la sesión al abrir Sonexo.

### Fragmentos de iTunes

Por defecto, Sonexo usa los [fragmentos publicados por Apple](src/features/player/previews.js). En equipos sin pantalla táctil, si hay un token de MusicKit y un identificador de canción, Sonexo puede comparar hasta tres muestras y elegir la más larga que consiga medir.

En pantallas táctiles, el primer toque inicia la solicitud de audio. Si falta la URL, [`/api/preview`](api/preview.js) consulta iTunes, primero en EE. UU. y luego en la región indicada por el navegador cuando es distinta. Compara título y artista, da prioridad al identificador y después al álbum. Con `play=1` responde con una redirección 307 y Apple sirve el audio.

Si la carga falla, Sonexo intenta la vía alternativa y, en una cola, puede avanzar a otra pista. Para un tema suelto, reintenta con ▶ o abre **Escuchar más**.

### Apple Music

**Abrir en Apple Music** abre la canción o su búsqueda. La sesión de **Mostrar reproductor de Apple** solo funciona dentro de ese recuadro. Para escuchar canciones completas en el mapa, el proyecto necesita MusicKit configurado y el oyente debe autorizar Apple Music en **Tu música** con una suscripción compatible.

La [integración de MusicKit](src/services/apple-playback.js) espera a que se recupere la sesión, consulta la tienda del suscriptor y busca la canción por identificador o por título y artista. Verifica la autorización, los indicadores de muestra y la duración recibida. Si detecta una muestra o falla la autorización, explica el problema e intenta reproducir el fragmento de la misma canción. Para comprobar la integración, reproduce un tema de varios minutos, confirma que la barra indique Apple Music, avanza más allá de la muestra y repite tras recargar. Las pruebas automatizadas usan respuestas simuladas.

### Spotify

Selecciona una canción o un álbum y pulsa **Spotify** en la barra inferior. En móvil, abre primero el selector de fuentes. Si la app tiene un Client ID, autoriza la reproducción en Spotify. Al volver, Sonexo recupera la selección. Si el navegador exige un gesto para iniciar el audio, pulsa ▶. Para borrar la sesión de esta pestaña, abre **Más → Tu música → Desconectar**.

También puedes pegar el enlace de una canción de `open.spotify.com/track/…` o una URI `spotify:track:…` en el buscador y elegir **Escuchar en Sonexo**. El panel reproduce esa edición y se detiene al cerrarlo. Sin conexión a una cuenta, Spotify controla la disponibilidad y la duración del audio en su [reproductor integrado](src/services/spotify-embed.js). Si falta una coincidencia, puedes pegar un enlace preciso. Elegir Spotify nunca inicia automáticamente una muestra de Apple.

#### Prueba con Spotify Premium

1. En el [panel de Spotify for Developers](https://developer.spotify.com/dashboard), selecciona la aplicación con acceso a **Web API** y **Web Playback SDK**. Registra la raíz exacta del origen desde el que abrirás Sonexo, por ejemplo `https://www.sonexo.app/` o `http://127.0.0.1:3000/`. Registra `https://sonexo.app/` aparte si también atiende la app. Spotify [exige HTTPS o una IP de loopback](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri).
2. Para una prueba sin recompilar, abre **Más → Tu música → Spotify → Configurar mi app de Spotify para pruebas**. Introduce el **Client ID** público de tu app. Solo se guarda en esa pestaña. Para configurar el entorno de prueba, define `SONEXO_SPOTIFY_CLIENT_ID` antes de compilar y vuelve a desplegar. El ID del entorno tiene prioridad. El Client Secret nunca se introduce en Sonexo.
3. En el [nivel Personal](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) pueden probar la app el propietario y hasta cinco cuentas añadidas en **User Management**. La reproducción completa requiere Premium. Una autorización correcta puede ir seguida de un error 403 si falta el permiso de la cuenta. Antes de ofrecer el servicio al público, revisa el acceso necesario y la [política de Spotify](https://developer.spotify.com/policy), en particular los límites de integración con otros servicios y de uso comercial.

El [cliente de reproducción](src/services/spotify-playback.js) solicita por OAuth con PKCE solo `streaming` y `user-modify-playback-state`. Solicita una ficha con `GET /v1/tracks/{id}` al abrir un enlace autenticado. Para canciones del mapa usa el identificador conocido o busca por título y artista con `GET /v1/search`. Si hay varias grabaciones distintas, evita elegir una al azar. La orden `PUT /v1/me/player/play` siempre incluye el dispositivo local creado por el Web Playback SDK. La reproducción se mantiene separada de los permisos de exportación de playlists.

En Spotify, la barra de progreso controla la canción sin sincronizar el movimiento del mapa ni aplicar fundidos de Sonexo. El lector de letras se mantiene cerrado y las reproducciones no se agregan a los contadores de Mi Órbita. El reproductor no descarga el audio ni lo usa para historias.

### SoundCloud

Abre **SoundCloud** en el reproductor, en **Tu música** o en **Guardados**. Pega el enlace público de una canción o playlist y pulsa **Añadir y reproducir**. También puedes pegar el enlace en el buscador principal. **Buscar en SoundCloud** abre la búsqueda del título y el artista en otra pestaña.

La [biblioteca local](src/features/library/soundcloud.js) guarda enlaces y metadatos por navegador y perfil. Las playlists se incorporan como pistas individuales. Filtra por canción, artista o género y elige por dónde empezar. Al borrar los datos del sitio se pierde esta colección. Los «Me gusta» de la cuenta de SoundCloud no se sincronizan.

El [reproductor](src/services/soundcloud.js) usa [oEmbed](https://developers.soundcloud.com/docs/oembed) y el [widget oficial](https://developers.soundcloud.com/docs/api/html5-widget). La disponibilidad y duración dependen de los permisos de cada pista y del territorio. Si el navegador bloquea el inicio automático, pulsa ▶ dentro del widget.

### Servicios del reproductor

El reproductor reúne **YouTube**, **Apple Music**, **Spotify** y **SoundCloud** junto con las acciones de letra, Affinity Loop, álbum, compartir y guardar. Antes de reproducir, los accesos corresponden a la selección central. Durante la reproducción siguen la pista actual, incluso en pausa o al explorar otro mapa. El selector resalta la fuente activa. Un toque solicita la reproducción dentro de Sonexo. Con Apple Music sin vincular se intenta el fragmento inmediatamente. Los enlaces externos se mantienen disponibles en el menú contextual.

El [control de volumen](src/features/player/player-tools.js) regula el video de YouTube, SoundCloud, MusicKit, los fragmentos de Apple Music o el reproductor web de Spotify. Mueve el deslizador o toca el altavoz del panel para silenciar y recuperar el nivel anterior. Si el reproductor no admite el ajuste, por ejemplo en el visor incrustado de Spotify, el panel indica que uses los botones del dispositivo.

En vertical, la barra inferior, el reproductor, el video ampliado, la letra, el buscador y los paneles comparten márgenes laterales de 12 a 22 px, o más si lo exige la zona segura. La barra deja libre el gesto de inicio y el buscador se ajusta al teclado. En móvil, los haces comparten el ciclo de la órbita automática. La animación se suspende al cubrir el mapa con un panel o al ocultar la aplicación. El zoom manual conserva todos los niveles de detalle.

### Videos de YouTube

Con **Tu música → YouTube automático** activado, Sonexo intenta reproducir con sonido la canción del Top 20 al abrir la página principal. Si el navegador pide un gesto, toca ▶ una vez en el mapa o en la barra. El video ya está preparado. Puedes desactivar esta opción para iniciar la música manualmente. Apple Music y Spotify conservan la prioridad si elegiste uno de esos servicios.

El [visor](src/services/youtube-playback.js) abre el primer video disponible con sonido. Si el navegador bloquea el inicio, pulsa **Reproducir con sonido**. Este botón también aparece si el visor queda preparado o pausado al inicio sin notificar un bloqueo. Sonexo respeta los cambios de volumen durante la canción. El selector bajo el video reúne las [opciones](src/features/player/youtube-controls.js) disponibles y permite cambiar de versión sin perder la cola. Los títulos y los canales se aprovechan cuando ya están disponibles en los resultados.

Para el primer video de YouTube, Sonexo busca el título de la canción sin texto adicional. Después da prioridad a los videos que indican **Lyrics**, **Lyric**, **Letra** o **Letras**. También reconoce títulos breves con el nombre del artista o etiquetas de audio y video. Si ninguna opción encaja, reproduce el primer resultado disponible de la búsqueda. Los enlaces que elijas manualmente conservan la prioridad. Las fuentes públicas aceptan títulos parecidos, errores de escritura y otras ediciones. Si YouTube rechaza un video antes de que empiece la reproducción, Sonexo prueba las alternativas en orden, con un máximo de cinco intentos. Una pausa o una elección manual detienen el cambio automático. **Otro video** busca entre cinco y diez opciones distintas cuando estén disponibles. Se pueden obtener menos en grabaciones poco documentadas. Si se agotan los videos, aparece un aviso y se prueba el fragmento de Apple Music sin cambiar de pista. **Videos** permite reintentar o elegir otra versión. Si también falla el fragmento, Affinity Loop intenta la siguiente canción disponible.

En escritorio, YouTube ocupa el lado izquierdo del reproductor en lugar de la portada. **Separar video** abre una ventana flotante que puedes mover con el asa. **Acoplar al reproductor** devuelve el video a la barra. Ambos modos conservan el mismo visor, su posición de reproducción y los [200 × 200 píxeles mínimos](https://developers.google.com/youtube/iframe_api_reference#Requirements).

En móvil, el video sustituye a la portada al iniciar la reproducción. Debajo del video, pulsa **Ampliar video** para verlo en grande o **Imagen en imagen** para seguir viéndolo al cambiar de aplicación si tu dispositivo lo permite. Pulsa **Minimizar video** para devolverlo a la barra. Cambiar de tamaño conserva el avance y el volumen. Al cerrar un panel temporal, el visor recupera su posición.

En escritorio, **Letra** abre una ventana que puedes arrastrar por el título. Cuando separas el video, la letra se une a él y ambos se mueven juntos. Se cierra con la X, con Escape o al volver a pulsar el botón.

Si cambias de pestaña o minimizas la ventana mientras suena YouTube, Sonexo intenta abrir **Imagen en imagen** con el video acoplado o separado. Si el navegador permite la apertura y la reproducción automática, la canción sigue sin pulsar ▶ de nuevo. Si pide un clic, pulsa **Seguir al minimizar** antes de salir. En la barra compacta, usa **Imagen en imagen**. La ventana de Sonexo mantiene la cola y Affinity Loop. **Volver al reproductor** recupera la canción actual desde el segundo alcanzado y respeta la pausa.

En **Chrome y Edge de escritorio**, si cambias de pestaña con frecuencia, activa **Más opciones → Tu música → Reproducción continua**. Si ya suena YouTube, Sonexo abre la ventana en ese momento. Si está en pausa, pulsa **Play** en Sonexo. Mantén la ventana a la vista. Puedes cambiar de pestaña y volver sin recargar el video cada vez. Para devolverlo a la página, pulsa **Volver al reproductor** o cierra la ventana. Si solo lo quieres para esta sesión, pulsa **Seguir al minimizar** mientras suena la canción.

La reproducción continua es opcional. Aunque esté desactivada, Sonexo intenta abrir PiP al salir y conserva la ventana si el video arranca y el navegador permite mantenerla. Si el navegador deniega la apertura de PiP, **Tu música → Miniventana automática** ofrece una ventana normal. Requiere permitir las ventanas emergentes para Sonexo y puede quedar detrás de otras ventanas. El permiso para reproducir sonido es independiente.

En **Firefox de escritorio**, busca «Imagen en imagen» en los ajustes y activa la opción para seguir reproduciendo videos al cambiar de pestaña si aparece. Firefox puede trasladar el mismo video sin recargarlo. Al minimizar toda la ventana, puedes abrir el [PiP nativo de Firefox](https://support.mozilla.org/kb/about-picture-picture-firefox) antes de salir. Si el visor nuevo se queda en pausa por un bloqueo de audio, revisa el [permiso de reproducción automática](https://support.mozilla.org/kb/block-autoplay) de Sonexo. En versiones sin ventana siempre visible, pulsa **Abrir miniventana** y deja esa ventana visible.

El inicio de sesión con Google en Sonexo no concede permisos de reproducción en segundo plano de YouTube Premium. Si el video queda oculto, las [condiciones de YouTube](https://developers.google.com/youtube/terms/developer-policies) obligan a pausarlo. Al volver se reanuda cuando el visor es visible, solo si estaba sonando. Para continuar en la app de YouTube, pulsa **Segundo plano ↗** cuando aparezca o el enlace junto al reloj.

Antes de bloquear el teléfono o salir, toca el enlace **YouTube ↗** junto al reloj. El enlace lleva el identificador del video y el tiempo transcurrido en segundos. Una web que ya está suspendida no puede lanzar otra aplicación de forma fiable. Si el navegador avisó antes de ocultarse, **Tu música** ofrece el último punto guardado.

**Tu música → Iniciar sesión en YouTube ↗** abre la página oficial de YouTube. Si hay un video activo, el enlace de inicio de sesión incluye el regreso a ese video. YouTube administra la sesión y la suscripción. Sonexo no recibe credenciales ni verifica el plan. Para [escuchar en segundo plano con Premium](https://support.google.com/youtube/answer/6308116?hl=es), usa la cuenta suscrita en la aplicación móvil de YouTube.

Los demás servicios mantienen sus propios reproductores. Sonexo solicita al sistema el modo de reproducción antes de iniciar un fragmento y mantiene la sesión de audio durante el cambio de canción cuando está disponible. Si ya escuchabas fragmentos, la cola puede continuar con ellos mientras la app esté minimizada. Al avanzar con Sonexo visible se vuelve a aplicar tu preferencia de reproducción. Si el navegador admite Media Session, Sonexo ofrece controles multimedia para los fragmentos y comunica el título, artista, álbum y portada de la canción que suena. La imagen se actualiza si llega más tarde. Los reproductores externos, incluido el de YouTube, gestionan su propia información multimedia. La continuidad al cambiar de aplicación o bloquear la pantalla depende del dispositivo y del servicio.

**Affinity Loop** utiliza la misma siguiente canción que marca la estrella. Al llegar al 40 % del video o al quedar hasta 35 segundos, prepara los identificadores de la próxima pista y el reproductor oficial. Evita consultas anticipadas con ahorro de datos, en segundo plano o sin conexión. Al cambiar de destino descarta la preparación anterior. Al cambiar de pista, tanto por selección manual como al terminar un video, Sonexo reutiliza el visor visible con `loadVideoById`. Si falta el identificador, pausa la pista anterior mientras lo busca. En el bucle, el siguiente video comienza al finalizar el actual. La duración de la transición depende de YouTube y de la conexión.

Un enlace guardado manualmente tiene prioridad para esa canción. Con la clave de YouTube Data API, [el servidor](api/youtube.js) consulta videos insertables por relevancia, incluso para temas del catálogo. Verifica la disponibilidad de los videos en una sola consulta adicional y conserva el orden de YouTube en caso de empate. La búsqueda de la API puede diferir de los resultados personalizados de la app de YouTube.

Sin clave, Sonexo consulta los resultados públicos de YouTube por título y artista, sin exigir coincidencia exacta. Aplica la misma preferencia a esos resultados y ofrece las demás versiones en **Otro video**. Si YouTube bloquea la consulta o cambia su página, se usa el [catálogo incluido](src/data/youtube.js). Para pistas sin resultados, el servidor cruza el identificador del artista de Apple Music o MusicBrainz con Wikidata y consulta los enlaces de las canciones y las publicaciones recientes de sus canales de YouTube. Las consultas al índice y al canal se comparten entre pistas del artista durante 15 minutos si dan resultados. Esta vía excluye Shorts y no equivale a una búsqueda completa de YouTube. También se utilizan vínculos públicos de MusicBrainz, [TheAudioDB](https://www.theaudiodb.com/free_music_api) y Wikipedia en inglés y español, con hasta cinco comprobaciones por YouTube oEmbed para esta última fuente. Al pedir más opciones se omiten los identificadores ya encontrados y se conservan las versiones anteriores. Ante una restricción de inserción se ofrece abrir el enlace en YouTube. Ante un fallo de carga, **Videos** muestra el motivo y permite volver a intentarlo en el reproductor estándar de YouTube. El visor inicial usa el dominio de privacidad mejorada. El estándar, que puede usar cookies de YouTube, se activa solo al elegir esa opción. La disponibilidad final depende del canal, la región y las políticas del navegador. Sonexo guarda identificadores de video. El audio permanece en el reproductor de YouTube.

### Picture-in-Picture de YouTube

Mientras suena un video, los navegadores con Document Picture-in-Picture muestran un botón de ventana flotante. Sonexo atiende la acción de Media Session y también solicita la ventana al ocultarse la página. [La activación automática en Chrome](https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback) requiere que el medio se reproduzca en el documento principal. Como YouTube usa un iframe, puede ser necesario pulsar el botón antes de cambiar de pestaña. La ventana carga el reproductor oficial desde la posición actual y puede haber una breve interrupción. Mientras se mantenga abierto el mismo PiP, volver a la pestaña en Chrome y Edge deja el video donde está. Al cerrar la ventana, Sonexo respeta una pausa manual y recupera la posición si el video avanzó. Si YouTube se queda cargando sin iniciar el video, Sonexo vuelve al reproductor de la página cuando esté visible.

En iPhone y iPad pulsa **Imagen en imagen → Abrir a pantalla completa**. El [módulo de presentación](src/features/player/picture-in-picture.js) solicita al visor de YouTube [reproducción a pantalla completa](https://developers.google.com/youtube/player_parameters#playsinline) solo para esta pista. El video se recarga desde el segundo actual y puede requerir otro toque en ▶. Si iOS ofrece el botón de imagen en imagen, púlsalo mientras se reproduce. Activa **Iniciar PiP automáticamente** en Ajustes → General → Imagen dentro de otra. La disponibilidad y el inicio al salir dependen de iOS y de YouTube. Sonexo no puede activar directamente el PiP de un video de otro dominio.

Para deshacer el cambio, cierra la pantalla completa y pulsa **Imagen en imagen → Volver al video integrado**. Si el control de iOS no aparece, **Continuar en YouTube** abre el enlace con la posición de reproducción. [YouTube requiere Premium para usar PiP con música en su app](https://support.google.com/youtube/answer/7552722?co=GENIE.Platform%3DiOS&hl=es). El botón **Minimizar video** mantiene el visor dentro de Sonexo.

### Configuración del proyecto

Define las variables antes de iniciar Node o de compilar y desplegar en Vercel. [La compilación](build.mjs) expone los identificadores de cliente de Spotify y Google y, cuando se usa, el token web fijo de MusicKit. Mantén la clave privada de Apple y la clave de YouTube exclusivamente en el servidor, fuera del repositorio.

| Variable | Uso |
| --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Token privado de Vercel Blob para las cuentas de producción. Vincula un almacén privado al proyecto. La variable solo se usa en el servidor. |
| `SONEXO_BLOB_READER` | Marca aleatoria de servidor para instalaciones donde [la protección contra bots también afecta a Blob](https://vercel.com/docs/vercel-blob/security#firewall-and-waf-integration). Usa un valor sensible independiente del token de Blob. Limita la excepción de navegador al host exacto del almacén privado, método GET, rutas de documentos de [perfiles y galaxias](server/private-json.js) y coincidencia exacta de la cabecera `x-sonexo-reader`. Blob sigue exigiendo autenticación. |
| `SONEXO_SPOTIFY_CLIENT_ID` | ID público de [Spotify for Developers](https://developer.spotify.com/dashboard). Registra cada retorno exacto que uses, como `https://www.sonexo.app/`, `https://sonexo-music.vercel.app/` o `http://127.0.0.1:3000/`. |
| `SONEXO_MUSICKIT_TEAM_ID` | Identificador del equipo de Apple Developer. |
| `SONEXO_MUSICKIT_KEY_ID` | Identificador de la clave de Media Services asociada a MusicKit. |
| `SONEXO_MUSICKIT_PRIVATE_KEY` | Contenido PEM del archivo `.p8` P-256, con saltos reales o escritos como `\n`. En Vercel usa una variable sensible. |
| `SONEXO_MUSICKIT_ORIGINS` | Opcional. Orígenes HTTPS separados por comas y sin barra final. Por defecto admite `https://www.sonexo.app`, `https://sonexo.app` y `https://sonexo-music.vercel.app`. Fuera de Vercel añade `http://127.0.0.1` con el puerto del servidor. |
| `SONEXO_MUSICKIT_WEB_TOKEN` | Alternativa pública a la firma en servidor. Usa un token de desarrollador firmado para los orígenes permitidos y renuévalo antes de que caduque. |
| `SONEXO_YOUTUBE_CLIENT_ID` | Identificador público del cliente OAuth web de Google para [guardar playlists privadas](#enviar-a-youtube). Se configura antes de compilar. |
| `SONEXO_YOUTUBE_API_KEY` | Clave del servidor para buscar videos y leer playlists con YouTube Data API. Opcional. Se lee al ejecutar la función. |

Cuando están presentes el Team ID, el Key ID y la clave privada, la firma en servidor tiene prioridad sobre el token fijo. [`/api/musickit`](api/musickit.js) firma un JWT ES256 por 24 horas y lo renueva al recibir una solicitud si queda menos de una hora. El [cliente](src/services/musickit.js) vuelve a pedirlo cuando quedan cinco minutos o menos. En un alojamiento puramente estático se necesita el token fijo para MusicKit.

En el paquete de macOS, `Activar-MusicKit.command` usa Node y la CLI de Vercel. Permite abrir [Apple Developer](https://developer.apple.com/account/) para registrar un Media ID con MusicKit, como `app.sonexo.music`, y crear su clave de Media Services. El asistente verifica el proyecto, ofrece activar Web Analytics y solicita el Team ID y el archivo `.p8`. Pide confirmación antes de crear los tres secretos de producción y volver a desplegar. Si se interrumpe, revisa las variables existentes en Vercel antes de repetirlo.

### Playlists y exportación

**Playlist similar** [selecciona hasta 15 pistas](src/features/playlist/mix.js) a partir de las conexiones del primer nivel y completa la selección con el catálogo. Excluye duplicados y el álbum de partida. Cada porcentaje compara la pista con la canción o el álbum de referencia usando los ajustes actuales. Las listas antiguas que carecen de referencia muestran **Sin datos**. Puedes cambiar el nombre, quitar pistas o pulsar **Reproducir similares**. **Guardados** conserva la última lista en este navegador.

La [transferencia](src/features/playlist/transfer.js) requiere autorización para crear una playlist privada. [Apple Music](src/services/apple-export.js) busca coincidencias en la tienda del suscriptor. [Spotify](src/services/spotify.js) solicita `playlist-modify-private` por separado y omite coincidencias ambiguas. Comprueba el total confirmado antes de repetir una exportación interrumpida para evitar listas duplicadas.

También puedes copiar la selección o descargar un TXT con una línea por canción en formato `artista - título` e importarlo en [Soundiiz](https://soundiiz.com/webapp). Se exportan referencias musicales, sin audio.

#### Enviar a YouTube

Abre una playlist similar o una de **Mi biblioteca**, ajusta su nombre y pulsa **YouTube** junto a Apple Music y Spotify.

- **Crear playlist privada** abre la autorización de Google si el proyecto tiene un cliente web configurado. El navegador envía la lista a YouTube en orden, muestra cuántas canciones se añadieron y permite revisar las pendientes. En [YouTube Music](https://support.google.com/youtubemusic/answer/7205933?hl=es) solo aparecen los videos que el servicio reconoce como música.
- **Abrir en YouTube** envía los identificadores disponibles a una cola temporal. El enlace depende de la aplicación de YouTube que lo abra y no guarda la lista en la cuenta. Con un único video se abre su página.
- Si la autorización o la cuota impiden el envío, **Copiar lista** y **Archivo TXT** conservan la selección completa para importar en [Soundiiz](https://soundiiz.com/tutorial/import-text-to-youtube). Puedes elegir YouTube o YouTube Music como destino.

Para habilitar el guardado directo, activa [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) y configura [Google Auth Platform](https://console.cloud.google.com/auth/clients). Crea un cliente de tipo **Aplicación web** y registra los orígenes de JavaScript donde se usará, por ejemplo `https://www.sonexo.app`, `https://sonexo.app` y, para pruebas locales, `http://127.0.0.1:3000`. Configura la audiencia y los usuarios de prueba. Para abrir el acceso al público, completa la verificación que solicite Google. Define `SONEXO_YOUTUBE_CLIENT_ID` con el identificador terminado en `.apps.googleusercontent.com` y vuelve a compilar. Mantén el secreto del cliente fuera del proyecto.

La [exportación](src/services/youtube-export.js) usa [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model) y solicita `youtube.force-ssl` al pulsar el botón de creación. El token solo se utiliza en memoria para esa operación y se envía directamente a Google. Puedes revocar el acceso en [tu cuenta de Google](https://myaccount.google.com/connections). La clave opcional de búsqueda del servidor es independiente de esta autorización.

## Organización del proyecto

| Ruta | Responsabilidad |
| --- | --- |
| `src/index.html`, `src/main.js` | Estructura HTML, arranque y teclado. |
| `src/styles/`, `src/assets/` | Estilos globales, adaptación de pantalla, tema de Spotify y logotipos. |
| `src/data/`, `src/core/` | Catálogo, etiquetas, almacenamiento local y motor de afinidad. |
| `src/features/` | Mapa, perspectiva 3D, búsqueda, comparador, reproductor, sesión, listas, ranking, biblioteca, ajustes y animación. |
| `src/shared/`, `src/services/` | Componentes comunes y adaptadores de servicios musicales. |
| `api/search.js`, `api/chart.js`, `api/artists.js`, `api/streams.js`, `api/lyrics.js`, `api/preview.js`, `api/musickit.js`, `api/youtube.js` | Búsqueda de música, discos, listas diaria y semanal, muestras, firma del token web de MusicKit y búsqueda de videos para Node y Vercel. |
| `tests/` | Pruebas de comportamiento, integraciones simuladas y compilación. |
| `build.mjs`, `server.mjs`, `vercel.json` | Compilación, servidor local y despliegue. |

### Del código fuente a la primera portada

1. [build.mjs](build.mjs) valida el catálogo, inyecta los datos iniciales y las opciones públicas de los proveedores, concatena los módulos en el orden de ejecución y comprueba la sintaxis con Node. Los archivos comparten un único ámbito. El CSS se compila por separado.
2. El constructor prepara los iconos, el manifiesto y las variantes del logo. Añade a las rutas una huella de contenido para que el navegador descargue de nuevo los recursos modificados. La versión de GitHub usa la onda blanca sobre transparencia en tema oscuro y una placa oscura de contraste en tema claro.
3. [index.html](src/index.html) contiene los controles, la búsqueda, el plano y los contenedores del reproductor y los paneles. [language.js](src/shared/language.js) captura las etiquetas iniciales una vez. Los componentes dinámicos usan `tr(es, en)`. [music-terms.js](src/shared/music-terms.js) traduce descripciones musicales al mostrarlas, sin cambiar los identificadores del catálogo.
4. [main.js](src/main.js) instala los atajos, inicia el ranking y recupera la sesión o una transferencia pendiente. El estado de navegación se mantiene separado del estado de audio. Por eso puedes explorar mientras escuchas. Los identificadores de versión permiten descartar respuestas tardías de una búsqueda o pantalla anterior.

### API del servidor

[server.mjs](server.mjs) atiende en la interfaz local `127.0.0.1`. Sirve únicamente los recursos compilados y las rutas de esta tabla. Las mismas funciones se ejecutan en Vercel. Las cachés en memoria pertenecen a cada instancia, por lo que pueden empezar vacías después de un reinicio.

| Ruta | Solicitud | Resultado |
| --- | --- | --- |
| [`/api/lyrics`](api/lyrics.js) | GET o HEAD con `artist`, `title` y `album` opcional | Letra, indicador instrumental y enlace a la fuente. Una consulta sin coincidencia devuelve 404. Se respeta la pausa del proveedor. |
| [`/api/streams`](api/streams.js) | GET o HEAD con parámetro opcional `artist` | Reproducciones acumuladas de Spotify por artista y título, fuente y fecha. Solo se consultan informes individuales con un identificador registrado. |
| [`/api/chart`](api/chart.js) | GET o HEAD | Los primeros 20 puestos de la lista global en `tracks` con `rank`, `title` y `artist`, junto con la fecha y la fuente. Se mantienen los campos del primer puesto para versiones anteriores. |
| [`/api/galaxy`](api/galaxy.js) | POST o GET con `id` | Genera un código de mapa público o devuelve la órbita vinculada. |
| [`/api/artists?portrait=NOMBRE`](server/artist-portrait.js) | GET o HEAD con nombre y `appleId` opcional | Devuelve `source`, `image` y `url` del perfil, o `image: null` si no hay coincidencia. |
| [`/api/artists`](api/artists.js) | GET o HEAD | Devuelve `source`, `date` y `artists` en orden de puesto para los tres primeros del Artist 100. La respuesta incluye `snapshot: true` cuando se usa el respaldo. |
| [`/api/story-audio`](api/story-audio.js) | GET o HEAD con `artist`, `title` y `album`. | Audio para video, 204 si no hay coincidencia y 502 si falla la fuente. Las obras de [Incompetech](https://incompetech.com/music/royalty-free/licenses/) llevan crédito en el video bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). |
| [`/api/preview`](api/preview.js) | GET o HEAD con `artist` y `title`. Opcionales `album`, `appleId`, `country` y `play=1`. | Metadatos de la muestra o una redirección 307 a la URL de Apple. Una consulta inválida devuelve 400, una muestra ausente 404 y un error del catálogo 502. |
| [`/api/musickit`](api/musickit.js) | GET desde la app | Token de desarrollador firmado y fecha de vencimiento. Si la firma no está disponible devuelve 503. La clave de firma se queda en el servidor. |
| [`/api/profile`](api/profile.js) | POST JSON del mismo origen | Registro, sesión y preferencias privadas por usuario. Las escrituras comprueban la revisión para evitar sobrescribir cambios de otro dispositivo. |
| [`/api/youtube?playlist=ID`](api/youtube.js) | GET con un único identificador. Devuelve `videos` y `partial`. [Estados y límites](docs/README.md#de-la-playlist-a-la-galaxia). |
| [`/api/galaxy?tv=1`](server/tv-signal.js) | Señalización cifrada y último mapa cifrado para el modo de compatibilidad. |
| [`/api/youtube`](api/youtube.js) | GET con `artist`, `title` y, opcionalmente, `artistId` (artista de Apple Music), `mbid`, `details=1` y `exclude` (hasta cinco IDs separados por coma) | Devuelve el ID preferido, si existe, y alternativas. Con `details=1` añade hasta cinco candidatos con título y canal cuando están disponibles. Valida la entrada, rechaza consultas marcadas como externas al sitio y comparte solicitudes idénticas en curso. |

Con el servidor iniciado, consulta `curl -i http://127.0.0.1:3000/api/chart` y `curl -i http://127.0.0.1:3000/api/artists`. Comprueba la fecha de corte de cada lista y si la semanal procede del archivo.

### Despliegue en Vercel

Importa el repositorio en Vercel con la raíz del proyecto como directorio de trabajo. [vercel.json](vercel.json) define `npm run build` y publica `dist/`. Configura las variables de cada entorno en el panel del proyecto antes de compilar. Revisa los orígenes autorizados y el retorno de Spotify si usas otro dominio. Verifica primero el mapa, las rutas de la API y el cambio de idioma en una vista previa. Tras pasar a producción comprueba que el dominio apunta al commit esperado.

## Versiones y compilaciones

Consulta [la versión que sirve Sonexo](https://www.sonexo.app/version.json) y el [historial de entregas](CHANGELOG.md). Si comunicas un problema, incluye `version`, los primeros siete caracteres de `commit`, el dispositivo, el navegador y los pasos para repetirlo. Una pestaña abierta puede seguir ejecutando la compilación que cargó al inicio.

| Tipo de cambio | Regla | Ejemplo |
| --- | --- | --- |
| Menor | Cada 10 ajustes o correcciones independientes sube el tercer número. | `1.1.0` → `1.1.1` |
| Grupo importante | Al cerrar un conjunto de mejoras importantes sube el segundo número y el tercero vuelve a cero. | `1.1.3` → `1.2.0` |
| Radical | Una transformación de la aplicación sube el primer número y reinicia los otros dos. | `1.2.4` → `2.0.0` |

Contamos una mejora una sola vez aunque requiera varios archivos, pruebas y revisiones. El [procedimiento de publicación](docs/README.md#control-de-versiones) explica cómo registrar cada cambio, verificar el despliegue y etiquetar la revisión exacta.

## Visitas y rendimiento

En Vercel, activa [Web Analytics](https://vercel.com/docs/analytics/quickstart) y despliega el proyecto. El navegador carga también [Speed Insights](https://vercel.com/docs/speed-insights/quickstart) desde el propio dominio. La integración en [main.js](src/main.js) usa los scripts de Vercel para HTML sin un framework. No requiere claves, eventos personalizados ni complementos Plus.

- **Privacidad.** Solo se mide la portada HTTPS de `sonexo.app` y `www.sonexo.app`. Se excluyen los enlaces de galaxias, las direcciones con parámetros o fragmentos, los retornos de autorización, las vistas previas y el desarrollo local. Sonexo comprueba Global Privacy Control y Do Not Track al cargar y antes de enviar datos.
- **Visitas.** Web Analytics estima los visitantes a partir de las vistas de la portada. Girar el mapa, buscar o cambiar de canción no cuenta como una nueva visita.
- **Rendimiento.** Speed Insights mide la carga, estabilidad visual y respuesta de la portada. La navegación interna del mapa no genera cargas de página adicionales.
- **Caché.** El navegador puede reutilizar durante 24 horas los archivos de `/assets/` que llevan la huella de contenido en `?v=`. Al cambiar el archivo, la compilación cambia su URL. Esta regla no incluye el HTML, las API ni los scripts de métricas.

El plan [Hobby](https://vercel.com/docs/plans/hobby) tiene cuotas distintas para [Web Analytics](https://vercel.com/docs/analytics/limits-and-pricing) y [Speed Insights](https://vercel.com/docs/speed-insights/limits-and-pricing). Al agotar una cuota, Vercel pausa la medición correspondiente. Las reglas del firewall se gestionan en el panel de cada proyecto. En Sonexo, la regla de frecuencia sobre `POST /api/galaxy` registra los picos de solicitudes sin bloquearlos. El servidor aplica su propio límite de 24 solicitudes por minuto por IP e instancia.

## Pruebas y diagnóstico

Al actualizar dependencias, ejecuta `npm ci`, `npm audit` y `npm audit signatures` antes de probar y compilar. El ajuste de Zod en [package.json](package.json) se limita a `@vercel/cli-config@0.3.1`, que fija una versión afectada por [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Retíralo cuando la cadena de Vercel Blob ya incluya una versión corregida y comprueba el resultado con `npm ls zod`.

Desde la raíz, `npm test` ejecuta las pruebas con el módulo nativo de Node. Para aislar una función puedes ejecutar un conjunto más pequeño.

```sh
node --test tests/music.test.mjs tests/harmony.test.mjs tests/leader-affinity.test.mjs
node --test tests/gestures.test.mjs tests/song-zoom.test.mjs tests/3d.test.mjs
node --test tests/playlist-import.test.mjs tests/orbit*.test.mjs tests/tv-*.test.mjs
node --test tests/locale.test.mjs tests/music-terms.test.mjs tests/playlist-affinity.test.mjs tests/youtube-export.test.mjs
node --test tests/header.test.mjs tests/artists.test.mjs tests/musical-network.test.mjs tests/network-search.test.mjs tests/affinity-presets.test.mjs
npm run build
```

Los ensayos de servicios simulan respuestas y errores. Una prueba satisfactoria no confirma que una cuenta real tenga una suscripción ni que una grabación concreta esté disponible en todos los países.

| Síntoma | Qué revisar |
| --- | --- |
| La clasificación parece antigua | Abre el enlace de la insignia y compara la fecha publicada con la respuesta de `/api/chart`. |
| No hay estrella | En canciones, revisa los filtros de idioma y los criterios habilitados. Hace falta una conexión directa con puntuación positiva. En Affinity Loop comprueba si quedan canciones nuevas. |
| El mapa muestra una portada tipográfica | La imagen externa falló o aún está cargando. La afinidad se calcula con los datos musicales. |
| Solo suena un fragmento | Comprueba el proveedor en **Tu música**, la autorización de esta web y el acceso a esa edición. Una sesión en un reproductor externo es independiente. |
| Cambiar el idioma solo funciona hasta cerrar la pestaña | Comprueba si el navegador permite almacenamiento local para este dominio. |
| Un gesto va lento en un teléfono | Prueba con la animación de fondo desactivada y compara el mismo nivel de zoom con 3D activo e inactivo. Indica el modelo, navegador y nivel al reportarlo. |

Para diagnosticar la fluidez, compara la misma canción, zoom y modo 3D. Indica si estaba visible el video, si sonaba una muestra y si la pestaña acababa de volver del segundo plano. Consulta [las mediciones por operación](docs/README.md#mediciones-de-rendimiento).

## Cómo contribuir

1. Crea una rama desde `main`. Si el cambio toca datos, conserva el orden de los álbumes y las pistas existentes. Varias fichas usan sus posiciones. Añade entradas nuevas al final y documenta su procedencia.
2. Registra cada archivo nuevo de JavaScript o CSS en [build.mjs](build.mjs). Incluye los textos y las etiquetas accesibles en los dos idiomas. Mantén las claves internas independientes de la traducción.
3. Añade una prueba en [tests/](tests/), ejecuta `npm test` y `npm run build`. Para cambios de interfaz, comprueba teclado, ratón, pantalla táctil, ambos idiomas y la opción de movimiento reducido.
4. Describe en la solicitud de cambios qué caso resuelve, cómo reproducirlo y qué probaste. Usa datos de ejemplo. Evita adjuntar tokens, cookies, claves, archivos de firma o capturas con información de cuenta.

## Licencia y atribuciones

El código propio de Sonexo se distribuye bajo la [licencia MIT](LICENSE). Conserva el aviso de autoría y el texto de la licencia al redistribuir el software. El campo `private` de [package.json](package.json) previene la publicación accidental del paquete en npm.

La exportación por fotogramas carga [Mediabunny](https://github.com/Vanilagy/mediabunny) de Vanilagy y colaboradores como módulo independiente bajo [MPL 2.0](https://mozilla.org/MPL/2.0/). El [paquete original con su código fuente](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.7.tgz) incluye el módulo que se distribuye sin cambios.

La licencia del código no concede derechos sobre grabaciones, letras, portadas, marcas ni catálogos externos. Las atribuciones y fuentes de datos se indican en [De dónde salen los datos](#de-dónde-salen-los-datos). Cada integración utiliza el servicio de su proveedor y está sujeta a su disponibilidad y condiciones.
