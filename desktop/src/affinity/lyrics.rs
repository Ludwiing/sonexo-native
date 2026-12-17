//! Session-local, bounded lyric profiles. Retain hashed frequencies and
//! aggregate measurements only, never the provider's original text.
use super::Track;
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet, VecDeque},
    rc::Rc,
    sync::LazyLock,
};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

type Counts = HashMap<u32, u32>;
type Vector = HashMap<u32, f64>;

struct Profile {
    language: &'static str,
    vocab: Vector,
    phrases: Vector,
    topics: Vector,
    length: Option<f64>,
    repeat: Option<f64>,
}

type Cache = VecDeque<(String, Rc<Profile>)>;
thread_local! {
    static CACHE:RefCell<Cache> = const { RefCell::new(VecDeque::new()) };
}

// Word lists from the Sonexo 1.1.3 editorial lyric profiles (MIT).
const EN:&str="the i you your my we our they their them her his these this that those and with where when why what how while would should will have has had from but never always there here was were about into under again just like for didnt dont cant wont its im youre ill out all can know want been got every";
const ES:&str="el los las yo mi mis tus con por para que cuando como donde quien desde porque entre estoy estas tengo tienes quiero hay sin nuestra nuestro contigo conmigo pero eres siempre nunca somos vuelvo puedo nada nadie sobre mas mejor aun soy muy voy aunque otra vez ella ellos ellas nos";
const PA:&str="mainu tainu tenu saanu sanu ohnu ohna tusi assi sade saade mere meri mera tera tere teri vich wich naal naalo utte kive kiven kade kudi munde jatt jatti yaara rehnda karda kardi lagda lagdi kehnda soniye gall gallan karde diyan daiyan nu te ve ni ne ae aa";
const PUNJABIHINTS:&str="mainu tainu saanu ohnu ohna tusi assi saade vich wich naal naalo utte kive kiven kade kudi munde jatt jatti rehnda karda kardi lagda lagdi kehnda gallan karde diyan daiyan";
const COMMON:&str="a an as are is am at be been if of on to so too do did he she it or by in go me us down up no yeah uh oh ah la de del lo al un una se su sus tu ti y o ya es en te le les da di daan je ki";
const TOPICS:[&str;11]=[
    "love lover lovers loving heart hearts kiss kisses desire amor amar amo enamorado corazon corazones beso besos besar deseo dil pyar pyaar ishq",
    "lonely loneliness alone goodbye miss missing gone heartbreak soledad solo sola adios extrano despedida olvido ausencia ruptura judai",
    "night nights moon midnight stars darkness noche noches luna medianoche estrellas oscuridad raat chann",
    "memories memory remember yesterday past time years recuerdos recuerdo recordar ayer pasado tiempo anos yaad",
    "dance dancing rhythm party club music beat bailar baila baile ritmo fiesta discoteca musica cancion",
    "rain ocean sea river sky wind sun water waves lluvia oceano mar rio cielo viento sol agua olas",
    "home house family mother father brother sister hogar casa familia madre padre hermano hermana ghar",
    "money wealth fame gold cash rich luxury dinero fama oro riqueza rico lujo paisa paise",
    "streets street city cars car drive road calles calle ciudad carro coche camino carretera gaddi",
    "hope dream dreams future freedom light esperanza sueno suenos futuro libertad luz",
    "fear pain tears crying cry sorrow miedo dolor lagrimas llanto llorar tristeza",
];

static LANGUAGE: LazyLock<HashMap<&str, usize>> = LazyLock::new(|| {
    [EN, ES, PA]
        .iter()
        .enumerate()
        .flat_map(|(i, words)| words.split_whitespace().map(move |word| (word, i)))
        .collect()
});
static TOPIC: LazyLock<HashMap<&str, u32>> = LazyLock::new(|| {
    TOPICS
        .iter()
        .enumerate()
        .flat_map(|(i, words)| words.split_whitespace().map(move |word| (word, i as u32)))
        .collect()
});
static STOP: LazyLock<HashSet<&str>> = LazyLock::new(|| COMMON.split_whitespace().collect());

