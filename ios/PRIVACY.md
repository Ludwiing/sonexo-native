# iSonexo privacy

iSonexo stores imported audio, saved songs, playlists, play counts, recent listening, settings and saved maps on the device. iOS file sharing and backup settings apply. Remove imported recordings in Files. Deleting the app removes its local documents. Keychain items, other devices, shared links and remote backups can remain.

iSonexo has no advertising or analytics SDK. Every online service can receive normal connection information such as your IP address. The app does not upload your audio files for matching, lyrics or library sync.

## Catalog, playback and sharing

- **Apple** serves catalog artwork and preview audio. Selecting a preview sends an album identifier or song title and artist. Explicit iTunes searches send your query or the album identifier. Opening Apple Music hands the selected link to the system. See [Apple’s privacy policy](https://www.apple.com/legal/privacy/).
- **YouTube** receives the selected video ID, app identifier and connection data when you approve the embedded player. It uses a nonpersistent WebKit session. Closing the player stops video. You can decline playback or end the session by quitting the app. The [YouTube Terms of Service](https://www.youtube.com/t/terms) and [Google Privacy Policy](https://policies.google.com/privacy) apply.
- **External searches** from the playback menu open Apple Music, Spotify, YouTube or YouTube Music with the track artist and title. Selecting a YouTube source can open an external search when the current song has no embedded video.
- **LRCLIB** receives song titles, available artist names and the app version after you choose **Permitir esta sesión**. While the lyrics panel is open, new songs can trigger lookups, including titles derived from local filenames. Close the panel to stop further lookups.
- **Sonexo** serves the global chart. When you approve a public YouTube playlist lookup, sonexo.app receives the list ID and, for a mix, the starting video ID. Text and file lists are parsed locally.
- **Map links** can expose track titles, artists, albums and connections to anyone who receives them. A full link carries its data in the URL fragment. Creating a short link sends the full link to is.gd after confirmation. Opening short links can query is.gd or sonexo.app. Check the preview before sharing a poster or silent video, or displaying your map on another screen.

## Optional accounts

**Sonexo Web** opens the web sign-in in Safari and requests read-only `orbit.read` access. A temporary listener on this device receives the authorization callback. iSonexo can merge saved music, play counts and playlists into your local library. Optional automatic reads run about once a minute while the app is active. A remembered session stores its refresh token in the device Keychain if the service supports renewal. **Desconectar** removes the local session and requests revocation. Music already imported stays on the device.

**GitHub** uses device authorization and stores session tokens in the device Keychain. The app checks your account and accesses the selected backup destination. A merge can include saved track metadata, playlists, galaxies and music imported from Sonexo Web. It excludes local recordings, file paths and local listening history. Existing Desktop activity in the remote backup can be retained. Preference transfers require a separate action and include the player choice, autoplay, artist filter and affinity weights.

- The default secret Gist stores an encrypted backup. Treat the library pairing code as a private key. Keep a copy somewhere safe and use it only on devices you trust.
- A personal private repository stores ordinary JSON. Anyone with repository read access can read the backup and earlier revisions.
- Optional automatic synchronization merges music when the app resumes. Turn it off in the GitHub panel. **Cerrar sesión** removes the local GitHub session and retains the library key in the device Keychain. Manage app authorization and remote copies separately on GitHub.

**Local Google identity** uses a registered iOS OAuth client and a system authentication session. Only your verified email and display name can be retained locally in Keychain after you approve. Tokens are temporary. Remove the local identity from the Google panel.

**Spotify Connect** requests permission to view and control playback through Spotify. A separate approval is required for creating a private playlist. Tokens are held in memory. The app stores the public client ID on the device.

**Portable profiles and TV**. Exported profile snapshots use a password and are separate from the working library. Anyone with the file and password can read the included music metadata. A .sonexo map file is plain JSON. The TV connection sends the approved song map and playback progress through the Sonexo relay using the pairing code. The code must stay private. TV mode excludes local files and sends no audio.

## Updates and installation

With online queries enabled, the app checks the public release feed on raw.githubusercontent.com when it becomes active, normally once every 12 hours. A failed request can retry on a later activation after 15 minutes. The request uses a fixed feed URL and includes no library or account data. Use the manual update panel under **Más → Actualizaciones** to disable automatic checks.

Unless disabled, an automatic check can stage a newer build in the cache over an unconstrained, unmetered connection. The app verifies its size and SHA-256. Choosing **Actualizar con BariStore** can download the package when it is not cached. The app passes the public source URL and bundle identifier to a-Shell for BariStore. Your chosen installer handles signing, Apple provisioning and installation. Signature renewal is separate.

For support, visit the [project](https://github.com/Ludwiing/sonexo-native). Never post credentials, device pairing files, certificates, authorization codes or library keys in an issue.
