# Publicar Sonexo Native desde tu fork

Configura el canal una vez. Cuando publiques una versión estable superior con manifiesto firmado, quienes usen Windows o Linux podrán pulsar **Actualizar**. En macOS se comprueba el ZIP Universal de GitHub y se sustituye la aplicación completa a mano.

## 1. Preparar el fork

Si tu fork ya contiene `desktop/Cargo.toml` y `.github/workflows/release.yml`, basta con clonarlo y revisar **Actions** en el apartado 4 de este paso.

1. Abre [Crear un fork de sr3m/sonexo](https://github.com/sr3m/sonexo/fork). Elige tu cuenta y, si quieres, el nombre `sonexo-native`. Usaremos `Ludwiing/sonexo-native` como ejemplo. Sustitúyelo en todos los comandos por tu repositorio público real.
2. Con Git autenticado, clona **tu fork** y verifica que `origin` apunta a tu cuenta.

```sh
git clone https://github.com/Ludwiing/sonexo-native.git sonexo-fork
cd sonexo-fork
git remote -v
```

3. Si partes de una copia de la web sin aplicación nativa, descarga el código fuente de la versión de escritorio y extráelo aparte. Desde la raíz extraída, copia `desktop/` y los tres archivos de `.github/workflows/` a la raíz de `sonexo-fork`. Activa la vista de archivos ocultos para ver `.github`. Conserva los archivos de la web y sus flujos. Si hay archivos con el mismo nombre, revisa las diferencias antes de integrarlos.
4. Revisa los flujos heredados y abre **Actions** en tu fork. [Habilita GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflows-in-forked-repositories) si está desactivado.

**Alternativa con un repositorio vacío.** Clónalo y copia los mismos archivos. En ambos casos deben quedar `desktop/Cargo.toml` y `.github/workflows/release.yml` directamente bajo la raíz del clon.

## 2. Crear la firma del autor

Abre otra terminal en la carpeta del ejecutable del paquete inicial 0.4.1. Ejecuta **solo una vez** el comando de tu sistema. Usa una carpeta privada nueva fuera del repositorio.

**Windows · PowerShell**

```powershell
.\Autor\sonexo-release.exe keygen Ludwiing/sonexo-native "$HOME\firma-sonexo"
```

**Linux**

```sh
./Autor/sonexo-release keygen Ludwiing/sonexo-native "$HOME/firma-sonexo"
```

Anota la huella SHA-256 de la terminal. Guarda una copia cifrada de la carpeta y conserva la misma clave entre versiones. En **Settings** de tu fork, configura estas dos entradas.

| Ubicación en GitHub | Nombre | Valor |
| --- | --- | --- |
| **Environments → New environment**. Crea `sonexo-release` y abre **Environment secrets → Add secret** | `SONEXO_SIGNING_KEY` | Contenido privado de `sonexo-signing-key.txt` en una línea |
| **Secrets and variables → Actions → Variables → New repository variable** | `SONEXO_PUBLIC_KEY` | Valor de `public_key` de `Sonexo-channel.json`, sin comillas |

**Nunca publiques la clave privada ni la envíes por chat.** Restringe quién puede modificar los flujos y crear etiquetas. Puedes compartir el archivo público `Sonexo-channel.json`.

### Probar la sincronización con sonexo.app

Publicar la actualización no habilita el servicio en la web. El equipo de sonexo.app debe desplegar la [integración de escritorio en Rust](desktop-link/README.md). La sincronización usa la sesión del navegador y no requiere configurar un cliente de Google ni descargar un JSON.

1. Abre **⋯ → Mi perfil** con conexión y un perfil que permita guardar cambios. Si el servicio no confirma compatibilidad, comprueba que puedes usar **Abrir sonexo.app** y la importación manual desde **⋯ → Ajustes → Órbita de sonexo.app → Traer mi órbita**.
2. Cuando el servicio confirme compatibilidad, pulsa **Continuar con Google** en **Mi perfil**. Autoriza la lectura en **www.sonexo.app**. Al volver, comprueba que se importa la música y se abre **Mi órbita**.
3. Mientras el permiso siga vigente, la app consulta los cambios cada 60 segundos durante un máximo de 15 minutos. Verifica que añade canciones, Me gusta, guardados, álbumes y listas y conserva los mayores recuentos de escuchas y búsquedas. La sincronización no borra contenido local ni envía cambios a la web.
4. Prueba **Desconectar** desde **Mi perfil** y desde **Ajustes → Órbita de sonexo.app**. Comprueba también que la app deja de consultar si cambia la cuenta, se cierra la sesión, expira el permiso o se activa **Sin conexión**. Usa otro perfil local para probar otra cuenta. Cada perfil queda asociado a la primera cuenta sincronizada.

### Configurar la identidad local de Google en Ajustes (opcional)

La variable de repositorio `SONEXO_GOOGLE_DESKTOP_CLIENT_ID` es opcional. Los flujos pueden incorporar el ID público al compilar. Ese ID por sí solo no habilita el acceso local. **No incluyas el secreto de cliente ni el JSON en GitHub, en el ejecutable o en los paquetes.**

Para probar la vinculación local, abre **⋯ → Ajustes → Cuenta de Google → Usar cliente de escritorio local** y selecciona el JSON de un cliente OAuth de tipo **Aplicación de escritorio**. Debe contener `installed.client_id` y su correspondiente `installed.client_secret`. Al elegir el archivo válido se abre directamente el navegador del sistema. Autoriza la cuenta y comprueba que **Ajustes → Cuenta de Google** muestra el correo verificado. Como alternativa, define `SONEXO_YOUTUBE_CLIENT_ID` y `SONEXO_YOUTUBE_CLIENT_SECRET` en el entorno local al ejecutar la app para habilitar **Continuar con Google** en ese mismo panel.

Si perdiste el archivo y administras el proyecto, abre **No tengo el archivo JSON → Clientes de Google Cloud**. [Añade un secreto](https://support.google.com/cloud/answer/15549257?hl=es) al cliente de escritorio y descarga el JSON completo al crearlo. Si esa opción no está disponible, crea otro cliente de tipo **Aplicación de escritorio** en [Google Cloud](https://console.cloud.google.com/auth/clients). Descarga su JSON en ese momento y guárdalo en privado. Prueba la nueva configuración antes de retirar la anterior.

La [autorización de escritorio](https://developers.google.com/identity/protocols/oauth2/native-app) usa PKCE y solicita únicamente `openid email profile`. La suscripción de YouTube y la órbita web requieren sus propias sesiones. Para admitir cuentas externas, revisa la audiencia, la pantalla de consentimiento y los requisitos de verificación de Google.

## 3. Publicar una versión firmada

Para actualizar de la 0.4.9 a la 0.4.10, comprueba que `desktop/Cargo.toml` y la entrada `sonexo-native` de `desktop/Cargo.lock` indican `0.4.10`. Revisa las notas de `desktop/RELEASE_NOTES.txt` y confirma que los cambios están en `main`. En **Actions → Sonexo Native release → Run workflow**, elige `main` y escribe `v0.4.10`.

El flujo comprueba la versión, compila para Linux, Windows y macOS, firma el manifiesto de Linux y Windows y guarda los archivos públicos en `signed-release`. Si falla la publicación, abre la ejecución y elige **Re-run failed jobs** para reutilizar los archivos firmados. Si existe un borrador manual o una versión ya publicada, el flujo se detiene para proteger sus archivos.

Como alternativa puedes activar `SONEXO_SIGN_ON_TAG=true` en las variables del repositorio y subir una etiqueta nueva `vX.Y.Z` desde el commit de esa versión. Usa un solo método por versión. Antes de crear una etiqueta, comprueba que no exista en el servidor.

En **Actions**, comprueba que termina **Sonexo Native release**. En **Releases**, verifica que la versión estable incluye los paquetes, `Sonexo-channel.json`, `sonexo-update.json`, `Sonexo.exe` y `sonexo-native`. El flujo de **Packages** guarda una copia de los archivos portátiles de Linux y Windows. La aplicación obtiene las actualizaciones desde Releases. Una publicación manual que solo tenga ZIP y TAR no activa el botón.

## 4. Publicar los próximos cambios

Cambia la versión de `sonexo-native` en `desktop/Cargo.toml` y en la entrada del mismo nombre de `desktop/Cargo.lock`. Por ejemplo, para pasar de 0.4.10 a 0.4.11, usa `0.4.11` en ambos. Las novedades opcionales van en `desktop/RELEASE_NOTES.txt`, en UTF-8 y hasta 1500 bytes.

Repite el paso 3 con la etiqueta `v0.4.11`. Cada publicación requiere una etiqueta nueva. Sincronizar el fork con la web no publica una actualización de escritorio.

## 5. Probar el botón Actualizar

Si tienes la 0.4.0 sin canal, cierra la app y sustituye el ejecutable por el de la 0.4.1 una vez. Usa una carpeta donde puedas escribir.

El paquete inicial de la 0.4.1 consulta exclusivamente el repositorio público `Ludwiing/sonexo-native` al iniciar la configuración. Comprueba el nombre y el identificador de la cuenta del propietario por HTTPS, descarga `Sonexo-channel.json` y verifica la firma de `sonexo-update.json` antes de fijar la clave. Esa primera comprobación depende del control de la cuenta y del repositorio en GitHub. Las versiones generadas por el flujo llevan la clave incorporada. Para otro repositorio, distribuye desde el principio una compilación con el canal incorporado.

En Linux o Windows, cuando la 0.4.10 sea la última versión estable firmada de **Releases**, abre la 0.4.9 en una carpeta con permiso de escritura. Desactiva **Sin conexión** y pulsa **⋯ → Actualizaciones → Buscar actualizaciones**. La app comprueba la firma del manifiesto. Al pulsar **Actualizar**, descarga el ejecutable de tu sistema, verifica su integridad y ejecuta `--self-test`. Conserva una copia del ejecutable anterior en la misma carpeta y se reinicia. Comprueba que **Actualizaciones** muestra la versión 0.4.10 y que la biblioteca y los ajustes se conservan.

Si usabas un perfil cifrado, vuelve a abrirlo tras el reinicio. Para sincronizar la órbita se requiere un servicio compatible y autorización desde **Mi perfil**.

En macOS, comprueba que **⋯ → Actualizaciones → Buscar actualizaciones** detecte el ZIP Universal de una versión estable superior. **Descargar ZIP en el navegador** abre el archivo de GitHub. Descomprime el ZIP, cierra Sonexo y sustituye Sonexo.app completa en Aplicaciones. La firma ad hoc de esta prueba carece de notarización de Apple y Gatekeeper podría impedir la apertura.