fn detect(words: &[&str]) -> &'static str {
    if words.len() < 6 {
        return "";
    }
    let mut counts: [HashMap<&str, usize>; 3] = Default::default();
    let mut scripts = [0; 3];
    let mut foreign = 0;
    for &word in words {
        if let Some(&lang) = LANGUAGE.get(word) {
            *counts[lang].entry(word).or_default() += 1;
        } else if !word.is_ascii() {
            foreign += 1;
            for (i, (lo, hi)) in [(0x0a00, 0x0a7f), (0xac00, 0xd7af), (0x3041, 0x30fa)]
                .iter()
                .enumerate()
            {
                if word.chars().any(|c| (*lo..=*hi).contains(&(c as u32))) {
                    scripts[i] += 1
                }
            }
        }
    }
    for (hits, lang) in scripts.into_iter().zip(["pa", "ko", "ja"]) {
        if hits * 100 > 55 * words.len() {
            return lang;
        }
    }
    if foreign * 4 > words.len() {
        return "";
    }
    let mut votes = counts
        .each_ref()
        .map(|c| c.values().map(|&n| n.min(2)).sum::<usize>())
        .into_iter()
        .enumerate()
        .collect::<Vec<_>>();
    votes.sort_by_key(|&(_, n)| std::cmp::Reverse(n));
    let (i, score) = votes[0];
    let top = &counts[i];
    if score < 4
        || top.len() < 3
        || score < 2 * votes[1].1
        || top.values().sum::<usize>() * 10 < words.len()
    {
        return "";
    }
    if i == 2 && !PUNJABIHINTS.split_whitespace().any(|s| top.contains_key(s)) {
        return "";
    }
    ["en", "es", "pa"][i]
}

fn hash(s: &str) -> u32 {
    s.encode_utf16().fold(2166136261u32, |h, c| {
        (h ^ u32::from(c)).wrapping_mul(16777619)
    })
}
fn norm(counts: Counts) -> Vector {
    let mut items: Vec<_> = counts.into_iter().collect();
    items.sort_unstable_by_key(|&(id, count)| (std::cmp::Reverse(count), id));
    items.truncate(160);
    let n = items
        .iter()
        .map(|&(_, k)| f64::from(k).ln_1p().powi(2))
        .sum::<f64>()
        .sqrt();
    items
        .into_iter()
        .map(|(k, v)| (k, f64::from(v).ln_1p() / n))
        .collect()
}

fn analyse(text: &str) -> Option<Profile> {
    // Remove short markers such as [Chorus] without keeping text after return.
    let text: String = text
        .chars()
        .take(40000)
        .flat_map(char::to_lowercase)
        .nfd()
        .filter(|c| !is_combining_mark(*c) && *c != '\'' && *c != '’')
        .nfc()
        .collect();
    let mut tokens = Vec::new();
    let mut vocab = Counts::new();
    let mut phrases = Counts::new();
    let mut topics = Counts::new();
    let mut seen = HashSet::new();
    let mut lines = 0;
    for mut line in text.split(['\n', '\r']) {
        let mut words = Vec::new();
        let mut prev = None;
        while let Some((before, after)) = line.split_once('[') {
            if let Some((label, tail)) = after.split_once(']') {
                if label.chars().count() <= 140 {
                    words.extend(
                        before
                            .split(|c: char| !c.is_alphabetic())
                            .filter(|s| !s.is_empty()),
                    );
                    line = tail;
                    continue;
                }
            }
            break;
        }
        words.extend(
            line.split(|c: char| !c.is_alphabetic())
                .filter(|s| !s.is_empty()),
        );
        if words.is_empty() {
            continue;
        }
        seen.insert(hash(&words.join(" ")));
        lines += 1;
        for word in words {
            tokens.push(word);
            if let Some(&topic) = TOPIC.get(word) {
                *topics.entry(topic).or_default() += 1;
            }
            if STOP.contains(word) || LANGUAGE.contains_key(word) {
                prev = None;
                continue;
            }
            let id = hash(word);
            *vocab.entry(id).or_default() += 1;
            if let Some(p) = prev {
                *phrases.entry(hash(&format!("{p}|{id}"))).or_default() += 1;
            }
            prev = Some(id);
        }
    }
    let language = detect(&tokens);
    if language.is_empty() && (tokens.len() < 6 || vocab.len() < 3) {
        return None;
    }
    Some(Profile {
        language,
        vocab: norm(vocab),
        phrases: norm(phrases),
        topics: norm(topics),
        length: (lines >= 2).then(|| tokens.len() as f64 / lines as f64),
        repeat: (lines >= 3).then(|| 1. - seen.len() as f64 / lines as f64),
    })
}

