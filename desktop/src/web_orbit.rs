//! Offline reader for Sonexo's rendered song list and its plain-text playlists.
//! Only labels and counters leave this module. It never opens URLs, executes
//! markup, or looks for account/session data in a saved page.

const MAX_ROWS: usize = 5_000;
const INVALID: &str = "Se esperaba Mi Órbita > Canciones > Ver lista o un TXT «Artista - Título».";

#[derive(Clone, Debug)]
pub(super) struct Row {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub plays: u32,
    pub searches: u32,
    pub liked: bool,
    pub saved: bool,
}

pub(super) fn parse(text: &str) -> Result<Vec<Row>, String> {
    if text.len() > 8 * 1024 * 1024 {
        return Err("El archivo supera 8 MiB.".into());
    }
    let text = text.trim_start_matches('\u{feff}').trim();
    let rows = if text.starts_with('<') {
        parse_html(text)
    } else {
        text.lines()
            .filter(|s| !s.trim().is_empty())
            .take(MAX_ROWS + 1)
            .map(playlist_row)
            .collect()
    };
    match rows {
        Some(v) if v.len() > MAX_ROWS => Err("La lista supera las 5.000 canciones.".into()),
        Some(v) if !v.is_empty() => Ok(v),
        _ => Err(INVALID.into()),
    }
}

fn field(s: &str) -> Option<String> {
    let s = s.trim();
    (!s.is_empty() && s.len() <= 1024 && !s.chars().any(char::is_control)).then(|| s.to_owned())
}

fn playlist_row(line: &str) -> Option<Row> {
    if line.contains(['<', '>']) {
        return None;
    }
    let (artist, title) = line.trim().split_once(" - ")?;
    // TXT contains no activity. Save the song without inventing a like or play.
    Some(Row {
        title: field(title)?,
        artist: field(artist)?,
        album: String::new(),
        plays: 0,
        searches: 0,
        liked: false,
        saved: true,
    })
}

// Only the encodings used for text nodes by Sonexo and browser HTML serializers.
fn unescape(text: &str) -> Option<String> {
    if text.len() > 8192 {
        return None;
    }
    let mut parts = text.split('&');
    let mut out = String::from(parts.next()?);
    for part in parts {
        let (entity, tail) = part.split_once(';')?;
        let ch = match entity {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "quot" => '"',
            "apos" => '\'',
            "nbsp" => ' ',
            "middot" => '·',
            "ndash" => '–',
            "mdash" => '—',
            "rsquo" => '’',
            "aacute" => 'á',
            "eacute" => 'é',
            "iacute" => 'í',
            "oacute" => 'ó',
            "uacute" => 'ú',
            "ntilde" => 'ñ',
            "uuml" => 'ü',
            n => {
                let n = n.strip_prefix('#')?;
                let code = if let Some(hex) = n.strip_prefix(['x', 'X']) {
                    u32::from_str_radix(hex, 16).ok()?
                } else {
                    n.parse().ok()?
                };
                char::from_u32(code)?
            }
        };
        if ch.is_control() {
            return None;
        }
        out.push(ch);
        out.push_str(tail);
    }
    Some(out)
}

#[derive(Clone, Copy)]
struct Tag<'a> {
    name: &'a str,
    attrs: &'a str,
}

impl<'a> Tag<'a> {
    fn attr(self, wanted: &str) -> Option<&'a str> {
        let mut rest = self.attrs.trim();
        while !rest.is_empty() {
            let n = rest
                .find(|c: char| c.is_ascii_whitespace() || c == '=')
                .unwrap_or(rest.len());
            if n == 0 {
                return None;
            }
            let name = &rest[..n];
            rest = rest[n..].trim_start();
            let Some(after) = rest.strip_prefix('=') else {
                continue;
            };
            rest = after.trim_start();
            let (value, more) = match rest.chars().next()? {
                q @ ('\'' | '"') => rest[1..].split_once(q)?,
                _ => rest.split_at(rest.find(char::is_whitespace).unwrap_or(rest.len())),
            };
            if name.eq_ignore_ascii_case(wanted) {
                return Some(value);
            }
            rest = more.trim_start();
        }
        None
    }

    fn class(self, name: &str) -> bool {
        self.attr("class")
            .is_some_and(|s| s.split_ascii_whitespace().any(|c| c == name))
    }
}

// A small, non-recursive reader for the list's fixed markup. Other page
// content is skipped without constructing a DOM or retaining attributes.
#[derive(Clone, Copy)]
struct Input<'a>(&'a str);

