# Sonexo Native 0.5.22

**Song recognition and affinity** · See the [matching guide](../docs/native-matching.md) for recording identity, limited data, temporary queues and shared orbits. Use `cargo run --locked --features isolated-preview` for a separate test library. Normal builds use the existing library.

Independent desktop implementation of [sr3m/sonexo](https://github.com/sr3m/sonexo), targeting the 1.1.3 feature set. The interface, scene projection, application logic and service clients use Rust. Eframe and egui draw the desktop UI through OpenGL. Only the visible YouTube panel uses WebView2 or WebKit and a small JavaScript adapter for the official IFrame Player API. OAuth consent uses the system browser and a temporary loopback callback. Optional FFmpeg handles video encoding.

See [LEEME.txt](LEEME.txt) for the Spanish quick start. This build is independent of the upstream maintainer. It contains no commercial recordings.

## What's new in 0.5.22

- When you search for “The Summoning” by Sleep Token, the store may list only **Metal**. Sonexo now connects it to songs in related subgenres such as metalcore and progressive metal.
- With **Affinity Loop** (∞) and **Different artist** on, Sonexo can continue from the new map. It checks your language filter and skips recently played recordings. Songs you add with **Play Next** still come first.
- A shared genre alone counts as **Limited data** and cannot earn a star.

## What's new in 0.5.21

- Press **Play** on a planet or open its song and press **Play** in the center. With **Affinity Loop** (∞) on, Sonexo immediately picks the next song using the new song’s connections.
- Sonexo drops the remaining tracks from the previous album or playlist. Songs you added with **Play Next** still come first. Exploring the map or pausing playback keeps the queue intact. When you visit a shared orbit, recommendations stay within that orbit.
- Switching **Different artist** on or off immediately updates the recommendation in **Next**. When enabled, it skips songs that share an artist with the current track, including collaborators Sonexo can identify. Changes to weights or language still require **Apply**.
- The filter respects **Play** and **Play Next**. With ∞ off, albums and playlists keep their original order.

## What's new in 0.5.20

- Click **Play** on a song cover in Search to open its map and hear the song. With **Affinity Loop** enabled, Sonexo now chooses the next song from that new map's connections.
- Opening the title and pressing **Play** in the center works the same way. The rest of the previous album or playlist drops out of the queue. Tracks you explicitly queued with **Play Next** keep their priority.
- You can still explore a result by clicking its title without interrupting playback. Sonexo remembers if you turned off ∞.

## What's new in 0.5.19

- The surrounding covers and their connections stay visible as the next song reaches the center of the map.
- **Songs** and **My Orbit** keep turning when you hover, zoom or pause the music. To stop the motion, use the pause button in My Orbit or turn on **Reduce motion** in Settings.
- If YouTube blocks a video before playback, Sonexo tries other uploads of the same recording when available. Both YouTube modes can then use a linked local file or a labeled Apple preview. Your saved video link stays unchanged.

## What's new in 0.5.18

- Open **My Orbit → Songs** and zoom out to 33%. Up to five more turns of linked songs and their moons appear around the original collection. The number of turns depends on the available recordings, the active affinity settings and the 120-song discovery budget. The collection count still refers to your own songs.
- In **Songs**, zoom out past the first outer ring. With enough comparable recordings the map reaches level **N 13**. At most seven consecutive rings remain visible around the center at that distance. The gold shortcut keeps the best direct match within reach.
- Hover over a distant song. The first percentage compares it with the center. The second compares it with its parent on the branch. A strong branch can have a weak match to the center. **Next in Affinity Loop** explicitly queues the song. Zoom alone leaves the queue, saved music and loop rankings alone.
- The Rust layout adapts [orbit-layout.js](https://github.com/sr3m/sonexo/blob/3b022acc54d4b077f9185775441b8ddc334913b8/src/features/account/orbit-layout.js), the web song map and their projection rules. The installed catalog and available artwork can differ from the website.

## What's new in 0.5.17

- Search combines local and provider results, checks artists, guests and recording editions, and keeps manual video choices. The embedded player can try compatible alternatives after a pre-playback rejection.
- **Limited data** identifies estimates based on insufficient independent information. A repeated store category cannot earn a star by itself. Compare still exposes the catalog calculation.
- Affinity Loop separates display order from match quality. Manual queue entries keep priority. Opening an invitation preserves personal weights.
- Review a public My Orbit snapshot before sharing. Prepare temporary YouTube queues and use keyboard controls on the local TV mirror. Existing animation settings are unchanged.

## What's new in 0.5.16

- **⋯ → My profile** keeps **Continue with GitHub** available when you link sonexo.app. If GitHub is already connected, look for your username and **GitHub library**. You can [sync your music and native galaxies](#sync-your-library-with-github) independently of web imports. Signing out of one service leaves the other connected.
- **Read-only web imports** can resume after you reopen the same local profile. This requires a new approval, your consent to remember the session and [server support for rotating refresh tokens](SESSION_PROTOCOL.md). The current v1 service grants up to 15 minutes per approval. [Pairing instructions](#my-profile-and-private-orbit-sync).

## What's new in 0.5.15

This build includes the browser pairing code, the Connections drawer and both embedded YouTube options. It keeps the existing profile and checks the original publisher's signed updates.

- **More → My profile** shows your GitHub identity and the Sonexo permission controls above your library. When only Sonexo is connected, library cards are available without an additional sign-in. With both providers connected, My Orbit uses one local library. Sonexo exports music and activity with Google consent. The desktop API does not export web galaxy layouts. The independent GitHub sync supports saved native galaxies and can include the music you import from Sonexo.
- **Connections** opens at the right. Select a theme, cover shape and affinity preset, or edit the eight weights manually. Apply your changes to refresh the map.
- **Playback** remembers YouTube or YouTube Music. Music mode prefers an Art Track. If the video is unavailable it tries the linked file and then an Apple preview. Limits and transport failures remain distinct from a missing recording.

## What's new in 0.5.14

- **The video really keeps playing with the lyrics open.** 0.5.13 left the player uncovered, but the frame update still hid the embedded video whenever any panel was open, so YouTube paused it. The lyrics now keep it shown and playing.
- **Open lyrics follow the music.** When the next song starts with the lyrics open, they switch to it, as in Apple Music.

## What's new in 0.5.13

- **The video keeps playing with the lyrics open.** The lyrics sheet now sits above the YouTube player instead of covering it, so the video stays visible and keeps playing while the lyrics follow it. YouTube pauses a covered player, so the other panels still pause it. Space plays and pauses with the lyrics open too.

## What's new in 0.5.12

- **The song map moves like sonexo.app.** Rings stay round and centered while each neighbor sways at its own rhythm, at the web's pace and tilt. Over each song the map pulls back to reveal one evenly spaced outer ring of related songs and returns by the end. The orbit keeps turning through song changes, new planets fade in one after another, one or two first-ring orbits cross the center as on the web, records passing below the center song go behind its buttons instead of being pushed off their orbit, and playing a neighbor from its cover no longer moves the camera.
- **Swallowing keeps the map.** While the next album merges into the center, the other planets, links and names stay visible, and the merge ends with the song.
- **Lyrics sung along like Apple Music.** With LRCLIB's synced lyrics, the line being sung is large and bright, the others are dimmed, the text scrolls to keep it in view, instrumental gaps show pulsing dots and clicking a line seeks to it. Lyrics without timings are shown as before.
- **My Orbit moves like sonexo.app's Songs orbit.** Each song turns on its own radius around the Sun, which now sits at the center of the orbit, and all songs turn counter-clockwise at one shared pace, each with a slow sway of its own, on the same warped disk as the song map. The shared lane rings are gone. As on the web, a faint gold arm spirals from the Sun to every song, affinity bonds are blue elliptical arcs (hovering a song shows every bond it has, not only its two strongest), golden lights travel along the arms of the first four songs, and each song's small moons circle it on a tilted ring. The title clears the ring, above the song when it is above the Sun; past the first eight songs, titles appear from 110% zoom, on hover or while the song plays. While a song plays in 3D, the disk slowly turns, shears and rocks up to 35°. Reduced motion stops the lights and the camera.
- **Short share links.** **Publish and copy link** now gives a short link such as `https://is.gd/IbKktI` that opens the same map on sonexo.app. www.sonexo.app answers programs with a browser check, so the app cannot store the map there; it shortens the self-contained link with the public is.gd service instead, which accepts links up to 5,000 characters (a full map is about 4,000). Pasting an is.gd link in Sonexo opens the map too. Without a connection, or for a longer link, the long link is used.
- **Opens with a random song of the season, as sonexo.app does.** Sonexo now always opens with a random song from the day's global chart, which in December carries its holiday songs, rotating without repeats. Before, a library with liked or saved songs made it open with one of them or a related song, often with very few planets around it.

## What's new in 0.5.11

- **The song map moves like sonexo.app again.** As on the web, the next song in the queue drifts toward the center over the whole song and, while it is swallowed, the other planets, links and names fade out before the next song's map appears. This undoes the song-map change from 0.5.10. The My Orbit ring fix from 0.5.10 stays.

## What's new in 0.5.10

- **Planets stay on their orbits.** The next song in the queue no longer drifts toward the center during the whole song, which took it off its orbit for minutes and back up whenever the queue changed. It stays on its orbit and only spirals in over the last eight seconds, reaching its closest point as the merge begins. Its quick action is hidden only while it moves.
- **Rings stay where the planets are in My Orbit.** When a song moves to another ring, its gliding planet no longer resizes the drawn ring of its lane, which for about a second left the other planets of that lane off their orbit.

## What's new in 0.5.9

- **The planet is swallowed as the music changes.** A YouTube song no longer finishes the merge at its end and then waits, merged, for the next video. The merge spans the end of the song and the next video's start-up, which Sonexo measures on each change, so it completes as the next song starts.
- **Planets never step back along their path.** A late YouTube position report, a pause or buffering no longer moves the merging planet back; only a seek back does.

## What's new in 0.5.8

- **Videos are found again.** Sonexo now searches YouTube's results page directly, as the web's own server does, instead of asking www.sonexo.app first. That host can answer programs with a browser security check, which the app reported as *Video not found* for every song. The Sonexo search is still tried as a fallback. Titles such as *Another One (Chris Brown) | Elevation Worship*, with the guest in brackets, are now recognized. Checked against YouTube with Loathe, Elevation Worship, Spiritbox and Tame Impala songs.

## What's new in 0.5.7

- **Every song plays its YouTube video.** The embedded player always plays the YouTube video; YouTube Music and its cover-art mode are gone from **Play in Sonexo**, and a saved YouTube Music choice now plays the video. When no studio video matches, Sonexo accepts the artist's own live video, then, like the web, a video whose title names the song and whose title or channel names the artist. Covers, remixes, karaoke and reactions are still skipped. A failed search is retried once and reported as a connection problem instead of *Video not found*.
- **The planet is swallowed while the song fades.** When a YouTube song ends, the next album merges into the center over the same four seconds as the fade-out, and the merge finishes at the end instead of freezing while the next video loads.
- **The black-hole flight fills the window.** Its backdrop and streaks now cover the whole window, behind the player too; the hole stays centered on the map.

## What's new in 0.5.6

- **Macs stop asking whether Sonexo is safe.** Install it from the Terminal with `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash`. The script checks the ZIP against `SHA256SUMS.txt` and the app's code signature, then puts Sonexo.app in Applications. Files downloaded this way carry no quarantine mark, so macOS opens Sonexo without the *Apple could not verify* warning.
- **Mac updates install themselves.** From 0.5.6, **⋯ → Updates → Update and restart** downloads the next version, checks it against a separate signed macOS manifest, verifies the bundle, replaces Sonexo.app and restarts. Because Sonexo downloads it, Gatekeeper does not block the new version. Releases before 0.5.6 still update through the browser once.

## What's new in 0.5.5

- **Sync with nothing to set up, encrypted end to end.** Continue with GitHub is all it takes: Sonexo finds or creates a secret gist called *Sonexo Native library* and keeps your library there, with no repository or installation. Everything is sealed with AES-128-GCM before it leaves the computer, so not even someone with the gist's link can read it. The key stays in the system keychain. On each new computer, type the **link code** shown in **My profile → Link code** on a linked computer once. Accounts that already use a private repository keep it.
- **More songs find their video.** Sonexo now recognizes the way videos are usually titled on YouTube, such as *Trust In God (feat. Chris Brown) | Official Music Video | Elevation Worship* or *Artist & Guest - Song (Lyric Video)*, as long as the artist is credited in the title or owns the channel. Live takes, covers, remixes, reactions and videos with another guest are still skipped, so you no longer have to paste the link for songs that have an official video.

## What's new in 0.5.4

- **The black-hole flight for My Orbit.** Entering and leaving My Orbit now uses the same flight as a song picked in search: the planets you leave spiral into the black hole and the new map appears around the music. The title reads **Entering My Orbit** or **Leaving My Orbit**. **Skip ›** ends it; reduced motion turns it off.
- **Sync finds your library on a new computer.** When GitHub offers several private repositories, Sonexo selects the one that already holds your library from another computer, so its songs, likes, saved songs and My Orbit counts appear. Until a repository is chosen, My profile shows the repository picker instead of a **Sync** button that had nothing to sync with.

## What's new in 0.5.3

- **Smooth changes between YouTube songs.** There is still one official player and no overlap, but the song fades out over its last four seconds and, after a natural end, the next one fades in over 1.6 seconds, so the beat never stops on a hard cut. The next video is looked up ahead of time. The volume slider keeps your level, and a volume change in the YouTube controls is kept.
- **The whole black hole stays in view.** During the flight the hole and its disk stay centered and complete instead of filling the window.

## What's new in 0.5.2

- **No more double YouTube player.** The YouTube crossfade from 0.5.1 is gone. It showed two players side by side and could leave both paused. YouTube songs change one at a time again, and the Affinity Loop merge animation, where the next cover is swallowed by the current one, plays in full during the last three seconds. Real crossfades remain for Apple previews and linked local files.
- **The black-hole flight from sonexo.app.** Searching for another song or album, and returning to My Orbit from a shared orbit, now use the web’s return flight: the planets of the map you leave spiral into a black hole, the ship crosses it and the new map appears around the new song. The title reads **Traveling to another song** or **Returning to My Orbit**, **Skip ›** ends it and the music keeps playing. Reduced motion skips it.

## What's new in 0.5.1

- **Crossfade with YouTube, like Apple Music.** In the last five seconds a second official YouTube player opens beside the first and the volumes cross. Both stay fully visible at 200 px or more: a wide video is split in place, square frames double while blending. Choosing another song or an error cancels the crossfade.
- **Cover first in YouTube Music.** Without an Art Track, the catalog cover fills the large slot and the official player keeps its minimum 200 px frame beside it.
- **Smooth orbits.** In My Orbit, planets glide along their orbit when a play reorders the songs or a lane changes. Songs enter and leave the orbit the same way, spiralling in or out while they fade.
- **Black-hole jump.** Choosing another song or album in search flies the ship into a black hole and out next to the new planet, which it circles before landing. Playback is untouched; reduced motion skips it.
- **Links anyone can open.** **Publish and copy link** returns the short sonexo.app link, or a link that carries the orbit itself when sonexo.app refuses the publication or you are offline.
- **Web look.** Buttons use the web's pill shapes, story colors sit in one segmented control and every panel follows the Neon theme.
- **My profile like the web.** Below your GitHub account, My profile shows cards for **Music services** (with the current playback source) and **My Orbit**, **My Orbit activity**, **Saved songs** with a count, cards and **View all**, and **My galaxies** with a preview of each map. With the **Neon** theme, links, buttons, card outlines and galaxy links use the Neon accent.

## What's new in 0.5.0

- **Your GitHub account in My profile.** Like the web profile with Google, **⋯ → My profile** shows your GitHub avatar, name and `@username` instead of **Sign in**. Sonexo remembers the session in the system keychain (Windows Credential Manager, macOS Keychain or the Secret Service on Linux) and renews it without asking again. Without a keychain the session lasts until you quit. See [Sync your library with GitHub](#sync-your-library-with-github).
- **Automatic sync.** Galaxies, playlists, saved songs and albums, likes, My Orbit counts and playback preferences sync with your private repository in the background. Anything you remove on one computer is removed on the others, and **Clear counts** applies everywhere.
- **More cover art in YouTube Music mode.** Art Tracks with remaster or edition labels, featured artists or the lead artist's Topic channel now match, so the cover appears more often than the video. Live, remix, acoustic and sped-up versions never match. Found Art Tracks are reused for the rest of the session.
- **Closer to sonexo.app.**
  - **My library** can remove playlists and galaxies.
  - **History → Create from recently played** takes a title (default **My journey N**), the last 5, 10, 20 or 50 plays and shows how many songs are available.
  - **More options → Your music** lists **Adjust affinity** after **Saved**.
  - **More options → Sonexo guide** explains the map, My Orbit, Affinity Loop, 3D, search and the data sources for desktop.
  - **My profile** links the sonexo.app privacy notice.
- **Spotify.** Paste an `open.spotify.com/track/…` link or a `spotify:track:…` URI in search to open that song when it is in the catalog. With Spotify Connect, Affinity Loop skips a song Spotify cannot match exactly instead of stopping.
- **macOS for Apple silicon only.** The macOS package is now `Sonexo-Native-0.5.0-macOS-AppleSilicon.zip`. Intel Macs are no longer supported. Each release also carries the same arm64 ZIP under the older `-macOS-Universal.zip` name, so Apple silicon Macs on 0.4.x find the update in **⋯ → Updates**. On an Intel Mac, keep 0.4.12.

## What's new in 0.4.12

- **Linux video** defaults to shared memory in the WebKitGTK helper to avoid blank frames on X11 and XWayland. The helper requests a redraw when it first appears and after window changes. The orbit keeps its own graphics settings. If you hear audio and see a white player, click the source above the queue, open **Check the Linux player**, choose **Software** and click YouTube or YouTube Music again to restart the song. **System** restores the previous renderer selection. The choice is saved locally. The Linux player forwards events only from its own host page, so embedded frames and ads cannot report playback, end a song or skip the queue.
- **Album artwork** appears next to the title in addition to the visible YouTube player. Music mode now recognizes the catalog editions of Happy Xmas (War Is Over), Wonderful Christmastime, Blue Velvet and The Hellfire Club without a network lookup for the track ID. Playback still requires internet access. **YT Music · Video** indicates a fallback video.

## GitHub library in 0.4.11

**⋯ → My profile → GitHub library** lets you [back up your music and merge it on another computer](#back-up-your-library-to-github). You review each operation before confirming. Backups are manual and independent of sonexo.app, Google sign-in and YouTube playback.

## Playback changes in 0.4.10

- **YouTube Music · Cover art** looks for an Art Track on the artist’s Topic channel. When Sonexo finds a match, the official YouTube player appears in a square frame. Otherwise it shows the regular video in a wide frame and labels it **YT Music · Video**. Choose **YouTube · Video** to go straight to the video.
- **Affinity Loop (∞)** starts by default when you play a single song from either YouTube source with an empty queue. Click ∞ to turn it off. Sonexo remembers your choice. Playlists keep their order and stop at the end.
- Sonexo looks up the next track in advance and reuses the embedded player when the source stays the same. On the song map, a neighboring cover spirals toward the center as the current track ends. YouTube can still take time to load each track, so you may hear a pause.

Playback and [private orbit sync](#my-profile-and-private-orbit-sync) have separate sign-in requirements. The player does not inherit your browser’s Google account or YouTube Premium session.

## Shared orbits

- **Shared orbit flight** leaves the map you were viewing, accelerates through the star field and slows down around the host’s Sun. The planets are the recordings from the invitation.
- **Choose a planet** to fly to it immediately. A single click opens the song details. Double-click or choose Listen to start playback. Changing the selection redirects the rocket, even during buffering.
- **Best match** flies to a different song in the invitation. This also works across pages. The affinity loop keeps recommendations inside the shared map and honors your queue.
- **Skip** ends either flight immediately. **Back to My Orbit** takes you straight to your personal map. Invitations can include a host alias, cover positions and moon rings.

## Menu and personal map

- The three-dot menu opens a full-height side panel. Scroll down for **Playback**, **Updates** and **Settings**. Open **⋯ → Settings → Top 50** to see the chart.
- Use the gold icon at the top right to open **My Orbit**, even on a new profile. Switch between Albums, Songs, Genres and Artists without changing the queue. An empty map offers **My profile**, **Find music** and **View demo**.
- The updater checks Ludwiing/sonexo-native without asking users for a channel file. Only the publisher configures a signing key.
- Preview metadata lookups are shared across the player and catalog. A 429 response pauses requests to the affected service, keeps the queue in place and shows a retry timer. The player uses Retry-After when supplied and normally waits a minute if it is absent. The update also improves track matching across variations in featured artist credits.

## Listening with YouTube

1. Select a song and click the source name in the bottom bar, such as **Apple preview**. Alternatively, open **⋯ → Playback**.
2. Under **Play in Sonexo** choose **YouTube · Video** for a clip or **YouTube Music · Cover art** for an Art Track when available. The official YouTube player stays visible. If autoplay is blocked, press Play on the player. If a video is missing or YouTube rejects it before playback, Sonexo can try other matching videos, then a linked local recording or an Apple preview when available. A rejected manual link stays saved for later attempts. The next track returns to your selected service.
3. For a different recording, paste its YouTube or YouTube Music URL under **YouTube video → Use video**, then choose **YouTube · Video**. Availability depends on regional and embedding restrictions.
4. For your browser session, use **Open in another app → YouTube** or **YouTube Music**. **Browser account** lets you choose the account there. Select **Apple preview** or **Local file** and click **Play now** to switch back.

On Windows use the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download). The Windows release builds with MSVC and the static WebView2 loader. A separate GNU development build needs its matching loader DLL. macOS uses WKWebView.

Linux tries WebKitGTK 4.1, then 6.0 or a recent 4.0 with the required API. It also needs GStreamer with compatible playback codecs, and X11 or XWayland. On Arch or CachyOS the recommended packages are `webkit2gtk-4.1 gst-plugins-good gst-plugins-bad gst-libav`. On Niri 25.08+ install [xwayland-satellite](https://niri-wm.github.io/niri/Xwayland.html) and log out and back in if XWayland is missing. Run `./sonexo-native --sonexo-player-check` for a local component check or expand the Linux player check in the audio panel. The check does not stream music or install packages. Sonexo prefers X11 when an X display is available. Setting `SONEXO_NATIVE_WAYLAND=1` disables this feature while using native Wayland.

For external playback on Linux, optional [MPRIS](https://specifications.freedesktop.org/mpris/latest/Player_Interface.html) controls attach only to a single recognized browser reporting the exact HTTPS video URL. The app checks the media identity before sending pause, resume or supported seek commands. Other players, missing video IDs and ambiguous matches leave control with the browser. Opening a link alone does not increment play counts. Links open in the default browser when it is Firefox, Chromium, Chrome, Brave, Edge, Vivaldi, LibreWolf, Floorp, Zen, Waterfox, Opera, GNOME Web or Falkon, including their Flatpak builds. Otherwise Sonexo tries those browsers and then `xdg-open`, unless the registered default is a browser web app. The app does not download audio, inspect browser cookies, use a YouTube export token for playback or automatically open new tabs on video completion. The Google account chooser is independent of Sonexo orbit authorization.

## Orbit and playback

In **My Orbit**, each song circles the sun at its own distance. The songs turn together, each with a slight sway. Pausing the music leaves the map in motion. The camera adapts to the window and takes a slower, curved path to the playing track. Drag the map or zoom to take control. When you open a song's map, its cover travels from the position you selected to the center.

**Rocket flight** starts when you open a shared orbit. The small ring marks your selected song. The camera moves with the rocket as it leaves the old orbit, arcs toward the new planet and settles into a repeating ellipse. Dragging or zooming takes manual control of the camera. Use the map pause and speed buttons to control the flight independently of audio. **Settings → Reduce motion** skips the flight.

**Affinity Loop (∞)** shows the upcoming song in the **Next** row. When the center track is playing, the next song is a direct neighbor and the duration is known, its cover moves along a curved path and merges with the center cover during the final three seconds. For clips under 15 seconds, the merge uses the last fifth of the clip. The animation follows playback. Compatible local tracks and previews can crossfade after preloading. YouTube loads one recording at a time, fades it out over the last four seconds and fades the next song in.

**Dialogs and navigation** now use more of the window height and scroll when needed. Reopening Settings brings you back to account and update controls. Enable reduced motion to suppress camera tracking and the merge animation.

### macOS development build

[Build Sonexo.app](packaging/macos/README.md) · [GitHub Actions builds](https://github.com/Ludwiing/sonexo-native/actions/workflows/macos.yml)

The macOS 12+ package runs on Macs with Apple silicon only. Intel Macs are not supported from 0.5.0. The build uses an ad hoc signature, without an Apple Developer ID or notarization, so Gatekeeper blocks a copy downloaded in a browser. Install it from the Terminal instead:

```bash
curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash
```

The script works on Apple silicon only. It downloads the latest ZIP, checks it against the release's `SHA256SUMS.txt` and the bundle's code signature, quits a running Sonexo, replaces Sonexo.app in Applications (or `~/Applications` without write access) and opens it. Your library is stored separately and is kept. To open a copy downloaded in a browser instead, run `xattr -dr com.apple.quarantine /Applications/Sonexo.app` or use **System Settings → Privacy & Security → Open Anyway**.

From 0.5.6, **⋯ → Updates → Check for updates** offers **Update and restart** when the release carries a signed `sonexo-update-macos.json`. Sonexo checks that manifest with its built-in key, downloads the ZIP itself, compares its size and SHA-256, unpacks it with `ditto --noqtn`, verifies the code signature, the bundle version and `--self-test`, swaps Sonexo.app next to the old one and restarts. Sonexo.app must sit in a folder you can write to. Older releases fall back to **Download ZIP in browser**.

### Updating on Windows and Linux

From 0.4.1 use the steps below when a signed release is available. To upgrade manually, close Sonexo, extract the 0.5.0 package and replace the executable in your existing writable folder. Keep your library in its normal profile location. No uninstall is necessary.

1. Open **⋯ → Updates → Check for updates**. The initial package verifies the public GitHub repository Ludwiing/sonexo-native and its owner account ID over HTTPS before obtaining a first public signing key from the latest stable release. A valid manifest signature is required to save that key for future updates. Previously configured keys remain pinned. Packages from the supplied release workflow already embed their publishing key.
2. By default, the app checks the latest stable release at startup and every six hours. Data saver pauses automatic checks. Offline mode blocks update checks and downloads. You can also select **Check for updates** when online.
3. When a newer version is available, choose **What's new** to read its notes or click **Update** to install and restart. Leave the progress panel open. Finish active exports first and use a writable profile.

The app checks the Ed25519 signature of the release manifest. Only **Update** starts the executable download. The app verifies the size and SHA-256 digest for your platform, saves the library, runs a version-specific self-test on the staged executable and keeps a backup of the old program alongside it. Reopen encrypted profiles after restart. The updater replaces the executable only and keeps its read and execute permissions, so a shared Linux installation stays usable by other accounts. Group and other write access is never granted. Channel settings live in `updates.json` beside the local library.

[PUBLICAR.md](PUBLICAR.md) explains how to publish signed releases from your public GitHub fork. Keep the application under `desktop/` and the workflow under `.github/workflows/` at the repository root. Keep the private signing key out of the source tree and distribution packages. The workflow builds the signer from [`packaging/signer`](packaging/signer/Cargo.toml) inside the signing job, with four locked dependencies and no network, so app tests and build artifacts never run beside the key. Protect the `sonexo-release` environment with branch rules and required reviewers as described in PUBLICAR.md. Only a release with a higher version number triggers the update prompt.

## Sync your library with GitHub

After importing from sonexo.app, a newly connected GitHub account starts with automatic sync off. Verify your account and destination before clicking **Sync** once or enabling **GitHub library → Sync automatically**. Resuming the same account preserves the previous choice. If you already sync with GitHub, imported music may be included. When two devices receive the same absolute web play total, that total counts once. Increments above it can still be combined. The GitHub format stores a total without individual event IDs.

Sign in on each computer with **⋯ → My profile → Continue with GitHub**. If a sonexo.app approval is in progress, finish or cancel it to enable the GitHub controls. My profile then shows your account, **Sync**, **My Orbit**, **Music services**, **My Orbit activity → Clear counts** and **Sign out**, like the web profile.

- Without any repository, Sonexo keeps the library in a secret gist that it finds or creates on sign-in, sealed with AES-128-GCM. The key never leaves your computers: the first one creates it and shows it in **My profile → Link code**, and each new computer asks for that code once. Keep the code safe: without it and without your computers the gist cannot be opened.
- With a single eligible repository Sonexo selects it. With several, Sonexo looks for the one that already holds a Sonexo library, for example from another computer, and selects it. If none or more than one does, choose the repository right in **My profile** (or in **GitHub library**). Use the same repository on every computer. If the app has access to no repository, nothing has been synced from any computer yet: My profile then shows the one-time setup with **Create repository**, **Install on GitHub** and **Done, look again**.
- Sonexo checks for changes every 20 seconds and for other computers' changes every 5 minutes, and syncs right away after **Sync** or **Clear counts**. Syncing compares this computer, GitHub and the last synced copy, so removals and cleared counts are kept instead of coming back. Play counts from several computers add up.
- `sonexo-settings-v1.json` stores the playback source, Affinity Loop, the Different artist filter, volume and affinity weights. Renderer choice, linked files, offline mode and the Google identity stay on each computer. On the first sync on a computer, the account's preferences win.
- If the repository holds a file this version cannot read, automatic sync pauses and never overwrites it. **Sync now** retries.
- **Sign out** removes the session from this computer's keychain and keeps your music here and on GitHub. **Delete my GitHub data** removes both Sonexo files from the repository and signs you out. Earlier versions stay in Git history until you delete the repository. To revoke the app itself, use **Manage access**.
- The keychain holds the GitHub token and its refresh token. The library file only keeps your username, the chosen repository and the last synced copy.

## Back up your library to GitHub

The manual backup below stays available under **GitHub library → Manual backup**.

Use the same GitHub account on Linux, Windows and macOS. Set up the repository once per account. On another computer, skip straight to step 3 and use step 5 to restore. Keep Sonexo online and open a library that you can save.

1. On GitHub, create a **private** repository under your personal account, for example `my-sonexo-library`. Initialize it with a README so it has a default branch. Use a dedicated repository with no collaborators. Forks, organization repositories, archived repositories and the public Sonexo code repository are ineligible.
2. Open **⋯ → My profile → GitHub library → Install on GitHub**. Install the public [Sonexo Native Library](https://github.com/apps/sonexo-native-library/installations/new) GitHub App on your personal account. Choose **Only select repositories** and select just the private repository from step 1. Review **Contents → Read and write**. This permission covers all files in the selected repository. Keep the repository private.
3. Return to Sonexo, click **Continue with GitHub**, then **Copy code → Open GitHub**. Enter the code shown by Sonexo only at `github.com/login/device`. Confirm the account, app name and permissions. Keep the code private and leave the Sonexo panel open until GitHub responds. If the code expires, request another one.
4. Check the displayed GitHub username and select the repository. Click **Save backup**, review the location and counts, then choose **Create backup** or **Replace backup**. Wait for GitHub’s confirmation. Replacing the file omits any music found only in the previous backup. If another computer has newer music, restore and merge it first.
5. On the other computer, repeat step 3 with the same GitHub account. Select the same repository, click **Restore backup**, review the counts and choose **Merge into my library**. Sonexo keeps local items, adds missing music and keeps the higher play count per song. It appends missing songs to playlists with matching names. Restoring leaves the GitHub copy unchanged. Save again to upload the combined library.
6. Choose **Sign out** to remove the remembered session from this computer. **Manage access** opens GitHub’s installation settings. Sign in again after changing permissions. If an upload was interrupted or another device changed the file, check the backup again before retrying. Cancelling cannot undo an upload already sent.

### What the backup contains

Sonexo writes `sonexo-library-v1.json` at the root of the default branch. It includes your numeric GitHub ID, recording and album metadata, likes, saved items, play counts for orbit songs, named playlists and galaxies with track order and affinity data. A song enters the orbit through a like, a bookmark or at least 21 plays. Songs in playlists and galaxies can also appear in the file. Audio, local file paths, credentials, searches and listening history are excluded.

**Anyone with repository access can read the JSON and earlier versions in Git history.** Even a password-protected local profile exports this file without a password. Replacing or deleting the current file leaves earlier commits in history. Review playlist and galaxy names before uploading.

The JSON limit is **600 KiB (614,400 bytes)**, with up to 5,000 distinct tracks, 256 playlists, 256 galaxies and 1,000 tracks per galaxy. Orbit entries, album bookmarks and track appearances in playlists and galaxies count toward a combined limit of 10,000 references. Sonexo rejects oversized, invalid and wrong-account backups.

## Exploring My Orbit

Use **⋯ → Settings → Sonexo.app orbit → Import my orbit → View demo orbit** for the eight-song example. Opening the demo keeps the library intact. In My Orbit the central sun represents the listener, planets are personal tracks, and moons are recommendations. The upper pause and speed controls affect motion independently of the audio transport. Click a song to inspect it, then click again to explore. Use the speed control to slow the scene. The cube switches projection. Large orbits use up to 24 planets per page.

The motion study draws on [Anatomy](https://github.com/wheresryan22/anatomy) and Sonexo's own solar layout. Projection, hit testing and paths use the same evolving angles in Rust. An integrated clock eases the angular speed. The model includes inclined satellite planes, perspective scaling, depth ordering, directional edge lighting, a procedural solar texture, plasma and a reduced motion option. No external animation player or script is required.

### My profile and private orbit sync

Sonexo Native checks [the official discovery endpoint](https://www.sonexo.app/api/desktop/config) before starting a read-only session. No local Google client is required. If the service is unavailable, check your connection or use [manual import](#importing-a-song-list-manually). The [reference broker](desktop-link/README.md) is used for testing.

1. While online with a writable profile, open **⋯ → My profile**. The option to remember this device appears only if the server advertises `refresh_token_rotation: true`. Select it before **Continue with Google** if you want to resume automatically. Leave the panel open through browser approval.
2. In your system browser, check that you are on **https://www.sonexo.app** and using the intended Sonexo account. If prompted, sign in there with Google, return to the consent tab and refresh it. Within three minutes, compare all ten characters in the app and the browser. Only approve **Permitir lectura** if the codes match. Cancel on any mismatch. The desktop app never asks for your Google password or browser cookies.
3. Return to Sonexo Native. It automatically imports your music and opens **My Orbit**. If sync is partial, **My profile** shows the number of unresolved references. The app checks for changes every 60 seconds while online and authorized. Network errors or service limits can delay the next check.
4. Select **Disconnect** in **⋯ → My profile** or **⋯ → Settings → Sonexo.app orbit** to end this connection. While online, the app requests revocation. Imported music stays on this device.

**Temporary access.** The current v1 service grants up to 15 minutes of access. This limit also applies when you leave the remember option off. Closing the app ends the temporary session. A later server upgrade still requires a new approval to remember this device.

**Remembered access.** The app stores the rotating refresh token in the operating system credential store. Access tokens stay in memory. On opening the same profile online, the app requests a new access token and resumes sync. It renews before expiry while running. The profile stores a local reference to the credential. GitHub sync excludes both tokens. If the server revokes access, authorize again.

Sync runs from the website to the device. If you enabled independent GitHub sync, it can include your imported music. It adds songs, likes, saved tracks, album bookmarks and playlists. For each song it keeps the higher play and search counts, including activity below the 21-play threshold. Imported playlist names end in **· sonexo.app**. New tracks are appended without changing the existing order or removing local additions. Sonexo Native neither uploads local edits nor mirrors deletions.

Offline mode blocks network checks. An account mismatch stops imports. The local profile keeps a hash of the first synced Sonexo account's opaque identifier even after disconnecting. Use a separate local profile for another account.

**Review before importing.** With service support, **⋯ → Settings → Sonexo.app orbit → Connect sonexo.app orbit** lets you authorize a one-time preview. Choose **Apply changes** or **Discard**. While the grant is valid, **My profile → Enable sync** starts automatic checks. Disconnect to return to manual file import.

You can open **⋯ → My profile → Saved on this device** at any time. If you linked a local Google identity, **Google on this device** shows its email address.

### Optional local Google identity

This setting identifies you on this device independently of Sonexo orbit sync.

1. While online with a writable profile, open **⋯ → Settings → Google account → Use local desktop client**.
2. Choose the complete **Desktop app** OAuth JSON from [Google Cloud](https://console.cloud.google.com/auth/clients). The client used by this release requires its matching secret during the code exchange. Sonexo checks the configuration before opening the browser.
3. Google opens automatically. Select your account and keep the Sonexo panel open until your verified email appears.

If you lost the file, choose **I don't have the JSON file → Google Cloud clients**. If you manage the project, add a secret to the desktop client and download the complete JSON at creation. If that option is unavailable, create a new **Desktop app** client and download its JSON immediately. Keep the file private and out of chats and repositories.

The app requests only `openid email profile`, checks Google UserInfo and saves your name if provided, verified email and a hash of your Google ID to the current profile. **Unlink** removes that local association. No token or OAuth file is saved. YouTube Premium and access to your private sonexo.app orbit require separate authorization.

### Open a shared orbit

Copy the orbit URL from **Share** on sonexo.app. In Sonexo Native, open **⋯ → Open orbit or playlist**, paste the URL and select **Import link**. Anyone with a public link may see the shared music. This opens a local song snapshot and leaves your private play counts and likes intact. A link containing only albums opens the matching songs available in your local catalog. If there are no matches, Sonexo explains why the map could not open. The app validates the preview geometry but renders the visit using its own animated layout.

### Importing a song list manually

1. Open **⋯ → Settings → Sonexo.app orbit** and choose **Open sonexo.app**. To use another browser, choose **Copy link**. On **www.sonexo.app** select **⋯ → My profile → Continue with Google** if you are signed out.
2. Open **My Orbit → Songs → View list**. Save the complete webpage with Ctrl+S while the list is visible.
3. Back in the app, open **⋯ → Settings → Sonexo.app orbit → Import my orbit → Choose HTML or TXT** and select the corresponding HTML file. Verify the song list before selecting **Add to my orbit**.
4. If the browser omits the rendered list, inspect a song title in browser developer tools, select its ancestor `div.libraryPanel.orbitList`, copy its outer HTML and use **Paste list**. No console commands are needed.

Only local, user-selected text is parsed. The importer does not execute scripts or follow links from the file. It accepts the current Spanish and English list format as UTF-8, up to 8 MiB and 5,000 rows. Never paste session data. A saved webpage may contain private details. Keep it private and remove the temporary files when finished.

The manual import preview shows counts before a merge. The app matches artist and song title, preferring the displayed album, preserves existing likes and saves, and keeps the larger play and search counts per match. The saved list cannot restore the full history, account profile, separate playlists or album bookmarks. Editions may differ. TXT files containing one **Artist - Title** per line add bookmarks only. An optional checkbox enables a paced Apple catalog lookup of missing cover metadata by artist and title for new songs on the visible page during the current session. Regular online artwork and playback services still apply.

## Exploring the song map

The map fills the window and defaults to the classic red theme with round covers. The top bar, global search, central actions, album credits, lens controls and player are separate native layers. Move the pointer over a satellite to preview it or over the center cover to like the song. The upper right cube switches between flat and projected views. The ellipsis opens the profile, saved items and settings. F11 toggles fullscreen.

Existing profile settings take precedence. For the demonstration layout select Settings → Display → Classic and Round covers. Enable 3D and choose The Scientist by Coldplay. The first song varies with the chart or personal history.

## Run and build

The Windows x64 archive contains Sonexo.exe. The Linux x86-64 package contains sonexo-native and requires glibc 2.39 or later. Extract the archive first. Both use native windows, an OpenGL driver and an audio output device. Release manifest signatures are independent of operating system code signing. These binaries have no commercial code-signing certificate. On Linux use ALSA, X11 or Wayland and a working file picker portal. On older Linux distributions build against the system glibc.

Run the following commands in `desktop/`, next to `Cargo.toml`. Use stable Rust 1.89 or compatible, Cargo and a native linker. On Debian-based Linux install build-essential, pkg-config and libasound2-dev. On Arch-based Linux install base-devel, pkgconf and alsa-lib. Windows source builds require a working Rust toolchain and matching linker. Dependencies are locked and fetched on the first build.

```sh
cargo build --locked --release
cargo run --locked --release -- "Coldplay The Scientist"
cargo run --locked --release -- --self-test
cargo test --locked --release
cargo clippy --locked --all-targets --release -- -D warnings
```

The self-test loads the embedded catalog, verifies the published Coldplay comparison and generates a three-level map without opening a display, writing a profile or playing audio. The video test requires ffmpeg with libx264 and ffprobe on PATH.

```sh
cargo test --locked --release -- --include-ignored
```

## Behavior and coverage

| Area | Desktop behavior | Limits |
| --- | --- | --- |
| Maps | Songs, albums, artists, genres, album tracks, top songs, playlists, snapshots and personal orbits. Camera rotation, pan, pointer zoom, depth sorting, ambient motion, time-based expansion and reduced motion. | Native layout, selection and timing differ from the web renderer. Ordered lists use a radial layout with a numbered list panel. |
| Search | Local bilingual lookup, stream-aware ranking, recent selections, dated chart, live Kworb, iTunes search, MusicBrainz fallback, optional genre and related-track lookups. | Artist index uses the bundled Billboard top three. No continuous Billboard or artist portrait feed. Sparse metadata can yield fewer connections. |
| Comparison | Eight adjustable criteria, five presets, manual chord and form edits, lyric comparison, language filter and different-artist Loop option. | Upstream regression measurements cover the static input listed below. Online, partial, inferred or edited data can change scores. |
| Library | Likes, saves, album bookmarks, search counts, playback history, 21-play qualification, named lists, portable galaxies, local guest and password-protected personal files, manual GitHub backups, Sonexo list import and one-way orbit sync. | GitHub backups require a private personal repository. Read-only orbit sync requires browser approval. Session renewal requires server support, user consent and an available system credential store. |
| Listening | YouTube and YouTube Music share the official embedded player on Windows, Linux and macOS. External playback is optional. Native previews and linked files support seeking, volume, queues and affinity routes. Spotify Connect controls a separate device. | The still image in the YouTube player depends on a matching Art Track. YouTube can pause between tracks. No embedded Spotify widget, Apple Music subscription player or PiP. Track duration can differ from preview duration. |
| Sharing | Shared Sonexo orbit links, public and unlisted YouTube import, manual video choice, TXT, temporary YouTube queue, optional private playlist exports, local .sonexo files, legacy fragments, public galaxy link requests, 1080 × 1920 JPEG and 15-second MP4 stories. | Remote operations depend on permissions and API availability. A non-song map exports its representative songs. Video uses FFmpeg with libx264. Audio is opt-in from a user-supplied authorized file. No capture of playback streams or hosted clip library. |
| TV | Second native window or encrypted compatibility messages to the TV receiver for the public song or album map and progress. | No WebRTC tab capture, audio casting or full-interface streaming. |
| Desktop | Spanish, English and system selection. Native file pickers, offline mode, data saver, local persistence and signed GitHub release updates. | Desktop updates require a signed GitHub release and a writable installation folder. Browser installation, mobile navigation, web analytics and SEO guides are outside this release. |

## Provider configuration

All settings below are optional. Keep private credentials out of the repository, profiles, log files and distributable archives. The app reads environment variables at runtime unless marked as build-time settings. A provider may restrict a developer account, an app, a storefront or a recording. Independent service tests are needed before using real subscriber accounts.

| Feature | Configuration |
| --- | --- |
| Local exploration and samples | No developer key is required. Artwork, samples and lyrics depend on availability. Link a local recording in Audio for full offline playback. |
| Spotify Connect | Set SONEXO_SPOTIFY_CLIENT_ID and register the exact redirect URI `http://127.0.0.1:43871/callback`. In Audio, choose the appropriate login. Use a compatible Premium account with an active device. The app requests user-read-playback-state and user-modify-playback-state. Export additionally needs playlist-modify-private. A user-supplied short-lived SONEXO_SPOTIFY_TOKEN is an alternative. |
| Sonexo orbit sync | The website advertises available permissions through [desktop discovery](https://www.sonexo.app/api/desktop/config). Your browser handles consent. No Google client configuration is required on this device. |
| GitHub library | The official desktop builds include the public client ID and slug for Sonexo Native Library. A custom GitHub App needs device flow and read/write access to repository contents. Set both `SONEXO_GITHUB_CLIENT_ID` and `SONEXO_GITHUB_APP_SLUG` at build time. A different runtime ID disables the installation shortcut. Keep client secrets, private keys and tokens out of the build. |
| Local Google identity in Settings | Choose a complete local desktop OAuth JSON or supply both `SONEXO_YOUTUBE_CLIENT_ID` and its matching `SONEXO_YOUTUBE_CLIENT_SECRET` at runtime. A complete runtime configuration enables **Continue with Google** in **Settings → Google account** before file selection. The public build-time `SONEXO_GOOGLE_DESKTOP_CLIENT_ID` alone cannot enable local sign-in. The app uses the authorization code flow with S256 PKCE and an ephemeral IPv4 loopback port. |
| YouTube | SONEXO_YOUTUBE_API_KEY is optional for metadata reads. For private playlist creation, supply SONEXO_YOUTUBE_TOKEN or a desktop OAuth client using SONEXO_YOUTUBE_CLIENT_ID and SONEXO_YOUTUBE_CLIENT_SECRET if required. The requested permission is youtube.force-ssl. |
| Apple Music playlists | Supply SONEXO_APPLE_TOKEN and SONEXO_APPLE_USER_TOKEN for the destination subscriber. The transfer checks the storefront before matching. No Apple private signing key belongs in the app. |
| MP4 | Install FFmpeg with libx264 on PATH. Audio encoding requires AAC support. Only provide material for which you hold the necessary rights. |
| TV and public links | Use the TV code from the Sonexo receiver or explicitly publish a map in Share. Both depend on the hosted endpoint. For a private handoff, use a local galaxy file. |

The OS may ask to open a browser for the provider's authorization page. The app does not ask for your streaming service password. OAuth tokens from the interactive login stay in process memory. A partial playlist write can create a playlist before all songs are added. Check the destination before retrying. No private playlist creation, public map publication or real TV pairing was performed as part of release testing.

## Storage and privacy

The guest library is plain JSON in the platform local application-data directory returned by ProjectDirs for SonexoNative. On Linux this is normally `~/.local/share/sonexonative/library.json`. Local guest media links can include absolute paths. Settings can create a separate encrypted .sonexo-profile file, optionally based on the guest library. Opening it on another device requires the password. Paths to local recordings and temporary preview URLs are excluded. Use a single writer per file. Concurrent modifications trigger a conflict instead of overwriting the other version. After interrupted saves, preserve both the profile and any .saving file before attempting recovery.

Online mode can send queries, titles, artist names and identifiers to iTunes, MusicBrainz, ListenBrainz, AcousticBrainz, LRCLIB, Kworb, YouTube, Sonexo and cover providers. Use Offline to stop initiating new music requests. Data saver limits automatic enrichment. Liked songs, activity and library files are not automatically published. Treat any exported .sonexo file or public link as shareable music metadata.

## Implementation guide

| Source | Purpose |
| --- | --- |
| src/main.rs, events.rs, ui.rs, ui/ and panels/ | App state, asynchronous replies, navigation and localized controls |
| src/galaxy.rs and src/galaxy/ | Camera, world coordinates, projection, hit testing, depth, animation and procedural covers |
| src/catalog.rs, catalog/, model.rs and assets/ | Input data, genre hierarchy, search, edition metadata and credits |
| src/affinity.rs and affinity/ | Scoring, ranking, artist and album matching, harmonic and lyric profiles |
| src/library.rs, network.rs, profiles.rs and vault.rs | Persistence, playlists, recommendations, guest and portable profiles |
| src/web_orbit.rs, migration.rs | Local song list parsing, preview, matching and merge |
| src/web_link.rs, src/sync_model.rs and [desktop-link/](desktop-link/README.md) | Desktop authorization, read-only orbit sync and Rust handlers for the website operator |
| src/update.rs, update/ and src/bin/sonexo-release.rs | Update channel, release verification, installation and publisher tools |
| src/google.rs | Desktop Google consent and local profile association |
| src/github.rs and github/ | GitHub device authorization, private repository checks, backup review and local merge |
| src/youtube.rs and youtube/ | In-app WebKit and WebView2 players, official iframe bridge and external playback |
| src/audio.rs, audio/, connect.rs and connect/ | Native decoding, audio transport and Spotify Connect |
| src/services.rs, services/ and enrich.rs | Search, artwork, lyrics, charts, genre directories, playlist import and transfer |
| src/tv.rs, tv/, share.rs and share/ | TV compatibility transport, portable maps, public links, images and video |
| src/integration.rs and tests/fixtures/ | Desktop interaction and comparison regression tests |

## Verification and limits

See the packaged `tests/results.txt` where included, or run the commands above. The suite covers headless interface states, song list import, map projection, playback transitions and signed update verification. Windows releases are built with MSVC on a Windows runner. A physical Windows desktop, live Google account sign-in, private sync against the production Sonexo service, streaming from YouTube, real TV pairing and a live signed update on a user's machine remain unverified. Test the first published update on each target before wider distribution.

The [reference fixtures](tests/fixtures/README.md) cover ranked neighbors, album pairs and directional artist comparisons. The published example for The Scientist and Trouble gives 86.41% using five criteria and a weight sum of 273. These checks establish local scoring compatibility for the specified inputs. Full parity with every website feature remains unverified.

## Credits

See [catalog provenance](assets/SOURCES.md), [MIT attribution](LICENSE), [Open Sans](assets/OpenSans-LICENSE.txt), [Phosphor](assets/Phosphor-LICENSE.txt) and [dependency notices](THIRD_PARTY.txt). Sonexo's MIT notice belongs to sr3m. The software license grants no rights to commercial recordings, lyrics, artist imagery, provider catalogs or marks.
