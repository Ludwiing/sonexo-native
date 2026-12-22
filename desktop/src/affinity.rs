//! Sonexo affinity, reimplemented in Rust from sr3m/sonexo 1.1.3 (MIT).
//! Scores are percentages internally. Never round before ordering a candidate,
//! checking the star threshold, or combining scores across artists.
mod artists;
mod harmony;
mod lyrics;

use crate::model::Track;
pub use lyrics::register_lyrics;
use std::{
    cell::{OnceCell, RefCell},
    collections::{HashMap, HashSet},
    rc::Rc,
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

pub type Weights = [u8; 8];
pub const PRESETS: [Weights; 5] = [
    [95, 90, 60, 20, 8, 30, 75, 18],
    [50, 45, 100, 10, 5, 10, 20, 30],
    [35, 25, 20, 5, 5, 85, 100, 60],
    [35, 40, 15, 100, 10, 10, 20, 10],
    [100, 85, 25, 10, 15, 10, 20, 10],
];
pub const PRESET_NAMES_ES: [&str; 5] = ["Original", "Ritmo", "Armonía", "Letra", "Estilo"];
pub const PRESET_NAMES_EN: [&str; 5] = ["Original", "Rhythm", "Harmony", "Lyrics", "Style"];
pub const LABELS_ES: [&str; 8] = [
    "Estilo e instrumentos",
    "Género",
    "Ritmo y tempo",
    "Letra",
    "Época",
    "Secuencia de acordes",
    "Progresión armónica",
    "Estructura",
];
pub const LABELS_EN: [&str; 8] = [
    "Style and instruments",
    "Genre",
    "Rhythm and tempo",
    "Lyrics",
    "Era",
    "Chord sequence",
    "Chord progression",
    "Structure",
];

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Match {
    pub score: f64,
    pub values: [Option<f64>; 8],
    pub mass: u16,
    pub linked: bool,
    pub star: bool,
    /// A store genre and the style inferred from it are only one source.
    pub limited: bool,
    pub shared: Vec<String>,
    pub criteria: [bool; 8],
}

impl Match {
    pub fn label(&self, en: bool) -> String {
        if self.mass == 0 {
            "—".into()
        } else if self.limited {
            if en {
                "Limited data"
            } else {
                "Datos limitados"
            }
            .into()
        } else {
            format!("{}%", self.score.round() as u32)
        }
    }

    fn for_playback(mut self) -> Self {
        self.star &= !self.limited;
        self
    }
}

pub fn validate_composition(chords: &str, structure: &str) -> bool {
    harmony::parse(chords, structure).is_some()
}

fn fold(s: &str) -> String {
    s.nfkd()
        .filter(|&c| !is_combining_mark(c) && c != '\'' && c != '’')
        .flat_map(char::to_lowercase)
        .collect()
}

fn words(s: &str) -> String {
    s.split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn modifier(s: &str) -> bool {
    let key = words(s);
    let key = key
        .strip_prefix(|c: char| c.is_ascii_digit())
        .and_then(|_| key.split_once(' '))
        .map_or(key.as_str(), |(_, rest)| rest);
    let key = key
        .rsplit_once(' ')
        .filter(|(_, year)| year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()))
        .map_or(key, |(body, _)| body);
    if key == "live"
        || key.starts_with("live ")
            && matches!(
                key.split_whitespace().nth(1),
                Some(
                    "at" | "from"
                        | "in"
                        | "on"
                        | "with"
                        | "for"
                        | "session"
                        | "version"
                        | "recording"
                        | "concert"
                        | "acoustic"
                        | "unplugged"
                        | "edit"
                )
            )
    {
        return true;
    }
    if ["take ", "alternate take ", "alternative take "]
        .iter()
        .any(|prefix| {
            key.strip_prefix(prefix)
                .is_some_and(|n| n.parse::<u16>().is_ok())
        })
    {
        return true;
    }
    [
        "en vivo",
        "en directo",
        "ao vivo",
        "feat",
        "featuring",
        "ft",
        "with",
        "con",
        "remaster",
        "remastered",
        "remasterizado",
        "deluxe",
        "anniversary",
        "bonus track",
        "explicit",
        "clean",
        "mono",
        "stereo",
        "demo",
        "maqueta",
        "unplugged",
        "acoustic",
        "acustico",
        "acustica",
        "instrumental",
        "a cappella",
        "acapella",
        "sped up",
        "slowed",
        "re recorded",
        "version",
        "edicion",
        "karaoke",
        "cover",
        "originally performed by",
        "originally recorded by",
        "in the style of",
        "al estilo de",
    ]
    .iter()
    .any(|prefix| key == *prefix || key.strip_prefix(prefix).is_some_and(|r| r.starts_with(' ')))
        || matches!(
            key,
            "studio"
                | "estudio"
                | "single"
                | "album"
                | "radio"
                | "original"
                | "alternate"
                | "extended"
                | "reverb"
        )
        || matches!(
            key.split_whitespace().last(),
            Some(
                "remix"
                    | "mix"
                    | "mezcla"
                    | "edit"
                    | "version"
                    | "edition"
                    | "dub"
                    | "acoustic"
                    | "acustico"
                    | "acustica"
            )
        )
}

/// A map reserves one node per base title. Preserve meaningful subtitles.
pub fn title_key(title: &str) -> String {
    let folded = fold(title);
    let mut rest = folded.as_str();
    let mut out = String::new();
    while let Some(pos) = rest.find(['(', '[']) {
        let closing = if rest.as_bytes()[pos] == b'(' {
            ')'
        } else {
            ']'
        };
        let Some((tag, tail)) = rest[pos + 1..].split_once(closing) else {
            break;
        };
        out.push_str(&rest[..pos]);
        if !modifier(tag) {
            out.push_str(tag);
        }
        out.push(' ');
        rest = tail;
    }
    out.push_str(rest);
    for divider in [" - ", "–", "—", " | ", " / "] {
        if let Some((base, tag)) = out.split_once(divider) {
            if modifier(tag) {
                out.truncate(base.len())
            }
        }
    }
    let mut base = words(&out);
    for divider in [
        " feat ",
        " ft ",
        " featuring ",
        " live at ",
        " live from ",
        " live in ",
        " live on ",
        " en vivo",
        " en directo",
        " ao vivo",
        " remaster",
        " acoustic version",
        " studio version",
        " live version",
        " radio edit",
        " remix",
        " unplugged",
    ] {
        if let Some(pos) = base.find(divider) {
            base.truncate(pos)
        }
    }
    if base.is_empty() {
        words(&folded)
    } else {
        base
    }
}

fn lead(t: &Track) -> String {
    if let Some((who, _)) = t.recording.split_once('|') {
        return who.to_owned();
    }
    let mut name = fold(&t.artist);
    for divider in [
        " feat",
        " ft ",
        " ft.",
        " with ",
        " con ",
        " w/ ",
        " y su orquesta",
        " and his band",
        " & his band",
    ] {
        if let Some(pos) = name.find(divider) {
            name.truncate(pos)
        }
    }
    if name.ends_with(" band") || name.ends_with(" orchestra") {
        for token in [" and the ", " & the "] {
            if let Some((leader, _)) = name.split_once(token) {
                return words(leader);
            }
        }
    }
    for divider in [",", " & ", " x ", " and ", " y "] {
        if let Some((a, b)) = name.split_once(divider) {
            let (key, credit) = (words(a), words(b));
            if key == words(&fold(&t.album_artist))
                || words(&fold(&t.title)).ends_with(&format!("feat {credit}"))
            {
                return key;
            }
        }
    }
    words(&name)
}

pub fn recording_key(t: &Track) -> String {
    if !t.recording.is_empty() {
        return t.recording.clone();
    }
    format!("{}|{}", lead(t), title_key(&t.title))
}

fn canonical(s: &str) -> String {
    let key = words(&fold(s));
    match key.as_str() {
        "tropical music" | "salsa tropical" | "salsa and tropical" | "salsa y tropical" => {
            "musica tropical".into()
        }
        "latin pop" | "pop in spanish" | "pop en espanol" => "pop latino".into(),
        "latin" | "latino" | "latin music" => "musica latina".into(),
        "urbano latino" | "latin urban" => "musica urbana".into(),
        _ => key,
    }
}

fn family(label: &str) -> u8 {
    let has_word = |w: &&str| {
        label.match_indices(*w).any(|(i, _)| {
            (i == 0 || label.as_bytes()[i - 1] == b' ')
                && (i + w.len() == label.len() || label.as_bytes()[i + w.len()] == b' ')
        })
    };
    if [
        "metal",
        "metalcore",
        "deathcore",
        "djent",
        "post hardcore",
        "deathmetal",
        "blackmetal",
        "hardcore punk",
    ]
    .iter()
    .any(has_word)
    {
        2
    } else if [
        "rock latino",
        "latin rock",
        "rock en espanol",
        "rock y alternativo",
        "rock en tu idioma",
    ]
    .iter()
    .any(has_word)
    {
        1
    } else {
        0
    }
}

// Prepare tags once per edition. The cache also compares the complete track,
// so a manual change to tempo, chords or genre invalidates it immediately.
struct Profile {
    artist: String,
    credits: OnceCell<artists::Credits>,
    album_artist: String,
    album: String,
    title: String,
    genres: Vec<String>,
    tags: Vec<String>,
    family: u8,
    harmony: Option<harmony::Composition>,
}

impl Profile {
    fn new(t: &Track) -> Self {
        let mut genres = vec![];
        for key in t.genres.iter().map(|g| canonical(g)) {
            if !key.is_empty() && !genres.contains(&key) {
                genres.push(key)
            }
        }
        let mut excluded = genres.clone();
        if t.album_genres != t.genres {
            excluded.extend(t.album_genres.iter().map(|g| canonical(g)))
        }
        let mut tags = vec![];
        let mut group = genres.iter().map(|g| family(g)).max().unwrap_or(0);
        for tag in &t.tags {
            let key = canonical(tag);
            group = group.max(family(&key));
            if !key.is_empty() && key != "otros" && !excluded.contains(&key) && !tags.contains(tag)
            {
                tags.push(tag.clone())
            }
        }
        let artist = words(&fold(&t.artist));
        Self {
            album_artist: if t.album_artist.is_empty() {
                artist.clone()
            } else {
                words(&fold(&t.album_artist))
            },
            artist,
            credits: OnceCell::new(),
            album: words(&fold(&t.album)),
            title: if t.affinity_key.is_empty() {
                title_key(&t.title)
            } else {
                t.affinity_key.clone()
            },
            genres,
            tags,
            family: group,
            harmony: harmony::profile(t),
        }
    }
    fn regional(&self) -> bool {
        self.genres.len() == 1 && self.genres[0] == "musica latina"
    }

    /// A store may only give the parent genre. Count that parent once on
    /// each side, only when an explicit subgenre supports it. Family 2 by
    /// itself also includes hardcore punk and inferred tags.
    fn metal_parent(&self) -> Option<usize> {
        if self.genres.iter().any(|g| g == "metal") {
            return Some(self.genres.len());
        }
        self.genres
            .iter()
            .any(|g| {
                g.split_whitespace()
                    .any(|word| matches!(word, "metal" | "metalcore" | "deathmetal" | "blackmetal"))
            })
            .then_some(self.genres.len() + 1)
    }
}

type ProfileCache = HashMap<String, (Track, Rc<Profile>)>;
thread_local! {static PROFILES:RefCell<ProfileCache> = RefCell::new(HashMap::new());}
pub fn clear_session() {
    lyrics::clear();
    PROFILES.with_borrow_mut(|c| c.clear());
}
fn profile(t: &Track) -> Rc<Profile> {
    if t.id.is_empty() {
        return Rc::new(Profile::new(t));
    }
    PROFILES.with_borrow_mut(|cache| {
        if let Some((cached, p)) = cache.get(&t.id) {
            if cached == t {
                return Rc::clone(p);
            }
        }
        if cache.len() >= 4096 {
            cache.clear()
        }
        let p = Rc::new(Profile::new(t));
        cache.insert(t.id.clone(), (t.clone(), Rc::clone(&p)));
        p
    })
}

/// 0 = any, 1 = same language, 2 = Spanish, 3 = English, 4 = either.
/// This excludes unknowns and instrumental songs only when a filter is active.
pub fn allows(a: &Track, b: &Track, lang: u8, other_artist: bool) -> bool {
    if other_artist && !OrbitSong::new(a).different_artist(&OrbitSong::new(b)) {
        return false;
    }
    if lang == 0 {
        return true;
    }
    let voice = lyrics::language(b);
    if matches!(voice, "" | "zxx" | "mul" | "und") {
        return false;
    }
    match lang {
        1 => voice == lyrics::language(a),
        2 => voice == "es",
        3 => voice == "en",
        4 => matches!(voice, "es" | "en"),
        _ => true,
    }
}

fn dice(a: &[String], b: &[String]) -> Option<f64> {
    if a.is_empty() || b.is_empty() {
        return None;
    }
    // Imported tags can repeat. Count each value once on both sides, even
    // when the longer list is the left operand. Avoid allocations for small sets.
    let unique = |xs: &[String]| {
        xs.iter()
            .enumerate()
            .filter(|(i, x)| !xs[..*i].contains(x))
            .count()
    };
    let common = a
        .iter()
        .enumerate()
        .filter(|(i, x)| !a[..*i].contains(x) && b.contains(x))
        .count();
    Some(2. * common as f64 / (unique(a) + unique(b)) as f64)
}

pub(crate) fn count_musical(criteria: &[bool; 8]) -> usize {
    criteria
        .iter()
        .enumerate()
        .filter(|&(k, &ok)| ok && k != 4)
        .count()
}

struct Pair<'a> {
    a: &'a Track,
    b: &'a Track,
    p: &'a Profile,
    q: &'a Profile,
}

