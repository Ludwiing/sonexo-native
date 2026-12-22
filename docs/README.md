> **Sonexo Native 0.5.22** · [Imported metal songs and related subgenres](native-matching.md#imported-metal-songs) · [Release notes](../desktop/RELEASE_NOTES.md)

> **Sonexo Native 0.5.21** · [Playing a planet and filtering by artist](native-matching.md#playing-a-planet) · [Release notes](https://github.com/Ludwiing/sonexo-native/releases/tag/v0.5.21)

> **Sonexo Native 0.5.20** · [Search playback and queue priority](native-matching.md#playing-a-search-result) · [Release notes](https://github.com/Ludwiing/sonexo-native/releases/tag/v0.5.20)

> **Sonexo Native 0.5.19** · [Continuous rotation, song transitions and YouTube playback](../desktop/README.md#whats-new-in-0519) · [Release notes](https://github.com/Ludwiing/sonexo-native/releases/tag/v0.5.19)

> **Sonexo Native 0.5.18** · [Discovery layers and branch comparisons](../desktop/README.md#whats-new-in-0518)

> **Sonexo Native 0.5.17** · [Song recognition and Affinity Loop](native-matching.md) · [Release notes](https://github.com/Ludwiing/sonexo-native/releases/tag/v0.5.17)

> **Sonexo Native 0.5.16** · [GitHub and sonexo.app in My profile](../desktop/README.md#whats-new-in-0516) · [Optional session renewal](../desktop/SESSION_PROTOCOL.md)

> **Desktop edition** · [Rust source and features](../desktop/) · [Read-only orbit sync](../desktop/README.md#my-profile-and-private-orbit-sync) · [Use one GitHub account across computers](../desktop/README.md#sync-your-library-with-github) · [Linux video display and album artwork](../desktop/README.md#whats-new-in-0412) · [Windows and Linux updates](../desktop/PUBLICAR.md) · [Mac install without the Gatekeeper warning](../desktop/README.md#macos-development-build) · [Mac packaging](../desktop/packaging/macos/). The manual below covers the upstream web app.

[Sonexo](../README.md) · **Documentation** · [Changelog](../CHANGELOG.md) · [Wiki](https://github.com/sr3m/sonexo/wiki) · [Code index](#code-index) · [Open the app](https://www.sonexo.app/)

# Inside Sonexo

For the Rust clients see [Recording identity and affinity](native-matching.md). It describes how to reproduce the four comparisons, check which recording was selected and distinguish web scores from Native recommendations.

Why can a 90% match miss the star? What survives a shared link? What happens when two devices edit the same playlist? This guide traces interface actions to the functions that determine their outcomes. Numbered source links preserve the historical [98f81b7 snapshot](https://github.com/sr3m/sonexo/tree/98f81b7fa21a75f7f28b3fcda87704464f782b32). For later changes, compare the same path on [main](https://github.com/sr3m/sonexo).

| Task | Follow |
|---|---|
| Learn the controls | [Walkthrough](#walkthrough) · [Gestures](../README.md#3d-navigation) |
| Trace the catalog | [Startup and search](#startup-and-search) · [From playlist to galaxy](#from-playlist-to-galaxy) |
| Explain a match | [Affinity](#affinity) · [Harmony and lyrics](#harmony-and-lyrics) |
| Investigate rendering | [Map and camera](#map-and-camera) · [Performance measurements](#performance-measurements) |
| Debug track changes | [Shuffle and Loop](#shuffle-and-loop) · [Playback](#playback) · [Second screen](#second-screen) |
| Understand persistence | [Library and profiles](#library-and-profiles) |
| Test a release | [Server and tests](#server-and-tests) · [Versioning](#versioning) · [Live build](https://www.sonexo.app/version.json) |

## Walkthrough

1. Open [Blinding Lights](https://www.sonexo.app/#ejemplo=blinding-lights). Fix the recording and edition before comparing two builds. A fresh launch can select a different track.
2. Inspect the star. Compare the same pair and set one criterion to zero. Look for changes in the denominator, displayed percentage and eligibility.
3. Zoom out and follow a branch. Compare its immediate parent with the original center. Go back to check camera restoration.
4. Shuffle around the same track, restore the original and enable Loop. Watch the indicator, queue and confirmed player separately while the next track loads.
5. Save a galaxy and open its public link signed out. Compare the center and first layer. The recipient's camera and available catalog may differ.

## Startup and search

~~~mermaid
flowchart TD
  A["Start"] --> B{"Valid galaxy?"}
  B -->|Yes| C["Restore selection"]
  B -->|No| D["Chart or guide example"]
  D --> E["Search local and external catalogs"]
  E --> F["Update session catalog"]
  F --> G["Compare candidates"]
  G --> H["Lay out and draw"]
  C --> H
  H --> I{"Action"}
  I -->|Recenter| G
  I -->|Play| J["Queue and provider"]
  I -->|Share| K["Encode first orbit"]
~~~

**Build.** The engine loads before the UI. Modules share a scope, so a duplicate global can break the bundle. The compiler generates guide pages and resources and checks syntax with Node's `Script`. HTML supplies the controls that client modules bind at startup.

**Boot.** [main.js](../src/main.js) starts the chart, tries to restore a galaxy before opening a guide example, watches fragment changes and recovers the selected service and pending transfer. Autoplay receives the chart promise. URLs with fragments stay out of visit counts.

**Requests.** Search increments `job` and clears the pending timer. Input is limited to 140 characters. An active atlas delegates to network search. Normal music search shows local matches immediately and waits 420 ms for iTunes or MusicBrainz. A single letter usually stays local. `dead()` checks job identity and whether the list closed. If “Dr” returns after “Drake”, its results must be ignored. Clearing the timer alone cannot cancel a request already in flight.

**Identity.** `v.a` identifies an album and `v.t` its track when present. Inspect both the provider edition ID and `keyOf(v)` when diagnosing duplicates. The recording identity groups versions for recommendation purposes. UI language and the song language filter remain independent.

**Source references**

[build.mjs L10–101](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L10-L101) · [build.mjs L154–174](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L154-L174) · [main.js L25–30](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js#L25-L30) · [search.js L64–78](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L64-L78) · [search.js L79–109](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L79-L109) · [network.js L1–9](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L1-L9)

## From playlist to galaxy

[Import instructions](../README.md#import-a-youtube-playlist) · [Regression tests](../tests/playlist-import.test.mjs)

~~~mermaid
flowchart TD
  A["Paste a URL in Search"] --> B{"Valid playlist ID?"}
  B -->|Yes| C["Confirm import"]
  B -->|No| D["Edit the link or search for music"]
  C --> E["Read YouTube on the server"]
  E --> F["Identify unique recordings"]
  F --> G["Keep planets in first-seen order"]
  G --> H["Calculate moons and links"]
~~~

### Input, privacy and response

The client extracts a playlist ID and sends `GET /api/youtube?playlist=ID`. Even unlisted IDs reach the server. Tracking parameters and the full pasted URL stay out of this request. Editing the query invalidates a pending result.

A Mix such as `list=RDMM` also carries the initial video ID in `seed`. The resolver reads the public watch panel. If it exposes too few songs, it tries public radio using `RD` followed by the video ID. A `publicRadio` response identifies that queue. With only the seed available, `seedOnly` allows a Sonexo mix of related tracks. Seed identification can use YouTube oEmbed and then Noembed with the public video URL.

With `SONEXO_YOUTUBE_API_KEY`, the server requests up to two pages of 50 `playlistItems`. Without a key or after certain API failures, it reads initial public desktop or mobile page data without running page scripts. Atom is the last fallback and always marks results partial. Provider markup can change. Limits include 4 MiB of HTML, an 8.5-second lookup budget and 30 playlist requests per minute per instance. Replies use `Cache-Control: no-store`.

| HTTP | Meaning | Check |
|---|---|---|
| 200 | `videos` with `id`, `title` and `channel`, plus `partial` | Remaining pages or a lost second page can leave a usable partial result. |
| 400 | Invalid parameters | Send a playlist ID and a video seed for a seeded Mix. |
| 403 / 405 | Origin or method rejected | Use GET from Sonexo. |
| 404 | No usable public entries | Open the source signed out. |
| 429 | Read limit reached | Wait before retrying. |
| 503 | Temporary upstream problem | Check provider availability and connectivity. |

### Identity, playback and affinity

1. The server removes duplicate video IDs. The browser resolves artist and title and keeps the first occurrence of each recording. Text matching is approximate.
2. The imported video ID travels on a track copy. A manual choice wins over the imported link.
3. The temporary orbit gives every planet equal weight. The engine excludes planet recordings from the moon pool, distributes suggestions in rounds, applies the language filter and requires at least 3.2 out of 24. Sparse data can leave a planet without moons.
4. Catalog expansion checks up to four artists per batch with two concurrent requests. Enrichment requires normalized artist and title matches. Recalculation preserves visible moons.
5. Each import owns its queue. In order copies unique tracks. Affinity path starts randomly and favors pending neighbors. Loop follows the view's graph. Returning from Explore restores the in-memory collection and camera. Reload skips the temporary view. Individual plays and likes follow normal profile rules.

**Source references**

[playlist-import.test.mjs](../tests/playlist-import.test.mjs) · [search.js](../src/features/search/search.js) · [youtube.js](../api/youtube.js) · [network.js](../src/features/map/network.js) · [youtube-playback.js](../src/services/youtube-playback.js) · [orbit.js](../src/features/account/orbit.js) · [orbit.js](../src/core/orbit.js) · [orbit-catalog.js](../src/features/account/orbit-catalog.js) · [reload.js](../src/features/player/reload.js)

## Second screen

[Pairing instructions](../README.md#sonexo-on-tv)

The [Cast screen panel](../src/features/map/display.js) shows the rotation tip and **Enable desktop view** only on phones and tablets. It checks device information from the browser, including multi-touch support when iPadOS reports a Mac identity. A narrow desktop window or a touchscreen alone keeps the controls hidden. TV pairing and monitor selection remain independent of this setting.

The receiver opens `/tv` and displays ten digits. Browsers derive keys at both ends. `/api/galaxy?tv=1` temporarily stores encrypted signaling for 180 seconds and the latest encrypted compatibility state for 30 seconds. Decryption keys remain at the endpoints.

- **Direct map.** The receiver validates the selection and camera before rebuilding the desktop scene. Orbital views, including imported lists, suspend map updates.
- **Compatibility.** When direct WebRTC fails, devices exchange encrypted state through the server less frequently. Tab video and audio need a different transport.
- **Entire tab.** Direct connectivity, capture support and an explicit user action are required. Select the Sonexo tab and optionally share audio. Canceling leaves the map available.

Test a song with the map open first. If progress appears without controls, check the selected mode. Generate a new code on the TV if the previous one expired. Run `node --test tests/tv-*.test.mjs`.

**Source references**

[tv-session.js](../src/features/map/tv-session.js) · [tv-link.js](../src/features/map/tv-link.js) · [tv-signal.js](../server/tv-signal.js) · [tv-map.js](../src/features/map/tv-map.js) · [tv-tab.js](../src/features/map/tv-tab.js)

## Affinity

### Different artist in Affinity Loop

The [settings panel](../src/features/settings/affinity.js) shares presets, language, weights and `affinityOtherArtist` between the map and My Orbit. The boolean defaults to false and Reset restores that value. Apply persists it locally or to the synchronized profile.

- The map uses the last confirmed recording. With filtering on, it takes the best valid direct match by another main artist and checks candidates excluded by the initial per-album cut if needed.
- My Orbit compares the current song with planets and moons, including outer branches. It selects the highest positive eligible score by a different artist. Turning the filter off restores link traversal. Language restrictions affect playback eligibility while saved planets stay visible.
- Artist identity normalizes case, accents and recognized featured credits. Ambiguous group and collaboration names may remain ambiguous.
- A changed destination invalidates preloading while keeping playback, history and manual choices. The filter applies only to automatic steps. Exhausting eligible matches stops the route.

### From data to a percentage

The engine builds per-criterion similarities, then weights only comparable values. A zero weight disables a criterion and a null value means missing data. A numeric zero is measured evidence.

~~~js
 let sum=0,mass=0;
 for(const k in values){
  if(values[k]==null||!weights[k])continue;
  sum+=weights[k]*values[k];mass+=weights[k];
 }
 const score=mass?24*sum/mass:0;
~~~

`mass` is the available weight. The sorting scale runs from 0 to 24. The detailed result rounds `100 × sum / mass` directly, returning `null` without evidence. Scores, eligibility, links and explanations are separate decisions.

With genre, tempo and chords enabled, identical genres, a 15 BPM gap and unknown chords give mass 150 and sum `90 + 60 × exp(−1) ≈ 112.073`. The internal result is 17.932 and the display reads **75%**. Known chords with zero similarity increase mass to 180, producing **62%**. [Reproduce an example with the bundled catalog](../README.md#a-reproducible-example)

### From percentage to star

1. A link needs genre compatibility and a qualifying signal. Examples include sequence or progression ≥ 0.5, form ≥ 0.6, measured lyrics ≥ 0.4 or tempo difference ≤ 10 BPM. Era has a special case when style, lyrics and genre are disabled.
2. A filled star needs at least 12 of 24 points, two musical criteria excluding era and a strong style, genre or harmonic signal. Track evidence may also be required. The `catalogOnly` exception for sparse, distinct external releases requires style and genre ≥ 0.75 each and a total of at least 80%. See [full thresholds](../README.md#links-and-stars).
3. A **90% result based on genre alone** can form a link but lacks enough independent evidence for a filled star. An outline marks the best available fallback.
4. Cache inputs include identity, language, weights, catalog size and lyrics revision. Ranking prioritizes connection, eligibility and score, selects one track per album, delays repeated artists, removes duplicate keys and applies the limit. Some external and metal albums allow an additional path for sibling tracks.

**Source references**

[affinity.js](../src/features/settings/affinity.js) · [next-in-loop.js](../src/features/player/next-in-loop.js) · [orbit.js](../src/core/orbit.js) · [versions.js](../src/core/versions.js) · [affinity-loop.js](../src/features/player/affinity-loop.js) · [affinity.js L1–10](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L1-L10) · [affinity.js L103–118](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L103-L118) · [affinity.js L119–124](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L119-L124) · [affinity.js L175–180](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L175-L180) · [affinity.js L125–135](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L125-L135) · [affinity.js L162–176](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L162-L176) · [affinity.js L182–225](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L182-L225)

## Harmony and lyrics

The harmony parser reads symbols such as `F#m` and `Bb`, reduces roots modulo 12 and separates quality, transitions and form. These are musical annotations independent of video availability.

~~~js
  function similarity(a,b) {
    if(!a.length||!b.length)return null;
    const row=Array.from({length:b.length+1},(_,j)=>j);
    for(let i=1;i<=a.length;i++){
      let diagonal=row[0];row[0]=i;
      for(let j=1;j<=b.length;j++){
        const old=row[j];
        row[j]=Math.min(row[j-1]+1,old+1,diagonal+Number(a[i-1]!==b[j-1]));
        diagonal=old;
      }
    }
    return 1-row[b.length]/Math.max(a.length,b.length);
  }
~~~

The initial row represents inserting every element of the second sequence. Each cell takes the cheapest insertion, deletion or substitution. `old` holds the overwritten upper cell and `diagonal` the previous prefix cost. One substitution in four chords gives 0.75. For lengths m and n this costs O(mn) time and O(n) auxiliary space.

Weak maps cache pairwise results. For albums, compare each track to its best available partner in the other album in both directions. Average available maxima per dimension. A track can be the best match for several others.

Text profiles need at least three vocabulary entries on each side. Cosine similarity compares vector direction. Missing components drop out and remaining weights are normalized. See [lyric features and caching](../README.md#lyrics) and [the transposition example](../README.md#chords-and-structure).

**Source references**

[harmony.js L8–41](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L8-L41) · [harmony.js L42–54](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L42-L54) · [harmony.js L64–94](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L64-L94) · [lyric-profile.js L90–115](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L90-L115) · [lyric-profile.js L144–157](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L144-L157) · [harmony.js L26–31](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L26-L31)

## Map and camera

**Placement.** The network sorts slots by Euclidean distance. Direct neighbors have `parent = -1` and `depth = 0`. ListenBrainz candidates receive local scores, keeping play counts separate from percentages. Visual placement preserves playback order.

**Growth.** Branch selection and graph extension retain each item's parent. Layout adapts to phone dimensions and builds arcs, cross-links and stroke styles. Inspect the card to distinguish musical affinity from projected closeness. [Layout and growth](../README.md#layout-and-growth)

**Mouse controls.** The [map](../src/features/map/events.js) and [My Orbit](../src/features/account/orbit.js) choose the [drag mode](../src/features/map/interactions.js) on pointer down. Ctrl or Command (⌘) pans for that drag, even when the browser reports Ctrl-click as a secondary click. The next drag uses the saved rotation setting.

**Projection.** The camera rotates horizontally, applies pitch and computes a perspective multiplier from depth.

~~~js
 function project(x,y,z,rx=w,ry=h,offset=0){
  const side=x*cyaw+z*sy,depth=z*cyaw-x*sy;
  const up=y*cp-depth*sp,near=y*sp+depth*cp;
  const gain=1/(1-.16*near);
  return {x:w+rx*side*gain,y:cy+offset+ry*up*gain,z:near,gain};
 }
~~~

The same projected coordinates must reach the cover and both ends of its SVG links. At zero depth the multiplier is 1. A near point grows and a distant one shrinks. Changing yaw can swap apparent distances without affecting the scores. Check both endpoints while dragging, pinching and changing orientation.

**Automatic motion.** For progress p in the active motion interval, the expansion factor is `(1 − cos(2πp)) / 2`. At 0%, 25%, 50%, 75% and 100% it is 0, 0.5, 1, 0.5 and 0. Tempo adjusts orbital speed from 0.90× to 1.10×. Without duration, the camera cannot synchronize expansion to progress. Track trees preserve order as the camera moves. [Gesture handling and frame budget](../README.md#gestures-and-rendering-budget)

**Source references**

[network.js L12–40](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L12-L40) · [network.js L148–198](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L148-L198) · [network.js L198–260](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L198-L260) · [layout.js L1–55](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L1-L55) · [layout.js L85–150](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L85-L150) · [explore3d.js L123–140](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L123-L140) · [explore3d.js L246–282](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L246-L282) · [explore3d.js L310–350](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L310-L350) · [idle-orbit.js](../src/features/motion/idle-orbit.js) · [musical-network.js L1–24](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L1-L24)

## Performance measurements

Local search builds its popularity index on first use. It checks the first term before assembling full comparison strings and creates album records only for matches. Playlist import materializes only requested tracks. Artist portraits share one visibility observer per render batch. Streaming transitions skip empty preview resets.

The December 16, 2026 comparison runs from [e405bf0](https://github.com/sr3m/sonexo/tree/e405bf0a8bd6d021885581c4b13945e89d2781a5) to [f19cef6](https://github.com/sr3m/sonexo/tree/f19cef6bfae5fdb5062761c5c927e2ca8b35331a). The [full diff](https://github.com/sr3m/sonexo/compare/e405bf0a8bd6d021885581c4b13945e89d2781a5...f19cef6bfae5fdb5062761c5c927e2ca8b35331a) excludes later Firefox and Spotify work. Both builds already contained [minification](https://github.com/sr3m/sonexo/commit/ed343922f6269214938ae564a0ae145ab7e82717).

### Local engine timing

Node.js 26.15 ran a catalog augmented with 300 synthetic albums of eight tracks each. The benchmark alternated revision order, discarded warm-up rounds and reported the upper median of sorted times. Output comparisons ran outside the timed region.

| Operation | Timed rounds | Before | After | Time reduction |
|---|---:|---:|---:|---:|
| Local search with 24 distinct queries | 120 | 13.495 ms | 5.676 ms | 57.9% |
| Rank up to eight recommendations | 40 | 29.997 ms | 7.141 ms | 76.2% |
| Near and outer moons for 20 centers | 12 | 201.643 ms | 53.606 ms | 73.4% |

Checks covered ordered IDs, scores, criteria and affinity flags where applicable. In a separate 50-round seed catalog test, generating five map layers fell from 25.94 ms to 14.96 ms. Timings exclude network, artwork downloads, drawing and playback.

| Area | Work avoided | Behavior preserved |
|---|---|---|
| Catalog and search | Repeated album scans and discarded track cards | First registered edition, per-track credits and spaced or unspaced queries |
| Affinity and lyrics | Per-pair profile reconstruction and explanations for rejected candidates | Scale, language and genre filters, reasons and star criteria. Each new batch sees current preferences and lyrics. |
| My Orbit and branches | Full queue sorting at each step and repeated features | Stable ties, three path choices and branch positions |

### Rendering and memory

Chromium simulated a 390 × 844 screen at 2× density with [Blinding Lights](https://www.sonexo.app/#ejemplo=blinding-lights), fixture artwork and 20 saved songs. Each initial-zoom automatic rotation sample lasted about 3.5 seconds.

| Metric | Before | After |
|---|---:|---:|
| Star redraws | 101 | 13 |
| Complete map frames | 101 | 105 |
| DOM nodes with 234 moons mounted | 4,027 | 3,091 |
| Event handlers with the view open | 1,665 | 711 |
| DOM nodes after closing | 3,367 | 988 |

The orbit canvas can keep a temporary sky bitmap up to 820,000 pixels. Small accumulated movements reuse it. A resize, theme change or incoming nebula invalidates it. Links and beams still draw every frame. Exiting releases the auxiliary surface. Unsupported browsers draw directly.

The memory test repeated three open, discover and close cycles. It forced garbage collection and inspected DOM counts and weak references from a 978-node baseline. Detaching six Sun textures allows the prior scene to be collected. Moons share handlers and retain accessible names before their visible labels mount.

These are operation and node counts. Memory in megabytes, battery use and temperature require separate measurements on the target device.

### Playback and background work

- Loop retains its audio clock and fades while My Orbit covers the map. Returning reprojects the current track.
- Spotify suspends its timer on pause, accepts SDK seeks and resumes with one clock. The official embed also supports track URLs.
- TV camera messages stop during full-tab mirroring and when the page is hidden. They resume with a visible paired map.
- Idle motion recovers when Firefox loses a pointer release over a viewer. Video handoff and autoplay depend on browser capabilities and permissions.

~~~sh
node --test tests/branch-performance.test.mjs tests/render-budget.test.mjs tests/orbit.test.mjs
node --test tests/loop-motion.test.mjs tests/spotify-playback.test.mjs tests/tv-session.test.mjs tests/idle-orbit.test.mjs
~~~

These tests cover outputs, cleanup and continuity. The historical timings vary across machines.

**Source references**

[catalog.js](../src/core/catalog.js) · [local.js](../src/features/search/local.js) · [affinity.js](../src/core/affinity.js) · [lyric-profile.js](../src/core/lyric-profile.js) · [orbit.js](../src/core/orbit.js) · [network.js](../src/features/map/network.js) · [orbit-surface.js](../src/features/motion/orbit-surface.js) · [sun.js](../src/features/account/sun.js) · [orbit.js](../src/features/account/orbit.js) · [loop-motion.js](../src/features/player/loop-motion.js) · [spotify-playback.js](../src/services/spotify-playback.js) · [spotify-embed.js](../src/services/spotify-embed.js) · [tv-session.js](../src/features/map/tv-session.js) · [idle-orbit.js](../src/features/motion/idle-orbit.js) · [picture-in-picture.js](../src/features/player/picture-in-picture.js)

## Shuffle and Loop

### Playback in My Orbit

The queue generator draws the opening song from the collection, avoiding the previous queue opener in that tab when alternatives exist. The excluded opener can still appear later.

**By affinity** gives every remaining song an exponential draw with rate equal to its personal score. Sorting the draws gives each remaining track a probability proportional to its score. **Affinity path** recalculates the best three positive links from the previous song. Without links, it uses the three highest remaining personal scores. A draw with scores 3, 2 and 1 yields probabilities 9/14, 4/14 and 1/14.

Pause and resume retain the queue. The list can specify a starting track. Reload restores the personal view, camera and selected system. Temporary imported lists are excluded.

### Shuffle without changing the song

The selection is without replacement. Fresh titles come first, then seen ones and finally the current view when alternatives run out. This excerpt shows the inner selection loop.

~~~js
  while(rows.length&&selected.length<limit){
   let best=Infinity,index=0;
   for(let i=0;i<rows.length;i++){
    const {score,artist}=rows[i],uses=artists.get(artist)||0;
    const rank=-Math.log1p(-random())*(1+2*uses)**2/score**3;
    if(rank<best){index=i;best=rank}
   }
   const [next]=rows.splice(index,1);
   artists.set(next.artist,(artists.get(next.artist)||0)+1);
   selected.push(next);
  }
~~~

For the same random draw, doubling the score divides the rank by eight. One prior use of the artist multiplies it by nine. The minimum wins. The original map stays recoverable across successive shuffles.

### Advance without repeats

~~~js
 // Never recycle a song to extend an exhausted branch.
 const local=strongest(direct);
 if(local)return local;
 const visibleFallback=fallback;
 return strongest(related(seed,Math.max(32,albums.length)))??visibleFallback?.v??fallback?.v;
~~~

The standard selector tries a qualifying direct link, a qualifying expanded-catalog match, the best visible fallback and finally the catalog fallback. The first available result wins. An outlined visible option can yield to a qualified candidate. [Different artist](#different-artist-in-affinity-loop) further restricts eligibility when enabled.

The player reserves a key **when scheduling**. A track skipped during loading stays excluded. Navigation keeps up to 80 items. Dropping an old queue entry leaves its visited key intact. Exhaustion ends the route and consecutive failures are bounded.

**Source references**

[orbit.js](../src/core/orbit.js) · [orbit.js](../src/features/account/orbit.js) · [reload.js](../src/features/player/reload.js) · [shuffle-affinity.js L41–68](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L41-L68) · [next-in-loop.js L2–23](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js#L2-L23) · [affinity-loop.js L66–76](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L66-L76)

## Playback

On phones, **Saved** comes first under **More options → Your music**, directly above **Adjust affinity**. Pinch to zoom on the map. Desktop users can still use the toolbar or mouse wheel.

**More** gives Profile and Saved separate entries. Playback groups providers and preferences. Change video loads results on demand. **More options → View → Cast screen** and the player’s cast icon both open the same [screen sharing panel](../src/features/map/display.js). The menu entry stays available even when the player is visible. **Back** returns to More options when you enter through the menu.

The [panel controller](../src/shared/panel.js) keeps a stack of callbacks for menus that can be reopened. **Back** rebuilds the previous panel with current settings and restores its scroll position and triggering button when available. Reopening a panel after a service refresh adds no extra step. **×**, **Escape** and a click on the backdrop clear the stack. To check this, open **More → Playback → Change video**, go back twice and confirm that Playback has focus in More.

The transport groups controls and tools in `#playerRows`. Without embedded video, the cover spans their height outside official Spotify and SoundCloud widgets. With YouTube, `display: contents` preserves the grid and the same iframe.

The service bar checks available sessions. A failed YouTube attempt can fall back to an Apple preview while preserving the track and queue. Change video can show up to ten results. Lyrics mount below the viewer to keep the map visible.

When the visible and audible songs differ, identify the map center, `queue[position]` and the actual provider separately. The player checks the index, chooses video or audio, reuses a preview transition when possible and assigns a request ID. Late responses for older tracks must be discarded.

| Source | Playback path | First check |
|---|---|---|
| Preview | Resolve edition and Apple URL. `play=1` can return 307. | Storefront, track ID and sample availability |
| Apple Music | MusicKit uses developer signing, listener authorization and storefront matching. | Token expiry and edition availability |
| Spotify | OAuth with PKCE authorizes the browser. Web Playback SDK creates the device. | Account eligibility, local device and playback scope |
| YouTube | Resolve an ID, then wait for confirmation from the official viewer. | Embedding permission, autoplay and region |
| SoundCloud | Load the public URL with oEmbed and the official widget. | Availability and user gesture requirements |

A saved YouTube choice wins. Keyed searches use API candidates. Public links and the bundled index have limited coverage. Up to five alternatives can be tried before playback starts. Only a verified recording, an official or lyric video, or an upload from the artist's channel can move ahead of the search order automatically. Live takes, covers and unrelated uploads stay manual options. A deliberate pause must stop advancement. Docking and detaching reuse the same viewer.

### Spotify sign-in and playback

Register the exact Spotify return URL `https://www.sonexo.app/`. A local loopback URL must include its port. Set `SONEXO_SPOTIFY_CLIENT_ID` and keep the client secret out of the app. Public browser authorization and direct export are disabled at build time when `SONEXO_SPOTIFY_PAUSED=1` or a profile restriction is present. Embeds remain available.

For private playback, set `SONEXO_SPOTIFY_PROFILE_SHA256` to the lowercase hexadecimal SHA-256 of the lowercased Sonexo profile name in UTF-8 without a newline. Set `SONEXO_SPOTIFY_LINK_KEY` to 32 random bytes encoded as 64 lowercase hex digits. Keep both in production server variables. The profile must have Google sign-in linked. Removing the key disables private authorization and replacing it requires relinking. Unlink before retiring the key.

[Profile actions](../server/spotify-link.js) use the authenticated session, canonical origin and session batch key. `spotifyBegin` stores a PKCE verifier and single pending state on that session. `spotifyLink` checks the callback, exchanges the code and validates access with Spotify's current-user endpoint. The server encrypts playback tokens with AES-256-GCM and binds them to the profile ID and OAuth client. Profile reads expose only link status and display name. `spotifyToken` reuses a valid access token or renews it and saves any rotated refresh token. `spotifyUnlink` clears credentials and pending flows. A provider-issued access token can remain valid until it expires. Run `node --test tests/profiles.test.mjs tests/spotify-playback.test.mjs` for isolation and renewal tests.

The [playback client](../src/services/spotify-playback.js) requests `streaming` and `user-modify-playback-state` through authorization code with PKCE. It checks the state, origin, client, tab, profile and 15-minute time limit. After authorization, the [account panel](../src/features/account/account.js) waits for the Web Playback SDK device before selecting Spotify. It restores the song, album or track link unless the listener has already moved on. The play request targets that local device. A canceled or rejected connection offers the original selection without starting another service. Playlist export requests its own permission separately.

The [embedded player](../src/services/spotify-embed.js) calls `play()` once when a track is ready. After a pause, Sonexo calls [`resume()`](https://developer.spotify.com/personal/documentation/embeds/references/iframe-api) on the existing controller to keep the playback position. With an active embed the transport dock leaves the title, artwork, progress and play button to Spotify. The direct login link shown while linking is paused opens Spotify independently and grants Sonexo no permissions.

The embed checks the selected ID, current chart and bundled track index first. For missing IDs it reuses artist and global reports from `/api/streams`. Only 22-character IDs from recognized track links qualify. Starred guest entries and conflicting matches are excluded. A manual miss retains the current queue and offers a link form. An automatic miss uses the existing ten-miss limit and ranks again from the last track that played.

A final paused update at the duration or a paused reset to zero after progress within the final 6.5 seconds (capped at 20% of the track) advances the queue once. A seek, loading state or stale controller cannot trigger the reset path. Automatic YouTube playback does not take over Spotify transitions. If a browser requires a gesture, press Play in the Spotify card.

The [Personal tier](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) requires a Premium owner and supports up to five additional authorized accounts. Before public rollout, verify the appropriate tier and seek Spotify approval for the multi-service experience under the [developer policy](https://developer.spotify.com/personal/documentation/policy). A successful OAuth redirect alone does not confirm playback access.

Run `node --test tests/spotify*.test.mjs tests/music-shortcuts.test.mjs tests/apple-playback.test.mjs` for simulated sign-in, rejection, renewal, device and playback checks. With approved access, verify a real track beyond preview length, pause, seek, reload and disconnect. The Spotify player does not feed lyrics, story audio or My Orbit listening counts.

### YouTube and tab changes

Affinity Loop, albums and ordered playlists prepare the next YouTube video ID at 40% progress or within 35 seconds of the end. Sonexo skips speculative requests when offline, hidden or saving data. When possible it switches tracks in the same visible player. A missed end event can be recovered when the player reports that the current video has ended.

Choose **Playback → External links and accounts → Open in YouTube Music** to open the current video with a time parameter or search for a song. The receiving app controls availability and seeking. Embeds can still pause for buffering, ads, autoplay restrictions or a hidden player.

**More → Playback** exposes automatic YouTube playback and, where Document PiP is supported, continuous playback. `youtubeAutoplay` and `youtubeContinuous` default to `on` and respect a stored `off`. The obsolete pop-up preference has no effect.

Playback begins inline. An automatic request requires a hidden document and a playing track. Chrome and Edge allow 500 ms for a Media Session action before pausing a hidden viewer. Firefox allows 850 ms for native PiP handoff where available. A failed request preserves position. Video handoff never uses `window.open`.

On return, Sonexo cancels a pending automatic request or closes automatic PiP and restores the embedded viewer. Firefox also checks focus to detect a real return. Explicit PiP stays open until closed. The queue and Loop can switch tracks within the same PiP session.

An autoplay rejection before `onReady` leaves the SDK request pending. A confirmed autoplay block cancels retries and keeps the official player visible with a prompt below it. Pressing Play in the video clears the prompt. Returning before playback starts restores the original position unless the listener explicitly paused. A viewer stuck loading for 14 seconds without a blocking event returns to the original player. A failed start keeps volume and buffer. After successful playback, `seekTo` runs only when positions differ by more than 350 ms. A changed track rebuilds the viewer at the current selection. Manual pauses survive handoff.

[Browser-specific controls](../README.md#youtube-picture-in-picture) · [Chrome automatic PiP](https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback)

**Source references**

[menu.js](../src/features/mobile/menu.js) · [account.js](../src/features/account/account.js) · [transport-dock.css](../src/features/player/transport-dock.css) · [music-services.js](../src/features/player/music-services.js) · [player.js](../src/features/player/player.js) · [youtube-controls.js](../src/features/player/youtube-controls.js) · [lyric-reader.js](../src/features/player/lyric-reader.js) · [player.js L237–260](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L237-L260) · [player.js L375–428](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L375-L428) · [player.js L149–190](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L149-L190) · [preview.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js) · [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/musickit.js) · [apple-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js) · [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js) · [spotify.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js) · [spotify-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js) · [youtube.js L323–400](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L323-L400) · [youtube-playback.js L372–436](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L372-L436) · [youtube-playback.js L283–342](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L283-L342) · [picture-in-picture.js](../src/features/player/picture-in-picture.js) · [youtube-playback.js](../src/services/youtube-playback.js) · [youtube-playback.test.mjs](../tests/youtube-playback.test.mjs) · [youtube-controls.test.mjs](../tests/youtube-controls.test.mjs)

## Library and profiles

**My library → Saved songs** includes both liked and bookmarked songs. A song with both marks appears once and stays until you remove both. Frequent plays alone only qualify a song for My Orbit.

| Action | Saved data |
|---|---|
| Save a song | Musical reference in the library |
| Share a galaxy | Center and up to eight direct connections with indicators in a public link |
| Similar playlist | Up to 15 tracks scored against the original reference |
| Listening history playlist | 5, 10, 20 or 50 distinct plays in playback order |
| Export | References the destination can resolve. Check the confirmed total before retrying. |

### YouTube playlist export

`showMix` passes a selection copy and player references to `showTransfer`. The temporary queue uses available links and public lookup. Private export requires [Google client configuration](../README.md#export-to-youtube).

1. Opening the destination loads Google Identity Services. Creating a private playlist requests `youtube.force-ssl` and checks the grant. The temporary token stays out of Sonexo's server.
2. `playlistVideo` checks the user's choice, active playback, cache and catalog. Direct export searches unresolved tracks by artist and title with `search.list` and validates availability with `videos.list` while preserving order.
3. With videos available and the panel still open, `playlists.insert` creates a private list. Each `playlistItems.insert` waits for the previous confirmation. Duplicate IDs are inserted once. After creation the operation can continue with the panel closed while the page stays active.
4. Quota or network failure leaves a confirmed count and a link when available. Inspect the destination before retrying. Mock tests cover order, cancellation and partial transfers.

### Galaxy format

A snapshot requires a song outside atlas and expanded disc views. Each direct edge has six fields.

~~~js
 function snapshot(){
  if(!cur.t||graph.atlas||graph.disc)return;
  const edges=graph.records.filter(p=>p.depth===0&&p.v.t).slice(0,8);
  return [encodeTrack(cur),edges.map(p=>[encodeTrack(p.v),Math.round(limit(p.score||0,0,24)*1000),
   !!p.origin,!!p.starEligible,(p.criteria||[]).filter(k=>Object.hasOwn(defaultWeights,k)),p.linked!==false])];
 }
~~~

The first field encodes the track. The second stores thousandths of the internal scale from 0 to 24,000. For example, 18,000 means 18/24 or 75%. Origin, star eligibility, known criteria and link status follow. Validation checks edge count, types and ranges.

Legacy links serialize UTF-8 JSON using URL-safe Base64 after `#g=`. The [link handler](../server/galaxy-links.js) accepts the original array or a new `{data, card}` object. The card stores bounded positions in a 240 × 152 frame, the highlighted index and one of three accent colors. These values come from the same [layout](../src/features/library/galaxy-layout.js) as the Share panel. The private library name stays out of the request. A thirteen-character path token identifies the selection and its layout.

### Link previews

The [page renderer](../server/galaxy-page.js) sends the song title, artist, canonical link, Open Graph fields and X card in the first HTML response. For example, *For Now* becomes **For Now's Galaxy**. The app reads the embedded JSON before autoplay. It can retry through `/api/galaxy?id=…` if the store was unavailable. Existing array-only records use a default orbit.

The [image renderer](../server/galaxy-image.js) loads only on a preview request. It draws a 1200 × 760 JPEG with the nebula, curves, circular covers and gold highlight. Artwork comes from the bundled catalog or validated Apple thumbnails. Missing artwork gets a color gradient and a shorter cache lifetime. The server accepts no screenshot upload. Run `node --test tests/galaxy-preview.test.mjs` to check the metadata, JPEG, old links and privacy boundaries.

### Two devices edit one profile

A local marker avoids unnecessary guest requests. An HttpOnly cookie authenticates the session. The server derives a password verifier with scrypt and returns the name, preferences and revision.

~~~mermaid
sequenceDiagram
  participant A as Device A
  participant S as Server
  participant B as Device B
  A->>S: Save theme at revision 7
  S-->>A: Revision 8
  B->>S: Save playlist at revision 7
  S-->>B: Conflict 409
  B->>S: Read current revision
  S-->>B: Preferences and revision 8
  alt Playlist unchanged
    B->>S: Retry playlist only at revision 8
  else Playlist also changed
    B->>B: Report conflict
  end
~~~

The server checks the revision and storage conflicts. The client compares pending keys with its last read. Two edits inside one playlist affect the same key, so a stale copy cannot silently replace it. Local test accounts disappear on restart. Production uses private Vercel Blob storage.

**Source references**

[playlist.js](../src/features/playlist/playlist.js) · [transfer.js](../src/features/playlist/transfer.js) · [youtube-export.js](../src/services/youtube-export.js) · [youtube-playback.js](../src/services/youtube-playback.js) · [youtube-export.test.mjs](../tests/youtube-export.test.mjs) · [galaxies.js L37–54](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L37-L54) · [galaxies.js](../src/features/library/galaxies.js) · [galaxy-links.js](../server/galaxy-links.js) · [galaxy-cards.js](../src/features/library/galaxy-cards.js) · [session.js L1–25](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L1-L25) · [profiles.js L55–105](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L55-L105) · [profiles.js L119–126](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L119-L126) · [session.js L40–59](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L40-L59)

## Server and tests

Use Node.js 26. Run `npm ci` and `npm run dev` at the repository root. In another terminal try the read-only requests below.

~~~sh
curl -i 'http://127.0.0.1:3000/api/search?term=Blinding%20Lights'
curl -i 'http://127.0.0.1:3000/api/search?term=x'
curl -i 'http://127.0.0.1:3000/api/chart'
curl -i 'http://127.0.0.1:3000/api/artists'
~~~

The local server and Vercel share headers that prevent third-party framing, limit referrer information to the origin and disable camera, microphone and location access. Embedded players remain available. Auth callbacks use `no-referrer`. Profile and authentication responses use `private, no-store`. Run `node --test tests/security-headers.test.mjs tests/identity.test.mjs`.

Search accepts one of `term`, `artist`, `id`, `artistId` or `genre`. Normalized search or artist text must have 2–140 characters. The one-letter test should return 400. Term search requests songs and albums with `Promise.allSettled`. A single successful source returns `partial: true`. Both failing yields 502. A complete populated response allows 60 seconds of public caching and 300 seconds on the Vercel CDN.

[Route contracts](../README.md#server-api) · [Configuration and origins](../README.md#project-configuration) · [Deployment](../README.md#deploy-on-vercel)

~~~sh
node --test tests/music.test.mjs tests/harmony.test.mjs tests/leader-affinity.test.mjs
node --test tests/gestures.test.mjs tests/song-zoom.test.mjs tests/3d.test.mjs
npm test
npm run build
~~~

Test an anonymous startup, a guide deep link and a shared galaxy. Verify both UI languages, browser history, keyboard and touch, reduced motion and a hidden-tab return. Compare a missing value with a measured zero. Change the search before a request completes. Test queue recovery, unavailable tracks and concurrent edits using test profiles. Live audio permissions and provider availability require separate checks.

**Source references**

[search.js L6–18](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L6-L18) · [search.js L97–110](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L97-L110) · [chart.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js) · [artists.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js) · [streams.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js) · [lyrics.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js) · [preview.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js) · [youtube.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js) · [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js) · [profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/profile.js) · [profiles.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js)

## Map expansion

Zoom out to reveal more songs. In smaller catalogs, Sonexo spreads tracks across layers so the same recording never appears twice in view. If a branch runs out, Sonexo waits for pending results and tries other artists without changing your affinity settings. A manual zoom rechecks the pool after pending work finishes and can request up to three artists in sequence. New results move the camera only if the same request is still active.

## Home selection

Open Sonexo or select the logo to draw a song. With saved songs, each pair of home draws includes a random favorite or bookmark and a random related song outside your saved library, in random order. Refreshing a personal home suggestion draws again. Explicit selections and active loops keep their playback state. Guests and accounts without saved songs draw from Spotify's global Top 50. The client filters the signed-in profile to likes and saved tracks. On discovery draws, it tries up to three saved seeds and samples up to twelve ranked neighbors per seed. It excludes saved songs before ranking candidates by album. Language, genre and the optional different-artist rule apply. With no eligible match, the seed wins. Personal draws leave chart history untouched. The daily chart still updates in the background without replacing a personal selection.

## Versioning

Sonexo uses three numbers for a fundamental redesign, a group of important improvements and a batch of minor adjustments. The [changelog](../CHANGELOG.md) holds dated releases and **Pending changes**. The [version script](../scripts/version.mjs) reads counters from that list. Write GitHub documentation, descriptions and release notes in English. The existing command names remain valid.

| Action | Example | Effect |
|---|---|---|
| Inspect | `npm run cambio` | Show version, batch progress and pending important changes. |
| Record a fix | `npm run cambio -- menor "Restore focus after closing search"` | The tenth fix increments the last number. Important changes stay pending. |
| Record an important improvement | `npm run cambio -- importante "Add a playback source"` | Hold it for the next group. |
| Close a group | `npm run cambio -- grupo` | With at least two important changes, increment the middle number, reset the last and keep incomplete minor progress. |
| Start a new series | `npm run cambio -- radical "Replace the navigation model"` | Increment the first number, reset the others and close all pending entries. |

Each command is an independent example. Count a change once across all files, commits, tests and documentation. Copy edits do not create additional functional changes.

### Publish and verify a release

1. Reconcile pending entries when merging branches. A version change updates [package.json](../package.json), [package-lock.json](../package-lock.json) and the changelog together.
2. Update the [main README](../README.md), this guide and affected [wiki pages](https://github.com/sr3m/sonexo/wiki). Run `npm test` and `npm run build`. [Versioning tests](../tests/versioning.test.mjs) exercise all three increments in temporary files.
3. Publish reviewed changes to `main`. Check `version` and `commit` in [version.json](https://www.sonexo.app/version.json). For a new version, tag that deployed commit `vX.Y.Z` and publish English notes in [GitHub Releases](https://github.com/sr3m/sonexo/releases). Preserve old tags.
4. The wiki has independent history. Link the release from Home and verify the guides and source links.

The [build](../build.mjs) emits static `version.json`. `pending.minor` and `pending.important` report the counters. `commit` is the Vercel Git SHA or `null` without a valid revision. `assets.js` and `assets.css` hold the first twelve hexadecimal digits of each final file's SHA-256, matching the `v` query parameters.

An open tab may run an older build. Inspect `meta[name="application-version"]` in the app or TV page and compare asset fingerprints. Visible tabs check the HTML fingerprint at `/version.txt` every two minutes. **Later** postpones the same notice for 30 minutes. Updates never interrupt playback automatically. On phones, the inline video shares the artwork slot so the controls stay in place.

## Code index

Each path opens the studied revision. Function links jump to declarations. For data files and anonymous functions, follow the file link. Respect [build order](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs) when adding modules and refresh source references when behavior changes.

### Repository root

- [server.mjs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server.mjs)
- [build.mjs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs) · [serviceConfig](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L133) · [versionUrls](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L147) · [compile](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L154) · [headerMark](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L177) · [build](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/build.mjs#L214)

### api/

- [profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/profile.js)
- [search.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L6) · [metadata](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L21) · [fetchRows](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L45) · [catalog](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L63) · [forget](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/search.js#L73)
- [youtube.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L11) · [linkedVideo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L29) · [baseTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L47) · [nearWord](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L50) · [similarTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/youtube.js#L60)
- [artists.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js) · [chartDate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js#L10) · [parseArtists](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js#L21) · [handler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/artists.js#L40)
- [streams.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js) · [reportDate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L9) · [parseStreams](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L22) · [fetchChart](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L59) · [handler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/streams.js#L69)
- [chart.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js) · [plainText](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js#L7) · [parseChart](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js#L17) · [handler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/chart.js#L54)
- [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js) · [siteOrigins](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js#L8) · [developerToken](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js#L20) · [musicKit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/musickit.js#L33)
- [lyrics.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L9) · [identity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L22) · [plain](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L31) · [selectLyrics](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L39) · [lookup](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/lyrics.js#L69)
- [preview.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js) · [query](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L10) · [song](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L25) · [fetchSongs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L40) · [songs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L57) · [resolvePreview](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/api/preview.js#L76)

### server/

- [profiles.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js) · [parse](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L29) · [throttle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L46) · [passwordHash](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L55) · [view](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L58) · [profileHandler](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/server/profiles.js#L60)

### src/

- [main.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js) · [openGuideExample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js#L34) · [countVisit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/main.js#L54)

### src/core/

- [catalog.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js) · [clean](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L3) · [addAlbum](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L13) · [tempo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L37) · [item](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L44) · [makeItem](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/catalog.js#L50)
- [storage.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js) · [read](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L1) · [save](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L11) · [restore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L20) · [pack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/storage.js#L21)
- [versions.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js) · [baseTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js#L19) · [leadArtist](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js#L39) · [sameRecording](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/versions.js#L67)
- [lyric-profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js) · [key](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L6) · [detect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L32) · [hash](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L78) · [bump](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L83) · [vector](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/lyric-profile.js#L85)
- [song-language.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js) · [index](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L27) · [code](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L74) · [explicit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L79) · [estimate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L89) · [annotated](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/song-language.js#L102)
- [harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js) · [chord](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L8) · [parse](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L16) · [similarity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L42) · [profiles](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L57) · [pair](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/harmony.js#L64)
- [affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js) · [initialWeights](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L2) · [validSongFilter](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L16) · [allowsSong](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L18) · [qualifies](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L44) · [metalProfile](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity.js#L52)
- [shuffle-affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js) · [shuffleAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L3) · [consider](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L11) · [scan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L24) · [pick](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/shuffle-affinity.js#L43)
- [affinity-groups.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js) · [compareGroupMatches](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L3) · [filterGroups](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L7) · [affinityGroups](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L16) · [consider](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L23) · [scan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/affinity-groups.js#L34)
- [musical-network.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js) · [musicNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L3) · [scan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L13) · [artistNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L35) · [neighbors](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L69) · [genreNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/core/musical-network.js#L110)

### src/data/

- [themes.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/themes.js) · [lyricalThemes](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/themes.js#L225) · [musicalGenres](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/themes.js#L230)
- [holiday-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/holiday-harmony.js)
- [rock-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/rock-harmony.js)
- [pop-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/pop-harmony.js)
- [latin-harmony.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/latin-harmony.js)
- [related-releases.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/related-releases.js) · [indexRelatedReleases](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/related-releases.js#L3)
- [seasonal.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/seasonal.js)
- [chart-artists.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/chart-artists.js)
- [chart-global.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/chart-global.js)
- [youtube.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js) · [videoTrackName](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js#L672) · [videoIdentity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js#L677) · [credit](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/data/youtube.js#L679)

### src/features/account/

- [account.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js) · [playbackChoice](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L6) · [currentService](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L7) · [appleSessionProblem](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L13) · [selectService](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L24) · [syncServiceLabels](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/account.js#L39)
- [profile.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js) · [accountEntry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L1) · [profilePanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L8) · [submitProfile](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L32) · [rememberListen](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L48) · [libraryPanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/profile.js#L57)
- [session.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js) · [request](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L8) · [mark](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L16) · [init](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L19) · [status](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L25) · [flush](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/account/session.js#L30)

### src/features/charts/

- [global.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js) · [validChart](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L11) · [chartBadge](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L20) · [chartTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L32) · [resolveTop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L41) · [pickChartEntry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/charts/global.js#L63)

### src/features/compare/

- [vocabulary.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/vocabulary.js) · [wordAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/vocabulary.js#L3)
- [composition.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js) · [compositionNotes](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js#L1) · [compositionEditor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js#L14) · [fields](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/composition.js#L17)
- [compare.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js) · [comparisonReport](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L1) · [comparePanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L36) · [render](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L42) · [pick](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L51) · [resultsFor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/compare/compare.js#L55)

### src/features/explore3d/

- [explore3d.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js) · [orbitSample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L6) · [orbitArc](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L17) · [orbitVector](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L27) · [orbitLayer](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L33) · [mapCamera](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/explore3d/explore3d.js#L123)

### src/features/library/

- [album.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/album.js) · [trackline](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/album.js#L1) · [openRecord](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/album.js#L5)
- [collection.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/collection.js) · [collection](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/collection.js#L1)
- [galaxies.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js) · [encodeTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L4) · [validTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L11) · [decodeTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L21) · [snapshot](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L37) · [valid](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/library/galaxies.js#L43)

### src/features/map/

- [network.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js) · [directSongMatch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L9) · [chartRoot](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L12) · [weightBand](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L61) · [initLayers](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L87) · [branchSlots](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/network.js#L97)
- [layout.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js) · [phoneMap](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L1) · [phoneGeometry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L9) · [pair](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L46) · [geometry](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L55) · [crossLinks](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/layout.js#L85)
- [album.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js) · [albumTracks](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L2) · [songBranches](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L8) · [albumLayout](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L50) · [trackButton](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L117) · [expandAlbum](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/album.js#L122)
- [discovery.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js) · [discoverMore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js#L3) · [finish](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js#L11) · [load](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/discovery.js#L24)
- [interactions.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js) · [cancelClick](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L5) · [beginCoverPress](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L6) · [finishCoverPress](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L12) · [chooseCover](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L16) · [doubleCover](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/interactions.js#L23)
- [viewport.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js) · [scheduleMapTransform](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L11) · [setQuickMap](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L22) · [syncWireZoom](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L36) · [setTransform](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L49) · [orbitZoom](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/viewport.js#L88)
- [leader-visibility.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js) · [draw](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L5) · [sync](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L15) · [update](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L32) · [watch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/leader-visibility.js#L38)
- [render.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js) · [box](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L1) · [lightPath](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L16) · [branchDetails](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L33) · [branchPosition](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L58) · [describeBranch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/render.js#L81)
- [history.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/history.js) · [rememberView](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/history.js#L1) · [refreshViewLyrics](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/history.js#L27)
- [origin.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/origin.js) · [previousNode](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/origin.js#L2) · [keepOrigin](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/origin.js#L8)
- [navigation.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js) · [pushMapStep](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L1) · [go](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L9) · [navigate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L61) · [listen](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/navigation.js#L62)
- [shuffle.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js) · [shuffleMemory](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L5) · [mapSelection](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L15) · [duringMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L19) · [restoreAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L22) · [refreshAffinity](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/shuffle.js#L39)
- [events.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js) · [syncFullscreenLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L55) · [syncRotationLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L64) · [dismissBranch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L78) · [previewBranch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L85) · [bounds](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/events.js#L100)
- [affinity-tabs.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js) · [groupTitle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L3) · [groupHeading](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L6) · [groupLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L9) · [syncMapTabs](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L12) · [showAffinityGroup](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/affinity-tabs.js#L35)
- [artist-tree.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js) · [artistTreeMap](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L3) · [extendArtistTree](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L30) · [artistRankDetail](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L53) · [loadArtistTree](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/artist-tree.js#L59)
- [lyric-affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js) · [refreshWhenIdle](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js#L5) · [update](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js#L7) · [schedule](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/map/lyric-affinity.js#L26)

### src/features/mobile/

- [menu.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js) · [showSearchField](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L2) · [fitSearchViewport](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L10) · [openMusicSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L26) · [dismissMusicSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L32) · [arrangeToolbar](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/mobile/menu.js#L53)

### src/features/motion/

- [motion.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js) · [starField](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L3) · [haloTint](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L29) · [addHalo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L36) · [sample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L54) · [nextMeteor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/motion.js#L92)
- [idle-orbit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js) · [simplify](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L8) · [eligible](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L13) · [stop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L19) · [reset](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L27) · [pace](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/motion/idle-orbit.js#L35)

### src/features/player/

- [previews.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js) · [rememberSample](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L6) · [playbackLabel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L11) · [sampleButton](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L15) · [longestPreview](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L23) · [mobilePreview](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/previews.js#L61)
- [next-in-loop.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js) · [nextInLoop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js#L2) · [strongest](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/next-in-loop.js#L6)
- [affinity-loop.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js) · [resetLoop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L7) · [confirmLoopPlayback](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L11) · [loopDirect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L15) · [loopCandidate](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L20) · [syncLoop](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/affinity-loop.js#L36)
- [loop-motion.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js) · [loopEase](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L3) · [loopEnvelope](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L7) · [loopPose](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L16) · [loopEdge](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L29) · [applyGain](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/loop-motion.js#L46)
- [audio-session.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js) · [syncAudio](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L4) · [release](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L17) · [artworkLoaded](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L29) · [syncMedia](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L40) · [sync](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/audio-session.js#L75)
- [music-services.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js) · [bindMusicLinks](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L1) · [label](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L3) · [bind](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L10) · [syncMusicServices](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/music-services.js#L34)
- [player.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js) · [cancelVideoPlan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L6) · [planNextVideo](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L11) · [videoFailureText](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L24) · [cancelPreviewPlan](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L41) · [setPlayerNote](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/player.js#L52)
- [floating-video.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js) · [bounds](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L5) · [place](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L15) · [move](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L20) · [resize](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L25) · [cancel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/floating-video.js#L34)
- [lyric-reader.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/lyric-reader.js) · [openLyricReader](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/lyric-reader.js#L2)
- [youtube-controls.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js) · [enabled](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L6) · [set](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L7) · [start](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L8) · [begin](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L14) · [markup](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/player/youtube-controls.js#L23)

### src/features/playlist/

- [mix.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js) · [makeMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L2) · [mixCount](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L40) · [exportData](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L43) · [mixText](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L48) · [storeMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/mix.js#L51)
- [transfer.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js) · [downloadList](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L1) · [copyList](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L7) · [showTransfer](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L15) · [transferReport](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L45) · [resumeTransfer](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/transfer.js#L52)
- [playlist.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/playlist.js) · [showMix](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/playlist/playlist.js#L1)

### src/features/search/

- [local.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js) · [musicQuery](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L3) · [searchKey](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L23) · [searchScore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L24) · [searchLocal](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L45) · [check](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/local.js#L48)
- [network-search.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js) · [networkTrackCount](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L3) · [networkChoices](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L6) · [networkOption](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L20) · [sameNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L31) · [searchNetwork](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/network-search.js#L34)
- [artist-hits.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js) · [reportFor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L6) · [credits](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L11) · [ranked](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L17) · [artistHits](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L52) · [refreshArtistHits](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/artist-hits.js#L61)
- [search.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js) · [syncInput](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L4) · [closeSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L8) · [choose](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L13) · [display](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L21) · [highlight](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/search/search.js#L51)

### src/features/settings/

- [appearance.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js) · [syncBrand](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L11) · [apply](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L19) · [controls](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L24) · [row](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L25) · [bind](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/appearance.js#L33)
- [affinity.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js) · [settings](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L1) · [explainLanguage](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L76) · [select](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L98) · [topMatch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L137) · [collect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/affinity.js#L156)
- [guide.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/guide.js) · [help](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/features/settings/guide.js#L1)

### src/services/

- [itunes.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/itunes.js) · [fromStore](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/itunes.js#L17) · [artUrl](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/itunes.js#L37)
- [catalog.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js) · [cached](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L4) · [jsonGet](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L9) · [mobileCatalog](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L16) · [catalogRows](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L20) · [apple](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/catalog.js#L33)
- [recommendations.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js) · [recordingId](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L1) · [neighbors](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L11) · [moreAlbums](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L37) · [acousticComparison](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L57) · [descriptors](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/recommendations.js#L72)
- [spotify.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js) · [request](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L16) · [spotify](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L30) · [authorize](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L35) · [exchange](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L48) · [findTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify.js#L57)
- [musickit.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/musickit.js) · [refreshAppleService](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/musickit.js#L3)
- [apple-export.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js) · [sdk](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L5) · [configure](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L26) · [prepare](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L40) · [normalize](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L44) · [matchTrack](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-export.js#L48)
- [apple-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js) · [remember](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L8) · [reset](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L11) · [connected](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L17) · [open](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L20) · [resume](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/apple-playback.js#L66)
- [spotify-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js) · [read](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L22) · [save](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L25) · [remove](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L29) · [useClient](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L32) · [connect](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/spotify-playback.js#L40)
- [youtube-playback.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js) · [youtubeId](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L3) · [assign](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L26) · [cached](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L36) · [idsOf](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L40) · [needsSearch](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/youtube-playback.js#L46)
- [lyrics.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/lyrics.js) · [request](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/services/lyrics.js#L7)

### src/shared/

- [icons.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/icons.js)
- [language.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js) · [resolveLanguage](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L2) · [tr](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L14) · [staticLabels](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L57) · [bindLink](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L59) · [bind](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/language.js#L62)
- [music-terms.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/music-terms.js) · [musicTerm](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/music-terms.js#L57)
- [ui.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/ui.js)
- [artwork.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js) · [recoverArt](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L4) · [picture](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L18) · [artSources](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L23) · [loadArt](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/artwork.js#L26)
- [rows.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js) · [notify](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L2) · [sourceName](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L3) · [row](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L4) · [fav](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L8) · [toggleSave](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/rows.js#L9)
- [panel.js](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js) · [dismiss](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js#L3) · [showPanel](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js#L12) · [anchor](https://github.com/sr3m/sonexo/blob/98f81b7fa21a75f7f28b3fcda87704464f782b32/src/shared/panel.js#L30)
