# Publicar Sonexo Native desde tu fork

Configura el canal una vez. Cuando publiques una versión estable superior con manifiesto firmado, quienes usen Windows o Linux podrán pulsar **Actualizar**. En macOS, desde la 0.5.6, Sonexo comprueba un manifiesto firmado aparte (`sonexo-update-macos.json`), descarga el ZIP para Apple silicon y sustituye Sonexo.app completa por sí misma.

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

**Nunca publiques la clave privada ni la envíes por chat.** Puedes compartir el archivo público `Sonexo-channel.json`. Las versiones instaladas aceptan siempre esta misma clave, así que una filtración permitiría firmar actualizaciones para todas ellas. Protégela también en GitHub:

1. En **Settings → Environments → sonexo-release → Deployment branches and tags**, elige **Selected branches and tags** y añade solo la rama `main`. Si activas `SONEXO_SIGN_ON_TAG`, añade también el patrón de etiqueta `v*`.
2. En el mismo entorno, activa **Required reviewers** con tu cuenta y, si lo admite tu plan, **Prevent self-review** cuando haya más mantenedores.
3. En **Settings → Rules → Rulesets**, protege `main` y las etiquetas `v*` contra borrado, actualización forzada y creación por personas sin permiso de publicación.

Sin estas reglas, cualquier persona con permiso de escritura puede ejecutar en otra rama un flujo propio que use el entorno y lea el secreto. El flujo compila el firmador en el propio trabajo de firma desde `desktop/packaging/signer`, con solo cuatro dependencias bloqueadas y sin red, para que ni las pruebas ni los binarios de la aplicación se ejecuten junto a la clave.

### Configurar y probar Biblioteca en GitHub

El canal de actualizaciones y las copias de música son independientes. La app de escritorio consulta **Releases** para actualizarse. Las copias se guardan únicamente por petición del usuario en un repositorio privado de su cuenta. La sesión de GitHub tampoco da acceso a sonexo.app, Google o YouTube.