impl<'a> Input<'a> {
    fn tag(&mut self) -> Option<Tag<'a>> {
        let s = self.0.trim_start().strip_prefix('<')?;
        if let Some(comment) = s.strip_prefix("!--") {
            self.0 = comment.split_once("-->")?.1;
            return Some(Tag {
                name: "!",
                attrs: "",
            });
        }
        let mut quote = None;
        for (i, b) in s.bytes().enumerate() {
            match quote {
                Some(q) if q == b => quote = None,
                None if matches!(b, b'\'' | b'"') => quote = Some(b),
                None if b == b'<' => return None,
                None if b == b'>' => {
                    self.0 = &s[i + 1..];
                    let raw = s[..i].trim_end().trim_end_matches('/');
                    let (name, attrs) =
                        raw.split_at(raw.find(char::is_whitespace).unwrap_or(raw.len()));
                    return Some(Tag { name, attrs });
                }
                _ => {}
            }
        }
        None
    }

    fn take(&mut self, name: &str) -> Option<Tag<'a>> {
        let mut probe = *self;
        let tag = probe.tag()?;
        if !tag.name.eq_ignore_ascii_case(name) {
            return None;
        }
        *self = probe;
        Some(tag)
    }

    fn label(&mut self, name: &str) -> Option<String> {
        self.take(name)?;
        let (text, tail) = self.0.split_at(self.0.find('<')?);
        self.0 = tail;
        let end = self.tag()?;
        if !end.name.strip_prefix('/')?.eq_ignore_ascii_case(name) {
            return None;
        }
        let decoded = unescape(text)?;
        Some(decoded.split_whitespace().collect::<Vec<_>>().join(" "))
    }

    fn skip_raw(&mut self, name: &str) -> Option<()> {
        for (i, _) in self.0.match_indices("</") {
            let rest = &self.0[i + 2..];
            if rest
                .get(..name.len())
                .is_some_and(|s| s.eq_ignore_ascii_case(name))
                && rest[name.len()..].trim_start().starts_with('>')
            {
                self.0 = rest[name.len()..].trim_start().strip_prefix('>')?;
                return Some(());
            }
        }
        None
    }

    fn icon(&mut self) -> Option<()> {
        if self.take("svg").is_some() {
            while self.take("path").is_some() {
                self.take("/path");
            }
            self.take("/svg")?;
        }
        Some(())
    }

    fn album(&mut self) -> Option<String> {
        // The decorative fallback includes an album artist and a separate
        // bold album title. Never mistake those for the song's two labels.
        let mut probe = *self;
        if !probe.take("span").is_some_and(|t| t.class("art")) {
            return Some(String::new());
        }
        *self = probe;
        let mut album = String::new();
        if let Some(span) = self.take("span") {
            if !span.class("substitute") {
                return None;
            }
            self.label("small")?;
            let candidate = self.label("b")?;
            album = field(&candidate).unwrap_or_default();
            self.take("/span")?;
        }
        self.take("img");
        self.take("/span")?;
        Some(album)
    }

    fn song(&mut self) -> Option<Option<Row>> {
        if !self.take("div")?.class("libraryRow") {
            return None;
        }
        let index = number(self.take("button")?.attr("data-orbit-play")?)?;
        let album = self.album()?;
        self.take("span")?;
        let heading = self.label("b")?;
        let (rank, title) = heading.split_once(". ")?;
        if number(rank)? != index.checked_add(1)? {
            return None;
        }
        let title = field(title)?;
        let artist = field(&self.label("small")?)?;
        let activity = self.label("small")?;
        self.take("/span")?;
        self.icon()?;
        self.take("/button")?;
        let action = self.take("button")?;
        let pressed: bool = action.attr("aria-pressed")?.parse().ok()?;
        let (saved, plays, searches, liked, include) = match (
            action.attr("data-orbit-like"),
            action.attr("data-visit-save"),
        ) {
            (Some(key), None) if number(key)? == index => {
                let (saved, plays, searches) = counts(&activity)?;
                (saved, plays, searches, pressed, true)
            }
            // A visit exposes the viewer's bookmark, never the host's
            // activity. Unmarked items must stay out of the personal library.
            (None, Some(key)) if number(key)? == index => {
                let marked = match activity.as_str() {
                    "Quitar marcador" | "Remove bookmark" => true,
                    "Guardar en Mi Órbita" | "Save to My Orbit" => false,
                    _ => return None,
                };
                if marked != pressed {
                    return None;
                }
                (pressed, 0, 0, false, pressed)
            }
            _ => return None,
        };
        self.icon()?;
        self.take("/button")?;
        self.take("/div")?;
        Some(include.then_some(Row {
            title,
            artist,
            album,
            plays,
            searches,
            liked,
            saved,
        }))
    }
}