impl Pair<'_> {
    fn evaluate(&self, w: &Weights, album: Option<harmony::Harmony>, details: bool) -> Match {
        self.evaluate_with_words(w, album, details, None)
    }

    fn evaluate_with_words(
        &self,
        w: &Weights,
        album: Option<harmony::Harmony>,
        details: bool,
        manual: Option<f64>,
    ) -> Match {
        let (a, b, p, q) = (self.a, self.b, self.p, self.q);
        let same = p.artist == q.artist && !p.artist.is_empty();
        let styles = dice(&p.tags, &q.tags);
        let instruments = dice(&a.profile, &b.profile);
        let partial = a.profile.is_empty() != b.profile.is_empty();
        let mut style = match (styles, instruments) {
            (Some(x), Some(y)) => Some(0.53 * x + 0.47 * y),
            (Some(x), None) if partial => Some(x * 0.65),
            (x, y) => x.or(y),
        }
        .map(|x| 0.9 * x + if same { 0.1 } else { 0. });
        let exact_genre = dice(&p.genres, &q.genres);
        // Preserve exact matches and the reference catalog. For imported
        // recordings with disjoint labels, compare their shared parent using
        // the same Dice coefficient. This is still just one genre signal.
        let parent = if (a.external || b.external)
            && w[1] > 0
            && exact_genre == Some(0.)
            && p.family == 2
            && q.family == 2
        {
            p.metal_parent()
                .zip(q.metal_parent())
                .map(|(x, y)| 2. / (x + y) as f64)
        } else {
            None
        };
        let genre = parent.or(exact_genre);
        let inferred = a.inferred || b.inferred;
        let generic = w[1] >= 70
            && exact_genre == Some(0.)
            && styles > Some(0.)
            && instruments <= Some(0.)
            && !same
            && !p.tags.iter().any(|tag| {
                q.tags.contains(tag)
                    && !matches!(
                        tag.as_str(),
                        "guitarras"
                            | "guitarra"
                            | "bajo"
                            | "piano"
                            | "percusión"
                            | "sintetizadores"
                    )
                    && !(inferred && tag == "tropical")
            });
        if generic {
            style = style.map(|x| x * 0.25)
        }
        let dt = (a.bpm > 0. && b.bpm > 0.).then(|| (a.bpm - b.bpm).abs());
        let tempo = dt.map(|n| (-n / 15.).exp());
        let measured = if album.is_none() {
            manual.or_else(|| lyrics::score(a, b))
        } else {
            None
        };
        let lyrics = measured.or_else(|| dice(&a.themes, &b.themes));
        let years = (a.year > 0 && b.year > 0).then(|| a.year.abs_diff(b.year));
        let era = years.map(|n| (1. - f64::from(n) / 24.).max(0.));
        let [chords, progression, structure] =
            album.unwrap_or_else(|| match (&p.harmony, &q.harmony) {
                (Some(x), Some(y)) => harmony::pair(x, y),
                _ => [None; 3],
            });
        let values = [
            style,
            genre,
            tempo,
            lyrics,
            era,
            chords,
            progression,
            structure,
        ];
        let mut sum = 0.;
        let mut mass = 0;
        for (&weight, value) in w.iter().zip(values) {
            if let Some(x) = value {
                sum += f64::from(weight) * x;
                mass += u16::from(weight);
            }
        }
        let score = if mass > 0 {
            100. * sum / f64::from(mass)
        } else {
            0.
        };
        let criteria = [
            w[0] > 0 && (styles > Some(0.) || instruments > Some(0.)) && !(generic && inferred),
            w[1] > 0 && genre > Some(0.),
            w[2] > 0 && dt.is_some_and(|x| x <= 10.),
            w[3] > 0
                && if measured.is_some() {
                    lyrics >= Some(0.4)
                } else {
                    lyrics > Some(0.)
                },
            w[4] > 0 && years.is_some_and(|x| x <= 5),
            w[5] > 0 && chords >= Some(0.5),
            w[6] > 0 && progression >= Some(0.5),
            w[7] > 0 && structure >= Some(0.6),
        ];
        let [style_ok, genre_ok, tempo_ok, lyric_ok, era_ok, chord_ok, progression_ok, form_ok] =
            criteria;
        let harmonic = chord_ok || progression_ok;
        let regional_only = w[1] >= 70 && !same && (p.regional() || q.regional());
        let linked = score > 0.
            && (w[1] < 70 || p.family == q.family)
            && (harmonic
                || form_ok
                || style_ok
                || (genre_ok && !regional_only)
                || lyric_ok
                || tempo_ok
                || (w[0] > 0 && same && style.is_some())
                || (era_ok && w[0] == 0 && w[1] == 0 && w[3] == 0));
        let strong =
            harmonic || (style_ok && style >= Some(0.4)) || (genre_ok && genre >= Some(0.5));
        let track_needed = album.is_none() && [2, 3, 5, 6, 7].iter().any(|&i| w[i] > 0);
        let signal = harmonic
            || tempo_ok
            || (style_ok && instruments > Some(0.))
            || (lyric_ok && lyrics >= Some(0.25))
            || (form_ok && structure >= Some(0.8));
        let catalog = a.external
            && b.external
            && a.album_id != b.album_id
            && a.profile.is_empty()
            && b.profile.is_empty()
            && dt.is_none()
            && chords.is_none()
            && progression.is_none()
            && structure.is_none()
            && style_ok
            && genre_ok
            && style >= Some(0.75)
            && genre >= Some(0.75)
            && score >= 80.;
        let star = linked
            && parent.is_none()
            && score >= 50.
            && count_musical(&criteria) >= 2
            && strong
            && (!track_needed || signal || catalog);
        // Do not count an inferred descriptor as a second observation of a
        // recording. Keep the original, unrounded web value for inspection.
        // Real track features (including a measured mismatch) provide data.
        let observed_track = [2, 3, 5, 6, 7]
            .iter()
            .any(|&i| w[i] > 0 && values[i].is_some())
            || (w[0] > 0 && instruments.is_some());
        let independent_style = w[0] > 0 && styles.is_some() && !inferred;
        let limited = album.is_none()
            && mass > 0
            && (a.external || b.external)
            && !observed_track
            && !(independent_style && w[1] > 0 && genre.is_some());
        let mut shared = Vec::new();
        if details {
            for (active, value, exact, similar) in [
                (
                    progression_ok,
                    progression,
                    "misma progresión",
                    "progresión similar",
                ),
                (
                    chord_ok,
                    chords,
                    "misma secuencia de acordes",
                    "acordes similares",
                ),
                (form_ok, structure, "misma estructura", "estructura similar"),
            ] {
                if active {
                    shared.push(if value == Some(1.) { exact } else { similar }.to_owned());
                }
            }
            let mut add = |tag: &str| {
                if !shared.iter().any(|s| s == tag) {
                    shared.push(tag.to_owned())
                }
            };
            if w[0] > 0 {
                for s in &a.profile {
                    if b.profile.contains(s) {
                        add(s)
                    }
                }
            }
            if w[1] > 0 {
                if parent.is_some() {
                    add("metal");
                }
                for g in &a.genres {
                    if q.genres.contains(&canonical(g)) {
                        add(g)
                    }
                }
            }
            if w[3] > 0 && measured.is_none() {
                for s in &a.themes {
                    if b.themes.contains(s) {
                        add(s)
                    }
                }
            }
            if tempo_ok {
                add(&format!("{} BPM", b.bpm))
            }
            if w[0] > 0 {
                for s in &p.tags {
                    if q.tags.contains(s) {
                        add(s)
                    }
                }
                if same {
                    add("mismo artista")
                }
            }
            if era_ok {
                add("época cercana")
            }
        }
        Match {
            score,
            values,
            mass,
            linked,
            star,
            limited,
            criteria,
            shared,
        }
    }
}

