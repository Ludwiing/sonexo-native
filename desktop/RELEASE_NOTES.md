## Sonexo Native 0.5.2

Windows and Linux x64 update from 0.4.x and 0.5.x with **⋯ → Updates**. On a Mac with Apple silicon, **⋯ → Updates** finds the new ZIP; unzip it and replace the whole Sonexo.app. `Sonexo-Native-0.5.2-macOS-Universal.zip` is the same Apple silicon build under the name 0.4.x looks for. Intel Macs are not supported: keep 0.4.12 on them.

### Listening
- **One YouTube player again.** The YouTube crossfade from 0.5.1 is removed. It showed two players side by side and could leave both paused. YouTube songs change one at a time, and the Affinity Loop merge animation, where the current cover swallows the next one, plays in full during the last three seconds. Apple previews and linked local files still crossfade.
- Without an Art Track, YouTube Music shows the official video, as YouTube requires a visible player.

### Navigation
- **The black-hole flight from sonexo.app.** Picking another song or album in search, and returning to My Orbit from a shared orbit, use the web's return flight: the planets of the map you leave spiral into a black hole, the ship crosses it and the new map appears around the new song while the music keeps playing. **Skip ›** ends it; reduced motion turns it off.

The macOS build uses an ad hoc signature without Apple notarization. Gatekeeper may block it until you allow it in System Settings.
