//! MusicBrainz identity, ListenBrainz discovery and the dated Kworb chart.
use super::*;

const CHART: &str = "https://kworb.net/spotify/country/global_daily.html";

pub(super) fn is_uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(idx, c)| {
            if matches!(idx, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

fn mb(path: &str, query: &[(&str, &str)]) -> Response<Value> {
    static NEXT: Mutex<Option<Instant>> = Mutex::new(None);
    let now = Instant::now();
    let start = {
        let mut next = NEXT.lock().unwrap_or_else(|e| e.into_inner());
        let start = next.unwrap_or(now).max(now);
        if start > now + Duration::from_secs(4) {
            return Err("MusicBrainz · espera unos segundos".into());
        }
        *next = Some(start + Duration::from_millis(1120));
        start
    };
    std::thread::sleep(start.saturating_duration_since(Instant::now()));
    get(
        &format!("https://musicbrainz.org/ws/2/{path}?fmt=json"),
        query,
    )
}

fn credit(record: &Value) -> String {
    rows(&record["artist-credit"])
        .iter()
        .map(|a| {
            let name = string(a, "name");
            let name = if name.is_empty() {
                string(&a["artist"], "name")
            } else {
                name
            };
            format!("{name}{}", a["joinphrase"].as_str().unwrap_or(""))
        })
        .collect::<String>()
        .trim()
        .to_owned()
}

fn mb_track(record: &Value, release: &Value, artist: String, title: String) -> Option<Track> {
    let album = string(release, "title");
    let album_id = string(release, "id");
    let uuid = string(record, "id");
    if !is_uuid(&uuid)
        || !is_uuid(&album_id)
        || album.is_empty()
        || artist.is_empty()
        || title.is_empty()
    {
        return None;
    }
    let genres = rows(&record["tags"])
        .iter()
        .take(6)
        .flat_map(|tag| aliases(&string(tag, "name")))
        .take(9)
        .collect::<Vec<_>>();
    let year = [
        string(release, "date"),
        string(record, "first-release-date"),
    ]
    .iter()
    .find_map(|date| date.get(..4)?.parse().ok())
    .unwrap_or(0);
    Some(Track {
        id: format!("mb:{album_id}:{uuid}"),
        external: true,
        cover: format!("https://coverartarchive.org/release/{album_id}/front-250"),
        sources: vec![format!("https://musicbrainz.org/recording/{uuid}")],
        duration: (record["length"].as_u64().unwrap_or(0) / 1000).min(86400) as u32,
        artist,
        album_artist: credit(release),
        title,
        album,
        album_id,
        year,
        tags: genres.clone(),
        album_genres: genres.clone(),
        genres,
        ..Default::default()
    })
}

pub(super) fn musicbrainz(query: &str) -> Response<Vec<Track>> {
    let terms = clean(query)
        .split_whitespace()
        .take(13)
        .map(|term| format!(r#"(recording:"{term}" OR artist:"{term}")"#))
        .collect::<Vec<_>>()
        .join(" AND ");
    if terms.is_empty() {
        return Ok(vec![]);
    }
    let data = mb("recording", &[("query", &terms), ("limit", "18")])?;
    Ok(rows(&data["recordings"])
        .iter()
        .filter_map(mb_result)
        .collect())
}

fn mb_result(record: &Value) -> Option<Track> {
    // MusicBrainz can list a compilation or a deluxe reissue first.
    // Prefer the original album, then an official, valid release.
    let rel = rows(&record["releases"])
        .iter()
        .filter(|r| is_uuid(&string(r, "id")) && !string(r, "title").is_empty())
        .min_by_key(|r| {
            let group = &r["release-group"];
            let album =
                group["primary-type"] == "Album" && rows(&group["secondary-types"]).is_empty();
            (!album, r["status"] != "Official")
        })?;
    mb_track(record, rel, credit(record), string(record, "title"))
}

pub(super) fn mb_album(track: &Track) -> Response<Vec<Track>> {
    let data = mb(
        &format!("release/{}", &track.album_id),
        &[("inc", "recordings+artist-credits")],
    )?;
    album_rows(&data)
}

fn album_rows(data: &Value) -> Response<Vec<Track>> {
    let mut ordered: Vec<_> = rows(&data["media"])
        .iter()
        .flat_map(|disc| {
            rows(&disc["tracks"]).iter().map(move |item| {
                (
                    disc["position"].as_u64().unwrap_or(1),
                    item["position"].as_u64().unwrap_or(0),
                    item,
                )
            })
        })
        .take(500)
        .collect();
    ordered.sort_by_key(|&(disc, pos, _)| (disc, pos));
    let mut result = vec![];
    for (_, _, item) in ordered {
        let rec = &item["recording"];
        let artist = [item, rec, data]
            .into_iter()
            .map(credit)
            .find(|s| !s.is_empty())
            .unwrap_or_default();
        let mut title = string(item, "title");
        if title.is_empty() {
            title = string(rec, "title");
        }
        if let Some(mut song) = mb_track(rec, data, artist, title) {
            song.number = (result.len() + 1) as u16;
            if let Some(length) = item["length"].as_u64() {
                song.duration = (length / 1000).min(86400) as u32;
            }
            result.push(song);
        }
    }
    if result.is_empty() {
        return Err("MusicBrainz · edición sin canciones".into());
    }
    Ok(result)
}

fn recording(t: &Track) -> Response<String> {
    if let Some(uuid) =
        t.id.strip_prefix("mb:")
            .and_then(|s| s.rsplit(':').next())
            .filter(|s| is_uuid(s))
    {
        return Ok(uuid.into());
    }
    let query = format!(
        r#"recording:"{}" AND artist:"{}""#,
        clean(&t.title),
        clean(&t.artist)
    );
    let data = mb("recording", &[("query", &query), ("limit", "12")])?;
    let record = rows(&data["recordings"])
        .iter()
        .filter(|r| {
            clean(&string(r, "title")) == clean(&t.title) && clean(&credit(r)) == clean(&t.artist)
        })
        .max_by_key(|r| {
            rows(&r["releases"])
                .iter()
                .any(|rel| clean(&string(rel, "title")) == clean(&t.album))
        })
        .ok_or("Sin identidad de MusicBrainz")?;
    let id = string(record, "id");
    if !is_uuid(&id) {
        return Err("MusicBrainz · ID no válido".into());
    }
    Ok(id)
}

fn listenbrainz(t: &Track) -> Response<Vec<Track>> {
    let id = recording(t)?;
    let data=get("https://labs.api.listenbrainz.org/similar-recordings/json",&[
        ("algorithm","session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30_top_n_listeners_1000"),
        ("recording_mbids",&id)])?;
    let mut seen = HashSet::from([clean(&t.artist)]);
    let mut list = rows(&data).iter().collect::<Vec<_>>();
    let score = |item: &Value| item["score"].as_f64().unwrap_or(0.0);
    list.sort_by(|a, b| score(b).total_cmp(&score(a)));
    let mut found = list
        .into_iter()
        .filter_map(|row| {
            let mbid = string(row, "recording_mbid");
            let album_id = string(row, "release_mbid");
            let title = string(row, "recording_name");
            let artist = string(row, "artist_credit_name");
            let album = string(row, "release_name");
            if !is_uuid(&mbid)
                || !is_uuid(&album_id)
                || title.is_empty()
                || artist.is_empty()
                || album.is_empty()
                || mbid == id
                || row["reference_mbid"].as_str().is_some_and(|r| r != id)
                || !seen.insert(clean(&artist))
            {
                return None;
            }
            Some(Track {
                id: format!("mb:{album_id}:{mbid}"),
                title,
                artist,
                album,
                external: true,
                cover: format!("https://coverartarchive.org/release/{album_id}/front-250"),
                sources: vec![
                    format!("https://musicbrainz.org/recording/{mbid}"),
                    "https://listenbrainz.org".into(),
                ],
                album_id,
                ..Default::default()
            })
        })
        .take(12)
        .collect::<Vec<_>>();
    if !found.is_empty() {
        // AcousticBrainz is a historical archive with sparse coverage. Keep
        // the ListenBrainz ordering when the archive is unreachable.
        let ids = std::iter::once(id.as_str())
            .chain(found.iter().filter_map(|t| t.id.rsplit(':').next()))
            .collect::<Vec<_>>()
            .join(";");
        let request=client()?.get("https://acousticbrainz.org/api/v1/low-level")
            .timeout(Duration::from_secs(5)).query(&[
                ("recording_ids",ids.as_str()),
                ("features","rhythm.bpm;rhythm.onset_rate;rhythm.danceability;lowlevel.dynamic_complexity;tonal.key_key;tonal.key_scale")
            ]);
        if let Ok(data) = json(request) {
            acoustic_order(&id, &mut found, &data)
        }
    }
    Ok(found)
}

fn descriptors<'a>(id: &str, data: &'a Value) -> Option<&'a Value> {
    let mapped = data["mbid_mapping"][id].as_str().unwrap_or(id);
    let row = &data[mapped]["0"];
    (row["rhythm"]["bpm"].as_f64()? > 0.).then_some(row)
}

fn sound_score(a: &Value, b: &Value) -> Option<f64> {
    let mut ratio = (a["rhythm"]["bpm"].as_f64()? / b["rhythm"]["bpm"].as_f64()?)
        .log2()
        .abs();
    if ratio > 0.75 {
        ratio = (ratio - 1.).abs() + 0.12
    }
    let mut sum = 2. * (-5. * ratio).exp();
    let mut mass = 2.;
    for (field, scale) in [
        ("/rhythm/onset_rate", 2.),
        ("/rhythm/danceability", 0.55),
        ("/lowlevel/dynamic_complexity", 2.),
    ] {
        if let (Some(x), Some(y)) = (
            a.pointer(field).and_then(Value::as_f64),
            b.pointer(field).and_then(Value::as_f64),
        ) {
            sum += (-(x - y).abs() / scale).exp();
            mass += 1.;
        }
    }
    if mass < 3. {
        return None;
    }
    if a["tonal"]["key_key"].is_string() && b["tonal"]["key_key"].is_string() {
        mass += 0.35;
        if a["tonal"]["key_key"] == b["tonal"]["key_key"]
            && a["tonal"]["key_scale"] == b["tonal"]["key_scale"]
        {
            sum += 0.35;
        }
    }
    Some(sum / mass)
}

fn acoustic_order(seed: &str, tracks: &mut [Track], data: &Value) {
    for t in tracks.iter_mut() {
        let Some(id) = t.id.rsplit(':').next() else {
            continue;
        };
        if let Some(row) = descriptors(id, data) {
            t.bpm = row["rhythm"]["bpm"].as_f64().unwrap_or_default().round();
            t.sources.push(format!("https://acousticbrainz.org/{id}"));
        }
    }
    if let Some(a) = descriptors(seed, data) {
        let score = |track: &Track| {
            track
                .id
                .rsplit(':')
                .next()
                .and_then(|id| descriptors(id, data))
                .and_then(|b| sound_score(a, b))
                .unwrap_or(-1.)
        };
        tracks.sort_by(|a, b| score(b).total_cmp(&score(a)));
    }
}

pub fn related(t: &Track) -> Response<Vec<Track>> {
    if let Ok(found) = listenbrainz(t) {
        if !found.is_empty() {
            return Ok(found);
        }
    }
    let mut found = search(&t.artist)?;
    found.retain(|r| key(r) != key(t) && clean(&r.artist) == clean(&t.artist));
    Ok(found)
}

pub(super) fn unescape(v: &str) -> String {
    let mut out = String::new();
    for (n, s) in v.split('&').enumerate() {
        if n == 0 {
            out.push_str(s);
            continue;
        }
        if let Some((entity, rest)) = s.split_once(';') {
            let symbol = match entity {
                "amp" => Some('&'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "nbsp" => Some(' '),
                "rsquo" => Some('’'),
                "lsquo" => Some('‘'),
                "ndash" => Some('–'),
                "mdash" => Some('—'),
                _ => entity
                    .strip_prefix("#x")
                    .and_then(|n| u32::from_str_radix(n, 16).ok())
                    .or_else(|| entity.strip_prefix('#')?.parse().ok())
                    .and_then(char::from_u32),
            };
            if let Some(c) = symbol {
                out.push(c);
                out.push_str(rest);
                continue;
            }
        }
        out.push('&');
        out.push_str(s);
    }
    out.trim().to_owned()
}

fn ranked(rows: &Value, date: &str) -> Response<(Vec<Track>, String)> {
    let d = date.as_bytes();
    if d.len() != 10
        || !d.iter().enumerate().all(|(i, c)| {
            if matches!(i, 4 | 7) {
                *c == b'-'
            } else {
                c.is_ascii_digit()
            }
        })
        || !("01"..="12").contains(&&date[5..7])
        || !("01"..="31").contains(&&date[8..])
    {
        return Err("Fecha no válida".into());
    }
    let mut seen = HashSet::new();
    let mut result = vec![];
    for row in super::rows(rows) {
        let rank = row["rank"].as_u64().unwrap_or(0);
        let title = string(row, "title");
        let artist = string(row, "artist");
        let spotify = string(row, "spotifyTrack");
        if rank != result.len() as u64 + 1
            || title.is_empty()
            || artist.is_empty()
            || !seen.insert((artist.clone(), title.clone()))
        {
            return Err("Top 50 no válido".into());
        }
        let id = if spotify.len() == 22 && spotify.bytes().all(|c| c.is_ascii_alphanumeric()) {
            format!("spotify:{spotify}")
        } else {
            format!("chart:{}:{}", clean(&artist), clean(&title))
        };
        result.push(Track {
            id,
            title,
            artist,
            spotify,
            external: true,
            rank: rank as u8,
            sources: vec![CHART.into()],
            ..Default::default()
        })
    }
    if result.len() != 50 {
        return Err("Top 50 incompleto".into());
    }
    Ok((result, date.to_owned()))
}

fn kworb(html: &str) -> Option<(Vec<Track>, String)> {
    let (header, table) = html.split_once("id=\"spotifydaily\"")?;
    let date = header
        .split_once("Spotify Daily Chart - Global - ")?
        .1
        .get(..10)?
        .replace('/', "-");
    let mut records = vec![];
    for row in table
        .split("<tbody>")
        .nth(1)?
        .split("<tr>")
        .skip(1)
        .take(50)
    {
        let rank = row
            .split_once("<td")?
            .1
            .split_once('>')?
            .1
            .split_once("</td>")?
            .0
            .parse::<u64>()
            .ok()?;
        let get = |s: &str| -> Option<String> {
            Some(unescape(
                row.split_once(s)?
                    .1
                    .split_once('>')?
                    .1
                    .split_once("</a>")?
                    .0,
            ))
        };
        let artist = get("/artist/")?;
        let title = get("/track/")?;
        let spotify = row.split_once("/track/")?.1.split_once('.')?.0;
        records.push(
            serde_json::json!({"rank":rank,"artist":artist,"title":title,"spotifyTrack":spotify}),
        );
    }
    ranked(&Value::Array(records), &date).ok()
}

pub fn chart() -> Response<(Vec<Track>, String)> {
    if let Ok(bytes) = read(client()?.get(CHART), 2 * MIB) {
        if let Some(chart) = kworb(&String::from_utf8_lossy(&bytes)) {
            return Ok(chart);
        }
    }
    let data = get("https://www.sonexo.app/api/chart", &[])?;
    ranked(&data["tracks"], &string(&data, "date"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn musicbrainz_prefers_the_original_album_and_nested_credits() {
        let recording = serde_json::json!({
            "id":"30000000-0000-0000-0000-000000000000","title":"Cobalto",
            "first-release-date":"1997-06","artist-credit":[{"artist":{"name":"Siroco"}}],
            "releases":[
                {"title":"Incomplete","release-group":{"primary-type":"Album"}},
                {"id":"30000000-0000-0000-0000-000000000001","title":"Hits","release-group":{"primary-type":"Album","secondary-types":["Compilation"]}},
                {"id":"30000000-0000-0000-0000-000000000002","title":"Bruma","release-group":{"primary-type":"Album"}}
            ]
        });
        let t = mb_result(&recording).unwrap();
        assert_eq!(t.artist, "Siroco");
        assert_eq!(t.album, "Bruma");
        assert_eq!(t.year, 1997);
        let release = serde_json::json!({
            "id": t.album_id, "title":"Bruma", "artist-credit":[{"name":"Varios"}],
            "media":[
                {"position":2,"tracks":[{"title":"Otra","recording":recording}]},
                {"position":1,"tracks":[{"recording":recording,"length":180000}]}
            ]
        });
        let album = album_rows(&release).unwrap();
        assert_eq!(album[0].title, "Cobalto");
        assert_eq!(album[0].duration, 180);
        assert_eq!(album[0].artist, "Siroco");
        assert_eq!(album[1].number, 2);
        assert_eq!(album[1].title, "Otra");
    }

    #[test]
    fn partial_acoustic_data_is_kept_separate_from_musical_affinity() {
        let data = serde_json::json!({
            "mbid_mapping":{"b":"alias"},
            "seed":{"0":{"rhythm":{"bpm":120,"onset_rate":4}}},
            "a":{"0":{"rhythm":{"bpm":120}}},
            "alias":{"0":{"rhythm":{"bpm":118,"onset_rate":4}}},
            "c":{"0":{"rhythm":{"bpm":78,"onset_rate":2}}}
        });
        let mut tracks = ["a", "b", "c", "d"].map(|s| Track {
            id: format!("mb:release:{s}"),
            ..Default::default()
        });
        acoustic_order("seed", &mut tracks, &data);
        assert_eq!(tracks.map(|t| t.bpm), [118., 78., 120., 0.]);
    }
    #[test]
    fn chart_requires_fifty_unique_ordered_rows() {
        let mut html = String::from(
            "Spotify Daily Chart - Global - 2026/12/10 <table id=\"spotifydaily\"><tbody>",
        );
        for rank in 1..=50 {
            html.push_str(&format!(r#"<tr><td>{rank}</td><td><a href="../artist/test.html">A &amp; B</a> - <a href="../track/id.html">Title {rank}</a></td></tr>"#));
        }
        let (list, date) = kworb(&html).unwrap();
        assert_eq!(date, "2026-12-10");
        assert_eq!(list[11].artist, "A & B");
        assert_eq!(list[11].rank, 12);
        assert!(kworb(&html.replace("Title 49", "Title 48")).is_none());
        assert!(kworb(&html.replace("<td>1</td>", "<td>0</td>")).is_none());
    }
}