/// Optional pasted text affects only this comparison. Unlike retrieved
/// lyrics, it never enters the session's recommendation cache.
pub fn word_affinity(a: &str, b: &str) -> Option<f64> {
    fn frequencies(s: &str) -> HashMap<String, f64> {
        let mut counts = HashMap::new();
        let normalized = s
            .to_lowercase()
            .nfd()
            .filter(|&c| !is_combining_mark(c))
            .collect::<String>();
        for word in normalized
            .split(|c: char| !c.is_alphanumeric())
            .filter(|v| !v.is_empty())
        {
            *counts.entry(word.to_owned()).or_default() += 1.;
        }
        counts
    }
    let (a, b) = (frequencies(a), frequencies(b));
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let norm = |counts: &HashMap<String, f64>| counts.values().map(|n| n * n).sum::<f64>().sqrt();
    let dot = a
        .iter()
        .map(|(k, n)| n * b.get(k).copied().unwrap_or_default())
        .sum::<f64>();
    Some((dot / (norm(&a) * norm(&b))).min(1.))
}

pub fn compare_with_words(a: &Track, b: &Track, w: &Weights, score: f64) -> Match {
    Pair {
        a,
        b,
        p: &profile(a),
        q: &profile(b),
    }
    .evaluate_with_words(w, None, true, Some(score))
    .for_playback()
}

