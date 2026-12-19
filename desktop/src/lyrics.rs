//! Lyrics from LRCLIB, with the line timings of its synced lyrics, shown the
//! way Apple Music does: the line being sung is large and bright, the others
//! are dimmed, the text scrolls to keep it in view, an instrumental gap
//! shows three pulsing dots and clicking a line seeks to it.
use crate::{ui, Sonexo};
use eframe::egui::{self, Color32 as C, FontId, Rect, Sense, Vec2};

/// A lyric line and the second it starts.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Line {
    pub at: f32,
    pub text: String,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Lyrics {
    /// Plain text, for search, affinity and songs without timings.
    pub text: String,
    /// Synced lines in time order. Empty when LRCLIB has no timings.
    pub lines: Vec<Line>,
    pub instrumental: bool,
    /// The LRCLIB record, when known.
    pub source: Option<String>,
}

/// `[mm:ss.xx]` to seconds. Hours are not used by LRC.
fn stamp(tag: &str) -> Option<f32> {
    let (m, s) = tag.split_once(':')?;
    let m: u32 = m.trim().parse().ok()?;
    let s: f32 = s.trim().parse().ok()?;
    (m < 600 && (0. ..60.).contains(&s)).then_some(m as f32 * 60. + s)
}

/// Lines of an LRC text. Several stamps on one line repeat it (a chorus).
/// `[offset:±ms]` shifts every line; other tags (artist, title…) are
/// ignored. An empty line keeps its time: it marks an instrumental gap.
pub(crate) fn parse_lrc(lrc: &str) -> Vec<Line> {
    let mut offset = 0.;
    let mut lines = vec![];
    for raw in lrc.lines().take(5000) {
        let mut rest = raw.trim();
        let mut times = vec![];
        while let Some(tail) = rest.strip_prefix('[') {
            let Some((tag, after)) = tail.split_once(']') else {
                break;
            };
            if let Some(ms) = tag.strip_prefix("offset:") {
                // A positive offset makes the lyrics appear sooner.
                offset = ms.trim().parse::<f32>().unwrap_or(0.) / 1000.;
            } else if let Some(t) = stamp(tag) {
                times.push(t);
            }
            rest = after;
        }
        let text: String = rest.trim().chars().take(500).collect();
        lines.extend(times.into_iter().map(|at| Line {
            at,
            text: text.clone(),
        }));
    }
    for line in &mut lines {
        line.at = (line.at - offset).max(0.);
    }
    lines.sort_by(|a, b| a.at.total_cmp(&b.at));
    // Leading empty stamps only delay the first line.
    while lines.first().is_some_and(|l| l.text.is_empty()) {
        lines.remove(0);
    }
    lines
}

/// The line being sung at `time`, if one has started.
pub(crate) fn current(lines: &[Line], time: f32) -> Option<usize> {
    lines.partition_point(|l| l.at <= time).checked_sub(1)
}

/// An empty line, or the wait before the first one, longer than this shows
/// the instrumental dots.
const GAP: f32 = 4.;

