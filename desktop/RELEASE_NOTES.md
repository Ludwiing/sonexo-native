## Sonexo Native 0.5.10

Windows and Linux x64 update with **⋯ → Updates**. On a Mac with Apple silicon running 0.5.6 or later, **⋯ → Updates → Update and restart** installs it by itself. From older Mac versions, run `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash`.

### Planets stay on their orbits
- **The next song stays on its orbit.** It no longer drifts toward the center during the whole song, which took it off its orbit for minutes and back up whenever the queue changed. It only spirals in over the last eight seconds, reaching its closest point as the merge begins. Its quick action is hidden only while it moves.
- **My Orbit rings stay with their planets.** When a song moves to another ring, the gliding planet no longer resizes the drawn ring of its lane, and the rings move with the camera when My Orbit follows the playing song.

The macOS build uses an ad hoc signature without Apple notarization.