/// A prepared recording for one pass of songScore over a discovery pool.
/// Reuse the parsed tracks without building explanation strings or a matrix.
pub(crate) struct OrbitSong<'a> {
    track: &'a Track,
    features: Rc<Profile>,
}

impl<'a> OrbitSong<'a> {
    pub(crate) fn new(track: &'a Track) -> Self {
        Self {
            track,
            features: profile(track),
        }
    }

    fn credits(&self) -> &artists::Credits {
        self.features
            .credits
            .get_or_init(|| artists::Credits::new(self.track))
    }

    pub(crate) fn different_artist(&self, other: &Self) -> bool {
        self.credits().different(other.credits())
    }

    pub(crate) fn allows(&self, other: &Self, w: &Weights, lang: u8) -> bool {
        let (p, q) = (&self.features, &other.features);
        p.title != q.title
            && (w[1] < 70 || p.family == q.family)
            && allows(self.track, other.track, lang, false)
    }

    /// Score in percent and whether it relies on limited evidence.
    pub(crate) fn score(&self, other: &Self, w: &Weights, lang: u8) -> Option<(f64, bool)> {
        if !self.allows(other, w, lang) {
            return None;
        }
        let m = Pair {
            a: self.track,
            b: other.track,
            p: &self.features,
            q: &other.features,
        }
        .evaluate(w, None, false);
        m.linked.then_some((m.score, m.limited))
    }
}

