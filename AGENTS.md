# Mantenimiento de Sonexo

- Para cada mejora o corrección, actualiza el README principal, el manual en `docs/README.md` y las páginas afectadas de la [wiki](https://github.com/sr3m/sonexo/wiki). La wiki tiene un historial Git independiente.
- Consulta `npm run cambio` y [CHANGELOG.md](CHANGELOG.md). Registra cada cambio funcional una sola vez con `npm run cambio -- menor "Descripción"` o `npm run cambio -- importante "Descripción"`. Sus archivos, pruebas y documentación cuentan como parte del mismo cambio.
- Cada diez cambios menores aumenta el tercer número. Al reunir un grupo de mejoras importantes, `npm run cambio -- grupo` aumenta el segundo número. Reserva `npm run cambio -- radical "Descripción"` para una transformación de la aplicación.
- Para una publicación, sigue el [procedimiento de versiones](docs/README.md#control-de-versiones). Verifica la compilación y las pruebas, conserva las etiquetas anteriores y relaciona cada entrega con el commit desplegado.
