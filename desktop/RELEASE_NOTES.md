## Sonexo Native 0.5.9

Windows and Linux x64 update with **⋯ → Updates**. On a Mac with Apple silicon running 0.5.6 or later, **⋯ → Updates → Update and restart** installs it by itself. From older Mac versions, run `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash`.

### Animation
- **The planet is swallowed as the music changes.** A YouTube song no longer finishes the merge at its end and then waits, merged, for the next video. Sonexo measures how long the next queued video takes to start after each automatic change (never after a stop, an error or a manual pick) and spreads the last part of the merge across that gap, so it completes as the next song starts. This replaces the fade-length window from 0.5.7.
- **Planets never step back along their path.** A late YouTube position report, a pause or buffering no longer moves the merging planet back; only a seek back does.

The macOS build uses an ad hoc signature without Apple notarization.