pub fn compare(a: &Track, b: &Track, w: &Weights) -> Match {
    Pair {
        a,
        b,
        p: &profile(a),
        q: &profile(b),
    }
    .evaluate(w, None, true)
    .for_playback()
}

fn release(list: &[&Track]) -> Track {
    let first = list[0];
    let mut tempos = list
        .iter()
        .map(|t| t.bpm)
        .filter(|&n| n > 0.)
        .collect::<Vec<_>>();
    tempos.sort_unstable_by(f64::total_cmp);
    let n = tempos.len();
    let bpm = if n >= 4 {
        ((tempos[(n - 1) / 2] + tempos[n / 2]) / 2.).round()
    } else {
        0.
    };
    let mut genres = first.album_genres.clone();
    if genres.is_empty() {
        for t in list {
            for g in &t.genres {
                if !genres.contains(g) {
                    genres.push(g.clone())
                }
            }
        }
    }
    // Non-seed releases often carry themes for one song only. They
    // must not leak into the comparison for the entire release.
    let themes = first.album_themes.clone();
    Track {
        title: first.album.clone(),
        artist: if first.album_artist.is_empty() {
            first.artist.clone()
        } else {
            first.album_artist.clone()
        },
        album: first.album.clone(),
        album_id: first.album_id.clone(),
        year: if first.inferred { 0 } else { first.year },
        external: first.external,
        inferred: first.inferred,
        tags: first.tags.clone(),
        bpm,
        genres,
        themes,
        ..Track::default()
    }
}

