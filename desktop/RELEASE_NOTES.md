## Sonexo Native 0.5.8

Windows and Linux x64 update with **⋯ → Updates**. On a Mac with Apple silicon running 0.5.6 or later, **⋯ → Updates → Update and restart** installs it by itself. From older Mac versions, run `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash`.

### Videos are found again
- **Direct YouTube search.** Sonexo reads YouTube's results page for each song, as the web's own server does, instead of asking www.sonexo.app first. That host can answer programs with a browser security check (HTTP 429), which the app reported as *Video not found* for every song. The Sonexo search remains a fallback, and when both fail the app reports a connection problem.
- **Guest credits in brackets** such as *Another One (Chris Brown) | Elevation Worship* are recognized.

Checked against YouTube with songs by Loathe, Elevation Worship, Spiritbox and Tame Impala.

The macOS build uses an ad hoc signature without Apple notarization.
