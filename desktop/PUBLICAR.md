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

### Configurar Google en las próximas compilaciones

Para que las instalaciones compartan el botón de acceso, crea un cliente OAuth de tipo **Aplicación de escritorio** en [Google Cloud](https://console.cloud.google.com/auth/clients). Para admitir cuentas de otras personas, configura una audiencia externa. Revisa la pantalla de consentimiento y los requisitos de verificación antes de distribuir la aplicación.

En **Settings → Secrets and variables → Actions → Variables → New repository variable**, añade `SONEXO_GOOGLE_DESKTOP_CLIENT_ID` con el **ID público** del cliente. Los flujos de publicación lo incorporan al compilar. Para compilar localmente, define la misma variable antes de ejecutar Cargo o el script de macOS. No subas el JSON ni un secreto de cliente al repositorio ni los incluyas en los paquetes.

Antes de anunciar el acceso, prueba **⋯ → Cuenta de Google → Iniciar sesión con Google** hasta que aparezca el correo verificado. La [autorización de escritorio](https://developers.google.com/identity/protocols/oauth2/native-app) usa PKCE y el navegador del sistema. Comprueba que Google acepte el intercambio de código con el ID público de ese cliente. Si falta la variable, se puede seleccionar un JSON de escritorio local. Si Google exige más datos del cliente, el usuario puede seleccionar el archivo original con **Usar cliente de escritorio local** antes de iniciar sesión. La vinculación del perfil solicita únicamente `openid email profile`. La suscripción de YouTube y la órbita web requieren sus propias sesiones.

## 3. Publicar una versión firmada

En el fork `Ludwiing/sonexo-native` ya existe la etiqueta de la edición portátil 0.4.1. Comprueba que la versión de `desktop/Cargo.toml` coincide con la que quieres publicar y que todos los cambios se encuentran en `main`. En **Actions → Sonexo Native release → Run workflow**, elige `main` y escribe la etiqueta de la nueva versión, por ejemplo `v0.4.6`.

El flujo comprueba la versión, compila para Linux, Windows y macOS, firma el manifiesto de Linux y Windows y guarda los archivos públicos en `signed-release`. Si falla la publicación, abre la ejecución y elige **Re-run failed jobs** para reutilizar los archivos firmados. Si existe un borrador manual o una versión ya publicada, el flujo se detiene para proteger sus archivos.

Como alternativa puedes activar `SONEXO_SIGN_ON_TAG=true` en las variables del repositorio y subir una etiqueta nueva `vX.Y.Z` desde el commit de esa versión. Usa un solo método por versión. Antes de crear una etiqueta, comprueba que no exista en el servidor.

En **Actions**, comprueba que termina **Sonexo Native release**. En **Releases**, verifica que la versión estable incluye los paquetes, `Sonexo-channel.json`, `sonexo-update.json`, `Sonexo.exe` y `sonexo-native`. El flujo de **Packages** guarda una copia de los archivos portátiles de Linux y Windows. La aplicación obtiene las actualizaciones desde Releases. Una publicación manual que solo tenga ZIP y TAR no activa el botón.

## 4. Publicar los próximos cambios

Cambia la versión de `sonexo-native` en `desktop/Cargo.toml` y en la entrada del mismo nombre de `desktop/Cargo.lock`. Por ejemplo, para pasar de 0.4.6 a 0.4.7, usa `0.4.7` en ambos. Las novedades opcionales van en `desktop/RELEASE_NOTES.txt`, en UTF-8 y hasta 1500 bytes.

Repite el paso 3 sustituyendo `0.4.6` por `0.4.7` en todos los comandos. Cada publicación requiere una etiqueta nueva. Sincronizar el fork con la web no publica una actualización de escritorio.

## 5. Probar el botón Actualizar

Si tienes la 0.4.0 sin canal, cierra la app y sustituye el ejecutable por el de la 0.4.1 una vez. Usa una carpeta donde puedas escribir.

El paquete inicial de la 0.4.1 consulta exclusivamente el repositorio público `Ludwiing/sonexo-native` al iniciar la configuración. Comprueba el nombre y el identificador de la cuenta del propietario por HTTPS, descarga `Sonexo-channel.json` y verifica la firma de `sonexo-update.json` antes de fijar la clave. Esa primera comprobación depende del control de la cuenta y del repositorio en GitHub. Las versiones generadas por el flujo llevan la clave incorporada. Para otro repositorio, distribuye desde el principio una compilación con el canal incorporado.

Para probar el salto a la 0.4.6 cuando esté firmada y publicada, abre la 0.4.5 en una carpeta con permiso de escritura y desactiva **Sin conexión**. La app comprueba la firma del manifiesto. Al pulsar **Actualizar**, descarga el ejecutable de tu sistema, verifica su integridad y ejecuta `--self-test`. Conserva una copia del ejecutable anterior en la misma carpeta y se reinicia.

Si usabas un perfil cifrado, vuelve a abrirlo tras el reinicio. La actualización no sincroniza las órbitas de tu cuenta de Google.

En macOS, comprueba que **⋯ → Actualizaciones → Buscar actualizaciones** detecte el ZIP Universal de una versión estable superior. **Descargar ZIP en el navegador** abre el archivo de GitHub. Descomprime el ZIP, cierra Sonexo y sustituye Sonexo.app completa en Aplicaciones. La firma ad hoc de esta prueba carece de notarización de Apple y Gatekeeper podría impedir la apertura.
