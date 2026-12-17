//! Desktop equivalent of Sonexo's More options sheet. The shared modal
//! manages the viewport, subpanel navigation, Escape and outside clicks.
use super::*;

// The person and its orbit share the web header's 24 point coordinate system.
pub(super) fn orbit_symbol(ui: &Ui, center: egui::Pos2, color: C) {
    let point = |x: f32, y: f32| center + vec2(x - 12., y - 12.);
    let pen = Stroke::new(1.6, color);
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
        Stroke::new(1., LINE),
    );
    ui.painter().text(
        r.left_bottom() + vec2(12., -12.),
        Align2::LEFT_CENTER,
        name,
        bold(12.),
        SOFT,
    );
}

fn row(ui: &mut Ui, icon: &str, label: &str, accent: C, subtitle: Option<&str>) -> bool {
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
                Stroke::new(1., LINE)
            } else {
                Stroke::NONE
            },
            egui::StrokeKind::Inside,
        );
    }
    let start = r.left_center();
    let mark = start + vec2(24., 0.);
    if icon == ic::PLANET {
        orbit_symbol(ui, mark, GOLD);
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
        if row(
            ui,
            ic::USER_CIRCLE,
            tr("Mi perfil", "My profile"),
            accent,
            Some(tr(
                "Vincular cuenta e importar música",
                "Link account and import music",
            )),
        ) {
            self.open(WebProfile);
        }
        if item(
            ui,
            ic::GOOGLE_LOGO,
            tr("Google para YouTube", "Google for YouTube"),
        ) {
            self.google_youtube();
        }
        if item(ui, ic::ARROWS_CLOCKWISE, tr("Actualizaciones", "Updates")) {
            self.open(Updates);
        }
        section_title(ui, tr("Tu música", "Your music"));
        if item(ui, ic::PLANET, tr("Mi Órbita", "My Orbit")) {
            self.toggle_personal_orbit();
        }
        if item(ui, ic::BOOKMARK_SIMPLE, tr("Guardados", "Saved")) {
            self.library_tab = 0;
            self.open(Shelf);
        }
        if item(
            ui,
            ic::CLOUD_ARROW_DOWN,
            tr("Traer mi órbita de Sonexo", "Import my Sonexo orbit"),
        ) {
            self.open(BringOrbit);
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
            ic::YOUTUBE_LOGO,
            tr("Importar playlist de YouTube", "Import YouTube playlist"),
        ) {
            self.open(Import);
        }
        if item(ui, ic::QUEUE, tr("A continuación", "Up next")) {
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
        if !self.is_orbit() && item(ui, ic::SPARKLE, tr("Sorpréndeme", "Surprise me")) {
            self.home();
        }
        if item(ui, ic::CHART_LINE_UP, "Spotify · Top 50") {
            self.open(Chart);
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
        if item(ui, ic::SHARE, tr("Guardar y compartir", "Save and share")) {
            self.open(Share);
        }
        section_title(ui, tr("Ajustes", "Settings"));
        if item(ui, ic::HEADPHONES, tr("Reproducción", "Playback")) {
            self.open_media(self.selected());
        }
        if item(ui, ic::GEAR_SIX, tr("Ajustes", "Settings")) {
            self.open(Settings);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use egui::{Event, Pos2, RawInput, Vec2};

    #[test]
    fn options_sheet_scrolls_and_reopens_with_profile_and_orbit_visible() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.en = false;
        let frame = |app: &mut Sonexo, size: Vec2, events: Vec<Event>| {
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
                .collect::<HashMap<_, _>>()
        };
        for size in [vec2(853., 480.), vec2(1366., 768.), vec2(1920., 1080.)] {
            app.open(Options);
            for _ in 0..3 {
                frame(&mut app, size, vec![]);
            }
            let top = frame(&mut app, size, vec![]);
            for label in [
                "Mi perfil",
                "Google para YouTube",
                "Actualizaciones",
                "Tu música",
                "Mi Órbita",
                "Guardados",
                "Traer mi órbita de Sonexo",
            ] {
                assert!(top.contains_key(label), "{size:?} {label} {top:?}");
            }
            let pointer = top["Mi Órbita"];
            frame(&mut app, size, vec![Event::PointerMoved(pointer)]);
            for _ in 0..10 {
                frame(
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
                frame(&mut app, size, vec![]);
            }
            let bottom = frame(&mut app, size, vec![]);
            assert!(bottom.contains_key("Reproducción"), "{size:?} {bottom:?}");
            app.close();
            frame(&mut app, size, vec![Event::PointerGone]);
        }
    }
}