fn number(s: &str) -> Option<u32> {
    if !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse::<u32>().ok().filter(|n| *n < u32::MAX)
}

fn counts(s: &str) -> Option<(bool, u32, u32)> {
    let mut fields = s.split('·').map(str::trim);
    let first = fields.next()?;
    let saved = matches!(first, "Guardada" | "Saved");
    let plays = if saved { fields.next()? } else { first };
    let (p, play) = plays.split_once(' ')?;
    let (q, search) = fields.next()?.split_once(' ')?;
    if fields.next().is_some()
        || !matches!(
            (play.trim(), search.trim()),
            ("escucha" | "escuchas", "búsqueda" | "búsquedas")
                | ("play" | "plays", "search" | "searches")
        )
    {
        return None;
    }
    Some((saved, number(p)?, number(q)?))
}

fn parse_html(text: &str) -> Option<Vec<Row>> {
    let mut input = Input(text.strip_suffix("<!--EndFragment-->").unwrap_or(text));
    let mut document = false;
    let wrapped = loop {
        input.0 = &input.0[input.0.find('<')?..];
        let mut probe = input;
        let tag = probe.tag()?;
        let name = tag.name;
        if name.eq_ignore_ascii_case("div") {
            if tag.class("orbitList") {
                input = probe;
                break true;
            }
            if !document && tag.class("libraryRow") {
                break false;
            }
        }
        if name.eq_ignore_ascii_case("html") || name.eq_ignore_ascii_case("body") {
            document = true
        }
        if !document
            && !["!", "!doctype", "meta"]
                .iter()
                .any(|t| name.eq_ignore_ascii_case(t))
        {
            return None;
        }
        if [
            "script", "style", "noscript", "title", "textarea", "template", "iframe", "xmp",
            "noframes",
        ]
        .iter()
        .any(|t| name.eq_ignore_ascii_case(t))
        {
            probe.skip_raw(name)?;
        }
        input = probe;
    };
    let mut rows = Vec::new();
    let mut scanned = 0;
    loop {
        if wrapped && input.take("/div").is_some() {
            break;
        }
        if !wrapped && input.0.trim().is_empty() {
            break;
        }
        scanned += 1;
        if scanned > MAX_ROWS {
            return None;
        }
        if let Some(row) = input.song()? {
            rows.push(row);
        }
    }
    (document || input.0.trim().is_empty()).then_some(rows)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Mirrors upstream src/features/account/orbit.js list() and
    // src/shared/artwork.js picture() including an unrelated album credit.
    const ES: &str = r#"<div class="libraryRow"><button data-orbit-play="0">
      <span class="art v1" aria-hidden="true" data-art="b58" style="--c1:#222">
       <span class="substitute"><small>Varios artistas</small><b>En vivo &amp; directo</b></span>
       <img src="ignore-this-file.jpg" alt="" class="ready">
      </span>
      <span><b>1. Ni&#241;a &lt;3 &#x266B;</b><small>Zo&eacute; &amp; D&#39;Angelo</small>
       <small>Guardada · 1 escucha · 12 búsquedas</small>
      </span><svg viewBox="0 0 24 24" class="ic"><path d="M7 4.5 20 12 7 19.5Z"/></svg>
     </button><button class="icon heart" data-orbit-like="0"
        aria-label="Quitar Me gusta · 2 > 1" aria-pressed="true">
       <svg><path d="M12 21"></path></svg></button></div>"#;

    const EN: &str = "<div class='libraryRow'><button data-orbit-play='1'><span>
      <b>2. It's &quot;Only&quot; Love</b><small>The
        Band</small><small>23 plays &middot; 1 search</small></span></button>
      <button aria-pressed=false data-orbit-like=1></button></div>";

    fn list(rows: &str) -> String {
        format!("<div class=\"libraryPanel orbitList\">{rows}</div>")
    }

    #[test]
    fn spanish_orbit_distinguishes_song_from_cover() {
        let rows = parse(&list(ES)).unwrap();
        assert_eq!(rows.len(), 1);
        let r = &rows[0];
        assert_eq!(r.title, "Niña <3 ♫");
        assert_eq!(r.artist, "Zoé & D'Angelo");
        assert_eq!(r.album, "En vivo & directo");
        assert_eq!((r.plays, r.searches), (1, 12));
        assert!(r.saved && r.liked);
    }

    #[test]
    fn english_song_and_consecutive_row_fragments() {
        let rows = parse(&format!("<!--StartFragment-->{ES}\n{EN}<!--EndFragment-->")).unwrap();
        assert_eq!(rows.len(), 2);
        let r = &rows[1];
        assert_eq!(r.title, "It's \"Only\" Love");
        assert_eq!(r.artist, "The Band");
        assert_eq!(r.album, "");
        assert_eq!((r.plays, r.searches), (23, 1));
        assert!(!r.saved && !r.liked);
        let saved = EN.replace("23 plays", "Saved&nbsp;· 0 plays");
        assert!(parse(&saved).unwrap()[0].saved);
    }

    #[test]
    fn visits_import_explicit_bookmarks_without_likes_or_counts() {
        let saved = ES
            .replace("Guardada · 1 escucha · 12 búsquedas", "Quitar marcador")
            .replace("data-orbit-like", "data-visit-save");
        let unsaved = EN
            .replace("23 plays &middot; 1 search", "Save to My Orbit")
            .replace("data-orbit-like", "data-visit-save");
        let rows = parse(&list(&format!("{saved}{unsaved}"))).unwrap();
        assert_eq!(rows.len(), 1);
        assert!(rows[0].saved && !rows[0].liked);
        assert_eq!((rows[0].plays, rows[0].searches), (0, 0));
        assert!(parse(&list(
            &saved.replace("Quitar marcador", "Guardar en Mi Órbita")
        ))
        .is_err());
        assert!(parse(&list(&saved.replace("data-visit-save", "data-orbit-like"))).is_err());
        assert!(parse(&list(&saved.replace("Quitar marcador", "Remove bookmark"))).is_ok());
    }

    #[test]
    fn firefox_saved_page_skips_non_rendered_markup() {
        let fake = list(EN);
        let page = format!(
            "\u{feff}<!DOCTYPE html>\n<html lang=\"es\"><head>
             <meta charset=\"utf-8\"><script>if (a < 2) {{ {fake} }}</script>
             <style>/* {fake} */</style></head><body>
             <!-- {fake} --><textarea>{fake}</textarea>
             <div class='other'><button>Salir</button></div>
             {}<script src='local.js'></script></body></html>",
            list(ES)
        );
        let rows = parse(&page).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].title, "Niña <3 ♫");
    }

    #[test]
    fn rejects_non_song_tabs_and_invalid_rows_as_a_unit() {
        for bad in [
            list("<div class='libraryRow'><button data-group='0'>Rock</button></div>"),
            format!("<script>{}</script>", list(ES)),
            format!("<!-- {} -->", list(ES)),
            list(&ES.replace("Guardada · 1 escucha · 12 búsquedas", "De la playlist")),
            list(&ES.replace("Ni&#241;a", "<script>A</script>")),
            list(&ES.replace("Ni&#241;a", "&#xD800;")),
            list(&ES.replace("1 escucha", "-1 escucha")),
            list(&ES.replace("12 búsquedas", "4294967295 búsquedas")),
            list(&ES.replace("data-orbit-like=\"0\"", "data-orbit-like=\"2\"")),
            list(&ES.replace("aria-pressed=\"true\"", "aria-pressed=\"unknown\"")),
            list(&format!("{ES}{EN}<div>unexpected</div>")),
            list(ES).trim_end_matches("</div>").to_owned(),
        ] {
            assert!(parse(&bad).is_err(), "accepted {bad}");
        }
    }

    #[test]
    fn txt_has_saved_songs_without_inferred_likes_or_counts() {
        let rows = parse("\u{feff}AC/DC - Thunderstruck\r\nZoé - Soñé - En vivo\n").unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1].title, "Soñé - En vivo");
        assert_eq!(rows[1].artist, "Zoé");
        assert!(rows
            .iter()
            .all(|r| r.saved && !r.liked && r.plays == 0 && r.searches == 0));
        for bad in [
            "",
            "foo",
            "artist - ",
            " - title",
            "artist - title\nbad",
            "A - <b>B</b>",
        ] {
            assert!(parse(bad).is_err());
        }
    }

    #[test]
    fn limits_bytes_rows_and_label_lengths() {
        assert!(parse(&"x".repeat(8 * 1024 * 1024 + 1)).is_err());
        assert!(parse(&"A - B\n".repeat(MAX_ROWS + 1)).is_err());
        assert!(parse(&format!("A - {}", "x".repeat(1025))).is_err());
        assert!(parse(&list(&EN.replace("The", &"x".repeat(9000)))).is_err());
    }
}
