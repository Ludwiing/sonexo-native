## Sonexo Native 0.5.0

Windows and Linux x64 update from 0.4.x with **⋯ → Updates**. macOS is now built for Apple silicon only. On a Mac, **⋯ → Updates** finds the new ZIP, also from 0.4.x. Unzip it and replace the whole Sonexo.app. `Sonexo-Native-0.5.0-macOS-Universal.zip` is the same Apple silicon build under the name 0.4.x looks for. Intel Macs are no longer supported: keep 0.4.12 on them.

### Your GitHub account
- **⋯ → My profile** shows your GitHub avatar, name and username instead of **Sign in**.
- Sonexo remembers the session in the system keychain (Windows Credential Manager, macOS Keychain or the Linux Secret Service) and renews it on its own.
- Galaxies, playlists, saved songs and albums, likes, My Orbit counts and playback preferences sync automatically with your private repository. Removals and **Clear counts** apply on every computer.
- **Sign out** forgets the session on this computer. **Delete my GitHub data** removes Sonexo's files from the repository.

### Listening
- YouTube Music shows the album cover for more songs, including remastered editions, featured artists and the lead artist's Topic channel. Live, remix, acoustic and sped-up versions never replace the original.
- Paste a Spotify song link in search to open that song. With Spotify Connect, Affinity Loop skips songs Spotify cannot match instead of stopping.

### Library and navigation
- Remove playlists and galaxies from **My library**.
- Create a named playlist from your last 5, 10, 20 or 50 plays.
- **More options** lists **Adjust affinity** after **Saved** and adds the **Sonexo guide**.

### Linux, updates and security
- Links open in more Linux browsers, with `xdg-open` as a fallback.
- Self-updates keep the program's read and execute permissions.
- The Linux player accepts events only from its own page.
- The release signer is built inside the signing job with four locked dependencies.

The macOS build uses an ad hoc signature without Apple notarization. Gatekeeper may block it until you allow it in System Settings.