impl Sonexo {
    /// Synced lyrics for track `i`. `time` is the playback position when
    /// this track is playing; otherwise the lines are shown without a
    /// highlight. Returns the line the listener clicked, to seek to it.
    pub(crate) fn karaoke(
        &self,
        ui: &mut egui::Ui,
        lines: &[Line],
        time: Option<f32>,
    ) -> Option<f32> {
        let width = ui.available_width().max(120.);
        let height = ui.available_height().clamp(240., 620.);
        let (rect, _) = ui.allocate_exact_size(Vec2::new(width, height), Sense::hover());
        let painter = ui.painter_at(rect);
        let font = FontId::proportional(25.);
        let spacing = 18.;
        let active = time.and_then(|t| current(lines, t));
        let gap = time.is_some_and(|t| match active {
            None => lines.first().is_some_and(|l| l.at - t > GAP),
            Some(i) => {
                lines[i].text.is_empty()
                    && lines.get(i + 1).is_none_or(|n| n.at - lines[i].at > GAP)
            }
        });
        // Lay every line out once per frame at the panel width.
        let galleys: Vec<_> = lines
            .iter()
            .map(|l| {
                let text = if l.text.is_empty() {
                    " "
                } else {
                    l.text.as_str()
                };
                painter.layout(text.to_owned(), font.clone(), ui::FG, width - 12.)
            })
            .collect();
        let mut tops = Vec::with_capacity(galleys.len());
        let mut y = 0.;
        for g in &galleys {
            tops.push(y);
            y += g.size().y + spacing;
        }
        // Keep the line being sung a third of the way down, as Apple Music
        // does, and glide there instead of jumping.
        // Before the first line, or with nothing playing, start at the top.
        let target = match active {
            Some(i) => (tops[i] - height * 0.32).clamp(0., (y - height * 0.5).max(0.)),
            None => 0.,
        };
        let scroll = ui.ctx().animate_value_with_time(
            ui.id().with("karaoke-scroll"),
            target,
            if self.db.p.reduced { 0. } else { 0.55 },
        );
        let mut clicked = None;
        for (i, g) in galleys.iter().enumerate() {
            let top = rect.top() + tops[i] - scroll;
            let area =
                Rect::from_min_size(egui::pos2(rect.left(), top), g.size() + Vec2::new(12., 0.));
            if area.bottom() < rect.top() - 40. || area.top() > rect.bottom() + 40. {
                continue;
            }
            let sung = active == Some(i);
            let emphasis = ui.ctx().animate_bool_with_time(
                ui.id().with(("karaoke-line", i)),
                sung,
                if self.db.p.reduced { 0. } else { 0.3 },
            );
            let mut color = if time.is_none() {
                ui::FG.gamma_multiply(0.7)
            } else {
                ui::FG.gamma_multiply(0.32 + 0.68 * emphasis)
            };
            let response = ui.interact(area, ui.id().with(("karaoke-hit", i)), Sense::click());
            if response.hovered() && !lines[i].text.is_empty() {
                color = color.gamma_multiply(1.15);
                ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
            }
            if response.clicked() && !lines[i].text.is_empty() {
                clicked = Some(lines[i].at);
            }
            // A brighter line moves a little to the right, like a lift.
            let shift = 6. * emphasis;
            painter.galley_with_override_text_color(
                egui::pos2(rect.left() + shift, top),
                g.clone(),
                color,
            );
        }
        if gap {
            let t = time.unwrap_or_default();
            let at = egui::pos2(
                rect.left() + 18.,
                rect.top() + active.map_or(0., |i| tops[i]) - scroll + 14.,
            );
            for k in 0..3 {
                let phase = (t * 2.2 - k as f32 * 0.35).sin() * 0.5 + 0.5;
                painter.circle_filled(
                    at + Vec2::new(k as f32 * 18., 0.),
                    4. + 2. * phase,
                    ui::FG.gamma_multiply(0.35 + 0.65 * phase),
                );
            }
        }
        // Soft edges, so lines fade in and out at the top and bottom.
        let fade = 36.;
        // The lyrics sheet's own colour, so the fade blends into it.
        let bg = ui::SHEET;
        let clear = C::TRANSPARENT;
        // One gradient mesh per edge: no seams between slices.
        for (y0, top_color, bottom_color) in
            [(rect.top(), bg, clear), (rect.bottom() - fade, clear, bg)]
        {
            let mut mesh = egui::Mesh::default();
            let (l, r) = (rect.left(), rect.right());
            mesh.colored_vertex(egui::pos2(l, y0), top_color);
            mesh.colored_vertex(egui::pos2(r, y0), top_color);
            mesh.colored_vertex(egui::pos2(r, y0 + fade), bottom_color);
            mesh.colored_vertex(egui::pos2(l, y0 + fade), bottom_color);
            mesh.add_triangle(0, 1, 2);
            mesh.add_triangle(0, 2, 3);
            painter.add(egui::Shape::mesh(mesh));
        }
        if time.is_some() {
            ui.ctx().request_repaint();
        }
        clicked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn synced_lines_follow_their_stamps_repeats_and_offset() {
        let lrc = "[ar:Someone]\n[offset:+500]\n[00:01.00]\n[00:12.50]First line\n\
                   [00:20.00][01:05.25]Chorus\n[00:30.00]\nbroken line\n[00:40.5]Last";
        let lines = parse_lrc(lrc);
        let texts: Vec<_> = lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, ["First line", "Chorus", "", "Last", "Chorus"]);
        assert!((lines[0].at - 12.).abs() < 1e-4);
        assert!((lines[4].at - 64.75).abs() < 1e-4);
        assert_eq!(current(&lines, 5.), None);
        assert_eq!(current(&lines, 12.), Some(0));
        assert_eq!(current(&lines, 19.4), Some(0));
        assert_eq!(current(&lines, 19.5), Some(1));
        assert_eq!(current(&lines, 30.), Some(2));
        assert_eq!(current(&lines, 999.), Some(4));
        assert!(parse_lrc("no stamps here\n[xx:yy]bad").is_empty());
    }

    #[test]
    fn the_karaoke_view_highlights_and_seeks_without_panicking() {
        let ctx = egui::Context::default();
        let app = Sonexo::new(&ctx);
        let lines = parse_lrc("[00:01.00]One\n[00:05.00]\n[00:15.00]Two after a gap");
        for time in [None, Some(0.), Some(2.), Some(9.), Some(30.)] {
            let _ = ctx.run(egui::RawInput::default(), |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    assert_eq!(app.karaoke(ui, &lines, time), None);
                    assert_eq!(app.karaoke(ui, &[], time), None);
                });
            });
        }
    }
}

#[cfg(test)]
mod real {
    // Real network check: cargo test --release real_lrclib -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_lrclib_synced_lyrics() {
        for (artist, title) in [
            ("Coldplay", "The Scientist"),
            ("Loathe", "Theme"),
            ("Elevation Worship", "Trust In God"),
        ] {
            let track = crate::model::Track {
                artist: artist.into(),
                title: title.into(),
                ..Default::default()
            };
            match crate::services::lyrics(&track) {
                Ok(l) => println!(
                    "{artist} - {title}: {} synced lines, first {:?}, instrumental {}",
                    l.lines.len(),
                    l.lines.first(),
                    l.instrumental
                ),
                Err(e) => println!("{artist} - {title}: {e}"),
            }
        }
    }
}
