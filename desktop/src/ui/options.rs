//! Desktop equivalent of Sonexo's More options sheet. The shared modal
//! manages the viewport, subpanel navigation, Escape and outside clicks.
use super::*;

// The person and its orbit share the web header's 24 point coordinate system.
pub(super) fn orbit_symbol(ui: &Ui, center: egui::Pos2, color: C) {
    let point = |x: f32, y: f32| center + vec2(x - 12., y - 12.);
    let pen = Stroke::new(1.6_f32, color);
    let paint = ui.painter();
    let curve = |points| {
        paint.add(egui::epaint::CubicBezierShape::from_points_stroke(
            points,
            false,
            C::TRANSPARENT,
            pen,
        ));
    };
    paint.circle_stroke(point(11.5, 7.3), 3.4, pen);
    curve([
        point(5.7, 16.8),
        point(6., 14.2),
        point(8.4, 12.5),
        point(11.5, 12.5),
    ]);
    curve([
        point(11.5, 12.5),
        point(13.7, 12.5),
        point(15.4, 13.2),
        point(16.5, 14.7),
    ]);
    curve([
        point(5.2, 11.1),
        point(2.3, 13.9),
        point(1., 16.9),
        point(2.2, 18.9),
    ]);
    curve([
        point(2.2, 18.9),
        point(3.9, 21.7),
        point(9.5, 21.1),
        point(15.2, 17.7),
    ]);
    curve([
        point(15.2, 17.7),
        point(20.9, 14.3),
        point(23.4, 10.),
        point(22., 7.6),
    ]);
    curve([
        point(22., 7.6),
        point(21.3, 6.5),
        point(19.6, 6.1),
        point(17.9, 6.2),
    ]);
    paint.circle_filled(point(20.4, 13.4), 1.95, color);
}

fn section_title(ui: &mut Ui, name: &str) {
    let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 36.), Sense::hover());
    let y = r.top() + 7.;
    ui.painter().line_segment(
        [pos2(r.left() + 4., y), pos2(r.right() - 4., y)],
        Stroke::new(1.0_f32, LINE),
    );
    ui.painter().text(
        r.left_bottom() + vec2(12., -12.),
        Align2::LEFT_CENTER,
        name,
        bold(12.),
        SOFT,
    );
}

pub(super) fn row(ui: &mut Ui, icon: &str, label: &str, accent: C, subtitle: Option<&str>) -> bool {
    picture_row(ui, icon, None, label, accent, subtitle)
}

/// A row that can show a picture, such as the GitHub avatar, in place of
/// the icon.
fn picture_row(
    ui: &mut Ui,
    icon: &str,
    picture: Option<&egui::TextureHandle>,
    label: &str,
    accent: C,
    subtitle: Option<&str>,
) -> bool {
    let card = subtitle.is_some();
    let (r, response) = ui.allocate_exact_size(
        vec2(ui.available_width(), if card { 68. } else { 44. }),
        Sense::click(),
    );
    response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, true, label));
    if response.gained_focus() {
        response.scroll_to_me(None);
    }
    let hot = response.hovered() || response.has_focus();
    let paint = ui.painter();
    if card || hot {
        paint.rect(
            r,
            if card { 16 } else { 12 },
            if hot {
                C::from_white_alpha(18)
            } else {
                C::from_white_alpha(8)
            },
            if card {
                Stroke::new(1.0_f32, LINE)
            } else {
                Stroke::NONE
            },
            egui::StrokeKind::Inside,
        );
    }
    let start = r.left_center();
    let mark = start + vec2(24., 0.);
    if let Some(texture) = picture {
        egui::Image::new(texture)
            .corner_radius(16.)
            .paint_at(ui, Rect::from_center_size(mark, vec2(32., 32.)));
    } else {
        paint.text(
            mark,
            Align2::CENTER_CENTER,
            icon,
            FontId::proportional(if card { 24. } else { 20. }),
            accent,
        );
    }
    let title = start + vec2(48., 0.);
    // Clip long localized strings away from the trailing navigation arrow.
    let text = paint.with_clip_rect(Rect::from_min_max(r.min, r.max - vec2(38., 0.)));
    if let Some(hint) = subtitle {
        text.text(
            title - vec2(0., 10.),
            Align2::LEFT_CENTER,
            label,
            bold(15.),
            FG,
        );
        text.text(
            title + vec2(0., 11.),
            Align2::LEFT_CENTER,
            hint,
            FontId::proportional(13.),
            SOFT,
        );
    } else {
        text.text(
            title,
            Align2::LEFT_CENTER,
            label,
            FontId::proportional(15.),
            FG,
        );
    }
    paint.text(
        r.right_center() - vec2(20., 0.),
        Align2::CENTER_CENTER,
        ic::CARET_RIGHT,
        FontId::proportional(16.),
        SOFT,
    );
    response
        .on_hover_cursor(egui::CursorIcon::PointingHand)
        .clicked()
}

