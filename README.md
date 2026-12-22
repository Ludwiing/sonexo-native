# Sonexo Native · Rust desktop app

**Sonexo Native 0.5.22** · [Metal songs and related subgenres](desktop/README.md#whats-new-in-0522) · [Play a planet and follow its connections](desktop/README.md#whats-new-in-0521) · [Play a search result and follow its connections](desktop/README.md#whats-new-in-0520) · [Continuous rotation, song transitions and YouTube playback](desktop/README.md#whats-new-in-0519) · [Explore My Orbit and song branches](desktop/README.md#whats-new-in-0518) · [Matching and Affinity Loop](docs/native-matching.md)

[**Download the latest desktop release**](https://github.com/Ludwiing/sonexo-native/releases/latest) · [Linux and Windows packages](https://github.com/Ludwiing/sonexo-native/pkgs/container/sonexo-native) · [Rust source](desktop/) · [Guía en español](desktop/LEEME.txt) · [Mac builds](https://github.com/Ludwiing/sonexo-native/actions/workflows/macos.yml)

This fork adds a native music map, an orbit view and a player in [`desktop/`](desktop/). It builds as a Rust application for Windows and Linux, with a [macOS build for Apple silicon](desktop/packaging/macos/). On a Mac, install it without the Gatekeeper warning with `curl -fsSL https://github.com/Ludwiing/sonexo-native/releases/latest/download/install-macos.sh | bash` ([details](desktop/README.md#macos-development-build)). [Signed updates](desktop/PUBLICAR.md) for Windows, Linux and, from 0.5.6, macOS appear only after the publisher creates a signed stable release. Source commits and development builds are separate from releases. The release workflow compiles the signer on its own, away from app tests, and the publisher protects the signing environment.

**Listening with YouTube** · [Direct YouTube search](desktop/README.md#whats-new-in-058) · [Videos found from decorated YouTube titles](desktop/README.md#whats-new-in-055) · [Linux video and cover art](desktop/README.md#whats-new-in-0412) · [Play inside Sonexo](desktop/README.md#listening-with-youtube) on Windows with WebView2, Linux with WebKitGTK and X11 or XWayland, and macOS with WKWebView. Both YouTube modes use the official embedded player. If YouTube rejects a video, Sonexo can try another upload of the same recording. With an empty queue, ∞ continues by affinity unless you switch it off. To use a browser session, explicitly choose **Open in another app**.

**Smooth orbits and the web's black-hole flight** · My Orbit planets glide and spiral in and out, each on its own radius around the Sun as in sonexo.app's Songs orbit. Picking a song in search, or returning to My Orbit, flies through the same black hole as sonexo.app. YouTube songs change one at a time, fading out and in, with the merge animation. [What's new in 0.5.4](desktop/README.md#whats-new-in-054).

**GitHub account** · **More → My profile** shows your GitHub avatar and username once you continue with GitHub. Sonexo remembers the session in the system keychain and keeps galaxies, playlists, likes, My Orbit counts and playback preferences in sync with a dedicated personal private repository. Removals and Clear counts apply on every computer. Give [Sonexo Native Library](https://github.com/apps/sonexo-native-library) access to only that repository. Manual backups are separate from your sonexo.app profile. [Setup and privacy](desktop/README.md).

**Profile** · [Read-only orbit sync](desktop/README.md#my-profile-and-private-orbit-sync) uses the official Sonexo website. Choose **More → My profile → Continue with Google** and compare the ten characters on both screens before approving. The current v1 permission lasts up to 15 minutes. GitHub library sync is independent.

**Sonexo Native 0.5.16** · In the [desktop source](desktop/README.md#whats-new-in-0516), **My profile** keeps **Continue with GitHub** available when you connect sonexo.app. A linked GitHub account shows its username and library controls.

**Shared orbits** · [Open a shared orbit link](desktop/README.md#open-a-shared-orbit) to travel to your host’s Sun. Choose a planet and use **Best match** to fly to another song. Select **Skip** during a flight or **Back to My Orbit** to return to your own map.

**Same features as the web** · The desktop app can remove playlists and galaxies, create a named playlist from recent plays and open pasted Spotify song links. It also has **Adjust affinity** in More options and a desktop [Sonexo guide](desktop/README.md#whats-new-in-050).

**Remembering a Sonexo session** · Sonexo Native can resume automatic imports on this device after a new approval if the server advertises [rotating refresh tokens](desktop/SESSION_PROTOCOL.md) and you opt in. Manual import remains available.

## Original Sonexo web project

<p align="center">
  <a href="https://www.sonexo.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="src/assets/sonexo-readme-dark.svg">
      <img src="src/assets/sonexo-readme-light.svg" alt="Sonexo" width="800">
    </picture>
  </a>
</p>
<p align="center"><em>Everything sounds connected.</em></p>

<p align="center">
  <strong>Home</strong> &nbsp; · &nbsp;
  <a href="docs/README.md"><strong>📖 Documentation</strong></a> &nbsp; · &nbsp;
  <a href="docs/README.md#affinity">Algorithms</a> &nbsp; · &nbsp;
  <a href="docs/README.md#code-index">Code index</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp; · &nbsp;
  <a href="https://github.com/sr3m/sonexo/wiki">Wiki</a> &nbsp; · &nbsp;
  <a href="https://www.sonexo.app/">Open Sonexo ↗</a>
</p>

**Sonexo is an open-source music map.** Start with a song, album, artist or genre. Each connection shows what two recordings share, from tempo to chord progression. Follow a branch yourself or let **Affinity Loop** choose the next track.

Built by [sr3m](https://github.com/sr3m) with assistance from **Codex GPT 6.3-Astra**. The browser calculates recommendations using reproducible musical comparisons. Choosing the next track requires no generative model.

[Open Sonexo](https://www.sonexo.app/) · [MIT license](LICENSE) · [Run locally](#run-with-nodejs) · [Contribute](#contributing)

| I want to… | Start here |
|---|---|
| Turn a YouTube playlist into a galaxy | [Import a playlist](#import-a-youtube-playlist) · [How it works](docs/README.md#from-playlist-to-galaxy) |
| Use another screen | [Sonexo on TV](#sonexo-on-tv) |
| Explore or change the language | [Navigation](#language-and-navigation) · [First steps](#explore-the-map) |
| Understand my personal map | [My Orbit](#my-orbit) · [Storage and privacy](#storage-and-privacy) |
| Understand an 86% match | [Formula and weights](#how-affinity-works) · [Worked example](#a-reproducible-example) |
| Choose the next song | [Discovery modes](#discovery-modes) · [Different artist](#different-artist) |
| Trace the data behind the results | [Sources and coverage](#data-sources) · [Map engine](#map-engine) |
| Find out why I hear a preview | [Playback and accounts](#playback-and-accounts) · [Configuration](#project-configuration) |
| Modify or deploy Sonexo | [Project layout](#project-layout) · [API](#server-api) · [Tests](#tests-and-troubleshooting) |

## What's new in 1.1.3

Liked songs now appear alongside bookmarks in **My library**. The phone player keeps its height when YouTube loads and puts the artist first. When a new build is available, choose **Reload** or **Later** to keep listening.

## What's new in 1.1.2

Use **Back** to return one menu level. Find **Cast screen** in **More options → View** or in the player. Only phones and tablets show **Enable desktop view** and the rotation tip. This release also expands the home rotation to 50 songs and improves Spotify playback. See the [changelog](CHANGELOG.md).

## What's new in 1.1.1

The Spotify embed resumes from the paused position. Sonexo manages Spotify sign-in for eligible accounts. In YouTube Picture-in-Picture, a blocked start now leaves the video open so you can press **Play**. Automatic PiP returns to the inline player when you come back. See the [changelog](CHANGELOG.md) for the full batch, including the **Different artist** filter and My Orbit settings.

## What's new in 1.1.0

Search filters out unmatched tracks before building their cards. As you zoom out, the engine reuses track profiles across comparisons while retaining the star and its explanation. In My Orbit, moons share event handlers and opening **Next** leaves the planets turning. Closing the view releases the old scene. During rotation the sky can be reused while covers, connections and light beams move.

| Local operation | Before | After |
|---|---:|---:|
| Search the catalog | 13.50 ms | 5.68 ms |
| Rank up to eight recommendations | 30.00 ms | 7.14 ms |
| Generate moons for 20 songs with discovery enabled | 201.64 ms | 53.61 ms |

The benchmark added 2,400 synthetic tracks. The compared tracks, order and scores matched. These times cover local computation. Network, device and audio service also affect the experience.

[Methods and limits](docs/README.md#performance-measurements) · [Camera and performance](https://github.com/sr3m/sonexo/wiki/Map) · [Spotify](#spotify) · [YouTube](#youtube-video) · [Changelog](CHANGELOG.md)

## Music discovery guides

| Guide | English | Spanish |
|---|---|---|
| Music discovery apps | [Read](https://www.sonexo.app/en/music-discovery-apps) | [Read in Spanish](https://www.sonexo.app/apps-para-descubrir-musica) |
| Find similar songs | [Read](https://www.sonexo.app/en/find-similar-songs) | [Read in Spanish](https://www.sonexo.app/canciones-similares) |
| Find similar artists | [Read](https://www.sonexo.app/en/similar-artists) | [Read in Spanish](https://www.sonexo.app/artistas-similares) |

The guides work without JavaScript. Examples open the corresponding song, artist or genre map. The build generates HTML and the [sitemap](https://www.sonexo.app/sitemap.xml) from the [same routes](guides/content.mjs).

## Language and navigation

Press **/** to search. In Artists or Genres, search for a performer or genre. In Songs and Albums, enter a title, an artist or both. Hover or focus a control to see its name. The transparent [header](src/styles/header.css) moves actions into **More options** as space runs out. **Map type** groups the four views on compact layouts. Phones put Albums, Songs, Genres and Artists in the bottom bar, with Search in its own circle and More at the top.

Choose English, Spanish or **Device language** in the header or More options. Automatic mode tries device preferences in order, falling back to Spanish. Switching languages keeps playback and scores intact. Titles and artist credits retain their original spelling. The [song language filter](src/core/song-language.js) operates independently.

## Run with Node.js

Use Node.js 26 and npm. With nvm, run `nvm install` in the cloned project to select [the configured version](.nvmrc) before installing dependencies.

```sh
git clone https://github.com/sr3m/sonexo.git
cd sonexo
npm ci
npm start
```

Open [127.0.0.1:3000](http://127.0.0.1:3000/). The bundled map, comparisons and affinity calculations work without provider accounts. External catalogs and audio need a connection. Test accounts in memory last until the server restarts.

| Command | Purpose |
|---|---|
| `npm start` | Run the local server. Press Ctrl+C to stop it. Override the port with `PORT`. |
| `npm run dev` | Reread client sources on reload. Restart for server or build script changes. |
| `npm test` | Test ranking, interaction, playback, builds and simulated integrations. |
| `npm run cambio` | Show the version and pending minor and important changes. |
| `npm audit` | Check dependencies. Add `--omit=dev` for production dependencies only. |
| `npm run build` | Generate HTML, CSS, JavaScript, icons and installation assets in `dist/`. |

Use Node or Vercel for live chart updates. Static output includes fallback snapshots.

## Add Sonexo to the home screen

In Safari on iPhone or iPad, open [Sonexo](https://www.sonexo.app/), choose **Share → Add to Home Screen** and leave web app mode enabled if offered. On Android use **Add to Home screen** or **Install app** in Chrome. Shortcuts can cache old icons. Check the new one before removing the old one. Sonexo needs connectivity.

The header and browser tab use the same orbital wave. Neon shifts the background from cyan to violet. Classic uses Sonexo red or Spotify green. The ICO fallback contains 16, 32, 48 and 64 px icons. Home icons keep the white wave on red with padding for Android masks. The lowercase wordmark uses six vector letters and a text fallback. When updating the artwork, refresh the PNGs, ICO and both GitHub logo variants.

## Explore the map

1. Open Sonexo or select the logo to draw a song. With saved songs, each pair of home draws includes a random favorite or bookmark and a random related song outside your saved library, in random order. Refreshing a personal home suggestion draws again. Explicit selections and active loops keep their playback state. Guests and accounts without saved songs draw from Spotify's global Top 50. Select the badge to inspect the dated chart.
2. Search by song, album or artist. The empty box shows up to ten recent selections, newest first. Clearing recent searches restores the Top 50. Published stream counts and chart rank break equivalent text matches when available. Otherwise provider order applies.
3. Click a cover to center it. On touchscreens, tap once for the card and again to center it. Press ▶ to listen. You can explore another branch while the current recording continues.
4. Drag to move. Zoom out to reveal more songs. In smaller catalogs, Sonexo spreads tracks across layers so the same recording never appears twice in view. If a branch runs out, Sonexo waits for pending results and tries other artists without changing your affinity settings. Direct links are stronger near the center. Inspect an indirect card to compare its score against the center and its parent. Gold marks the strongest eligible direct match.
5. In **Compare**, choose two songs or two albums. Check how many criteria contributed, then adjust their weights. Double-click or double-tap a centered album to see its tracks. Use **View album → Play album** to start at track one.
6. Choose **Shuffle Affinity** to refresh suggestions without interrupting playback. **Restore affinity** returns to the original selection. The back arrow retraces one step.
7. Enable **∞ Affinity Loop** to follow eligible connections automatically. To choose a specific next track, inspect a cover and select the queue action or focus it and press **Shift+Enter**.

### Save and share galaxies

**My library → Saved songs** includes both liked and bookmarked songs. A song with both marks appears once and stays until you remove both. Frequent plays alone only qualify a song for My Orbit.

Choose **Share** beside the song bookmark. Accept the suggested title or enter your own. **More → Saved** shows saved songs and galaxy thumbnails. Open a saved map or use the pencil to rename it.

**Share link** and **Copy link** use the same short URL. In apps that display link previews, a song like *For Now* by Thornhill appears as **For Now's Galaxy**. The picture shows the center, up to eight connections and the highlighted match from the Share panel. Editing the name in your library keeps that name private.

**Anyone with a shared link can open the map.** The [server](server/galaxy-links.js) validates the selection and [preview layout](src/features/library/galaxy-layout.js) before saving them in Vercel Blob. Reusing the same selection and layout returns the same code. Earlier short links use a default orbit. Older `#g=` links still open in the app. Local codes expire when Node restarts.

### Share images and videos

Choose **Share → Image or video for social media** in the player or use the share icon beside a My Orbit list. Galaxies start with Solar and My Orbit with Aurora. Coral is also available.

A galaxy shows the center and up to eight direct links. Each branch can include up to twelve distinct related tracks, capped at 96 total. The dust follows the camera tilt. Depth of field keeps the center sharp. Gold stars highlight the strongest matches. Up to three tracks, artists and scores appear below. My Orbit includes the Sun, favorite connections and collection totals. Suggestions stay out of those totals. Account names and personal activity counts stay private.

- **Image** creates a 1080 × 1920 JPG. Initials replace unavailable artwork.
- **15-second video** rotates the covers and spiral counterclockwise while zooming in 6%. The center and text stay fixed as the featured tracks take turns.
- **Export without audio** is the default. Copy the title first if you want to add music in another app.
- To include sound, clear that option. Sonexo checks saved clips and its authorized video catalog for the center song. My Orbit uses the currently playing member or the first listed track. Preview the result or choose an authorized file and set the start point. Remembering a clip stores up to 15 seconds for this browser, profile and edition. Use × to remove it.
- Export checks for missing or silent audio. Sonexo does not record streams from the player. Keep the page visible. You can cancel, preview and edit again.

With a compatible WebCodecs encoder, export produces 450 frames at 30 fps. MediaRecorder depends on device performance. Output is MP4 or WebM at 720 × 1280 on constrained or mobile devices and 1080 × 1920 elsewhere. See [project configuration](#project-configuration) for authorized clips.

### Import a YouTube playlist

1. Copy a public or unlisted YouTube or YouTube Music playlist. Video URLs must include `list=`.
2. Choose **More → Import YouTube playlist**, paste the link and create a galaxy. You can also use **My library → My playlists**, a personal or similar playlist, or paste the URL into Search and press Enter.
3. The **Playlist** Sun identifies the temporary collection. Planets are unique recordings. Moons are outside suggestions. Zoom in to inspect them or use **Explore** to visit a track map and return.
4. Open the list to check its order. **In order** keeps the first appearance of each recording, so A, B, A, C becomes A, B, C. **Affinity path** reorders those tracks. **Affinity Loop** can follow recommendations outside the list.

YouTube Mix links such as `watch?v=…&list=RDMM&start_radio=1` import public results. When a personalized queue is unavailable, Sonexo can offer public radio based on the seed video. A manually chosen video takes priority over the imported ID.

Imports process up to 100 videos. Partial results can mean more pages remain or a request ended early. Private lists, hidden and deleted videos, and entries with insufficient data may be unavailable. Reopen the URL after refreshing. Importing leaves your favorites unchanged. [Import details](docs/README.md#from-playlist-to-galaxy)

### Sonexo on TV

On the same Wi-Fi network, open [sonexo.app/tv](https://sonexo.app/tv) on the TV. On your phone or computer, choose **More options → View → Cast screen** or select the cast icon in the player. Under **Sonexo on TV**, enter the ten digits and link the TV.

| What to display | How |
|---|---|
| Desktop song or album map with progress | Pair the devices. If the direct connection fails, compatibility mode sends encrypted map updates every few seconds. |
| My Orbit, an imported galaxy or the whole interface | With a direct connection and supported browser, share the entire current tab. Include tab audio and enable sound on the TV if desired. |
| A screen without a browser | Use system mirroring with a compatible receiver. Pairing by code requires the TV page. |

Return to the TV map to end capture or disconnect to close the session. [Transport and limits](docs/README.md#second-screen)

### My Orbit

In [My Orbit](https://github.com/sr3m/sonexo/wiki/My-Orbit), **you are the Sun**. A saved song becomes a planet. Its related tracks appear as moons. Each planet orbits you. My Orbit refers to the path you travel with the whole system through Sonexo's musical universe.

> *Your gravity. Your journey. Your music.*

Select the gold person beside the 3D cube on desktop or the three-dot menu on mobile. Tap the Sun to recenter. Exit to restore your previous map. Like a search result or save a track to add it immediately. When signed in, starting play **21** adds a track automatically without liking or saving it. Pausing and resuming count as a single play. Search selections influence ranking.

The [personal score](src/core/orbit.js) is **base + 2 × log₂(1 + plays) + log₂(1 + search selections)**. A like gives 6 base points, a save alone 3 and other tracks 0. Likes and saves do not stack. Removing the heart can leave a saved or frequently played song in orbit. Clear activity under **My profile** to remove counts while retaining likes.

Songs have elliptical moon orbits. When enough candidates exist, each planet starts with five moons and gains one each at 5 plays, 21 plays and a best match of at least 80%. Personal songs and repeated versions are excluded. With connectivity and data saver off, related artists can supply additional tracks. Select a moon to inspect its parent, play it, like it or explore its map.

Zoom out or choose **Discover** for outer branches. The renderer prioritizes up to 24 groups at once. Pan to visit other regions. Albums, Genres and Artists keep their own views. Saving an album preserves it as a unit. Switching tabs keeps the queue.

- **By affinity** gives higher personal scores a better chance of playing early.
- **Affinity path** draws from the three strongest remaining links to the previous track. With no connections it uses the three highest personal scores. Each draw weights scores by their squares.
- **Affinity Loop** can visit planets and moons. If the current song belongs to the orbit, it keeps its progress. Otherwise it starts from the list. A gold outline marks the next track. With the artist filter off, Loop follows links and moons before outer branches and can retrace links without replaying tracks. Press ∞ again to stop advancing and keep the current song playing.

### Different artist

Open **Adjust affinity** on the map or in My Orbit. On mobile, open **More options → Your music → Adjust affinity**. Pinch with two fingers to zoom on the map. Turn on **Different artist** and select **Apply**. If Tame Impala is playing and the two strongest choices are Tame Impala and MGMT, Loop selects MGMT. On the next step MGMT is excluded and Tame Impala is eligible again.

This option defaults to off. Both views share the switch, eight weights, presets and language filter. Changes update **Next** without restarting playback. Manual choices take priority. If no eligible match remains, the route ends.

### 3D navigation

First visits start in 3D with rotation active. The app stores dimension and drag preference separately. On mobile use **More → View**. Back and forward arrows appear as you navigate.

| Action | Control |
|---|---|
| Pan | Hold Ctrl or Command (⌘) and drag on the map or in My Orbit. You can also drag with the middle button or disable rotation to pan by default. |
| Rotate | Right-drag or enable rotation and drag with a finger or mouse. Shift reverses the left-button mode. |
| Zoom | Scroll or pinch around the pointer or gesture midpoint, up to 400% in 3D. |
| Recenter | Use the center control, scale or level on desktop, or More options on mobile. |

After five idle seconds, or five seconds of center playback without camera input, orbits turn gradually. Outer rings take longer. The camera reaches maximum expansion halfway through a song and returns before the last three seconds, reserving up to 20% on short previews. Seeking smooths the change. Pausing holds expansion while background rotation continues. Lyrics, video positioning and volume leave motion running. Manual camera gestures reset the idle timer. Search, dialogs, hidden tabs and reduced motion suspend animation. Ordered track, genre and artist trees move the camera to preserve order.

### Affinity Loop transitions

With compatible previews and data saver off, Sonexo prepares the next track six seconds before the end and crossfades over the final three seconds using equal-power curves. The first output waits for the next to start. Devices that restrict volume changes or simultaneous playback may briefly pause between tracks. Apple Music, Spotify and YouTube advance sequentially.

## Data sources

A new search result may have artwork and a playable preview but lack tempo, chords or lyric themes. Online catalogs change during a session. Editorial profiles ship with the app.

### Personalized home and global Top 50

If no eligible discovery is available, Sonexo plays the selected saved song. A restored player or shared link takes priority.

The [chart client](src/features/charts/global.js) draws once per song in each device's round, even if ranks shift. The next round avoids opening with the previous last track. Returning from a hidden tab keeps the session. A chart update changes a retained track's badge without interrupting listening. New track details load individually from iTunes.

[/api/chart](api/chart.js) reads [Kworb's daily Spotify chart](https://kworb.net/spotify/country/global_daily.html). Browser caching lasts five minutes. Vercel can cache for an hour and serve stale data for another hour while refreshing. An incomplete response falls back to the last valid edition or the dated [bundled snapshot](src/data/chart-global.js).

### Billboard artists

Artists follows the active performer. Genres follows the current style. Select the active tab again for its index. The artist index opens at number one on the [Billboard Artist 100](https://www.billboard.com/charts/artist-100/). Cycle through three positions with the arrow beside Songs. The badge shows rank, week and source. The December 12, 2026 fallback features Olivia Rodrigo, Morgan Wallen and Ella Langley.

The [server](api/artists.js) allows four seconds, checks date, positions 1–3 and three distinct names, and retains the last valid snapshot if new data fails or is older. The browser caches for five minutes. Vercel can keep verified data for six hours plus an hour during refresh, or fallback data for five minutes. Missing artists are looked up on iTunes. Automatic recentering requires an identified repertoire and an untouched initial view.

### Artist photos

The [portrait resolver](server/artist-portrait.js) checks known Spotify and Apple Music profiles before falling back to Deezer. With only a name it tries an exact Deezer match, then Apple. Select the photo beside the artist's name in Songs to visit the source profile. If a portrait is unavailable or fails to load, Sonexo tries the artist’s newest album cover in the local catalog, then other covers with the same artist credit. Initials remain when no image loads. Providers can show different photos with unknown capture dates.

The [artwork loader](src/shared/artwork.js) requests visible images, shares results between views and limits concurrency to three requests or one with data saver. Each cache layer keeps successes for up to 12 hours and misses for 15 minutes. Stories can reuse portraits when their origin permits canvas access.

### Bundled coverage

| Data | Coverage and attribution |
|---|---|
| [Base catalog](src/data/catalog.json) | 32 albums from 1990–2026 with 426 tracks, ordered titles, edition links, artwork, tags and available tempos and durations. |
| [Track profiles](src/core/catalog.js) and [lyric themes](src/data/themes.js) | 270 tracks with style or instrumentation tags and 343 with editorial themes. [Seven seasonal songs](src/data/seasonal.js) bring the starting set to 433. |
| [Chart profiles](src/data/chart-artists.js) | Artist and genre maps add four recordings per fallback artist with album and lyric theme references. |
| Tempo | 334 BPM estimates. `tempoSource` links to [GetSongBPM](https://getsongbpm.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) or [SongData.io](https://songdata.io/). Zero marks missing data. |
| Composition | 37 chord excerpts and 34 simplified structures with song-level sources in [rock](src/data/rock-harmony.js), [pop](src/data/pop-harmony.js), [Latin](src/data/latin-harmony.js) and [holiday](src/data/holiday-harmony.js) profiles. |

### Online lookups

- **Search.** [Local results](src/features/search/search.js) appear immediately. After two normalized characters and 420 ms of inactivity, search checks up to 40 songs and 20 albums on US iTunes. The [search API](api/search.js) combines these requests on mobile and acts as a desktop fallback. Search accepts title and artist in either order, groups results in twenties and can try MusicBrainz when the full query fails. The [catalog adapter](src/services/catalog.js) groups by artist, title and type and loads editions on demand. Genre-derived tags are approximate.
- **Discovery.** [Zooming out](src/features/map/discovery.js) requests more recordings by artists on nearby branches. The client shares in-flight requests and caches results in memory. Direct iTunes requests are capped at 18 per minute. MusicBrainz requests are spaced at least 1.12 seconds apart. A small catalog can repeat titles on separate branches.
- **Listening history and sound.** [ListenBrainz](src/services/recommendations.js) supplies candidates by MusicBrainz recording ID, including external tracks with fewer than five connections. Acoustic comparison uses available AcousticBrainz measurements from its historical archive. Sparse data may prevent a result.
- **Media.** Artwork comes from providers or Cover Art Archive, with text as a fallback. [/api/preview](api/preview.js) resolves Apple samples. [/api/youtube](api/youtube.js) combines search with manual choices and [bundled references](src/data/youtube.js). Positive server results can be reused for 15 minutes. Region and edition affect availability.

### Storage and privacy

Guest saves live in the browser. Accounts keep their own library, galaxies, playlists, selected videos and preferences in private storage. Recent account searches remain in the tab. My Orbit syncs likes and per-recording counters. A resume link can remain available locally for 24 hours. See the [privacy notice](https://www.sonexo.app/privacidad).

Create an account under **More → My profile**. Store the password securely because local accounts have no email recovery. The server uses scrypt with a random salt and a 30-day HttpOnly session cookie. Deletion requires the original password or identity confirmation. To add Google, first sign in to the existing account, choose **Link Google account** and confirm your password or a recent Apple session within ten minutes. Use a Google identity without a Sonexo profile. Existing profiles stay separate. [Accounts and sync](https://github.com/sr3m/sonexo/wiki/Accounts)

[Local storage](src/core/storage.js) keys use the `sonexo.v1.` prefix. Session keys below are shown in full for Spotify.

| Scope | Keys | Purpose |
|---|---|---|
| Local | `theme`, `covers` | Palette and cover shape |
| Local | `language`, `stillMap`, `weights`, `affinityPreset`, `affinityLanguage`, `affinityOtherArtist` | Language, motion and recommendation preferences |
| Local | `saved`, `recent`, `lastMix` | Library, up to 50 recent maps and the latest named mix with reference and tracks |
| Guest local or account tab | `recentSearches` | Up to ten selected tracks without query text |
| Local | `chart`, `chartRotation`, `harmony` | Latest chart, round history and composition edits |
| Local | `mapDimension`, `mapDrag`, `youtubeAutoplay`, `youtubeContinuous` | Camera and video preferences |
| Local | `playService`, `applePlayback`, `youtubeVideos` | Service, Apple session recovery and up to 200 manual video associations |
| Tab | `sonexo.playback.pkce` | Pending selection and OAuth state. Browser-only deployments also store the verifier and use `sonexo.playback.session` for playback tokens. |
| Private profile | Spotify link | Display name and encrypted playback credentials. The browser holds short-lived access in memory. |
| Tab | `sonexo.spotify.pending.v1` | Pending Spotify export and redirect state |

Online requests may transmit queries, artists, titles and identifiers to providers. Pasted comparison texts are processed locally and discarded when the panel closes. Library entries refer to recordings. Audio and video stream from their providers.

Local search builds its popularity index on first use. It checks the first term before assembling full comparison strings and creates album records only for matches. Playlist import materializes only requested tracks. Artist portraits share one visibility observer per render batch. Streaming transitions skip empty preview resets.

## How affinity works

**An 86% match describes agreement on the criteria the two editions can be compared on.** It does not predict a listener's preferences. The map, comparison panel and playlists use the same [local calculation](src/core/affinity.js). With identical data and weights it is reproducible and symmetric. Listening and shuffling leave the formula unchanged.

### Weights and available data

Each similarity $s_i$ ranges from 0 to 1. Each weight $w_i$ ranges from 0 to 100. The set $D$ includes enabled criteria with comparable data on both sides.

$$
\text{Affinity} = 100\,\frac{\sum_{i\in D} w_i s_i}{\sum_{i\in D} w_i}
$$

The engine ranks with full precision on a 0–24 scale and rounds only for display. **Missing evidence drops out of the denominator. A measured zero stays in it.** A dash means no comparable data.

| Criterion | Default | Measurement |
|---|---:|---|
| Style and instruments | 95 | Album style tags and track features, excluding genre tags and the generic other category |
| Genre | 90 | Shared album genres |
| Rhythm and tempo | 60 | $e^{-\Delta\text{BPM}/15}$ using absolute difference. Albums need four tempos for a rounded median. |
| Lyrics | 20 | Text similarity or editorial tags. Seed albums use up to four frequent themes. |
| Era | 8 | $\max(0,1-\Delta\text{years}/24)$ using the absolute release year difference |
| Chord sequence | 30 | Ordered roots and chord qualities |
| Harmonic progression | 75 | Root intervals and chord qualities at each transition |
| Structure | 18 | Order and repetition of sections |

The Sørensen–Dice coefficient is twice the overlap divided by the sum of set sizes. Three shared genres out of four on each side yield 6/8 = 0.75.

With both sources, the style base combines 53% album tags and 47% track profiles. Comparable profiles alone receive full weight. Tags alone receive full weight when both profiles are absent and 65% if only one profile exists. Final style uses 90% of the base plus 0.10 for a shared artist. Artist identity alone cannot supply a missing base.

Weights are relative. Doubling all within range leaves the score unchanged. Under [Adjust affinity](src/features/settings/affinity.js), choose a preset or move a slider for Manual. Keep at least one positive weight. **Apply** saves changes. **Reset** selects Original. **Restore affinity** restores the pre-shuffle selection.

| Preset | Style | Genre | Tempo | Lyrics | Era | Chords | Progression | Structure |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Original | 95 | 90 | 60 | 20 | 8 | 30 | 75 | 18 |
| Rhythm | 50 | 45 | 100 | 10 | 5 | 10 | 20 | 30 |
| Harmony | 35 | 25 | 20 | 5 | 5 | 85 | 100 | 60 |
| Lyrics | 35 | 40 | 15 | 100 | 10 | 10 | 20 | 10 |
| Style | 100 | 85 | 25 | 10 | 15 | 10 | 20 | 10 |

The language filter accepts all languages, the reference language, English, Spanish or either English or Spanish. It combines explicit language, edition information, per-recording data and available lyrics. An English title alone cannot classify a Punjabi recording by Shubh. Sparse text, transliteration and multilingual songs can cause errors. Active filters omit unknown and instrumental tracks. Presets affect songs, albums and artist comparisons. Genre hierarchy remains editorial.

### A reproducible example

Compare Coldplay's **The Scientist** from *A Rush of Blood to the Head* with **Trouble** from *Parachutes*. Use the bundled editions, original weights and no personal edits.

| Criterion | Calculation | Weighted contribution |
|---|---|---:|
| Style and instruments | Two shared tags in sets of two and three, identical profiles and artist. 0.9 × (0.53 × 0.8 + 0.47 × 1) + 0.1 = 0.9046. | 85.937 |
| Genre | All four genres match. | 90.000 |
| Tempo | 74 versus 70 BPM gives $e^{-4/15}$. | 45.956 |
| Lyric themes | Regret is shared across two sets of three themes. | 6.667 |
| Era | 2002 versus 2000 gives 1 − 2/24. | 7.333 |

The included edition of *Trouble* lacks a composition profile. The five remaining weights total 273. The result is 100 × 235.893 / 273 ≈ **86.41%**, displayed as **86%**. Adding a profile can change the result.

<details>
<summary>Reproduce the calculation with Node.js from the repository root</summary>

This runs the catalog and engine used by the tests without external requests or browser preferences.

```bash
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { engineFiles } from './build.mjs'
import { spanishModule } from './tests/localized-module.mjs'

const read = file => readFileSync('./src/' + file, 'utf8')
const catalog = JSON.parse(read('data/catalog.json'))
const source = [...engineFiles.map(read), 'return {item, match, weights}'].join('\n')
const engine = spanishModule('SEED', 'matchMedia', source)
const { item, match, weights } = engine(catalog, () => ({matches: false}))
const song = title => item(catalog.find(a =>
  a.artist === 'Coldplay' && a.tracks.includes(title)), title)
const result = match(song('The Scientist'), song('Trouble'), true)

console.table(Object.entries(result.values).map(([criterion, similarity]) => ({
  criterion, similarity, weight: similarity == null ? 0 : weights[criterion]
})))
console.log(result.mass, result.percent) // 273 86
JS
```

</details>

### Chords and structure

In **Compare → Songs**, open the chord and structure editor to inspect sources or enter a representative transcription. Sonexo uses simplified form and chord excerpts. Section durations and automatic chord extraction from audio are outside this calculation.

The [composition engine](src/core/harmony.js) compares sequences of lengths $m,n$ using $1-d/\max(m,n)$. Each insertion, deletion or substitution costs one unit.

- **Sequence** groups enharmonic notes such as `C#` and `Db` and simplifies extensions and inversions.
- **Progression** uses intervals modulo 12 and chord qualities at both ends. Lady Gaga's *Poker Face* (`G#m E B F#`) and Dua Lipa's *Physical* (`Am F C G`) have different roots throughout and identical transitions. They score 0% on sequence and 100% on progression.
- **Structure** preserves repetition. In `I V P C V P C B C O`, I denotes intro, V verse, P pre-chorus, C chorus, B bridge and O outro. S denotes instrumental, R refrain and D drop.

Each field accepts 2–48 elements or an empty value. Clear both and save to restore the original. For albums each track takes its best comparable match on the other record in both directions. Results can reuse a track. A single annotated pair can drive the entire score, so check coverage.

### Lyrics

Open **Lyrics** to view text and source. The [server](api/lyrics.js) checks title, artist and album against [LRCLIB](https://lrclib.net/), preferring exact matches and rejecting incompatible editions. The reader distinguishes instrumental recordings, missing text and service errors. Resize from a lower corner, use arrow keys with the handle focused or double-click to reset.

The map renders immediately. With lyrics enabled and center text available, it checks up to three direct recommendations or eight at weight 80 or above. Language filters may also request center lyrics. Data saver suppresses automatic map lookups. Compare requests both songs. The tab caches up to twelve results for ten minutes and 128 profiles in memory. Full lyrics stay out of local storage.

[Analysis](src/core/lyric-profile.js) removes section marks and compares normalized log-frequency vectors. Vocabulary contributes 45%, multilingual theme families 30%, adjacent pairs 10%, mean line length 7.5% and line repetition 7.5%. Available components are renormalized. A 40% match supplies lyric evidence. Language alone contributes nothing. Sparse texts fall back to editorial themes. The map waits for active gestures to end before updating.

The [personal text comparison](src/features/compare/vocabulary.js) uses lowercase, accent-normalized word counts and cosine similarity. Frequent words carry more weight and word order is ignored. Shared vocabulary can express different ideas.

### Links and stars

At genre weight 70 or higher, generic instruments across genres count less and metal stays within its family. Lower the genre weight to explore crossovers.

1. **Direct link.** A positive score needs an enabled signal such as a shared tag or profile, tempo within 10 BPM, sequence or progression ≥ 50%, or structure ≥ 60%. The same artist can qualify with comparable active style. A gap of up to five years alone qualifies only when era is active and style, lyrics and genre are off.
2. **Filled star.** The unrounded score must reach 50% with two musical criteria. Style and instruments count together. Year and artist carry no independent musical evidence. The foundation must reach 40% style, 50% genre or 50% sequence or progression.
3. **Track evidence.** When tempo, lyrics or composition are active, require an enabled track signal such as a gap ≤ 10 BPM, shared instrumentation, lyric themes ≥ 25%, sequence or progression ≥ 50%, or structure ≥ 80%.
4. **Catalog estimate.** Distinct external releases without instrumental profiles or comparable tempo, chord, progression or structure data can qualify with style and genre both ≥ 75% and total ≥ 80%. The card labels this estimate.

The star stays tied to the first layer. If no song meets the filled-star requirements, an outline marks the best positive valid direct match. No valid links means no star. Expanded albums highlight the best numbered track and suggestion pair. Loop highlights the next eligible candidate.

### Recording versions

The [version filter](src/core/versions.js) normalizes the main artist and title, including guest credits and live, acoustic and remastered labels. Recommendations, playlists and Loop use this identity to prevent repeats. Search and playback preserve editions. Alternate titles can slip through and distinct arrangements can share a key.

### Why the network changes

A and B can have a symmetric score and different competitors. Sonexo starts with one candidate per album, prioritizes star eligibility, orders by score and alternates artists before filling up to eight direct slots. **Origin** retains the return link for like types. Loop excludes that origin.

ListenBrainz contributes candidates that Sonexo scores locally. Acoustic comparison uses a separate scale. Tempo weighs twice as much as onset, danceability or dynamic complexity. Matching key and mode weigh 0.35 when both are known. Tempo and at least one rhythmic or dynamic measure are required. The filled star still requires local musical evidence.

## Discovery modes

### Genres and artists

Select **Genres** to follow a style or search by English or Spanish name or alias. Try Latin → Tropical → Bachata → Urban Bachata. Parent genres include their descendants. Cross-links such as Post-rock to Shoegaze allow navigation without merging repertoires.

Select the center to filter tracks by title, artist or album. The [genre directory](server/genre-catalog.js) combines up to 100 iTunes entries and 50 unique ListenBrainz IDs. The browser also checks up to 30 MusicBrainz results for matching tags with positive votes. Results overlap. Tags attach to recordings and late responses cannot replace a new selection. A failed request differs from an empty search. Retry or visit the parent genre. **Surprise me** picks another node with songs.

Artist search checks local results first. With two or more characters and no exact match it waits 550 ms before querying iTunes. Select a performer or **Top 10** to open the [song tree](src/features/map/artist-tree.js). Read left to right in rows of two, four and four. The numbers indicate rank. Use the related artists view to return. A limited catalog may supply fewer than ten tracks.

[Stream reports](api/streams.js) use the [global Kworb list](https://kworb.net/spotify/songs.html) with its UTC lookup date or registered artist reports with publication dates. The browser reuses results for an hour. A [dated fallback](src/data/stream-reports.json) covers 37 artists. Streams, weekly Billboard rank and musical affinity are independent.

The [artist model](src/core/musical-network.js) considers up to 1,600 album and track entries from the seed and recent external releases. It excludes intros, skits, outros and duplicate versions. For each artist, select up to six songs across albums, favoring tempo, instrumentation and composition evidence. Score every pair with `linkedScore` and treat missing links as zero. Average each A track's best match in B, repeat from B to A and average the two means. Directional results of 70% and 60% give 65% either way. The star needs at least a 50% mean and two musical criteria in the best pair, excluding era. The detail panel offers up to five alternatives.

### Shuffle and restore

For $k$ slots, [Shuffle Affinity](src/core/shuffle-affinity.js) considers up to the first $8k$ new titles. The cutoff is 70% of the score at position $k$ or the last available position. For score $s$, uniform draw $U$ and $a$ previous uses of that artist, compute

$$
q = -\log(1-U)\frac{(1+2a)^2}{s^3}
$$

Choose the lowest value, remove that track and repeat. Previously seen candidates fill remaining slots only after fresh ones run out. History retains up to 48 reference and weight combinations. The first shuffle saves the original choice for restoration across subsequent shuffles.

### Affinity Loop and alternatives

The [session controller](src/features/player/affinity-loop.js) separates a confirmed song from a loading candidate. The [next-track selector](src/features/player/next-in-loop.js) excludes the reference, origin, scheduled recordings and failed attempts. It can expand the search before accepting less evidence. The queue, animation and indicator use the same selection.

The winning song and up to five alternatives all use the same branch origin. During Loop, visited and unavailable tracks are excluded. Selecting an alternative centers it at the current scale. Press ▶ to play. See [Different artist](#different-artist) and [queue logic](docs/README.md#shuffle-and-loop).

## Map engine

Each cover is an HTML button. SVG curves share `#plane` with those buttons. The 3D view projects coordinates in JavaScript and reuses elements so focus and playback events carry across dimensions.

### Graph state

| Field | Meaning |
|---|---|
| `records[i]` | Item `v`, parent index, depth, local `x,y`, size `s`, label width `l` and relationship data |
| `bands[d]` | Indices in a layer |
| `leaders[d]` | Best eligible index or −1 when no link qualifies |

[Origin](src/features/map/origin.js) keeps the parent when reference types match. A return path without evidence can carry `linked: false` and score zero. [History](src/features/map/history.js) keeps up to five graphs without visual elements across 80 steps. [Navigation](src/features/map/navigation.js) reuses a graph when dimensions and weights match.

### Layout and growth

[Layout](src/features/map/layout.js) reserves up to eight initial positions. [Network](src/features/map/network.js) sorts slots by distance and places the strongest direct matches first. Radius can shrink up to 19% on large screens or 9% at width ≤ 680 px or height < 580 px. Distance is relative in the front view.

Zooming out adds 5–11 proposed positions per layer below 681 px and 7–19 otherwise, subject to collisions and available songs. `branchOptions` keeps up to `positions − 1 + 7` candidates per origin so seven alternatives remain even after earlier slots fill. It rewards new titles and connections, penalizes distance and repeated artists, and computes detailed explanations only for selected matches. In outer 2D branches, stronger siblings get closer slots.

### Links, stars and percentages

`weightBand` normalizes cover intensity within each layer as (score − minimum) / (maximum − minimum), using 1 for ties. `wireAppearance` scales width with squared affinity and opacity with affinity to the power 1.5. Zoom attenuates secondary branches more quickly. Genre connections use editorial weights. Ordinary branches use cubic curves and open albums use quadratic curves. Cross-links allow up to two lateral connections per node and avoid covers.

In A → B → C, C could score 10% against A and 81% against B. The card can show both, with the center first. B–C cannot displace A's star. The leading thumbnail stays available when depth or zoom obscures the first layer. Numbered tracks show album positions.

### Camera and projection

[Viewport](src/features/map/viewport.js) scales layer `d` at level `L` by `0.73 ** (max(0, L) − d)`. Each level shrinks the previous layer to 73%. Below level zero the whole plane enlarges to 2.4× in 2D or 4× in 3D. Zoom around point `p` updates translation `t` to `p − (p − t) × scaleRatio`.

In 3D, angular ordering offsets successive rings by 0.52 radians. High affinities receive front-facing positions first. Album suggestions share angles with their tracks. Yaw and tilt use perspective `1 / (1 − 0.16 × z)`. Depth controls scale, opacity, stacking and label priority. One projection per index drives both covers and curve endpoints. SVG `offset-path` keeps beams on their curves. Returning to 2D restores the original paths.

### Gestures and rendering budget

Pointers track drag after 6 px. Pinch midpoint pans, distance ratio zooms and angle changes rotate outside a 0.12 radian dead zone. Safari scale events become increments. Duplicate gestures and synthetic clicks after a drag are filtered.

The renderer batches updates through `requestAnimationFrame`, adding at most one layer per frame. Pan reuses paths. A fast pinch with unchanged angle and Loop off can transform HTML and SVG groups until final projection. Touch drags and dense maps with at least four visible layers defer guide and opacity updates. Wheel bursts end after 130 ms.

Beams reuse up to six elements on desktop, four on phones and three on constrained devices or dense maps. Gold follows the leader. Other beams select available paths in the outer two visible layers with staggered, tempo-sensitive timing. Mobile targets 30 updates per second. My Orbit can reach 60 in playback and targets 30 with video or while idle. Automatic mobile 3D zoom updates every 100 ms of animation. Data saver, idle time and missed frames reduce background work. Interaction or recovery restores detail.

[Camera implementation](docs/README.md#map-and-camera) · [Performance measurements](docs/README.md#performance-measurements)

## Playback and accounts

Open **More → Playback → Change video**. The **Back** arrow at the top left returns to Playback. Select it again to return to the same spot in More. **×** or **Escape** closes the entire menu.

Use **More → Saved** for your library and **More → Playback** for music services and preferences. The [player](src/features/player/player.js) follows the center before playback and the active track afterward. Select a service beside the player or use the mobile source selector. [Account settings](src/features/account/account.js) remember the browser's choice. Sign-in, playback and playlist export use separate authorizations.

### iTunes previews

Apple previews are the default sample source. With a MusicKit token and track ID, non-touch devices can compare up to three samples and choose the longest measurable one. Touch devices start the request on first tap. If a URL is missing, [/api/preview](api/preview.js) checks the US store and then the browser region if different. It checks title and artist, prioritizes ID and then album, and redirects `play=1` requests to Apple.

### Apple Music

An external link opens Apple Music. The embedded player owns its own session. For full playback inside the map, authorize MusicKit under Playback with a compatible subscription. The [client](src/services/apple-playback.js) waits for session recovery, checks the subscriber storefront and matches by ID or title and artist. It checks authorization, preview flags and actual duration. Availability varies by edition.

### Spotify

Open **More options → Playback → Spotify** or **My library → Music services**. If you see **Link to my profile**, authorize your Spotify Premium account. Sonexo returns to your selection. Press **Play** if your browser asks for a gesture. In a new tab or on another device, sign in to the same Sonexo profile and choose **Spotify** to use the saved connection.

**Stop using Spotify** releases the browser player and keeps the link. **Unlink** removes the saved connection from the profile. To revoke access at Spotify, visit [Connected apps](https://www.spotify.com/account/apps/). Your Sonexo sign-in stays separate from music playback.

Full playback requires Spotify Premium and an account with access to Sonexo. When account access is unavailable, Sonexo keeps the [official embedded player](src/services/spotify-embed.js) available for recognized tracks. You can also paste a Spotify track URL or URI in Search. Use the Spotify card to pause, resume and seek. The controls below it manage the queue, Affinity Loop and Sonexo actions. Spotify determines availability and playback length. When linking is paused, **Sign in on Spotify** opens Spotify separately. It does not connect the account to Sonexo.

When a track is missing from the local index, Sonexo checks public chart reports for an exact artist and title match. If a manual selection cannot be identified, use **Search on Spotify** and paste the track link. During Affinity Loop, Sonexo skips unidentified candidates and stays on Spotify. Press **Play** on the card if the browser blocks the next start.

Sonexo handles the application registration centrally. Listeners never enter developer credentials. See [Spotify sign-in and playback](docs/README.md#spotify-sign-in-and-playback) for deployment settings, permissions and test cases.

### SoundCloud

Paste a public track or playlist in Search, the player, Playback or Saved. Add and play the link or open SoundCloud search in another tab. The [local library](src/features/library/soundcloud.js) stores links and metadata per browser and profile. Playlists expand into tracks. Filter by song, artist or genre. Clearing site data can remove these entries.

The [adapter](src/services/soundcloud.js) uses [oEmbed](https://developers.soundcloud.com/docs/oembed) and the [official widget](https://developers.soundcloud.com/docs/api/html5-widget). Territory and permissions affect playback. Press ▶ inside the widget if autoplay is blocked.

### Player controls

Service buttons sit alongside lyrics, Loop, album, sharing and library controls. The [volume slider](src/features/player/player-tools.js) adjusts the active output where supported. Tap the speaker to mute or restore the previous level. Use the phone buttons where software control is unavailable.

Apple Music, linked Spotify and SoundCloud artwork fills the height of the controls. The Spotify embed shows the artwork and playback controls once. Narrow layouts wrap the remaining actions below it. In portrait, side margins typically range from 12–22 px plus safe-area constraints. Expanded video uses a row above the player in portrait and can move to a side column in landscape.

### YouTube video

**More → Playback** contains automatic YouTube playback and continuous playback where supported. Both default to on and respect saved opt-outs. Apple Music or Spotify retains priority when selected. A blocked autoplay attempt can require **Play with sound**.

Playback starts in the bar. On desktop the video replaces the left cover. Detach it to move the same viewer within the page or dock it again without losing position. The [embedded player](https://developers.google.com/youtube/iframe_api_reference#Requirements) retains its minimum dimensions. **Change video** lists alternatives or accepts a link. External account links are grouped separately.

Manual links take priority. The resolver favors clean title matches, then lyric videos and short artist or audio labels. With a server key it searches embeddable videos and checks availability in batches. Without one it can use public results, bundled links, MusicBrainz and [TheAudioDB](https://www.theaudiodb.com/free_music_api). Channel restrictions or provider changes can prevent a match.

Affinity Loop, albums and ordered playlists prepare the next YouTube video ID at 40% progress or within 35 seconds of the end. Sonexo skips speculative requests when offline, hidden or saving data. When possible it switches tracks in the same visible player. A missed end event can be recovered when the player reports that the current video has ended.

Choose **Playback → External links and accounts → Open in YouTube Music** to open the current video with a time parameter or search for a song. The receiving app controls availability and seeking. Embeds can still pause for buffering, ads, autoplay restrictions or a hidden player.

### YouTube Picture-in-Picture

While a video is playing, switching tabs or minimizing can request **Picture-in-Picture** when continuous playback is enabled. Automatic PiP returns to the bar when the tab becomes visible. Explicit PiP stays open until closed. **Play** keeps the video inline. Sonexo uses no ordinary pop-up as a fallback. Browser permissions, the video and provider rules determine availability.

If the browser blocks autoplay in an open PiP window, press **▶** inside the YouTube video. Returning to Sonexo before playback starts restores the original track position.

- **Chrome and Edge.** [Automatic PiP](https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback) may require permission or a user gesture. Choose PiP before leaving if needed.
- **Firefox.** Check [native PiP](https://support.mozilla.org/kb/about-picture-picture-firefox) and [autoplay settings](https://support.mozilla.org/kb/block-autoplay). A hidden viewer can pause. Returning restores playback only when it was previously playing.
- **iPhone and iPad.** Open PiP → Full screen and use the system control if available. The [viewer](https://developers.google.com/youtube/player_parameters#playsinline) may reload at the current position and need another tap. Close full screen to return to embedded video. Continue in YouTube opens the current position externally.

Signing in with Google does not grant YouTube playback privileges. YouTube manages the viewer, subscription and [background playback](https://support.google.com/youtube/answer/6308116?hl=en). See [YouTube policies](https://developers.google.com/youtube/terms/developer-policies), [iOS support](https://support.google.com/youtube/answer/7552722?co=GENIE.Platform%3DiOS&hl=en) and [handoff details](docs/README.md#youtube-and-tab-changes).

### Project configuration

Set environment values before starting Node or deploying to Vercel. The [build](build.mjs) exposes public client IDs and any fixed MusicKit web token. Keep signing keys and server credentials outside the repository and client bundle.

| Variable | Use |
|---|---|
| `BLOB_READ_WRITE_TOKEN` | Private Vercel Blob store for profiles and saved public selections. Server only. |
| `SONEXO_BLOB_READER` | Independent server marker for [protected Blob reads](https://vercel.com/docs/vercel-blob/security#firewall-and-waf-integration). Restrict any exception to the private store host, GET, [profile and galaxy documents](server/private-json.js) and an exact `x-sonexo-reader` match. Blob authentication still applies. |
| `SONEXO_GOOGLE_CLIENT_ID`, `SONEXO_GOOGLE_CLIENT_SECRET` | Set authorized origins for Google sign-in. The optional server secret enables the code flow with PKCE. |
| `SONEXO_APPLE_SERVICE_ID`, `SONEXO_APPLE_TEAM_ID`, `SONEXO_APPLE_KEY_ID`, `SONEXO_APPLE_PRIVATE_KEY` | Sign in with Apple. Register the HTTPS `/api/auth` callback for every domain using a code flow. |
| `SONEXO_SPOTIFY_CLIENT_ID` | Public Spotify ID for Sonexo. Production uses `https://www.sonexo.app/`. |
| `SONEXO_SPOTIFY_PAUSED` | Set to `1` to suspend public browser sign-in and direct export. Private profile linking is configured separately. |
| `SONEXO_SPOTIFY_PROFILE_SHA256`, `SONEXO_SPOTIFY_LINK_KEY` | Server-only profile restriction and encryption key. See [profile setup](docs/README.md#spotify-sign-in-and-playback). |
| `SONEXO_MUSICKIT_TEAM_ID`, `SONEXO_MUSICKIT_KEY_ID` | [Apple Developer](https://developer.apple.com/account/) team and MusicKit Media Services key identifiers. |
| `SONEXO_MUSICKIT_PRIVATE_KEY` | P-256 `.p8` PEM, allowing actual line breaks or escaped `\n`. Use a sensitive server variable. |
| `SONEXO_MUSICKIT_ORIGINS` | Comma-separated HTTPS origins without trailing slashes. Defaults include `https://www.sonexo.app`, `https://sonexo.app` and `https://sonexo-music.vercel.app`. Local development adds `http://127.0.0.1` with the server port. |
| `SONEXO_MUSICKIT_WEB_TOKEN` | Public alternative to server signing. Renew it before expiry and restrict its allowed origins. |
| `SONEXO_YOUTUBE_CLIENT_ID` | Build-time Google web client ID for [private playlist export](#export-to-youtube). |
| `SONEXO_YOUTUBE_API_KEY` | Optional runtime server key for video search and playlist reads. |
| `SONEXO_STORY_CLIPS` | JSON array of authorized video audio clips, one specific edition per entry. |

With the three signing values, [/api/musickit](api/musickit.js) takes precedence over a fixed token. It signs a 24-hour ES256 JWT and refreshes it on request when less than an hour remains. The client asks again within five minutes of expiry. A static deployment alone cannot run the signing endpoint.

A story entry has the form `{"artist":"…","title":"…","album":"…","url":"https://…"}`. Host each public file of up to 4 MiB on Sonexo or public Vercel Blob. Use only clips cleared for distribution, edits, synchronization and social sharing without extra attribution. Playback previews are independent of this catalog.

### Playlists and export

**Similar playlist** [selects](src/features/playlist/mix.js) up to 15 tracks from first-level links and the catalog. It excludes the starting album and repeated recordings. Scores use the original reference and current weights. Older rows without references can lack data. Remove tracks, rename a mix or play it. The browser remembers the latest mix. Recent listening lists take 5, 10, 20 or 50 distinct songs in playback order.

[Transfers](src/features/playlist/transfer.js) require destination permission. [Apple Music](src/services/apple-export.js) searches the subscriber storefront. [Spotify](src/services/spotify.js) requests `playlist-modify-private` separately and skips ambiguous matches. Compare confirmed totals with your selection before retrying. Copying or downloading TXT produces one `artist - title` reference per line for tools such as [Soundiiz](https://soundiiz.com/webapp). These exports contain no audio.

#### Export to YouTube

Open a similar or personal playlist, edit its title and choose YouTube. **Open in YouTube** passes available IDs as a temporary queue. **Create private playlist** requests permission, writes videos in order and reports unresolved tracks. [YouTube Music](https://support.google.com/youtubemusic/answer/7205933?hl=en) displays the videos it recognizes as music. [Text import](https://soundiiz.com/tutorial/import-text-to-youtube) is another option.

Enable [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com), create a web client in [Google Auth Platform](https://console.cloud.google.com/auth/clients) and register JavaScript origins such as `https://www.sonexo.app`, `https://sonexo.app` and `http://127.0.0.1:3000`. Configure audience and test users, complete any required verification and rebuild with the public ID ending in `.apps.googleusercontent.com`.

The [exporter](src/services/youtube-export.js) requests `youtube.force-ssl` through [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model) only on creation. The operation keeps the token in memory and sends it directly to Google. [Revoke access](https://myaccount.google.com/connections) in your Google account. The server search key is independent.

## Project layout

| Location | Responsibilities |
|---|---|
| [src/index.html](src/index.html), [src/main.js](src/main.js) | Markup, startup, keyboard shortcuts and session recovery |
| [Styles](src/styles/), [assets](src/assets/) | Responsive layout, themes, logos and icons |
| [Data](src/data/), [core](src/core/) | Catalog, tags, storage and affinity engine |
| [Features](src/features/) | Maps, 3D, search, comparisons, player, accounts, library, playlists and motion |
| [Shared components](src/shared/), [services](src/services/) | Reusable UI and provider adapters |
| [API](api/), [server](server/) | HTTP handlers, identity, storage and TV signaling |
| [Tests](tests/) | Behavior, simulated integrations and builds |
| [build.mjs](build.mjs), [server.mjs](server.mjs), [vercel.json](vercel.json) | Compilation, local server and deployment |

### From source to first cover

The build validates the catalog, injects seed data and public configuration, concatenates modules in execution order and checks JavaScript syntax with Node. Scripts share a scope. CSS compiles separately. Asset hashes refresh modified files. GitHub artwork adapts to light and dark backgrounds.

[Language support](src/shared/language.js) captures initial labels once. Dynamic components use `tr(es, en)`. [Musical terms](src/shared/music-terms.js) translate at display time without changing identifiers. Startup installs shortcuts, starts charts and restores sessions or pending transfers. Navigation and audio maintain separate state. Request versions prevent old results from taking over a new screen.

### Server API

Node listens on `127.0.0.1` and serves compiled resources and the same handlers Vercel uses. In-memory caches are per instance and can start empty. See [API troubleshooting](https://github.com/sr3m/sonexo/wiki/API).

| Handler | Request | Result |
|---|---|---|
| [Search](api/search.js) | GET with one of `term`, `artist`, `id`, `artistId` or `genre` | Catalog or genre results with partial-response support |
| [Lyrics](api/lyrics.js) | GET/HEAD with artist, title and optional album | Text, instrumental flag and source. A miss returns 404. |
| [Streams](api/streams.js) | GET/HEAD with optional artist | Cumulative plays, source and date for supported reports |
| [Chart](api/chart.js) | GET/HEAD | Dated Top 50 with rank, title and artist plus legacy first-place fields |
| [Artists](api/artists.js) | GET/HEAD, optional `portrait` and `appleId` | Ranked top three with snapshot marker or portrait source, URL and nullable image |
| [Story audio](api/story-audio.js) | GET/HEAD with artist, title and album | Authorized audio, 204 for no match or 502 on upstream failure. [Incompetech](https://incompetech.com/music/royalty-free/licenses/) works include video attribution under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). |
| [Preview](api/preview.js) | GET/HEAD with artist and title, optional album, appleId, country and play=1 | Metadata or 307 to Apple. Invalid request 400, missing sample 404, upstream error 502. |
| [MusicKit](api/musickit.js) | GET from app | Developer token and expiry or 503 if unavailable |
| [Profile](api/profile.js) | Same-origin JSON POST | Registration, sessions, preferences and activity with revision checks |
| [Auth](api/auth.js) | Identity callback | Sign-in or account linking |
| [Galaxy](api/galaxy.js) | POST a selection or GET with id | Public map code or saved orbit. Short links serve [HTML](server/galaxy-page.js) and a [JPEG preview](server/galaxy-image.js). POST with `tv=1` handles encrypted pairing and compatibility state. |
| [YouTube](api/youtube.js) | GET with artist and title, optional artistId, mbid, details=1 and exclude | Preferred ID and up to five detailed alternatives. Exclude accepts up to five comma-separated IDs. Identical in-flight requests are shared. |
| [Playlist import](api/youtube.js) | GET with playlist and optional Mix seed | Videos and partial status. [Limits and errors](docs/README.md#from-playlist-to-galaxy) |

### Deploy on Vercel

Import the repository at its root. [vercel.json](vercel.json) runs `npm run build` and serves `dist/`. Configure each environment before building. Verify allowed origins and Spotify callbacks for custom domains. Check map, API and language switching in preview, then verify the production domain serves the expected commit.

## Versions and builds

[Live build](https://www.sonexo.app/version.json) · [Changelog](CHANGELOG.md) · [Release procedure](docs/README.md#versioning)

| Change | Rule | Example |
|---|---|---|
| Minor | Every ten independent fixes or adjustments increment the third number. | `1.1.0` → `1.1.1` |
| Important group | Closing a group increments the middle number and resets the third. | `1.1.3` → `1.2.0` |
| Radical | A fundamental redesign increments the first number and resets the rest. | `1.2.4` → `2.0.0` |

Count each improvement once across commits, implementation, tests and documentation. An open tab may still run an earlier build.

## Analytics and performance

Enable [Web Analytics](https://vercel.com/docs/analytics/quickstart) on Vercel and deploy. [Speed Insights](https://vercel.com/docs/speed-insights/quickstart) also loads from the app's domain. The framework-free integration in [main.js](src/main.js) uses no custom events or keys.

- Only the HTTPS home page on `sonexo.app` and `www.sonexo.app` qualifies. Galaxy links, parameters, fragments, callbacks, previews and local development are excluded. Sonexo checks Global Privacy Control and Do Not Track at load and before sending.
- Visits are estimated from page views. Moving the map, searching and changing songs create no new page views. Speed Insights measures loading, visual stability and responsiveness.
- Fingerprinted `/assets/` URLs with `?v=` can be reused for 24 hours. HTML, API responses and metric scripts use their own rules.

The [Hobby plan](https://vercel.com/docs/plans/hobby) has separate [Analytics](https://vercel.com/docs/analytics/limits-and-pricing) and [Speed Insights](https://vercel.com/docs/speed-insights/limits-and-pricing) quotas. Collection can pause at a limit. The project firewall records bursts of galaxy POST requests. The server independently limits them to 24 per minute per IP and instance.

## Tests and troubleshooting

After dependency changes run `npm ci`, `npm audit` and `npm audit signatures`. The Zod override in [package.json](package.json) applies to `@vercel/cli-config@0.3.1` because of [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Remove it once the Vercel Blob chain supplies a fixed version and verify with `npm ls zod`.

Run `npm test` for the full suite or select a group.

```sh
node --test tests/music.test.mjs tests/harmony.test.mjs tests/leader-affinity.test.mjs
node --test tests/gestures.test.mjs tests/song-zoom.test.mjs tests/3d.test.mjs
node --test tests/playlist-import.test.mjs tests/orbit*.test.mjs tests/tv-*.test.mjs
node --test tests/locale.test.mjs tests/music-terms.test.mjs tests/playlist-affinity.test.mjs tests/youtube-export.test.mjs
node --test tests/header.test.mjs tests/artists.test.mjs tests/musical-network.test.mjs tests/network-search.test.mjs tests/affinity-presets.test.mjs
npm run build
```

Simulated service tests cover responses and failures. Real subscriptions, territories and editions can differ.

| Symptom | Check |
|---|---|
| Old ranking | Compare the badge date with `/api/chart` and the source. |
| No star | Check language, active criteria, positive direct links and remaining unplayed candidates. |
| Text cover | The image is loading or unavailable. The score uses musical data. |
| Only a preview | Check provider, site authorization and edition. External player sessions are independent. |
| Language resets | Check local storage permission for the domain. |
| Slow gestures | Hold song and zoom constant. Compare 3D and background motion on and off. Note video, preview and recent tab changes. |

Include version, first seven commit characters, device, browser and reproduction steps in reports. See [measurements by operation](docs/README.md#performance-measurements).

## Contributing

1. Branch from `main`. Preserve album and track order because profiles can depend on positions. Append new entries and document their sources.
2. Register new JavaScript and CSS in [build.mjs](build.mjs). Supply UI and accessible labels in both supported languages and keep internal keys independent of translation.
3. Add a [test](tests/), run `npm test` and `npm run build`, and check keyboard, mouse, touch, both languages and reduced motion for UI changes.
4. Write GitHub documentation and release notes in English. Update both READMEs, the changelog and affected wiki pages. Describe the problem, reproduction steps and verification in your pull request. Omit tokens, cookies, keys, signing files and private screenshots.

## License and attribution

Sonexo's original code uses the [MIT license](LICENSE). Retain the copyright and license notice when redistributing it. The npm `private` flag prevents accidental package publication.

Frame export loads [Mediabunny](https://github.com/Vanilagy/mediabunny) by Vanilagy and contributors as a separate, unmodified module under [MPL 2.0](https://mozilla.org/MPL/2.0/). The [original package](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.7.tgz) includes its source.

The code license grants no rights to recordings, lyrics, artwork, trademarks or third-party catalogs. See [data sources](#data-sources) for attribution. Provider terms and availability apply to each integration.