pub fn compare_albums(a: &[&Track], b: &[&Track], w: &Weights) -> Match {
    if a.is_empty() || b.is_empty() {
        return Match::default();
    }
    let (x, y) = (release(a), release(b));
    Pair {
        a: &x,
        b: &y,
        p: &profile(&x),
        q: &profile(&y),
    }
    .evaluate(w, Some(harmony::album(a, b)), true)
}

fn incidental(title: &str) -> bool {
    matches!(
        title.split_whitespace().next(),
        Some("intro" | "outro" | "skit")
    )
}

fn sample<'a>(songs: &[&'a Track]) -> Vec<(&'a Track, Rc<Profile>)> {
    let mut discs: Vec<Vec<(&Track, Rc<Profile>, usize)>> = vec![];
    let mut seen = HashSet::new();
    for &t in songs {
        let p = profile(t);
        if incidental(&p.title) || !seen.insert(p.title.clone()) {
            continue;
        }
        let evidence = usize::from(t.bpm > 0.)
            + usize::from(!t.profile.is_empty())
            + usize::from(p.harmony.is_some());
        let group = discs.iter().position(|rows| rows[0].1.album == p.album);
        if let Some(i) = group {
            discs[i].push((t, p, evidence))
        } else {
            discs.push(vec![(t, p, evidence)])
        }
    }
    for disc in &mut discs {
        disc.sort_by_key(|row| std::cmp::Reverse(row.2))
    }
    let mut result = Vec::new();
    for i in 0..6 {
        for disc in &discs {
            if let Some((t, p, _)) = disc.get(i) {
                result.push((*t, Rc::clone(p)));
                if result.len() == 6 {
                    return result;
                }
            }
        }
    }
    result
}

/// Mean of the two directional means, with unlinked recordings contributing
/// zero. The criteria describe the strongest pair used to explain this edge.
pub fn compare_artists(a: &[&Track], b: &[&Track], w: &Weights) -> Match {
    let (a, b) = (sample(a), sample(b));
    let mut l = vec![0_f64; a.len()];
    let mut r = vec![0_f64; b.len()];
    let mut best = 0.;
    let mut pair = None;
    for (i, (x, p)) in a.iter().enumerate() {
        for (j, (y, q)) in b.iter().enumerate() {
            if p.title == q.title {
                continue;
            }
            let row = Pair { a: x, b: y, p, q }.evaluate(w, None, false);
            if !row.linked {
                continue;
            }
            l[i] = l[i].max(row.score);
            r[j] = r[j].max(row.score);
            if row.score > best {
                best = row.score;
                pair = Some((*x, *y))
            }
        }
    }
    let Some((x, y)) = pair else {
        return Match::default();
    };
    let mut result = compare(x, y, w);
    result.score =
        (l.iter().sum::<f64>() / l.len() as f64 + r.iter().sum::<f64>() / r.len() as f64) / 2.;
    result.limited = false;
    result.star = result.score >= 50. && count_musical(&result.criteria) >= 2;
    result
}

