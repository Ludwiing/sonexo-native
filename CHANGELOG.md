# Historial de Sonexo

[Aplicación](https://www.sonexo.app/) · [Compilación en producción](https://www.sonexo.app/version.json) · [Wiki](https://github.com/sr3m/sonexo/wiki) · [Cómo se publica una versión](docs/README.md#control-de-versiones)

## Pendientes de numerar

- **Menor** Conservar la reproducción al pasar a PiP en Chrome y Edge y ofrecer una miniventana automática opcional si el navegador rechaza PiP.
- **Menor** Añadir Reproducción continua en Chrome y Edge para mantener una sola ventana de YouTube entre pestañas y evitar saltos al volver.
- **Menor** Añadir el filtro opcional Otro artista a las recomendaciones automáticas de Affinity Loop.
- **Menor** Permitir ajustar la afinidad en Mi Órbita y actualizar la próxima canción sin reiniciar la reproducción.
- **Menor** Ampliar la portada de Apple Music, Spotify y SoundCloud al alto de los controles y mantener el título legible en móvil.
- **Menor** Separar Guardados de Reproducción y agrupar los servicios de música, las preferencias y los enlaces externos.
- **Menor** Mantener YouTube integrado al pulsar Play y usar solo PiP al salir o a petición. Activar la reproducción automática y continua por defecto y recuperar el visor al volver.
- **Menor** Use Sonexo’s Spotify sign-in for playback and keep the embedded player available when account access is unavailable.

## 1.1.0 · 2026-12-16

### Rendimiento

- **Arranque.** La compilación de producción compacta JavaScript y CSS. Las ramas cargan portadas más pequeñas. El Sol de Mi Órbita prepara sus texturas en un hilo auxiliar cuando el navegador lo permite. [Cambios de carga y dibujo](https://github.com/sr3m/sonexo/commit/ed343922f6269214938ae564a0ae145ab7e82717).
- **Búsqueda y afinidad.** El catálogo local indexa los discos por artista y título. El buscador evita crear fichas de pistas descartadas. El motor reutiliza los perfiles durante cada cálculo y genera las explicaciones de los resultados seleccionados.
- **Galaxia y Mi Órbita.** El cielo se puede reutilizar entre cuadros. Las lunas comparten controles y crean sus rótulos al mostrarlos. Al cerrar la vista se liberan las referencias a la escena anterior. [Cambios del motor](https://github.com/sr3m/sonexo/commit/f19cef6bfae5fdb5062761c5c927e2ca8b35331a) · [Mediciones y límites](docs/README.md#mediciones-de-rendimiento).
- **Audio y TV.** Al pausar Spotify se detiene el reloj de progreso. La cámara deja de enviar actualizaciones independientes mientras se duplica la pestaña o la página está oculta.

### Reproducción y navegación

- [Spotify](https://github.com/sr3m/sonexo/commit/9c2d868df1ca43be700e64600ec4fbf0b1baab17) permite abrir una pista por URL o URI. La reproducción completa depende de la autorización, de la cuenta y del dispositivo. El visor oficial conserva sus propias condiciones.
- [Firefox y YouTube](https://github.com/sr3m/sonexo/commit/4f9bdf502148eb14742b57b72d9763f418fb5db1) mejoran la continuidad del video al cambiar de pestaña y la recuperación de la animación al volver. La ventana flotante depende de los permisos del navegador.
- Sonexo identifica los enlaces de YouTube Mix con canción de partida y ofrece la radio pública cuando la cola personalizada no está disponible. [Importación](https://github.com/sr3m/sonexo/commit/1a8186b2c1e6433a9c9ad0433fb3a548644e339a) · [Alternativa](https://github.com/sr3m/sonexo/commit/3613dcb8a87dafb2b61667ecfbbe56e56e9c2ab1).
- En [Mi Órbita](https://github.com/sr3m/sonexo/commit/5e41b6615e805198e26e7b88587008a87e643e1d), abrir o cerrar la ficha **Siguiente** conserva el giro de los planetas.
- El título de la pestaña muestra SONEXO. Los botones de Mi Órbita, 3D y Más tienen el mismo tamaño en la cabecera.

### Seguimiento

- La página y la vista de TV identifican su versión en el HTML. Cada compilación genera un archivo estático con la versión, la revisión de Git cuando está disponible y las huellas de JavaScript y CSS.
- Se comprueba que el número de versión de npm, el archivo de bloqueo y este historial coincidan.

## Historial anterior

El proyecto ya declaraba `1.0.0` en npm antes de iniciar este registro. No había una etiqueta pública para esa versión. El [historial de Git](https://github.com/sr3m/sonexo/commits/main/) conserva el detalle de las entregas previas.