impl Sonexo {
    pub(crate) fn options_panel(&mut self, ui: &mut Ui) {
        let accent = self.accent();
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        let item = |ui: &mut Ui, icon, label| row(ui, icon, label, accent, None);
        ui.spacing_mut().item_spacing.y = 1.;
        // Like the web, the profile entry shows the signed-in account.
        let web_live = self.web_link.linked();
        let web_saved = self.db.p.web_slot.is_some();
        let account = self.db.p.github.as_ref().map(|a| {
            if web_live {
                format!("@{} · GitHub + sonexo.app", a.login)
            } else if web_saved {
                format!(
                    "@{} · GitHub + sonexo.app ({})",
                    a.login,
                    tr("guardada", "saved")
                )
            } else {
                format!("@{} · GitHub", a.login)
            }
        });
        if picture_row(
            ui,
            ic::USER_CIRCLE,
            self.github.avatar(),
            tr("Mi perfil", "My profile"),
            accent,
            Some(match &account {
                Some(name) => name.as_str(),
                None if web_live => tr("sonexo.app · Solo lectura", "sonexo.app · Read only"),
                None if web_saved => {
                    tr("sonexo.app · Cuenta guardada", "sonexo.app · Saved account")
                }
                None if self.db.p.google_account.is_some() => tr(
                    "Canciones, galaxias y playlists",
                    "Songs, galaxies and playlists",
                ),
                None => tr(
                    "Google en sonexo.app o GitHub",
                    "Google on sonexo.app or GitHub",
                ),
            }),
        ) {
            self.open(WebProfile);
        }
        section_title(ui, tr("Tu música", "Your music"));
        if item(ui, ic::BOOKMARK_SIMPLE, tr("Guardados", "Saved")) {
            self.library_tab = 0;
            self.open(Shelf);
        }
        // Web 1.1.3 order: Saved, then Adjust affinity.
        if item(
            ui,
            ic::SLIDERS_HORIZONTAL,
            tr("Ajustar afinidad", "Adjust affinity"),
        ) {
            self.open(Affinity);
        }
        if !self.is_orbit()
            && item(
                ui,
                ic::LIST_PLUS,
                tr("Playlist similar", "Similar playlist"),
            )
        {
            let i = self.center();
            self.make_list(format!("{} · Mix", self.db.t[i].title), self.db.mix(i))
        }
        if item(
            ui,
            ic::ROCKET_LAUNCH,
            tr("Abrir órbita o playlist", "Open orbit or playlist"),
        ) {
            self.open(Import);
        }
        // The player replaces both queue and shuffle controls during a preview cooldown.
        let queue_hidden =
            self.player_closed || (self.preview_hold.is_some() && self.preview_retry.is_some());
        if queue_hidden && item(ui, ic::QUEUE, tr("A continuación", "Up next")) {
            self.open(Queue);
        }
        section_title(ui, tr("Explorar", "Explore"));
        if item(ui, ic::CLOCK_COUNTER_CLOCKWISE, tr("Historial", "History")) {
            self.library_tab = 4;
            self.open(Shelf);
        }
        if item(ui, ic::ARROWS_LEFT_RIGHT, tr("Comparar", "Compare")) {
            let j = if self.picked > 0 {
                self.selected()
            } else {
                self.graph
                    .get(1)
                    .and_then(|v| v.track)
                    .unwrap_or(self.center())
            };
            self.compare(self.center(), j);
        }
        if matches!(self.view, Song(_))
            && queue_hidden
            && ui.ctx().screen_rect().width() < 1040.
            && item(
                ui,
                ic::SHUFFLE,
                tr("Mezclar afinidades", "Shuffle affinity"),
            )
        {
            self.close();
            self.shuffle();
        }
        if !self.override_rows.is_empty()
            && item(
                ui,
                ic::ARROW_COUNTER_CLOCKWISE,
                tr("Restaurar afinidad", "Restore affinity"),
            )
        {
            self.close();
            self.override_rows.clear();
            self.rebuild();
        }
        if item(
            ui,
            ic::SIDEBAR_SIMPLE,
            tr("Ficha musical", "Recording details"),
        ) {
            self.close();
            self.inspect = !self.inspect;
        }
        section_title(ui, tr("Vista", "View"));
        if item(ui, ic::BROADCAST, tr("Transmitir pantalla", "Cast screen")) {
            self.open(Cast);
        }
        if self.player_closed
            && !self.is_orbit()
            && !matches!(self.view, Tracks(_) | Top(_))
            && item(ui, ic::SHARE, tr("Guardar y compartir", "Save and share"))
        {
            self.open(Share);
        }
        section_title(ui, tr("Ajustes", "Settings"));
        if item(ui, ic::HEADPHONES, tr("Reproducción", "Playback")) {
            self.open_media(self.selected());
        }
        if item(ui, ic::ARROWS_CLOCKWISE, tr("Actualizaciones", "Updates")) {
            self.open(Updates);
        }
        if item(ui, ic::GEAR_SIX, tr("Ajustes", "Settings")) {
            self.open(Settings);
        }
        if item(ui, ic::QUESTION, tr("Guía de Sonexo", "Sonexo guide")) {
            self.open(Help);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use egui::{Event, Pos2, RawInput, Vec2};

    fn frame(
        ctx: &egui::Context,
        app: &mut Sonexo,
        size: Vec2,
        events: Vec<Event>,
    ) -> Vec<(String, Pos2)> {
        let input = RawInput {
            screen_rect: Some(Rect::from_min_size(Pos2::ZERO, size)),
            events,
            ..Default::default()
        };
        ctx.run(input, |ctx| app.dialog(ctx))
            .shapes
            .into_iter()
            .filter_map(|s| {
                let egui::Shape::Text(t) = s.shape else {
                    return None;
                };
                let mid = t.pos + t.galley.size() * 0.5;
                s.clip_rect
                    .contains(mid)
                    .then(|| (t.galley.text().to_owned(), mid))
            })
            .collect()
    }

    #[test]
    fn a_github_account_replaces_sign_in_in_the_menu_and_profile() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        app.db.p.offline = true;
        app.db.p.github = Some(crate::github::Remembered {
            slot: "0".repeat(32),
            id: 7,
            login: "ana".into(),
            name: Some("Ana".into()),
            ..Default::default()
        });
        // A saved song and a galaxy exercise the web-style cards.
        app.db.stat_mut(0).liked = true;
        app.db.p.maps.push(crate::share::Map {
            evidence: Vec::new(),
            name: "Galaxia de Ana".into(),
            orbit: false,
            tracks: vec![
                app.db.t[0].clone(),
                app.db.t[1].clone(),
                app.db.t[2].clone(),
            ],
            scores: vec![100., 80., 70.],
            weights: [10; 8],
        });
        app.db.p.neon = true;
        let size = vec2(1366., 768.);
        app.open(Options);
        for _ in 0..3 {
            frame(&ctx, &mut app, size, vec![]);
        }
        let labels: Vec<String> = frame(&ctx, &mut app, size, vec![])
            .into_iter()
            .map(|(s, _)| s)
            .collect();
        assert!(labels.iter().any(|s| s == "@ana · GitHub"), "{labels:?}");
        assert!(!labels.iter().any(|s| s.starts_with("Iniciar sesión")));
        app.open(WebProfile);
        for _ in 0..3 {
            frame(&ctx, &mut app, size, vec![]);
        }
        let labels: Vec<String> = frame(&ctx, &mut app, size, vec![])
            .into_iter()
            .map(|(s, _)| s)
            .collect();
        for expected in [
            "Ana",
            "Cerrar sesión",
            "Servicios de música",
            "Actividad de Mi Órbita",
            "Canciones guardadas",
            "Mis galaxias",
        ] {
            assert!(
                labels.iter().any(|s| s.ends_with(expected)),
                "{expected} {labels:?}"
            );
        }
    }

    #[test]
    fn a_saved_web_account_keeps_github_and_local_music_accessible() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        app.db.p.offline = true;
        let slot = "1".repeat(32);
        app.db.p.web_slot = Some(slot.clone());
        app.db.p.orbit_owner = Some("web-owner".into());
        let size = vec2(1366., 768.);
        let inspect = |app: &mut Sonexo, panel| {
            app.open(panel);
            for _ in 0..3 {
                frame(&ctx, app, size, vec![]);
            }
            frame(&ctx, app, size, vec![])
        };
        let menu = inspect(&mut app, Options);
        assert!(menu
            .iter()
            .any(|(s, _)| s == "sonexo.app · Cuenta guardada"));
        let labels = inspect(&mut app, WebProfile);
        for text in [
            "Continuar con GitHub",
            "Biblioteca en GitHub",
            "Canciones guardadas",
            "Mis galaxias",
        ] {
            assert_eq!(
                labels.iter().filter(|(s, _)| s.ends_with(text)).count(),
                1,
                "{labels:?}"
            );
        }
        // Opening the library must not drop the remembered web permission.
        let pos = labels
            .iter()
            .find(|(s, _)| s.ends_with("Biblioteca en GitHub"))
            .unwrap()
            .1;
        for pressed in [true, false] {
            frame(
                &ctx,
                &mut app,
                size,
                vec![
                    Event::PointerMoved(pos),
                    Event::PointerButton {
                        pos,
                        button: egui::PointerButton::Primary,
                        pressed,
                        modifiers: egui::Modifiers::NONE,
                    },
                ],
            );
        }
        assert_eq!(app.panel, Some(GitHub));
        assert_eq!(app.db.p.web_slot.as_ref(), Some(&slot));
        assert_eq!(app.db.p.orbit_owner.as_deref(), Some("web-owner"));
    }

