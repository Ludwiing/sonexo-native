//! The library part of My profile, laid out like the web profile: cards for
//! Music services and My Orbit, saved songs and a preview of each galaxy.
use super::*;
use crate::youtube::Source;

const CARD: C = C::from_rgb(20, 21, 27);

impl Sonexo {
    /// Card outline: the Neon accent when that theme is on.
    fn edge(&self, hot: bool) -> C {
        match (self.db.p.neon, hot) {
            (true, true) => self.accent(),
            (true, false) => self.accent().gamma_multiply(0.45),
            (false, true) => SOFT,
            (false, false) => LINE,
        }
    }

    /// Links between galaxy covers follow the theme, as on the web.
    fn link_color(&self) -> C {
        if self.db.p.neon {
            self.accent()
        } else {
            C::from_rgb(60, 200, 235)
        }
    }

    /// Circles like the web profile, unless square covers are chosen.
    fn profile_cover(&self, p: &egui::Painter, rect: Rect, node: &crate::galaxy::Node) {
        if self.db.p.round_covers {
            crate::galaxy::round_cover(p, rect, node)
        } else {
            crate::galaxy::cover(p, rect, node)
        }
    }

    /// Songs the listener liked or saved, newest orbit order first.
    fn saved_songs(&self) -> Vec<usize> {
        self.db
            .orbit()
            .into_iter()
            .filter(|&i| self.db.stat(i).saved || self.db.stat(i).liked)
            .collect()
    }

    /// A heading with a count badge and an optional "View all" link.
    fn counted_heading(ui: &mut Ui, title: &str, count: usize, all: Option<&str>) -> bool {
        let mut clicked = false;
        ui.add_space(10.);
        ui.horizontal(|ui| {
            ui.label(R::new(title).strong().size(16.).color(FG));
            egui::Frame::new()
                .fill(C::from_white_alpha(14))
                .corner_radius(9)
                .inner_margin(egui::Margin::symmetric(7, 1))
                .show(ui, |ui| {
                    ui.label(R::new(count.to_string()).size(12.).color(SOFT));
                });
            if let Some(label) = all {
                clicked = ui.link(label).clicked();
            }
        });
        ui.add_space(4.);
        clicked
    }

