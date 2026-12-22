# Recording identity and affinity in the Rust clients

This guide covers song matching in Sonexo Native 0.5.17, playback recovery in 0.5.19, how Affinity Loop follows selections in 0.5.20 and 0.5.21, and how version 0.5.22 handles imported metal songs. The upstream comparison uses [the web app at 3b022ac](https://github.com/sr3m/sonexo/tree/3b022acc54d4b077f9185775441b8ddc334913b8) and the [original desktop snapshot](https://github.com/Ludwiing/sonexo-native/tree/11cab49b37f8a8c5c349b25e0a26a3347f179fa4/desktop).

## Find the right recording

Use the song and artist together when searching. Guest credits can appear in either field. A studio recording and a concert version are different results. Desktop recomputes the order when online results arrive. An incomplete local match cannot automatically win against an exact provider response. A richer result can fill gaps in an existing track when it has compatible identifiers. Different Apple editions, Spotify IDs and ambiguous album tracks remain separate.

Desktop checks known videos and the [curated video catalog](../desktop/assets/SOURCES.md) before searching. A manually selected video has priority and its link stays saved even if YouTube rejects it.

If a video is missing or YouTube returns error 100, 101 or 150 before playback, Sonexo can try other uploads of the same recording. When it runs out of matches, both YouTube modes can use a linked local recording and then a labeled Apple preview if available. The next song returns to the selected service. Network failures, player identification errors such as 153 and interruptions after playback starts follow separate error paths.

## Understand the star

The [upstream score](https://github.com/sr3m/sonexo/blob/3b022acc54d4b077f9185775441b8ddc334913b8/src/core/affinity.js) uses available, enabled characteristics. Missing measurements are left out of its denominator. A large percentage can come from very little information. In the comparison view, expand **Ver cálculo del catálogo** for an estimate with limited data.

A song can receive a star only if the unrounded score reaches 50%, it is linked and at least two distinct musical criteria agree. The year does not count as one of those criteria. The engine also applies its signal and style requirements. The desktop client selects the highest qualifying direct neighbor. **Más cercana** indicates a relative choice without a qualifying star. Center nodes, distant moons and the origin of a shared map do not qualify. Opening a snapshot leaves personal weights intact.

Native deliberately treats an external song pair as **Datos limitados** when active measurements are missing and the client cannot compare both genre and independently documented style. In particular, style derived from the store genre adds no independent evidence. The original estimate remains inspectable. Such suggestions fill gaps after supported options, without a star. This is a recommendation policy, not a change to user weights. Turning off measured criteria also removes them from the evidence available for playback.

With Original weights and the shipped catalog, these are reproducible examples.

| First song | Second song | Catalog estimate | Native |
| --- | --- | ---: | --- |
| End of Beginning | Earrings | 95.08% | Limited data |
| Happy Xmas (War Is Over) | Wonderful Christmastime (Edited Version) | 93.52% | Limited data |
| MERCURIO | Moscow Mule | 75.29% | Linked, below the evidence requirement for a star |
| Yellow | In My Place | 68.41% | Eligible |

The previous desktop implementation gave the first eligible row the star. On 582 song maps under Original weights, 515 had a star. The current selection keeps 481. All 34 removed winners had limited data. This count is specific to the offline snapshot, without user edits, external lyrics or a language filter. It does not measure search accuracy.

## Queues and sharing

Manual playback entries stay first. Affinity Loop tracks recently played recordings locally and checks the strongest available direct candidates. It can recheck other artists across a compilation. A visit stays in the invited orbit. In Share, review My Orbit and the optional public name before confirming publication. Sending a public link exposes the selected snapshot to anyone who receives the link. Preparing a temporary YouTube queue is a separate network action. A galaxy can provide up to 20 videos starting with the playing song. My Orbit can contribute up to 100.

Use the arrow keys on a local mirrored display. Enter plays a selection and Shift+Enter adds it to the queue. F11 changes fullscreen mode. Escape leaves fullscreen before closing the local mirror. This does not change the server's TV pairing protocol.

## Verification

From the desktop directory, run `cargo test --locked` for the full deterministic suite. The `upstream_` tests compare the reference mode against the [frozen regression tables](../desktop/tests/fixtures/README.md). The Native tests exercise the shipping recommendation path separately. `cargo run --locked --features isolated-preview -- --self-test` checks that the bundled catalog and a known pair load. Run without `--self-test` to open the separate preview library. A normal build keeps the original data directory.

Use real devices to verify embedded video, keychain access, display mirroring and account permissions before publishing. A successful metadata lookup does not test the player.

## Playing a search result

In Sonexo Native 0.5.20, click **Play** on a song cover in Search, or open the title and press **Play** in the center. Both actions start the song on its own map. Opening the title alone lets you explore while the previous music continues.

When playback starts from Search, Sonexo drops the remaining tracks from the previous album, playlist or mix. It keeps tracks you explicitly queued with **Play Next**. With ∞ enabled and no manual queue, the next recommendation uses the new song's connections, your filters and listening history. With ∞ disabled, playback stops after any manual choices. A later recommendation may still belong to an earlier playlist if it independently matches the new song.

To check the handoff, start an album, search for a song outside that album and play its cover. Check the new center and the **Next** row. When the song ends, the next cover takes the center once the player confirms playback. Repeat with a manual queue entry to check that it takes priority.

## Playing a planet

In Sonexo Native 0.5.21, press **Play** on a song planet or open its map and press **Play** in the center. Sonexo centers the selected song and removes the remaining tracks from the previous album or playlist. Songs added with **Play Next** retain their priority. Opening a map to explore or pausing the current song leaves the queue intact. During a visit to a shared orbit, recommendations stay within that orbit.

With **Affinity Loop** (∞) enabled, the **Next** row updates as soon as you play the new song. In **Adjust affinity**, switching **Different artist** on or off recalculates the next recommendation immediately. You can close the panel without pressing **Apply**. Changes to affinity weights and the song language filter still require **Apply** or **Apply to map**.

With **Different artist** on, automatic recommendations exclude any track that shares a recognizable artist credit with the current song. For example, if Sonexo identifies both artists on a duet, it skips solo tracks by either artist for the next recommendation. You can still choose those tracks with **Play** or **Play Next**. With ∞ off, the filter preserves the order of an album or playlist.

To check this behavior, start an album, turn on ∞ and note the next track. Play a different song from a planet. Check the new center and **Next** row, then let the song end and check which recording starts. Repeat with **Different artist** on and with a manually queued track to verify the filter and queue priority separately.

## Imported metal songs

In 0.5.22, a store result such as “The Summoning” by Sleep Token can find neighbors even if its only genre is **Metal** and the catalog uses more specific labels. When the genre labels do not overlap, Sonexo checks for a shared metal parent using explicit genres such as metalcore, alternative metal or progressive metal. It counts that parent once in the genre comparison. A generic instrument tag such as guitar cannot establish this relationship on its own.

With **Different artist** enabled, the map can show other performers even if the store suggests only songs by the original artist. **Affinity Loop** honors the language setting, skips recently played recordings and gives **Play Next** priority. If the only evidence is the genre and descriptors inferred from it, the match has **Limited data** and earns no star.
