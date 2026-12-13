<p align="center">
  <a href="https://www.sonexo.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="src/assets/sonexo-readme-dark.svg">
      <img src="src/assets/sonexo-readme-light.svg" alt="Sonexo" width="420">
    </picture>
  </a>
</p>

# Sonexo — Everything sounds connected.

[Sonexo](https://www.sonexo.app) es un mapa de descubrimiento musical. Permite ir de una canción a otra, explorar discos, comparar títulos y escuchar una ruta que se adapta en cada salto.

Proyecto desarrollado con asistencia de inteligencia artificial (GPT-6.3 Astra). El cálculo de afinidad es determinista y se ejecuta en el navegador.

## Ejecutarlo con Node.js

Necesitas Node.js 20.1 o posterior y npm. El servidor y las pruebas usan la biblioteca estándar de Node. No hay dependencias que instalar.

| Comando desde la raíz | Función |
| --- | --- |
| `npm start` | Abre el servidor en [127.0.0.1:3000](http://127.0.0.1:3000/). Usa Ctrl+C para detenerlo. |
| `npm run dev` | Vuelve a leer las fuentes al recargar la página. Reinicia si cambias el servidor o el script de compilación. |
| `npm test` | Comprueba el mapa, el cálculo de afinidad, el ranking, las interacciones y la reproducción. Simula los servicios que necesitan cuenta. |
| `npm run build` | Crea el HTML, los estilos, JavaScript y los recursos de identidad e instalación en `dist/`. |

Puedes cambiar el puerto con la variable de entorno `PORT`. Para conservar la actualización del ranking usa el servidor Node o Vercel. La salida estática por sí sola contiene una edición de respaldo.

## Añadir Sonexo a la pantalla de inicio

En Safari para iPhone o iPad, abre https://www.sonexo.app, pulsa Compartir y elige **Añadir a pantalla de inicio**. Deja activa la opción de abrir como app web si aparece. En Android, usa **Añadir a pantalla de inicio** o **Instalar aplicación** desde el menú de Chrome. Los accesos ya creados pueden conservar el icono anterior. Añade el nuevo y verifica que funcione antes de retirar el anterior. La aplicación requiere conexión.

La cabecera y el icono de la pestaña usan el dibujo de `src/assets/sonexo-squircle.svg`. La compilación conserva la ruta anterior del logotipo y genera la variante de Spotify cambiando solo el degradado. Al cambiar el dibujo, actualiza también los PNG de inicio y `src/assets/favicon.ico`.

## Cómo explorar

1. La pantalla de inicio muestra el número uno de la lista diaria global de Spotify con su fuente y fecha. La insignia abre el ranking. El logo vuelve a ese mapa.
2. Busca una canción, artista o álbum. Abre una portada con un clic. Un doble clic o doble toque en un álbum despliega las pistas numeradas, cada una con una recomendación cuando hay datos suficientes.
3. Arrastra para moverte y aléjate para descubrir nuevas ramas. En un álbum, cada pista y su recomendación siguen el mismo radio. En el celular, la lupa abre la búsqueda y el menú de tres puntos reúne la comparación, las playlists, el historial y los guardados.
4. El grosor de cada rama indica la afinidad relativa dentro del nivel. Pasa el cursor por una canción, usa Tab o mantenla pulsada para ver su afinidad con la que la conecta. La estrella y la línea dorada señalan la mejor conexión con al menos dos criterios activos en común. Estilo e instrumentos cuentan como un solo criterio. Pulsa **Mayor afinidad** para ver los motivos. La distancia gráfica sirve para organizar el mapa.
5. En **Comparar**, elige dos canciones o dos álbumes. Puedes cambiar ambos títulos. Los resultados se separan por criterio y muestran cuántos intervienen. Ajusta su importancia con el botón de controles del mapa.
6. Pulsa ▶ para escuchar. En un álbum sigue el orden del disco. **Playlist similar** prepara hasta 15 pistas, evita duplicados, permite quitar canciones y cambiar el nombre. La última selección queda en **Guardados**.
7. Con una canción en el centro, pulsa **Shuffle Affinity** para renovar las recomendaciones sin interrumpir la reproducción. También está en el menú del celular. La mezcla favorece las canciones afines que todavía no has visto y la variedad de artistas. Conserva la canción central, el origen y los pesos elegidos. Cambia la selección mediante un sorteo ponderado, sin reentrenar un modelo ni alterar las puntuaciones. **Mapa anterior** recupera la selección previa.
8. Activa **∞ Affinity Loop** para que cada pista sea el punto de partida del salto siguiente. Sonexo prioriza las conexiones directas con varios criterios en común. Si solo quedan coincidencias de un criterio, el recorrido puede continuar sin estrella. Se excluyen el origen, las pistas ya programadas en esa sesión y sus otras versiones. Cuando se agotan las ramas visibles se amplía la búsqueda. El recorrido termina si no hay más candidatas o tras diez fallos seguidos. Puedes pausar, avanzar, retroceder entre las últimas 80 canciones o desactivar el recorrido. Las exclusiones duran toda la sesión.

### Navegación en 3D

En 2D se ve una nébula difuminada. En **3D** las órbitas tenues dibujan brazos en espiral. Las portadas más lejanas pierden opacidad y la canción central mira siempre al frente. El polvo galáctico sigue el movimiento de la cámara. Puedes desactivar las estrellas fugaces y el resto de la animación en **Ajustar afinidad → Animar el fondo y las conexiones**.

| Acción | Control |
| --- | --- |
| Desplazarte libremente | Arrastra con el botón izquierdo o con un dedo. En el trackpad desliza dos dedos. Con la rueda pulsada puedes desplazarte incluso en modo **Girar**. |
| Girar 360° en ambos ejes | Arrastra con el botón derecho o activa **Girar** y arrastra con el mouse o un dedo. Mayús invierte el modo del botón izquierdo. También puedes girar dos dedos en pantalla o deslizar dos dedos en el trackpad con **Girar** o Alt. El giro evita seleccionar portadas. |
| Cambiar el zoom | Usa la rueda o pellizca con dos dedos. El zoom sigue el puntero o el centro del gesto y permite acercarte hasta el 400 %. |
| Volver al centro | Pulsa el porcentaje, el nivel o **Centrar mapa**. |

### Transiciones de Affinity Loop

La portada elegida viaja hacia el centro durante la reproducción. Se prepara la siguiente muestra de audio cuando faltan seis segundos y el ahorro de datos está desactivado. En los últimos tres segundos se cruzan los dos fragmentos con curvas de potencia constante. La salida espera a que comience la entrada. El segundo reproductor conserva su posición al ocupar el centro. Con volumen físico bloqueado, reproducción simultánea denegada o ahorro de datos, se reutiliza la salida original. El navegador o la red pueden introducir una pausa. Apple Music, Spotify y YouTube gestionan la reproducción en sus propios reproductores y las transiciones son secuenciales. En la pausa se congela, al buscar una posición se desplaza con ella y al final sustituye la portada anterior. Si un tema no se puede reproducir, se prueba otro desde el último que sí sonó. Al desactivar el movimiento o usar la opción de movimiento reducido del sistema, las conexiones que cumplen los criterios conservan la indicación dorada sin la animación.

## De dónde salen los datos

| Fuente | Qué aporta | Cuándo se actualiza |
| --- | --- | --- |
| [Spotify Global](https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF) a través de [Kworb](https://kworb.net/spotify/country/global_daily.html) | Artista, canción y fecha de la primera posición mundial diaria en Spotify | Sonexo consulta `/api/chart` al iniciar. Se admite una hora de caché en Vercel y una hora adicional mientras se renueva. La publicación puede llevar retraso. |
| Catálogo propio | 30 álbumes completos, 397 canciones, 334 valores de tempo y temas editoriales para 343 pistas. Incluye también siete pistas de temporada en un archivo separado. | Los datos incluidos cambian al editar y publicar una versión. |
| Fichas de composición | 37 fragmentos de acordes y 34 estructuras simplificadas. Cada ficha incluye enlaces a las fuentes consultadas en **Comparar → Ver o editar acordes y estructura**. | La selección incluida se actualiza al publicar una versión. Las correcciones personales se aplican de inmediato en tu navegador. |
| [iTunes Search](https://performance-partners.apple.com/search-api) | Búsqueda, edición, género, portada, pistas y fragmentos de la tienda de Estados Unidos | Bajo demanda. El navegador reutiliza consultas y limita las peticiones. |
| [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API) | Búsqueda alternativa, créditos, identificadores de grabación y enlaces a videos | Bajo demanda. |
| [YouTube](https://www.youtube.com/) | 399 enlaces incluidos en `src/data/youtube.js` y reproducción mediante el reproductor oficial | Los enlaces incluidos cambian al publicar una versión. La disponibilidad depende del video y del país. |
| [GetSongBPM](https://getsongbpm.com/) y [SongData.io](https://songdata.io/) | Estimaciones de tempo en pulsos por minuto (BPM). GetSongBPM usa [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). | Los valores están vinculados por edición en el catálogo. Un cero interno indica dato ausente. |
| [ListenBrainz](https://labs.api.listenbrainz.org/similar-recordings) | Recomendaciones a partir de sesiones de escucha compartidas | Cuando se usa **Escuchas en común** o faltan coincidencias locales para un título externo. |
| [AcousticBrainz](https://acousticbrainz.org/) | Mediciones existentes de tempo, ataques, facilidad de baile, dinámica y tonalidad (CC0) | La recopilación terminó en 2022. La cobertura es parcial. |

La pantalla inicial usa la última edición válida que conozca el navegador, con un respaldo fechado del 11 de diciembre de 2026. Cuando llega una edición más reciente, Sonexo busca una coincidencia entre artista y canción, actualiza la fecha y evita interrumpir la navegación. Si falla la fuente o la identificación, conserva la fecha anterior. La lista pertenece a Spotify y puede diferir de Apple Music o Billboard.

Al alejar la vista se buscan más títulos de los artistas de las ramas. El mapa retiene las capas cercanas para contener el uso de memoria. Al agotarse los títulos conocidos, se pueden volver a mostrar por otras conexiones. Solo los fragmentos, las portadas externas, los servicios conectados y las consultas en línea requieren red.

## Cómo se calcula la afinidad

El comparador y la red predeterminada comparten el cálculo de `src/core/affinity.js`. Cada factor disponible produce un número entre 0 y 1. El resultado porcentual es 100 multiplicado por la suma de los productos de los pesos y factores, dividida entre la suma de los pesos incluidos. Los pesos son relativos.

| Criterio | Peso inicial | Medición |
| --- | ---: | --- |
| Estilo e instrumentos | 75 | Coincidencia de etiquetas del álbum y del perfil instrumental de la pista. Si ambos perfiles existen, se combinan en proporción 53/47. El mismo artista aporta hasta el 10 % del componente de estilo. |
| Género | 55 | Coincidencia entre conjuntos de géneros. |
| Tempo | 42 | Se usa exp(−ΔBPM/15) con la diferencia absoluta de tempo. El tempo de álbum es la mediana cuando existen al menos cuatro pistas medidas. |
| Temas de la letra | 35 | Etiquetas editoriales. En los álbumes iniciales se agrupan hasta cuatro temas frecuentes. Al pegar dos textos en el comparador se sustituye este factor por el coseno entre frecuencias de palabras. |
| Época | 23 | Máximo entre cero y 1 − Δaños/24. |
| Secuencia de acordes | 24 | Compara el orden de las raíces y la cualidad armónica, agrupando notas enarmónicas. Se simplifican extensiones e inversiones. |
| Progresión armónica | 36 | Compara la sucesión de intervalos entre raíces, módulo 12, junto con los tipos de acorde de partida y de llegada. La transposición mantiene esta puntuación. |
| Estructura | 22 | Compara las secciones en orden, incluidas las repeticiones. |

Para conjuntos se usa el coeficiente de Sørensen-Dice, dos veces el tamaño de la intersección dividido por la suma de los tamaños. Los criterios sin datos o desactivados salen del denominador. Si faltan todos se muestra un guion. Por ejemplo, 80 % de género y 60 % de tempo con solo esos dos factores activos dan (55 × 80 + 42 × 60) / 97, aproximadamente 71 %. Una puntuación con pocos criterios tiene menos evidencia, aunque sea alta.

Los porcentajes son una estimación de similitud. Sonexo no infiere una probabilidad de que te guste la canción. Los temas de letras se asignan editorialmente. El análisis de texto opcional normaliza mayúsculas, signos y acentos, y cuenta palabras en tu dispositivo. No guarda los textos, ni los envía a un modelo externo. El modo acústico compara mediciones previamente publicadas.

### Cómo interpretar los acordes y la estructura

En **Comparar**, selecciona dos canciones y abre **Ver o editar acordes y estructura**. Puedes completar cualquier ficha, incluidas las de canciones encontradas en línea. Para volver a la versión publicada vacía ambos campos de esa canción y pulsa **Guardar y recalcular**. El análisis se usa en el mapa, la lista y los pasos de Affinity Loop que se calculen a partir de ese momento.

Las tres métricas usan 1 menos la distancia de edición dividida entre la mayor longitud de las dos secuencias. Cada inserción, eliminación o sustitución cuesta una unidad. Por ejemplo, los ciclos `D Bm Em A` y `G Em Am D` tienen raíces diferentes en cada posición y exactamente los mismos cambios de intervalo y cualidad. Eso da 0 % en secuencia literal y 100 % en progresión. Una sección representativa no describe cada acorde del tema ni su duración. Sonexo no extrae automáticamente las notas del audio. Distintas transcripciones pueden dividir las partes de manera diferente.

Usa letras de A a G para los acordes, como `C G Am F`, y separa las partes con espacios, como `I V P C V P C B C O`. La leyenda es I intro, V verso, P preestribillo, C estribillo, B puente, S instrumental, O cierre, R refrán o postestribillo y D drop. Se admiten hasta 48 elementos por secuencia. Para un álbum se toma la mejor pareja disponible para cada pista en ambas direcciones y se promedian los resultados con datos. El comparador indica la cobertura.

Para que un criterio de composición justifique por sí solo una conexión, Sonexo pide un mínimo del 50 % en acordes o progresión, o del 60 % en estructura. Una vez elegida una candidata se incluyen todos los criterios activos y disponibles al calcular la afinidad. La coincidencia armónica no garantiza que dos canciones suenen igual.

### Cómo se filtran las versiones de una canción

Para recomendar y generar playlists, Sonexo compara el artista y el título sin indicaciones como “Live”, “En vivo”, “Acoustic” o “Remastered”. Esto también evita que Affinity Loop salte de una edición de estudio a una variante. Se conservan las pistas originales del disco y los resultados de búsqueda para poder escuchar o comparar una edición concreta. El filtro usa metadatos y puede pasar por alto versiones publicadas con nombres diferentes.

### Por qué cambia la red al seguir una conexión

La afinidad predeterminada de A con B es simétrica. Cada canción compite con candidatos distintos por un número limitado de lugares. Para diversificar, se prioriza una pista por disco y artistas distintos. Al seguir una rama entre canciones o entre álbumes, se conserva el enlace de vuelta con la marca **Origen**, aunque quede fuera de los ocho primeros resultados. En Affinity Loop, el origen queda fuera de la selección de la siguiente pista.

## Reproducción y cuentas

Por defecto, Sonexo reproduce la muestra autorizada de iTunes. Si no se han configurado los servicios, **Apple Music ↗** en la barra del reproductor abre la pista o la búsqueda correspondiente. En el perfil, **Abrir en Apple Music** permite salir del mapa y **Mostrar reproductor de Apple** abre el recuadro oficial cuando MusicKit no está configurado. El primer enlace abre la canción en Apple Music o inicia una búsqueda si falta su identificador. La sesión del reproductor incrustado solo se aplica a ese recuadro. Para que el mapa use tu suscripción, conecta tu cuenta en **Tu música** cuando esté disponible la integración MusicKit.

En pantallas táctiles se inicia la reproducción al tocar el botón. Cuando falta la URL de una muestra, el reproductor usa `/api/preview`. Este servicio comprueba título y artista, considera la edición y redirige a la muestra pública de Apple. El audio se descarga directamente de Apple. Si falla, se intenta una segunda consulta desde el navegador. Para una pista suelta se puede reintentar con ▶ o abrir **Escuchar más**. Si la autorización de reproducción automática está bloqueada, la pista permanece preparada para un segundo toque.

### Videos de YouTube

Elige **Tu música → YouTube** para ver videos completos en el reproductor oficial visible en el mapa. Si el navegador bloquea el inicio automático, pulsa ▶ en el video. La reproducción se pausa al ocultar la pestaña o abrir un panel. Si falta un video o el canal restringe su reproducción, abre **Tu música**, pulsa **Buscar en YouTube**, pega el enlace de YouTube o YouTube Music y elige **Reproducir video**. La elección se guarda en este navegador. **Otro video** permite cambiarla.

Sonexo da prioridad a tu enlace y después a los que vienen incluidos. Para las demás canciones, `/api/youtube` consulta las grabaciones de MusicBrainz por artista y título. Si configuras `SONEXO_YOUTUBE_API_KEY` solo en el servidor Node o en Vercel, también puede buscar en YouTube Data API cuando MusicBrainz no devuelve un video válido. La clave es opcional y debe quedar fuera del código y del navegador. Sonexo guarda identificadores, sin descargar ni separar el audio del video.

### Apple Music y Spotify

Para reproducir canciones completas con Apple Music o Spotify, configura el servicio y autoriza tu cuenta. Se necesitan una suscripción compatible y un navegador que admita reproducción protegida. Sonexo espera a que se recupere la sesión vinculada de Apple Music antes de reproducir. Si la autorización caduca o Apple solo ofrece una muestra, Sonexo explica lo ocurrido y deja elegir entre reintentar y escuchar el fragmento. Las cuentas conectadas se gestionan desde el icono de usuario. Con Spotify se activa el tema verde y al desconectar vuelve el coral.

| Variable pública durante la compilación | Uso |
| --- | --- |
| `SONEXO_SPOTIFY_CLIENT_ID` | ID de la aplicación de [Spotify](https://developer.spotify.com/dashboard) con Web Playback SDK. Registrar el retorno exacto de cada entorno, por ejemplo `https://www.sonexo.app/`, `https://sonexo-music.vercel.app/` y `http://127.0.0.1:3000/`. La autorización usa PKCE. Para reproducir se requiere Spotify Premium y una cuenta permitida por la aplicación. |
| `SONEXO_MUSICKIT_WEB_TOKEN` | Token de desarrollador web firmado para [MusicKit](https://developer.apple.com/musickit/), restringido a los orígenes permitidos. Renovarlo antes de que caduque. La sesión consulta la tienda del suscriptor. |

Configura las variables en el entorno de la terminal antes de iniciar el servidor o en el proyecto de Vercel antes de desplegar. Ambos valores quedan visibles en el cliente. Nunca incluyas en esos campos claves privadas, archivos .p8, secretos OAuth o tokens personales.

### Puesta en marcha del propietario

En el paquete para macOS, `Activar-MusicKit.command` requiere Node y la CLI actual de Vercel. Abre Apple Developer para registrar un Media ID con MusicKit (por ejemplo, `app.sonexo.music`) y crear una clave de Media Services asociada. Descarga el .p8 en un lugar privado fuera de Git. El asistente comprueba el proyecto, ofrece habilitar Web Analytics, solicita el Team ID y permite elegir la clave desde Finder. Antes de enviarla como secreto a Vercel pide confirmación. No sustituye variables ya existentes. Si se interrumpe, revisa las tres variables en el panel antes de continuar. No pegues la clave en el chat.

### Firma de MusicKit en el servidor

Como alternativa al token web fijo, puedes usar una clave de [Apple Developer para MusicKit](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens). En el proyecto de Vercel configura las siguientes variables para producción y vuelve a desplegar. En Node configura el mismo entorno antes de iniciar la aplicación.

| Variable del servidor | Contenido |
| --- | --- |
| `SONEXO_MUSICKIT_TEAM_ID` | ID del equipo de Apple Developer. |
| `SONEXO_MUSICKIT_KEY_ID` | ID de la clave de MusicKit. |
| `SONEXO_MUSICKIT_PRIVATE_KEY` | Contenido PEM del archivo .p8, con saltos de línea reales o como `\n`. Usa una variable sensible de Vercel. Conserva el archivo fuera del proyecto. |
| `SONEXO_MUSICKIT_ORIGINS` | Opcional. Orígenes HTTPS separados por comas, sin barra final. Por defecto se permiten `https://www.sonexo.app`, `https://sonexo.app` y `https://sonexo-music.vercel.app`. Al ejecutar localmente también se habilita 127.0.0.1 en el puerto del servidor. |

Con las tres primeras variables, el servidor firma un token ES256 válido durante 24 horas y lo renueva cuando queda menos de una hora. El navegador solicita el token web en `/api/musickit` y comprueba su vigencia al cambiar de canción. La clave de firma permanece en el servidor. Sin esas variables se usa el token web fijo, si existe. En un alojamiento estático solo es posible la segunda opción.

Para validar la configuración, abre **Tu música** y conecta Apple Music con una suscripción activa. Reproduce un tema de varios minutos y comprueba que el reproductor identifica Apple Music y permite avanzar más allá de la muestra. Repite tras recargar. Las pruebas automáticas usan claves de prueba y respuestas simuladas.

### Playlists

Las autorizaciones de exportación y reproducción se manejan por separado. Sin configuración directa, **Playlist similar** permite copiar o descargar los nombres en formato de texto e importarlos en [Soundiiz](https://soundiiz.com/webapp). Verifica las coincidencias antes de enviar la lista a tu cuenta. Sonexo no exporta archivos de audio.

## Organización del proyecto

| Ruta | Responsabilidad |
| --- | --- |
| `src/index.html`, `src/main.js` | Estructura HTML, arranque y teclado. |
| `src/styles/`, `src/assets/` | Estilos globales, adaptación de pantalla, tema de Spotify y logotipos. |
| `src/data/`, `src/core/` | Catálogo, etiquetas, almacenamiento local y motor de afinidad. |
| `src/features/` | Mapa, perspectiva 3D, búsqueda, comparador, reproductor, sesión, listas, ranking, biblioteca, ajustes y animación. |
| `src/shared/`, `src/services/` | Componentes comunes y adaptadores de servicios musicales. |
| `api/chart.js`, `api/preview.js`, `api/musickit.js`, `api/youtube.js` | Ranking diario, muestras, firma del token web de MusicKit y búsqueda de videos para Node y Vercel. |
| `tests/` | Pruebas de comportamiento, integraciones simuladas y compilación. |
| `build.mjs`, `server.mjs`, `vercel.json` | Compilación, servidor local y despliegue. |

El proceso de compilación agrupa los archivos JavaScript en un único ámbito y conserva el CSS en un recurso separado. Al añadir un archivo de lógica o estilos, registra su ruta en `build.mjs`. Los perfiles del catálogo inicial dependen de la posición de álbum y canción. Para ampliar el catálogo, conserva ese orden y añade las nuevas entradas al final.

Durante un gesto táctil se agrupan los movimientos por fotograma. Sonexo conserva las portadas y los enlaces, pausa los destellos y oculta rótulos secundarios hasta soltar los dedos. La cámara 3D reutiliza la proyección de cada capa mientras el ángulo y el conjunto visible se mantienen. Al ampliar el catálogo, solo se construyen las explicaciones de las conexiones elegidas.

El navegador conserva las fichas musicales personalizadas, preferencias, historial, guardados, ranking y última playlist. La autenticación depende de los permisos de cada proveedor. Los títulos buscados y los identificadores necesarios se consultan en los catálogos externos. Las grabaciones, portadas y marcas pertenecen a sus titulares.


## Visitas

En el proyecto Sonexo de Vercel, habilita Web Analytics y vuelve a desplegar. El contador se carga exclusivamente en sonexo.app y www.sonexo.app. No se activa con parámetros o fragmentos en la URL, en las respuestas de autorización, con Global Privacy Control o Do Not Track, en Sites ni en desarrollo. Solo se registran vistas de la página principal. Los giros, búsquedas y cambios de canción no generan eventos. Los visitantes son una estimación de Web Analytics y no se pueden reconstruir para fechas anteriores a la activación.