    /// Returns true when the panel changed.
    pub(crate) fn profile_cards(&mut self, ui: &mut Ui) -> bool {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        let accent = self.accent();
        let player = match self.db.p.youtube_player {
            None => tr("Gestionar reproducción", "Manage playback"),
            Some(Source::YouTube) => tr("YouTube · Video", "YouTube · Video"),
            Some(Source::Music) => tr("YouTube Music · Carátula", "YouTube Music · Cover art"),
        };
        if options::row(
            ui,
            ic::MUSIC_NOTES,
            tr("Servicios de música", "Music services"),
            accent,
            Some(player),
        ) {
            self.open_media(self.selected());
            return true;
        }
        ui.add_space(8.);
        // Local songs remain available when the web grant needs renewal.
        let web_music = self.web_link.linked() || self.db.p.orbit_owner.is_some();
        if options::row(
            ui,
            ic::PLANET,
            tr("Mi Órbita", "My Orbit"),
            GOLD,
            Some(if web_music && self.db.p.github.is_some() {
                tr(
                    "Tu música de sonexo.app y tu biblioteca de GitHub",
                    "Your sonexo.app music and GitHub library",
                )
            } else {
                tr(
                    "Tus Me gusta, guardados y canciones frecuentes",
                    "Liked, saved and frequently played songs",
                )
            }),
        ) {
            self.close();
            if !self.is_orbit() {
                self.toggle_personal_orbit();
            }
            return true;
        }
        ui.add_space(6.);
        ui.collapsing(tr("Actividad de Mi Órbita", "My Orbit activity"), |ui| {
            ui.label(R::new(tr(
                "Las canciones que guardas o marcas con Me gusta entran de inmediato. Las demás aparecen al escucharlas 21 veces. Borrar los recuentos conserva tus Me gusta y guardados, también en tus otros equipos.",
                "Songs you save or like appear right away. Other songs appear on their 21st play. Clearing counts keeps your likes and saved songs, on your other computers too.",
            )).color(SOFT));
            if action(ui, ic::TRASH, tr("Borrar recuentos", "Clear counts"), false) {
                self.db.p.clear_activity();
                self.dirty = true;
                self.rebuild();
                self.github.sync_now();
                self.note(tr("Recuentos borrados", "Counts cleared"));
            }
        });

        let songs = self.saved_songs();
        if Self::counted_heading(
            ui,
            tr("Canciones guardadas", "Saved songs"),
            songs.len(),
            (!songs.is_empty()).then_some(tr("Ver todas", "View all")),
        ) {
            self.library_tab = 0;
            self.open(Shelf);
            return true;
        }
        if songs.is_empty() {
            ui.label(
                R::new(tr(
                    "Marca una canción con Me gusta o guárdala para verla aquí.",
                    "Like or save a song to see it here.",
                ))
                .color(SOFT),
            );
        }
        let mut picked = None;
        egui::ScrollArea::horizontal()
            .id_salt("profile-songs")
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    for &i in songs.iter().take(12) {
                        if self.song_card(ui, i) {
                            picked = Some(i);
                        }
                    }
                });
            });
        if let Some(i) = picked {
            self.close();
            self.go(Song(i));
            return true;
        }

        let maps = self.db.p.maps.len();
        if Self::counted_heading(
            ui,
            tr("Mis galaxias", "My galaxies"),
            maps,
            (maps > 0).then_some(tr("Ver todas", "View all")),
        ) {
            self.library_tab = 3;
            self.open(Shelf);
            return true;
        }
        if maps == 0 {
            ui.label(
                R::new(tr(
                    "Guarda un mapa en Compartir para tenerlo aquí.",
                    "Save a map in Share to keep it here.",
                ))
                .color(SOFT),
            );
        }
        let mut open = None;
        egui::ScrollArea::horizontal()
            .id_salt("profile-galaxies")
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    for k in (0..maps).rev().take(8) {
                        if self.galaxy_card(ui, k) {
                            open = Some(k);
                        }
                    }
                });
            });
        if let Some(k) = open {
            self.open_map(k);
            return true;
        }
        false
    }

    fn song_card(&mut self, ui: &mut Ui, i: usize) -> bool {
        let (rect, response) = ui.allocate_exact_size(vec2(236., 64.), Sense::click());
        let hot = response.hovered() || response.has_focus();
        let edge = self.edge(hot);
        let paint = ui.painter();
        paint.rect(
            rect,
            16,
            if hot { C::from_white_alpha(16) } else { CARD },
            Stroke::new(1.0_f32, edge),
            egui::StrokeKind::Inside,
        );
        let cover = Rect::from_center_size(rect.left_center() + vec2(34., 0.), vec2(44., 44.));
        let texture = self.art(i);
        let t = &self.db.t[i];
        let node = crate::galaxy::Node {
            title: t.title.clone(),
            release: t.album.clone(),
            subtitle: t.artist.clone(),
            texture,
            ..Default::default()
        };
        self.profile_cover(ui.painter(), cover, &node);
        let text = ui
            .painter()
            .with_clip_rect(Rect::from_min_max(rect.min, rect.max - vec2(10., 0.)));
        let left = rect.left_center() + vec2(66., 0.);
        text.text(
            left - vec2(0., 10.),
            Align2::LEFT_CENTER,
            &t.title,
            FontId::proportional(15.),
            FG,
        );
        text.text(
            left + vec2(0., 11.),
            Align2::LEFT_CENTER,
            &t.artist,
            FontId::proportional(13.),
            SOFT,
        );
        response
            .on_hover_cursor(egui::CursorIcon::PointingHand)
            .on_hover_text(format!("{} · {}", t.title, t.artist))
            .clicked()
    }

    /// A miniature of the saved map: the central song, its first ring and
    /// the links between them, as in the web profile's galaxy cards.
    fn galaxy_card(&mut self, ui: &mut Ui, k: usize) -> bool {
        let mut clicked = false;
        ui.vertical(|ui| {
            let (rect, response) = ui.allocate_exact_size(vec2(300., 168.), Sense::click());
            let hot = response.hovered() || response.has_focus();
            let edge = self.edge(hot);
            let link = self.link_color();
            let tracks: Vec<_> = self.db.p.maps[k].tracks.iter().take(7).cloned().collect();
            let rows: Vec<Option<usize>> = tracks.iter().map(|t| self.db.identifier(t)).collect();
            let textures: Vec<_> = rows.iter().map(|r| r.and_then(|i| self.art(i))).collect();
            let paint = ui.painter();
            paint.rect(
                rect,
                16,
                C::from_rgb(8, 9, 14),
                Stroke::new(1.0_f32, edge),
                egui::StrokeKind::Inside,
            );
            let center = rect.center();
            // Dashed orbit like the web preview.
            let points: Vec<_> = (0..=64)
                .map(|n| {
                    let a = n as f32 / 64. * std::f32::consts::TAU;
                    center + vec2(a.cos() * 112., a.sin() * 58.)
                })
                .collect();
            paint.extend(egui::Shape::dashed_line(
                &points,
                Stroke::new(1.0_f32, C::from_white_alpha(40)),
                4.,
                5.,
            ));
            let ring = tracks.len().saturating_sub(1).max(1);
            let place = |n: usize| {
                let a = -std::f32::consts::FRAC_PI_2
                    + (n as f32 + 0.5) / ring as f32 * std::f32::consts::TAU;
                center + vec2(a.cos() * 112., a.sin() * 58.)
            };
            for n in 1..tracks.len() {
                let color = if n == 1 { GOLD } else { link };
                paint.line_segment([center, place(n - 1)], Stroke::new(4.0_f32, color));
            }
            let node = |n: usize| crate::galaxy::Node {
                title: tracks[n].title.clone(),
                release: tracks[n].album.clone(),
                subtitle: tracks[n].artist.clone(),
                texture: textures[n],
                ..Default::default()
            };
            for n in 1..tracks.len() {
                self.profile_cover(
                    paint,
                    Rect::from_center_size(place(n - 1), vec2(36., 36.)),
                    &node(n),
                );
            }
            if !tracks.is_empty() {
                self.profile_cover(
                    paint,
                    Rect::from_center_size(center, vec2(76., 76.)),
                    &node(0),
                );
            }
            clicked = response
                .on_hover_cursor(egui::CursorIcon::PointingHand)
                .clicked();
            let name = short(&self.db.p.maps[k].name, 40);
            ui.label(R::new(name).color(FG).size(14.));
        });
        clicked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn neon_tints_profile_cards_and_buttons() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.neon = false;
        assert_eq!(app.edge(false), LINE);
        app.db.p.neon = true;
        assert_eq!(app.edge(true), app.accent());
        assert_eq!(app.link_color(), app.accent());
        let _ = ctx.run(Default::default(), |ctx| {
            egui::CentralPanel::default().show(ctx, |ui| {
                themed(ui, app.accent());
                assert_eq!(ui.visuals().hyperlink_color, app.accent());
                assert_eq!(ui.visuals().widgets.active.bg_fill, app.accent());
            });
        });
    }
}
