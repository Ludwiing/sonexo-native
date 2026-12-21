# Catalog and attribution

The offline metadata is adapted from [sr3m/sonexo, commit 3af2e2d](https://github.com/sr3m/sonexo/tree/3af2e2d2e5609fb984a99ee1483a95d961975d64/src) under the [MIT notice](../LICENSE). Original catalog code and editorial work © 2026 sr3m. The Rust application embeds plain data. No interpreter or server is needed to load it.

## Edition data

The first 426 songs in [catalog.json](catalog.json) retain the order of the 32 base albums in the [source collection](https://github.com/sr3m/sonexo/tree/3af2e2d2e5609fb984a99ee1483a95d961975d64/src/data). Each track has stable identifiers for its edition, recording and recommendation title. Track numbers for excerpted releases represent the available order.

| Group | Additional records |
| --- | ---: |
| Base catalog | 426 |
| Seasonal selection | 7 |
| Related rock and metal releases | 95 |
| Billboard artist samples | 12 |
| Additional chart recordings | 42 |
| **Total across 96 complete or partial releases** | **582** |

The [Kworb daily global Spotify ranking](https://kworb.net/spotify/country/global_daily.html) is dated 2026-12-15. All 50 positions are present. Eight songs already occur in the seasonal and artist sections. The [Billboard Artist 100](https://www.billboard.com/charts/artist-100/) sample is dated 2026-12-12. Per-artist stream estimates retain their individual report dates and source URLs. [hits.json](hits.json) contains 281 supplemental artist hits from the source reports, available for matching searches. They have no invented release date, tempo or cover. The external rankings can change independently of these snapshots.

## Musical metadata

- Song profiles, themes, language annotations, preferred genres, exclusions and album-level labels are flattened from the original catalog, theme, version, language and related-release data. Track-specific genre assignments take precedence over the album classification.
- The 334 known tempo estimates come from [GetSongBPM](https://getsongbpm.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and [SongData.io](https://songdata.io/). The source URLs appear in each matching song's `sources` array. This adaptation associates the original album-level references with individual tracks. Missing values contribute no measurement.
- The 37 chord excerpts and 34 structural outlines preserve the upstream editorial transcriptions and their per-song source URLs from the holiday, rock, pop and Latin harmony profiles. No lyrics or recordings are included.
- [genres.json](genres.json) preserves 101 named genres, 14 families, bilingual aliases, 51 undirected cross-links and seven origin/derivative pairs from [musical-network.js](https://github.com/sr3m/sonexo/blob/3af2e2d2e5609fb984a99ee1483a95d961975d64/src/core/musical-network.js). [terms.json](terms.json) carries 162 display translations from the original music terminology table.

## Art and playback

[youtube.json](youtube.json) is adapted from [youtubePicks and catalogVideoInfo](https://github.com/sr3m/sonexo/blob/3b022acc54d4b077f9185775441b8ddc334913b8/src/data/youtube.js) © 2026 sr3m under the [MIT notice](../LICENSE). It contains 595 artist/title records, 694 distinct video IDs and optional public title and owner metadata. No media is stored. Availability and embedding permissions may change.

For *Everything I Love*, the [desktop video list](youtube.json) adds the [lyric video](https://www.youtube.com/watch?v=MEv4Hzf8Hhw) and [audio version](https://www.youtube.com/watch?v=Q8RUBHlK4-A) from [Morgan Wallen’s channel](https://www.youtube.com/@morganwallen), as verified via YouTube oEmbed.

The source rows contain public provider links, Apple Music edition IDs, Spotify IDs and YouTube references when available. [cover_sources.json](cover_sources.json) maps the 32 base releases to [Apple iTunes Lookup](https://itunes.apple.com/lookup) artwork references by collection ID and retains [Cover Art Archive](https://coverartarchive.org/) release-group alternatives when available. The album ID returned by Apple identified each thumbnail. The 100-pixel reference was adapted to the 400-pixel variant used by Sonexo. The app loads images and resolves temporary media links on demand.

The software license does not grant rights to third-party catalogs, audio, cover art, song lyrics or trademarks. Provider terms and regional availability apply. Only use media for which you hold the relevant rights.

## Interface artwork

The My Orbit dust sheet is [orbit-dust-640.webp](https://github.com/sr3m/sonexo/blob/3b022acc54d4b077f9185775441b8ddc334913b8/src/assets/orbit-dust-640.webp) from sr3m/sonexo (MIT). Its orientation and scale follow the native camera.

The header mark, its neon variant, the white wordmark, nebula-soft.webp and nebula-mist.webp are from the MIT-licensed sr3m/sonexo revision identified above. The three vector marks were rasterized to PNG for native texture loading. The artwork fallback palettes and the map projection are native adaptations of the same project's artwork, layout, motion and explore3d modules. Provider symbols identify third-party services. This build is independent of Sonexo and those providers.

The additional Spiritbox pair used by both Rust clients is [Hurt You on Spiritbox - Topic](https://www.youtube.com/watch?v=WSxIJvWqXC0) and the [official Rise Records video](https://www.youtube.com/watch?v=ots5los164Q). The titles and uploaders were checked with YouTube oEmbed.
