# Publicar Sonexo Native desde tu fork

Configura el canal una vez. A partir de ahí, cada nueva versión que publiques aparecerá en la app y tus usuarios podrán pulsar **Actualizar**.

## 1. Preparar el fork

Si tu fork ya contiene `desktop/Cargo.toml` y `.github/workflows/release.yml`, basta con clonarlo y revisar **Actions** en el apartado 4 de este paso.

1. Abre [Crear un fork de sr3m/sonexo](https://github.com/sr3m/sonexo/fork). Elige tu cuenta y, si quieres, el nombre `sonexo-native`. Usaremos `Ludwiing/sonexo-native` como ejemplo. Sustitúyelo en todos los comandos por tu repositorio público real.
2. Con Git autenticado, clona **tu fork** y verifica que `origin` apunta a tu cuenta.

```sh
git clone https://github.com/Ludwiing/sonexo-native.git sonexo-fork
cd sonexo-fork
git remote -v
```

3. Extrae `Sonexo-Native-0.4.1-Rust.zip` aparte. Desde la carpeta extraída `sonexo-native`, copia `desktop/` y `.github/workflows/release.yml` a la raíz de `sonexo-fork`. Activa la vista de archivos ocultos para ver `.github`. Conserva los archivos de la web y sus flujos. Si hay archivos con el mismo nombre, revisa las diferencias antes de integrarlos.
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

## 3. Publicar la primera versión

Vuelve a la terminal de `sonexo-fork` y revisa los archivos preparados y la disponibilidad de la etiqueta.

```sh
git add desktop .github/workflows/release.yml
git status
git ls-remote --tags origin refs/tags/v0.4.1
```

Si los archivos ya están en la rama remota y no hay cambios pendientes, omite los comandos de commit y push de la rama. Si el último comando devuelve una referencia, conserva esa etiqueta y elige una versión superior libre siguiendo el paso 4. Si termina correctamente sin mostrar referencias, publica la 0.4.1.

```sh
git commit -m "Sonexo Native 0.4.1"
git push -u origin HEAD
git tag v0.4.1
git push origin v0.4.1
```

En **Actions**, comprueba que termina el flujo **Sonexo Native release**. En **Releases** de tu fork, verifica que la versión estable más reciente contiene los paquetes, `Sonexo-channel.json`, `sonexo-update.json`, `Sonexo.exe` y `sonexo-native`.

## 4. Publicar los próximos cambios

Cambia la versión de `sonexo-native` en `desktop/Cargo.toml` y en la entrada del mismo nombre de `desktop/Cargo.lock`. Por ejemplo, para pasar de 0.4.1 a 0.4.2, usa `0.4.2` en ambos. Las novedades opcionales van en `desktop/RELEASE_NOTES.txt`, en UTF-8 y hasta 1500 bytes.

Repite el paso 3 sustituyendo `0.4.1` por `0.4.2` en todos los comandos. Cada publicación requiere una etiqueta nueva. Sincronizar el fork con la web no publica una actualización de escritorio.

## 5. Probar el botón Actualizar

Si tienes la 0.4.0 sin canal, cierra la app y sustituye el ejecutable por el de la 0.4.1 una vez. Usa una carpeta donde puedas escribir.

El paquete inicial de la 0.4.1 consulta exclusivamente el repositorio público `Ludwiing/sonexo-native` al iniciar la configuración. Comprueba el nombre y el identificador de la cuenta del propietario por HTTPS, descarga `Sonexo-channel.json` y verifica la firma de `sonexo-update.json` antes de fijar la clave. Esa primera comprobación depende del control de la cuenta y del repositorio en GitHub. Las versiones generadas por el flujo llevan la clave incorporada. Para otro repositorio, distribuye desde el principio una compilación con el canal incorporado.

Con la 0.4.2 publicada, abre la 0.4.1 en una carpeta con permiso de escritura y desactiva **Sin conexión**. La app comprueba la firma del manifiesto. Al pulsar **Actualizar**, descarga el ejecutable de tu sistema, verifica su integridad y ejecuta `--self-test`. Conserva una copia del ejecutable anterior en la misma carpeta y se reinicia.

Si usabas un perfil cifrado, vuelve a abrirlo tras el reinicio. La actualización no sincroniza las órbitas de tu cuenta de Google.
