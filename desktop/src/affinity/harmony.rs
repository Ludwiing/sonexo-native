//! Ordered chord, interval and section comparisons, as in Sonexo's harmony engine.
use super::Track;

pub(super) type Harmony = [Option<f64>; 3];
const LIMIT: usize = 48;

#[derive(Clone, Copy, Eq, PartialEq)]
struct Chord {
    root: u8,
    quality: &'static str,
}

fn note(input: &str) -> Option<(u8, &str)> {
    let pitch = match input.as_bytes().first()? {
        b'C' => 0,
        b'D' => 2,
        b'E' => 4,
        b'F' => 5,
        b'G' => 7,
        b'A' => 9,
        b'B' => 11,
        _ => return None,
    };
    let rest = &input[1..];
    Some(if let Some(tail) = rest.strip_prefix('#') {
        ((pitch + 1) % 12, tail)
    } else if let Some(tail) = rest.strip_prefix('b') {
        ((pitch + 11) % 12, tail)
    } else {
        (pitch, rest)
    })
}

fn chord(symbol: &str) -> Option<Chord> {
    let (root, mut rest) = note(symbol)?;
    if let Some((base, bass)) = rest.split_once('/') {
        if !note(bass)?.1.is_empty() {
            return None;
        }
        rest = base;
    }
    let mut quality = "M";
    for (prefix, value) in [
        ("maj", "M"),
        ("min", "m"),
        ("dim", "dim"),
        ("aug", "aug"),
        ("sus2", "sus2"),
        ("sus4", "sus4"),
        ("sus", "sus4"),
        ("m", "m"),
        ("M", "M"),
        ("°", "dim"),
        ("ø", "ø"),
        ("+", "aug"),
        ("5", "5"),
    ] {
        if let Some(tail) = rest.strip_prefix(prefix) {
            quality = value;
            rest = tail;
            break;
        }
    }
    if !rest.is_empty()
        && (quality == "5"
            || !matches!(
                rest.strip_prefix("add").unwrap_or(rest),
                "2" | "4" | "5" | "6" | "7" | "9" | "11" | "13"
            ))
    {
        return None;
    }
    Some(Chord { root, quality })
}

pub(super) struct Composition {
    sequence: Vec<Chord>,
    intervals: Vec<(&'static str, u8, &'static str)>,
    parts: Vec<u8>,
}

fn tokens(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| c.is_whitespace() || ",|·→–—-".contains(c))
        .filter(|token| !token.is_empty())
        .take(LIMIT + 1)
}

pub(super) fn parse(chords: &str, form: &str) -> Option<Composition> {
    let symbols = chords.replace('♭', "b").replace('♯', "#");
    let sequence: Vec<_> = tokens(&symbols).map(chord).collect::<Option<_>>()?;
    let parts: Vec<_> = tokens(form)
        .map(|s| {
            let code = s.as_bytes().first()?.to_ascii_uppercase();
            (s.len() == 1 && b"IVPCBSORD".contains(&code)).then_some(code)
        })
        .collect::<Option<_>>()?;
    if [sequence.len(), parts.len()]
        .into_iter()
        .any(|n| n == 1 || n > LIMIT)
    {
        return None;
    }
    let intervals = sequence
        .windows(2)
        .map(|pair| {
            let (a, b) = (pair[0], pair[1]);
            (a.quality, (b.root + 12 - a.root) % 12, b.quality)
        })
        .collect();
    Some(Composition {
        sequence,
        intervals,
        parts,
    })
}

pub(super) fn profile(track: &Track) -> Option<Composition> {
    if track.chords.is_empty() && track.structure.is_empty() {
        return None;
    }
    parse(&track.chords, &track.structure)
}

// Single-row Levenshtein. Input length is bounded at parse time.
fn similarity<T: Eq>(a: &[T], b: &[T]) -> Option<f64> {
    if a.is_empty() || b.is_empty() {
        return None;
    }
    let mut row: [u8; LIMIT + 1] = std::array::from_fn(|i| i as u8);
    for (i, x) in a.iter().enumerate() {
        let mut diagonal = row[0];
        row[0] = (i + 1) as u8;
        for (j, y) in b.iter().enumerate() {
            let above = row[j + 1];
            row[j + 1] = (above.min(row[j]) + 1).min(diagonal + u8::from(x != y));
            diagonal = above;
        }
    }
    Some(1. - f64::from(row[b.len()]) / a.len().max(b.len()) as f64)
}

pub(super) fn pair(a: &Composition, b: &Composition) -> Harmony {
    [
        similarity(&a.sequence, &b.sequence),
        similarity(&a.intervals, &b.intervals),
        similarity(&a.parts, &b.parts),
    ]
}

pub(super) fn album(a: &[&Track], b: &[&Track]) -> Harmony {
    let profiles = |list: &[&Track]| list.iter().filter_map(|t| profile(t)).collect::<Vec<_>>();
    let (left, right) = (profiles(a), profiles(b));
    // A song may be the best match for several others. Each annotated
    // song contributes one maximum per available field and direction.
    let mut best: Vec<Harmony> = vec![[None; 3]; left.len() + right.len()];
    for (i, x) in left.iter().enumerate() {
        for (j, y) in right.iter().enumerate() {
            for (field, result) in pair(x, y).into_iter().enumerate() {
                if let Some(value) = result {
                    for n in [i, left.len() + j] {
                        best[n][field] = Some(best[n][field].unwrap_or_default().max(value));
                    }
                }
            }
        }
    }
    std::array::from_fn(|k| {
        let (sum, count) = best
            .iter()
            .filter_map(|row| row[k])
            .fold((0., 0usize), |(sum, n), x| (sum + x, n + 1));
        (count > 0).then(|| sum / count as f64)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transposition_preserves_transitions_but_not_absolute_roots() {
        let a = parse("G#m E B F#", "I V C V B C O").unwrap();
        let b = parse("Am F C G", "I V C B C O").unwrap();
        let scores = pair(&a, &b);
        assert_eq!(scores[0], Some(0.));
        assert_eq!(scores[1], Some(1.));
        assert_eq!(scores[2], Some(1. - 1. / 7.));
        assert_eq!(scores, pair(&b, &a));
    }

    #[test]
    fn equivalent_notes_validate_and_compare() {
        let a = parse("C♯ A♭m Emaj7/G#", "").unwrap();
        let b = parse("Db→G#min→E", "i c").unwrap();
        assert_eq!(pair(&a, &b), [Some(1.), Some(1.), None]);
        for invalid in [
            "C G9 H",
            "C",
            "Am D6b",
            "F/G/Ab D",
            "G A5add9",
            &"C ".repeat(49),
        ] {
            assert!(parse(invalid, "").is_none());
        }
        assert!(parse("", "I Q C").is_none());
        assert!(parse("", "").is_some());
        assert!(parse("Bø7 Am Esus4 D° A+ G5", "I C D R V S").is_some());
    }
}