struct Candidate {
    index: usize,
    profile: Rc<Profile>,
    result: Match,
}

fn strongest(a: &Candidate, b: &Candidate, prudent: bool) -> std::cmp::Ordering {
    if prudent && a.result.limited != b.result.limited {
        return a.result.limited.cmp(&b.result.limited);
    }
    b.result
        .star
        .cmp(&a.result.star)
        .then_with(|| b.result.score.total_cmp(&a.result.score))
}

/// Web reference order. Keep this independent regression path on the
/// same scorer so we can distinguish data changes from recommendation policy.
#[cfg(test)]
pub fn rank(
    tracks: &[Track],
    seed: usize,
    w: &Weights,
    lang: u8,
    other_artist: bool,
    max: usize,
) -> Vec<(usize, Match)> {
    rank_by_evidence(tracks, seed, w, lang, other_artist, max, false)
}

/// Native prioritizes recordings with more than a single store category.
pub fn recommend(
    tracks: &[Track],
    seed: usize,
    w: &Weights,
    lang: u8,
    other_artist: bool,
    max: usize,
) -> Vec<(usize, Match)> {
    rank_by_evidence(tracks, seed, w, lang, other_artist, max, true)
}

/// One leading choice per album, then artist diversity. For small catalogs
/// fill remaining slots by taking the next best title per release in rounds.
/// Requests beyond eight also get the reserve, for mixes and shuffling.
fn rank_by_evidence(
    tracks: &[Track],
    seed: usize,
    w: &Weights,
    lang: u8,
    other_artist: bool,
    max: usize,
    prudent: bool,
) -> Vec<(usize, Match)> {
    let Some(a) = tracks.get(seed) else {
        return vec![];
    };
    if max == 0 {
        return vec![];
    }
    let p = profile(a);
    let strongest = |a: &Candidate, b: &Candidate| strongest(a, b, prudent);
    let mut albums = HashMap::new();
    let mut groups: Vec<Vec<Candidate>> = vec![];
    let mut same_album = Vec::new();
    let mut sparse = Vec::new();
    for (i, b) in tracks.iter().enumerate() {
        if i == seed || !allows(a, b, lang, other_artist) {
            continue;
        }
        let q = profile(b);
        if p.title == q.title || incidental(&q.title) || (w[1] >= 70 && p.family != q.family) {
            continue;
        }
        let same = (!a.album_id.is_empty() && a.album_id == b.album_id)
            || (!p.album.is_empty() && p.album == q.album && p.album_artist == q.album_artist);
        if same && !a.external && p.family == 0 {
            continue;
        }
        let result = Pair { a, b, p: &p, q: &q }.evaluate(w, None, false);
        if !result.linked {
            continue;
        }
        let row = Candidate {
            index: i,
            profile: q,
            result,
        };
        // Defer store-only rows until after the next track on a supported
        // album has had a chance. Otherwise a sparse leader can fill slot 8.
        if prudent && row.result.limited && !same {
            sparse.push(row);
            continue;
        }
        if same {
            same_album.push(row);
            continue;
        }
        let key = if b.album_id.is_empty() {
            (b.artist.as_str(), b.album.as_str())
        } else {
            ("", b.album_id.as_str())
        };
        let group = *albums.entry(key).or_insert_with(|| {
            groups.push(vec![]);
            groups.len() - 1
        });
        groups[group].push(row);
    }
    for group in &mut groups {
        group.sort_by(strongest)
    }
    let mut artists = HashSet::new();
    let mut titles = HashSet::new();
    let mut first: Vec<_> = groups.iter().map(|g| &g[0]).collect();
    first.sort_by(|a, b| strongest(a, b));
    let mut chosen = Vec::new();
    let mut extras = Vec::new();
    for row in first {
        let q = &row.profile;
        if !titles.insert(q.title.as_str()) {
            continue;
        }
        if artists.insert(q.album_artist.as_str()) {
            chosen.push(row)
        } else {
            extras.push(row)
        }
    }
    let mut reserve = Vec::new();
    let mut count = chosen.len();
    let mut round = 1;
    while count < max.min(8) || (max > 8 && count + extras.len() < max) {
        let mut rows = groups
            .iter()
            .filter_map(|g| g.get(round))
            .collect::<Vec<_>>();
        if rows.is_empty() {
            break;
        }
        rows.sort_by(|a, b| strongest(a, b));
        for row in rows {
            if titles.insert(row.profile.title.as_str()) {
                if count < max.min(8) {
                    extras.push(row)
                } else {
                    reserve.push(row)
                }
                count += 1;
                if count >= max && max <= 8 {
                    break;
                }
            }
        }
        round += 1;
    }
    if chosen.len() < 4 && chosen.len() + extras.len() < max.min(8) {
        for row in same_album
            .iter()
            .filter(|r| titles.insert(&r.profile.title))
            .take(3)
        {
            extras.push(row)
        }
    }
    extras.sort_by(|a, b| strongest(a, b));
    reserve.sort_by(|a, b| strongest(a, b));
    let mut ordered = chosen
        .into_iter()
        .chain(extras)
        .chain(reserve)
        .collect::<Vec<_>>();
    if prudent {
        sparse.sort_by(strongest);
        let mut represented = ordered
            .iter()
            .map(|r| r.profile.album_artist.as_str())
            .collect::<HashSet<_>>();
        let mut rest = vec![];
        for row in &sparse {
            if !titles.insert(row.profile.title.as_str()) {
                continue;
            }
            if represented.insert(row.profile.album_artist.as_str()) {
                ordered.push(row)
            } else {
                rest.push(row)
            }
        }
        ordered.extend(rest);
        // Album diversity must not push a metadata-only suggestion ahead
        // of a measured alternative from the same artist.
        ordered.sort_by_key(|row| row.result.limited);
    }
    ordered
        .into_iter()
        .take(max)
        .map(|c| {
            let m = Pair {
                a,
                b: &tracks[c.index],
                p: &p,
                q: &c.profile,
            }
            .evaluate(w, None, true);
            (c.index, if prudent { m.for_playback() } else { m })
        })
        .collect()
}

