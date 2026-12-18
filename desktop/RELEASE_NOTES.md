## Sonexo Native 0.5.7

Windows and Linux x64 update from 0.4.x and 0.5.x with **⋯ → Updates**. On a Mac with Apple silicon running 0.5.6, **⋯ → Updates → Update and restart** installs this version by itself. From older Mac versions, run `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash`. Intel Macs are not supported.

### Listening
- **Every song plays its YouTube video.** The embedded player always plays the YouTube video. YouTube Music and its cover-art mode are gone from **Play in Sonexo**, and a saved YouTube Music choice plays the video.
- **More videos are found.** When no studio video matches, Sonexo accepts the artist's own live video, then, like the web, a video whose title names the song and whose title or channel names the artist. Covers, remixes, karaoke and reactions are still skipped.
- **Connection problems are not "video not found".** A failed search is retried once and then reported as a connection problem.

### Animation
- **The planet is swallowed while the song fades.** The next album merges into the center over the same four seconds as the YouTube fade-out and finishes when the song ends.
- **The black-hole flight fills the window**, behind the player too.

The macOS build uses an ad hoc signature without Apple notarization.