fn key(t: &Track) -> String {
    if !t.id.is_empty() {
        t.id.clone()
    } else {
        format!("{}|{}|{}", t.artist, t.title, t.album)
    }
}

pub(super) fn clear() {
    CACHE.with_borrow_mut(|c| c.clear());
}

pub fn register_lyrics(track: &Track, text: &str, instrumental: bool) {
    let profile = if instrumental {
        Profile {
            language: "zxx",
            vocab: Vector::new(),
            phrases: Vector::new(),
            topics: Vector::new(),
            length: None,
            repeat: None,
        }
    } else if let Some(analysis) = analyse(text) {
        analysis
    } else {
        return;
    };
    let id = key(track);
    CACHE.with_borrow_mut(|cache| {
        cache.retain(|(k, _)| k != &id);
        if cache.len() >= 128 {
            cache.pop_front();
        }
        cache.push_back((id, Rc::new(profile)));
    });
}

fn profile(t: &Track) -> Option<Rc<Profile>> {
    CACHE.with_borrow(|cache| {
        if cache.is_empty() {
            return None;
        }
        let id = if !t.id.is_empty() {
            std::borrow::Cow::Borrowed(t.id.as_str())
        } else {
            std::borrow::Cow::Owned(key(t))
        };
        cache
            .iter()
            .rev()
            .find(|(k, _)| k == &id)
            .map(|(_, p)| Rc::clone(p))
    })
}

pub(super) fn language(t: &Track) -> &str {
    if t.language.is_empty() {
        profile(t).map_or("", |p| p.language)
    } else {
        &t.language
    }
}

fn cosine(a: &Vector, b: &Vector) -> Option<f64> {
    if a.is_empty() || b.is_empty() {
        return None;
    }
    Some(
        a.iter()
            .map(|(k, v)| v * b.get(k).copied().unwrap_or_default())
            .sum::<f64>()
            .min(1.),
    )
}

pub(super) fn score(a: &Track, b: &Track) -> Option<f64> {
    let (a, b) = (profile(a)?, profile(b)?);
    if a.vocab.len() < 3 || b.vocab.len() < 3 {
        return None;
    }
    let mut total = 0.;
    let mut weight = 0.;
    for (w, value) in [
        (0.45, cosine(&a.vocab, &b.vocab)),
        (0.30, cosine(&a.topics, &b.topics)),
        (0.10, cosine(&a.phrases, &b.phrases)),
        (
            0.075,
            a.length.zip(b.length).map(|(x, y)| x.min(y) / x.max(y)),
        ),
        (
            0.075,
            a.repeat.zip(b.repeat).map(|(x, y)| 1. - (x - y).abs()),
        ),
    ] {
        if let Some(n) = value {
            total += w * n;
            weight += w;
        }
    }
    Some((total / weight).min(1.))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lyric_vectors_need_two_recordings_and_can_supply_language() {
        let a = Track {
            id: "lyrics-a".into(),
            ..Default::default()
        };
        let b = Track {
            id: "lyrics-b".into(),
            ..Default::default()
        };
        register_lyrics(
            &a,
            "[Verso]\nYo quiero que siempre vuelvo\nAmor luna música bajo el río",
            false,
        );
        assert_eq!(language(&a), "es");
        assert!(score(&a, &b).is_none());
        register_lyrics(
            &b,
            "yo quiero que siempre vuelvo\namor luna musica bajo el rio",
            false,
        );
        assert!((score(&a, &b).unwrap() - 1.).abs() < 1e-10);
        register_lyrics(&b, "", true);
        assert_eq!(language(&b), "zxx");
        assert!(score(&a, &b).is_none());
    }
}