1. Para distribuir la integración, usa la GitHub App pública **Sonexo Native Library** con autorización por código de dispositivo (**Device Flow**) y el permiso de repositorio **Contents → Read and write**. Para la sincronización sin repositorio, añade también el permiso de cuenta **Gists → Read and write**. Cada persona acepta el permiso nuevo la próxima vez que inicie sesión. El permiso abarca todos los archivos de los repositorios seleccionados. Deja fuera el repositorio de publicación y cualquier otro proyecto.
2. Las compilaciones incluyen el ID público y el enlace de [Sonexo Native Library](https://github.com/apps/sonexo-native-library). Para distribuir una variante con tu propia GitHub App, proporciona su ID público en `SONEXO_GITHUB_CLIENT_ID` y su nombre de URL en `SONEXO_GITHUB_APP_SLUG` al compilar. Si cambias el ID al ejecutar Sonexo, el botón de instalación se oculta para evitar vincular otra app. Mantén fuera de los paquetes los secretos de cliente, claves privadas y tokens. Las credenciales de firma de versiones tienen un uso aparte.
3. Para una prueba con datos ficticios, crea en tu cuenta personal un repositorio privado nuevo, sin colaboradores, e inicialízalo con un README. Dedícalo exclusivamente a la biblioteca. En **⋯ → Mi perfil → Biblioteca en GitHub → Instalar en GitHub**, selecciona tu cuenta y **Only select repositories**. Autoriza solo ese repositorio. Debe ser propio, sin bifurcar y estar activo.
4. Con conexión y una biblioteca que permita guardar cambios, pulsa **Continuar con GitHub → Copiar código → Abrir GitHub**. Introduce el código mostrado por Sonexo solo en `github.com/login/device`, verifica la cuenta, el nombre de la aplicación y los permisos, y confirma. Mantén el panel abierto hasta que aparezca el usuario. Excluye los códigos de capturas y registros.
5. Selecciona el destino, pulsa **Guardar copia** y comprueba el resumen antes de elegir **Crear copia** o **Reemplazar copia**. Si quieres conservar datos que solo estén en GitHub, restáuralos antes de reemplazar. Revisa que GitHub confirme la operación. Si se interrumpe un envío o cambia la revisión remota, consulta la copia otra vez antes de repetir.
6. Abre otra biblioteca de prueba y autoriza la misma cuenta. En **Restaurar copia**, revisa el contenido y pulsa **Combinar con mi biblioteca**. Verifica que conserva la colección local, añade los elementos ausentes, mantiene el máximo de escuchas por canción y añade las pistas nuevas al final de las listas del mismo nombre. La combinación deja intacta la copia remota.
7. Cierra y vuelve a abrir Sonexo. **⋯ → Mi perfil** debe mostrar tu avatar y `@usuario` sin pedir otro código: la sesión se guarda en el llavero del sistema y se renueva sola. En Linux sin Secret Service, la sesión dura hasta cerrar Sonexo y la app lo indica.
8. Con dos equipos y el mismo repositorio, comprueba la sincronización automática: un Me gusta, una playlist borrada o **Borrar recuentos** en uno aparece en el otro tras **Sincronizar** o en unos minutos, sin que vuelva lo borrado. Comprueba también `sonexo-settings-v1.json` con la fuente de reproducción y el volumen.
9. Comprueba **Cerrar sesión**, que borra la sesión del llavero y conserva la música, y **Eliminar mis datos de GitHub**, que borra los dos archivos de Sonexo del repositorio. Para revisar la instalación, usa **Administrar acceso**. Vuelve a iniciar sesión después de cambiar permisos.

La GitHub App puede emitir tokens que caducan (recomendado). La app los renueva con el token de renovación del flujo de dispositivo, que no requiere secreto de cliente.

La copia `sonexo-library-v1.json` se escribe en la rama predeterminada. Incluye el ID numérico de GitHub y metadatos de la biblioteca, incluidos nombres de listas y galaxias, afinidades y recuentos de la órbita. Se excluyen audio, rutas locales, credenciales, búsquedas e historial de escucha. El archivo carece de contraseña y las revisiones anteriores permanecen en el historial de Git. Comprueba la privacidad del repositorio antes de cada prueba.

Cada copia admite hasta **600 KiB**, 5000 canciones distintas, 256 listas y 256 galaxias de hasta 1000 canciones por galaxia. La suma de referencias en la órbita, los álbumes guardados, las listas y las galaxias no puede superar 10 000. Prueba el rechazo de archivos inválidos o demasiado grandes con datos locales ficticios. Documenta por separado las comprobaciones locales y las pruebas reales con autorización de GitHub.

### Probar la sincronización con sonexo.app

El servicio v1 de sonexo.app concede permisos de lectura de hasta 15 minutos. La sesión renovable requiere que la web anuncie `refresh_token_rotation: true` y cumpla el [protocolo de renovación](SESSION_PROTOCOL.md). El usuario autoriza el acceso en el navegador. No necesita configurar un cliente de Google ni descargar un JSON.

1. Abre **⋯ → Mi perfil** con conexión y un perfil que permita guardar cambios. Si el servicio no confirma compatibilidad, comprueba que puedes usar **Abrir sonexo.app** y la importación manual desde **⋯ → Ajustes → Órbita de sonexo.app → Traer mi órbita**.
2. Cuando el servicio confirme compatibilidad, pulsa **Continuar con Google** en **Mi perfil**. Comprueba los diez caracteres antes de autorizar la lectura en **www.sonexo.app**. Al volver, comprueba que se importa la música y se abre **Mi órbita**.
3. La app consulta los cambios cada 60 segundos con permiso vigente. En v1, verifica que no se ofrezca mantener la sesión y que el permiso temporal termine en 15 minutos como máximo. Verifica que añade canciones, Me gusta, guardados, álbumes y listas y conserva los mayores recuentos de escuchas y búsquedas. La sincronización no borra contenido local ni envía cambios a la web.
4. Prueba **Desconectar** desde **Mi perfil** y desde **Ajustes → Órbita de sonexo.app**. Comprueba también que la app deja de consultar si cambia la cuenta, se cierra la sesión, expira el permiso o se activa **Sin conexión**. Usa otro perfil local para probar otra cuenta. Cada perfil queda asociado a la primera cuenta sincronizada.
5. Con un servidor de pruebas compatible, marca **Mantener la sesión en este equipo** y autoriza de nuevo. Verifica la renovación antes de caducar, al reabrir el mismo perfil y tras reiniciar la app. Prueba con el llavero bloqueado y con el permiso revocado. Verifica que la app respete **Sin conexión** y que al desconectar en línea elimine la credencial del llavero y solicite la revocación.
6. Con sonexo.app ya conectado, comprueba que **Mi perfil** ofrece **Continuar con GitHub**. Después de vincular GitHub debe mostrar el usuario y **Biblioteca en GitHub**. Repite en orden inverso. Desconecta cada cuenta por separado y comprueba que la otra siga activa. Verifica que ninguna credencial de sonexo.app aparezca en la biblioteca de GitHub.

### Configurar la identidad local de Google en Ajustes (opcional)

La variable de repositorio `SONEXO_GOOGLE_DESKTOP_CLIENT_ID` es opcional. Los flujos pueden incorporar el ID público al compilar. Ese ID por sí solo no habilita el acceso local. **No incluyas el secreto de cliente ni el JSON en GitHub, en el ejecutable o en los paquetes.**

Para probar la vinculación local, abre **⋯ → Ajustes → Cuenta de Google → Usar cliente de escritorio local** y selecciona el JSON de un cliente OAuth de tipo **Aplicación de escritorio**. Debe contener `installed.client_id` y su correspondiente `installed.client_secret`. Al elegir el archivo válido se abre directamente el navegador del sistema. Autoriza la cuenta y comprueba que **Ajustes → Cuenta de Google** muestra el correo verificado. Como alternativa, define `SONEXO_YOUTUBE_CLIENT_ID` y `SONEXO_YOUTUBE_CLIENT_SECRET` en el entorno local al ejecutar la app para habilitar **Continuar con Google** en ese mismo panel.

Si perdiste el archivo y administras el proyecto, abre **No tengo el archivo JSON → Clientes de Google Cloud**. [Añade un secreto](https://support.google.com/cloud/answer/15549257?hl=es) al cliente de escritorio y descarga el JSON completo al crearlo. Si esa opción no está disponible, crea otro cliente de tipo **Aplicación de escritorio** en [Google Cloud](https://console.cloud.google.com/auth/clients). Descarga su JSON en ese momento y guárdalo en privado. Prueba la nueva configuración antes de retirar la anterior.

La [autorización de escritorio](https://developers.google.com/identity/protocols/oauth2/native-app) usa PKCE y solicita únicamente `openid email profile`. La suscripción de YouTube y la órbita web requieren sus propias sesiones. Para admitir cuentas externas, revisa la audiencia, la pantalla de consentimiento y los requisitos de verificación de Google.

## 3. Publicar una versión firmada

Para actualizar de la 0.5.19 a la 0.5.20, comprueba que `desktop/Cargo.toml` y la entrada `sonexo-native` de `desktop/Cargo.lock` indican `0.5.20`. Revisa las notas de `desktop/RELEASE_NOTES.txt` y confirma que los cambios están en `main`. En **Actions → Sonexo Native release → Run workflow**, elige `main` y escribe la etiqueta nueva, `v0.5.20`.

El flujo comprueba la versión, compila para Linux, Windows y macOS, espera la aprobación del entorno `sonexo-release` si la configuraste, firma el manifiesto de Linux y Windows y el de macOS y guarda los archivos públicos en `signed-release`. Si falla la publicación, abre la ejecución y elige **Re-run failed jobs** para reutilizar los archivos firmados. Si existe un borrador manual o una versión ya publicada, el flujo se detiene para proteger sus archivos.

Como alternativa puedes activar `SONEXO_SIGN_ON_TAG=true` en las variables del repositorio y subir una etiqueta nueva `vX.Y.Z` desde el commit de esa versión. Usa un solo método por versión. Antes de crear una etiqueta, comprueba que no exista en el servidor.

En **Actions**, comprueba que termina **Sonexo Native release**. En **Releases**, verifica que la versión estable incluye los paquetes, `Sonexo-channel.json`, `sonexo-update.json`, `Sonexo.exe` y `sonexo-native`. El flujo de **Packages** guarda una copia de los archivos portátiles de Linux y Windows. La aplicación obtiene las actualizaciones desde Releases. Una publicación manual que solo tenga ZIP y TAR no activa el botón.

## 4. Publicar los próximos cambios

Cambia la versión de `sonexo-native` en `desktop/Cargo.toml` y en la entrada del mismo nombre de `desktop/Cargo.lock`. Por ejemplo, para pasar de 0.5.19 a 0.5.20, usa `0.5.20` en ambos. Las novedades opcionales van en `desktop/RELEASE_NOTES.txt`, en UTF-8 y hasta 1500 bytes.

Repite el paso 3 con la etiqueta nueva, por ejemplo `v0.5.20`. Cada publicación requiere una etiqueta nueva. Sincronizar el fork con la web no publica una actualización de escritorio.

## 5. Probar el botón Actualizar

Si tienes la 0.4.0 sin canal, cierra la app y sustituye el ejecutable por el de la 0.4.1 una vez. Usa una carpeta donde puedas escribir.

El paquete inicial de la 0.4.1 consulta exclusivamente el repositorio público `Ludwiing/sonexo-native` al iniciar la configuración. Comprueba el nombre y el identificador de la cuenta del propietario por HTTPS, descarga `Sonexo-channel.json` y verifica la firma de `sonexo-update.json` antes de fijar la clave. Esa primera comprobación depende del control de la cuenta y del repositorio en GitHub. Las versiones generadas por el flujo llevan la clave incorporada. Para otro repositorio, distribuye desde el principio una compilación con el canal incorporado.

En Linux o Windows, cuando la 0.5.20 sea la última versión estable firmada de **Releases**, abre la 0.5.19 en una carpeta con permiso de escritura. Desactiva **Sin conexión** y pulsa **⋯ → Actualizaciones → Buscar actualizaciones**. La app comprueba la firma del manifiesto. Al pulsar **Actualizar**, descarga el ejecutable de tu sistema, verifica su integridad y ejecuta `--self-test`. Conserva una copia del ejecutable anterior en la misma carpeta y se reinicia. Comprueba que **Actualizaciones** muestra la versión 0.5.20 y que la biblioteca y los ajustes se conservan.

Si usabas un perfil cifrado, vuelve a abrirlo tras el reinicio. Para sincronizar la órbita se requiere un servicio compatible y autorización desde **Mi perfil**.

En macOS, comprueba que **⋯ → Actualizaciones → Buscar actualizaciones** detecte el ZIP para Apple silicon de una versión estable superior. Desde la 0.5.0 no se compila para Mac con Intel. Si la versión publicada trae `sonexo-update-macos.json`, una app 0.5.6 o posterior muestra **Actualizar y reiniciar**: descarga el ZIP, comprueba la firma del manifiesto, el tamaño, el SHA-256, la firma de código, la versión y `--self-test`, reemplaza Sonexo.app y se reinicia. Como la descarga la hace Sonexo, macOS no la marca en cuarentena y Gatekeeper no la bloquea. Sonexo.app debe estar en una carpeta con permiso de escritura. Las versiones anteriores muestran **Descargar ZIP en el navegador**: descomprime el ZIP, cierra Sonexo y sustituye Sonexo.app completa en Aplicaciones. Para una instalación nueva sin el aviso de Gatekeeper, usa en la Terminal `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash`. El instalador comprueba el ZIP con `SHA256SUMS.txt` y la firma de código antes de reemplazar la app.