    #[test]
    fn two_saved_accounts_keep_distinct_controls_without_enabling_sync() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = true;
        app.db.p.offline = true;
        app.db.p.web_slot = Some("1".repeat(32));
        app.db.p.orbit_owner = Some("web-owner".into());
        app.db.p.github = Some(crate::github::Remembered {
            id: 7,
            login: "ana".into(),
            automatic: false,
            ..Default::default()
        });
        for (panel, expected) in [
            (Options, &["@ana · GitHub + sonexo.app (saved)"][..]),
            (
                WebProfile,
                &[
                    "@ana · GitHub",
                    "GitHub library",
                    "Sign out of GitHub",
                    "Saved songs",
                ][..],
            ),
        ] {
            app.open(panel);
            let size = vec2(1366., 768.);
            for _ in 0..3 {
                frame(&ctx, &mut app, size, vec![]);
            }
            let labels = frame(&ctx, &mut app, size, vec![]);
            for &text in expected {
                assert!(
                    labels.iter().any(|(s, _)| s.ends_with(text)),
                    "{text} {labels:?}"
                );
            }
            assert!(!labels
                .iter()
                .any(|(s, _)| s.ends_with("Continue with GitHub")));
        }
        assert!(!app.db.p.github.as_ref().unwrap().automatic);
    }

    #[test]
    fn options_sheet_scrolls_and_reopens_with_one_profile_and_saved_first() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        let render = |app: &mut Sonexo, size: Vec2, events| frame(&ctx, app, size, events);
        for size in [vec2(853., 480.), vec2(1366., 768.), vec2(1920., 1080.)] {
            app.open(Options);
            for _ in 0..3 {
                render(&mut app, size, vec![]);
            }
            let top = render(&mut app, size, vec![]);
            let labels = top
                .iter()
                .filter(|(s, _)| s.chars().count() > 1)
                .map(|(s, _)| s.as_str())
                .collect::<Vec<_>>();
            assert!(
                labels.starts_with(&[
                    "Más opciones",
                    "Mi perfil",
                    "Google en sonexo.app o GitHub",
                    "Tu música",
                    "Guardados",
                    "Ajustar afinidad",
                    "Playlist similar",
                    "Abrir órbita o playlist",
                ]),
                "{size:?} {labels:?}"
            );
            assert_eq!(labels.iter().filter(|s| **s == "Mi perfil").count(), 1);
            for duplicate in [
                "Cuenta de Google",
                "Mi Órbita",
                "Traer mi órbita de Sonexo",
                "A continuación",
                "Mezclar afinidades",
                "Sorpréndeme",
                "Guardar y compartir",
            ] {
                assert!(
                    !labels.contains(&duplicate),
                    "{size:?} {duplicate} {labels:?}"
                );
            }
            let pointer = top.iter().find(|(s, _)| s == "Guardados").unwrap().1;
            render(&mut app, size, vec![Event::PointerMoved(pointer)]);
            for _ in 0..10 {
                render(
                    &mut app,
                    size,
                    vec![Event::MouseWheel {
                        unit: egui::MouseWheelUnit::Point,
                        delta: vec2(0., -180.),
                        modifiers: egui::Modifiers::NONE,
                    }],
                );
            }
            for _ in 0..45 {
                render(&mut app, size, vec![]);
            }
            let bottom = render(&mut app, size, vec![]);
            for label in ["Reproducción", "Actualizaciones", "Ajustes"] {
                assert!(
                    bottom.iter().any(|(s, _)| s == label),
                    "{size:?} {bottom:?}"
                );
            }
            app.close();
            render(&mut app, size, vec![Event::PointerGone]);
        }
    }

    #[test]
    fn menu_recovers_hidden_controls_when_the_player_is_closed() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = true;
        app.player_closed = true;
        app.db.p.google_account = Some(
            serde_json::from_str(
                r#"{"name":"Example","email":"test@example.org","subject_hash":"test"}"#,
            )
            .unwrap(),
        );
        app.open(Options);
        for width in [853., 1366.] {
            let size = vec2(width, 1080.);
            for _ in 0..3 {
                frame(&ctx, &mut app, size, vec![]);
            }
            let labels = frame(&ctx, &mut app, size, vec![]);
            let visible = |label| labels.iter().any(|(s, _)| s == label);
            for label in [
                "Songs, galaxies and playlists",
                "Up next",
                "Save and share",
                "Updates",
            ] {
                assert!(visible(label), "{width} {labels:?}");
            }
            assert_eq!(visible("Shuffle affinity"), width < 1040.);
        }
    }
}
