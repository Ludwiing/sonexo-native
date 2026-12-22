# Sonexo changelog

[Open Sonexo](https://www.sonexo.app/) · [Live build](https://www.sonexo.app/version.json) · [Wiki](https://github.com/sr3m/sonexo/wiki) · [Release process](docs/README.md#versioning)

## Pending changes

- **Important** Link Spotify playback to an eligible Sonexo profile with encrypted renewal and a separate unlink control.
- **Important** Sonexo Native: show the GitHub account in My profile, remember it in the system keychain and sync the library, My Orbit and playback preferences automatically.
- **Important** Sonexo Native: glide planets in My Orbit, spiral songs in and out and fly through the web's black hole to searched songs and back to My Orbit.
- **Important** Sonexo Native: sync the library through an end-to-end encrypted secret gist created on sign-in, linked on new computers with a one-time code.
- **Important** Sonexo Native for Mac installs from the Terminal without the Gatekeeper warning and, from 0.5.6, updates itself from a separately signed macOS manifest
- **Important** Sonexo Native searches YouTube directly for each song's video, so a browser security check on www.sonexo.app no longer makes every video appear missing
- **Important** Sonexo Native shares maps with short is.gd links that open the same map on sonexo.app, and opens is.gd map links pasted in the app
- **Important** Sonexo Native: My Orbit moves like sonexo.app's Songs orbit — each song on its own radius around a centered sun, one shared counter-clockwise turn with a sway per song, gold spiral arms, elliptical affinity bonds, travelling lights, tilted moon rings and the turning, rocking camera while a song plays
- **Important** Sonexo Native's song map and My Orbit move like sonexo.app: round orbits with their own sway, song-long breathing with an outer ring, staggered entries, and in My Orbit each song on its own orbit with moons, gold arms and blue bonds
- **Important** Sonexo Native shows synced lyrics like Apple Music, highlighting and following the sung line and seeking when a line is clicked
- **Important** Sonexo Native 0.5.15 pairs with sonexo.app through Google, checks matching codes and imports music into My Orbit alongside the GitHub library.
- **Important** Sonexo Native adds the Connections drawer with theme, artwork, language and affinity controls.
- **Important** Sonexo Native restores YouTube Music with Art Track preference, video, local recording and preview fallbacks.
- **Important** Sonexo Native 0.5.16 supports resuming read-only orbit sync across restarts when sonexo.app enables rotating refresh tokens and the user opts in.
- **Important** Rank song and lyric searches across providers and keep artist, guest and edition identity when updating a recording.
- **Important** Use the upstream YouTube catalog and compatible alternative videos for pre-playback failures.
- **Important** Separate catalog estimates from supported matches and keep Affinity Loop, manual queues and shared stars consistent.
- **Important** Share a reviewed public My Orbit snapshot with an optional display name and prepare temporary YouTube queues.
- **Important** Expand My Orbit into connected discovery systems and show distant song branches with separate center and parent affinities in Sonexo Native 0.5.18.
- **Minor** Sonexo Native 0.5.22 connects imported Metal songs to related subgenres so Affinity Loop can continue with Different artist enabled.

## 1.1.7 · 2026-12-21

- **Minor** Sonexo Native keeps the YouTube video playing beside the lyrics and lets Space play and pause with them open
- **Minor** Sonexo Native keeps the embedded video shown and playing with the lyrics open and switches open lyrics to the next song
- **Minor** Sonexo Native confirms sync for new GitHub accounts with imported music, handles long playlist titles and avoids counting a shared web total twice.
- **Minor** Sonexo Native keeps GitHub sign-in and library sync available while sonexo.app is connected.
- **Minor** Enable keyboard navigation and playback controls on a local mirrored TV view.
- **Minor** Keep neighboring covers and their connections visible when the center song changes in Sonexo Native 0.5.19.
- **Minor** Keep the Songs map and My Orbit turning while listeners zoom, hover or pause playback in Sonexo Native 0.5.19.
- **Minor** Try another matching video, linked audio or a labeled preview when YouTube blocks embedding in Sonexo Native 0.5.19.
- **Minor** Play a search result on its own song map and continue Affinity Loop from there while keeping explicit Play Next choices in Sonexo Native 0.5.20.
- **Minor** In Sonexo Native 0.5.21, follow the song played from a planet, keep manual queue choices and recalculate the next recommendation when Different artist changes.

## 1.1.6 · 2026-12-18

- **Minor** Sonexo Native draws the black-hole flight over the whole window, behind the player too
- **Minor** Sonexo Native's animation clock never steps back on a late YouTube report, a pause or buffering, so a merging planet does not move back along its path
- **Minor** Sonexo Native swallows the planet across the end of a YouTube song and the next video's measured start-up, so the merge finishes as the music changes
- **Minor** Sonexo Native learns the next video's start-up only from automatic changes to the queued song and lowers the estimate quickly, so the merge is neither cut short nor left waiting
- **Minor** Sonexo Native keeps the queued planet on its orbit and only spirals it in over the last eight seconds of the song
- **Minor** Sonexo Native draws each My Orbit ring from its laid-out orbit, so a planet gliding to another ring no longer leaves the rest of its lane off the drawn ring
- **Minor** Sonexo Native keeps the other planets, links and names visible while a planet is swallowed instead of fading the map out
- **Minor** Sonexo Native's song map moves like sonexo.app again: the queued planet drifts in over the whole song and the map fades while it is swallowed
- **Minor** Sonexo Native always opens with a random song from the day's global chart, as sonexo.app does, instead of a song from the listener's orbit
- **Minor** Sonexo Native keeps the rest of the song map visible while the next album is swallowed and ends the merge with the song

## 1.1.5 · 2026-12-18

- **Minor** Sonexo Native: always give a shareable sonexo.app link and use the web's button shapes and the Neon theme in every panel.
- **Minor** Sonexo Native: remove the two-player YouTube crossfade so YouTube songs change one at a time with the full merge animation.
- **Minor** Sonexo Native: keep the whole black hole in view during the flight instead of filling the screen.
- **Minor** Sonexo Native: fade YouTube songs out over the last four seconds and fade the next one in, with a single player.
- **Minor** Sonexo Native: find the repository that already holds the library on a new computer and choose the repository in My profile.
- **Minor** Sonexo Native: fly through the black hole when entering and leaving My Orbit.
- **Minor** Sonexo Native: explain in My profile when no repository is shared with the app and look again after installing it.
- **Minor** Sonexo Native finds the video for songs whose YouTube titles split the song, guest credit and labels with separators, while still skipping live, cover and remix uploads
- **Minor** Sonexo Native plays the YouTube video for every song: YouTube Music and the cover-art mode are removed, live and loosely titled artist videos are accepted, and failed searches retry and report a connection problem
- **Minor** Sonexo Native merges the next album into the center over the whole YouTube fade-out and finishes the merge at the end of the song

## 1.1.4 · 2026-12-17

- **Minor** Keep live takes, covers and unrelated uploads out of the automatic first YouTube pick.
- **Minor** Sonexo Native: open links in more Linux browsers and fall back to xdg-open unless the default is a web app.
- **Minor** Sonexo Native: keep read and execute permissions after a Linux self-update.
- **Minor** Sonexo Native: accept Linux player events only from the host page.
- **Minor** Sonexo Native: build the release signer inside the signing job and document environment protection.
- **Minor** Sonexo Native: find Art Tracks with remaster labels, featured artists or the lead artist's Topic channel.
- **Minor** Sonexo Native: remove playlists and galaxies, name recent-play playlists, show Adjust affinity in More options, add the Sonexo guide and link the sonexo.app privacy notice.
- **Minor** Sonexo Native: open pasted Spotify song links in search and let Affinity Loop skip songs Spotify cannot match.
- **Minor** Sonexo Native: build macOS for Apple silicon only and publish English GitHub release notes.
- **Minor** Sonexo Native: show Music services, My Orbit, saved songs and galaxy previews in My profile like the web, following the Neon theme.

## 1.1.3 · 2026-12-17

- **Minor** Keep sparse song maps expanding and wait for in-flight catalog searches.
- **Minor** Mix saved songs with unsaved affinity picks across personalized home refreshes.
- **Minor** Prepare the next YouTube video for albums and playlists, recover missed end events and hand off to YouTube Music.
- **Minor** Reduce search and playlist allocations, share portrait observers and skip redundant media resets during streaming.
- **Minor** Pan the map and My Orbit with Ctrl-drag or Command-drag while keeping rotation enabled.
- **Minor** Fall back to recent album covers when artist portraits are missing or fail to load.
- **Minor** Move Adjust affinity above Saved in Your music and remove zoom buttons from More options.
- **Minor** Include liked songs in Saved and My library without duplicating bookmarks.
- **Minor** Keep the mobile player height stable when YouTube loads and show the artist first.
- **Minor** Notify open tabs when a new build is available and let listeners postpone reloading.

## 1.1.2 · 2026-12-16

- **Minor** Keep YouTube Picture-in-Picture open when autoplay is blocked and let the listener press Play inside the video.
- **Minor** Show account linking status and separate Spotify sign-in when linking is unavailable.
- **Minor** Keep one set of artwork and playback controls for embedded Spotify tracks.
- **Minor** Advance Affinity Loop after a Spotify end reset and skip unresolved tracks on Spotify.
- **Minor** Resolve more Spotify tracks from public chart links, including Free Smoke and Is It Really You?
- **Minor** Expand the global home rotation and search chart to 50 songs.
- **Minor** Start signed-in listeners on a saved My Orbit song or a related discovery.
- **Minor** Add a Back arrow to submenus and restore the previous panel’s scroll position and focus.
- **Minor** Keep Cast screen in More options alongside the player shortcut.
- **Minor** Show the desktop layout prompt and switch in Cast screen only on phones and tablets.

## 1.1.1 · 2026-12-16

- **Minor** Keep playback running during Picture-in-Picture handoff in Chrome and Edge and offer an optional automatic mini-window if the browser rejects PiP.
- **Minor** Add continuous playback in Chrome and Edge to keep one YouTube window across tab changes and avoid jumps on return.
- **Minor** Add an optional Different artist filter to automatic Affinity Loop recommendations.
- **Minor** Allow affinity adjustments in My Orbit and update the next track without restarting playback.
- **Minor** Expand Apple Music, Spotify and SoundCloud artwork to the height of the controls and keep the title readable on phones.
- **Minor** Separate Saved from Playback and group music services, preferences and external links.
- **Minor** Start YouTube inline and use only PiP on tab exit or by request. Enable autoplay and continuous playback by default and restore the embedded player on return. This supersedes the earlier pop-up fallback.
- **Minor** Use Sonexo’s Spotify sign-in for playback and keep the embedded player available when account access is unavailable.
- **Minor** Show the song’s Galaxy title and a snapshot of its first orbit in shared link previews.
- **Minor** Resume the embedded Spotify track at the paused position from the Sonexo player.

## 1.1.0 · 2026-12-16

### Performance

- **Startup.** Production builds minify JavaScript and CSS. Map branches load smaller covers. My Orbit prepares Sun textures in a worker when supported. [Loading and rendering changes](https://github.com/sr3m/sonexo/commit/ed343922f6269214938ae564a0ae145ab7e82717).
- **Search and affinity.** The local catalog indexes albums by artist and title. Search skips card creation for discarded tracks. The engine reuses profiles during each calculation and explains only the selected results.
- **Galaxy and My Orbit.** The renderer can reuse the sky across frames. Moons share controls and create labels as needed. Closing the view releases references to the previous scene. [Engine changes](https://github.com/sr3m/sonexo/commit/f19cef6bfae5fdb5062761c5c927e2ca8b35331a) · [Measurements and limits](docs/README.md#performance-measurements).
- **Audio and TV.** Pausing Spotify stops the progress timer. The camera stops sending separate updates while the tab is mirrored or the page is hidden.

### Playback and navigation

- [Spotify](https://github.com/sr3m/sonexo/commit/9c2d868df1ca43be700e64600ec4fbf0b1baab17) tracks can open from a URL or URI. Full playback depends on authorization, account and device. The official embed has its own playback conditions.
- [Firefox and YouTube](https://github.com/sr3m/sonexo/commit/4f9bdf502148eb14742b57b72d9763f418fb5db1) handle tab changes and animation recovery more reliably. Floating video depends on browser permissions.
- Sonexo recognizes YouTube Mix links with a seed track and offers public radio when the personalized queue is unavailable. [Import](https://github.com/sr3m/sonexo/commit/1a8186b2c1e6433a9c9ad0433fb3a548644e339a) · [Fallback](https://github.com/sr3m/sonexo/commit/3613dcb8a87dafb2b61667ecfbbe56e56e9c2ab1).
- In [My Orbit](https://github.com/sr3m/sonexo/commit/5e41b6615e805198e26e7b88587008a87e643e1d), planets keep rotating when you open or close the **Next** card.
- The browser tab displays SONEXO. My Orbit, 3D and More now have equally sized header buttons.

### Build tracking

- The main page and TV view expose their version in HTML. Each build generates a static file with the version, Git revision when available, and JavaScript and CSS fingerprints.
- The release checks verify that npm, the lockfile and this changelog agree on the current version.

## Earlier history

The npm package already declared `1.0.0` before this log began. That version had no public tag. See the [Git history](https://github.com/sr3m/sonexo/commits/main/) for earlier changes.