// SplitMix64, deterministic for repeatable tests. Use the 53 most significant
// bits so U is strictly below 1 and -ln(1-U) remains finite.
fn uniform(state: &mut u64) -> f64 {
    *state = state.wrapping_add(0x9e3779b97f4a7c15);
    let mut n = *state;
    n = (n ^ (n >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    n = (n ^ (n >> 27)).wrapping_mul(0x94d049bb133111eb);
    ((n ^ (n >> 31)) >> 11) as f64 / (1u64 << 53) as f64
}

/// Weighted sampling without replacement, with a quadratic penalty for
/// repeated artists. This never modifies the score of a candidate.
pub fn shuffle(
    tracks: &[Track],
    ranked: &[(usize, Match)],
    seen: &[usize],
    max: usize,
    rng: &mut u64,
) -> Vec<usize> {
    let mut pool: Vec<_> = ranked
        .iter()
        .filter(|(i, m)| *i < tracks.len() && m.linked && m.score > 0.)
        .collect();
    if max == 0 || pool.is_empty() {
        return vec![];
    }
    pool.sort_by(|a, b| {
        a.1.limited
            .cmp(&b.1.limited)
            .then_with(|| b.1.score.total_cmp(&a.1.score))
    });
    let mut unique = HashSet::new();
    pool.retain(|(i, _)| unique.insert(profile(&tracks[*i]).title.clone()));
    let supported = pool.partition_point(|(_, m)| !m.limited);
    let threshold = max
        .min(supported)
        .checked_sub(1)
        .map_or(0., |k| pool[k].1.score * 0.7);
    pool.truncate(max.saturating_mul(8));
    pool.retain(|(_, m)| m.limited || m.score >= threshold);
    let mut artists: HashMap<&str, u32> = HashMap::new();
    let mut selected = vec![];
    for (limited, previous) in [(false, false), (false, true), (true, false), (true, true)] {
        let mut available: Vec<_> = pool
            .iter()
            .copied()
            .filter(|(i, m)| m.limited == limited && seen.contains(i) == previous)
            .collect();
        while selected.len() < max && !available.is_empty() {
            let mut best = f64::INFINITY;
            let mut next = 0;
            for (j, (i, m)) in available.iter().enumerate() {
                let used = artists
                    .get(tracks[*i].artist.as_str())
                    .copied()
                    .unwrap_or_default();
                let cost = -(-uniform(rng)).ln_1p() * (1. + 2. * f64::from(used)).powi(2)
                    / m.score.powi(3);
                if cost < best {
                    best = cost;
                    next = j
                }
            }
            let choice = available.remove(next);
            *artists.entry(&tracks[choice.0].artist).or_default() += 1;
            selected.push(choice);
        }
    }
    selected.sort_by(|a, b| {
        a.1.limited
            .cmp(&b.1.limited)
            .then_with(|| b.1.score.total_cmp(&a.1.score))
    });
    selected.into_iter().map(|(i, _)| *i).collect()
}

#[cfg(test)]
mod tests;
