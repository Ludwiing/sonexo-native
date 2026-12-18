//! Floating native player. Playback and navigation remain independent.
//! Service pictograms follow sr3m/sonexo src/shared/icons.js (MIT).
use super::*;
use egui::{CursorIcon, Painter, Pos2, Response, Shape, StrokeKind};

fn clickable(ui: &Ui, id: &str, r: Rect, name: &str) -> Response {
    let response = ui.interact(r, ui.make_persistent_id(id), Sense::click());
    response.widget_info(|| egui::WidgetInfo::labeled(egui::WidgetType::Button, true, name));
    response
        .on_hover_cursor(CursorIcon::PointingHand)
        .on_hover_text(name)
}

fn symbol(ui: &Ui, c: Pos2, size: f32, g: &str, hint: &str, active: bool) -> bool {
    let r = Rect::from_center_size(c, vec2(size, size));
    let response = clickable(ui, g, r, hint);
    let hot = response.hovered() || response.has_focus();
    if hot || active {
        ui.painter().circle_filled(
            c,
            size * 0.48,
            if active {
                AQUA.gamma_multiply(0.16)
            } else {
                C::from_rgba_premultiplied(22, 22, 22, 22)
            },
        );
    }
    ui.painter().text(
        c,
        Align2::CENTER_CENTER,
        g,
        FontId::proportional((size * 0.61).min(22.)),
        if active {
            AQUA
        } else if hot {
            FG
        } else {
            C::from_rgb(204, 204, 215)
        },
    );
    response.clicked()
}

fn line(p: &Painter, origin: Pos2, width: f32, text: &str, font: FontId, color: C) {
    let mut job =
        egui::text::LayoutJob::simple_singleline(text.replace(['\n', '\r'], " "), font, color);
    job.wrap = egui::text::TextWrapping::truncate_at_width(width.max(1.));
    let galley = p.layout_job(job);
    let at = origin - vec2(0., galley.size().y * 0.5);
    p.galley(at, galley, color);
}

fn triangle(p: &Painter, c: Pos2, s: f32, color: C) {
    p.add(Shape::convex_polygon(
        vec![
            c + vec2(-s * 0.62, -s),
            c + vec2(s, 0.),
            c + vec2(-s * 0.62, s),
        ],
        color,
        Stroke::NONE,
    ));
}

fn brand(p: &Painter, c: Pos2, provider: &str, scale: f32) {
    let at = |x: f32, y: f32| c + vec2(x - 12., y - 12.) * scale;
    let square = |w: f32, h: f32| Rect::from_center_size(c, vec2(w, h) * scale);
    match provider {
        "youtube" => {
            p.rect_filled(square(21., 15.), 4, C::from_rgb(255, 0, 51));
            triangle(p, c, 3.6 * scale, C::WHITE)
        }
        "apple" => {
            p.rect_filled(square(20., 20.), 5, C::from_rgb(250, 52, 85));
            let stroke = Stroke::new(1.5 * scale, C::WHITE);
            p.add(Shape::line(
                vec![at(9., 16.), at(9., 8.), at(17., 6.4), at(17., 14.)],
                stroke,
            ));
            p.line_segment([at(9., 9.4), at(17., 7.8)], stroke);
            for pos in [at(7.6, 16.), at(15.6, 14.4)] {
                p.circle_filled(pos, 2.2 * scale, C::WHITE);
            }
        }
        "spotify" => {
            p.circle_filled(c, 10.3 * scale, C::from_rgb(30, 215, 96));
            for (x, y) in [(6., 9.), (7., 12.1), (8., 15.3)] {
                p.add(Shape::line(
                    (0..=10)
                        .map(|i| {
                            let t = i as f32 * 0.1;
                            at(x + (24. - 2. * x) * t, y - 3.5 * t * (1. - t) + t)
                        })
                        .collect(),
                    Stroke::new(1.45 * scale, C::from_rgb(18, 18, 20)),
                ));
            }
        }
        _ => {
            let orange = C::from_rgb(255, 111, 30);
            for (x, y) in [(1., 13.), (3.5, 11.), (6., 10.), (8.5, 8.)] {
                p.line_segment([at(x, y), at(x, 17.)], Stroke::new(1.6 * scale, orange));
            }
            p.circle_filled(at(15., 12.), 5.8 * scale, orange);
            p.circle_filled(at(20., 14.2), 3.6 * scale, orange);
            p.rect_filled(Rect::from_two_pos(at(10.5, 10.), at(20., 17.8)), 1, orange);
        }
    }
}

fn slider(ui: &Ui, id: &str, rect: Rect, value: f32, enabled: bool, label: &str) -> Option<f32> {
    let r = ui.interact(
        rect,
        ui.make_persistent_id(id),
        if enabled {
            Sense::click_and_drag()
        } else {
            Sense::hover()
        },
    );
    let value = value.clamp(0., 1.);
    let bar = Rect::from_center_size(rect.center(), vec2(rect.width(), 4.));
    let pos = bar.left() + bar.width() * value;
    let p = ui.painter();
    p.rect_filled(bar, 2, C::from_rgb(72, 72, 85));
    if pos > bar.left() {
        p.rect_filled(
            Rect::from_min_max(bar.min, pos2(pos, bar.bottom())),
            2,
            AQUA,
        );
    }
    p.circle_filled(
        pos2(pos, bar.center().y),
        if enabled && (r.hovered() || r.dragged()) {
            6.
        } else {
            4.5
        },
        FG,
    );
    if enabled {
        let response = r
            .on_hover_cursor(CursorIcon::PointingHand)
            .on_hover_text(label);
        response.widget_info(|| egui::WidgetInfo::slider(true, value as f64, label));
        if response.clicked() || response.dragged() {
            return response
                .interact_pointer_pos()
                .map(|at| ((at.x - bar.left()) / bar.width()).clamp(0., 1.));
        }
        if response.has_focus() {
            let step = ui.input(|i| {
                i.key_pressed(egui::Key::ArrowRight) as i8
                    - i.key_pressed(egui::Key::ArrowLeft) as i8
            });
            if step != 0 {
                return Some((value + step as f32 * 0.05).clamp(0., 1.));
            }
        }
    }
    None
}

fn media_width(height: f32, album_art: bool) -> f32 {
    if album_art {
        height
    } else {
        (height * 16. / 9.).round()
    }
}

// A separate catalog image in the title row stays visible even when a
// recording uses a clip. Never paint it over the official player.
fn catalog_tile(col: Rect, y: f32) -> Option<Rect> {
    if col.width() < 330. {
        return None;
    }
    let side = (col.height() * 0.22).clamp(38., 60.).round();
    Some(Rect::from_center_size(
        pos2(col.left() + 52. + side / 2., y.round()),
        vec2(side, side),
    ))
}

/// What the embedded media area shows.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Media {
    /// A YouTube video in a 16:9 frame.
    Video,
    /// A YouTube Music Art Track: the player itself shows the cover.
    Art,
    /// YouTube Music without an Art Track: the catalog cover is large and
    /// the video uses the smallest frame YouTube allows beside it.
    Small,
}

/// The smallest logical side that is still 200 physical pixels for both the
/// native child (OS scaling) and egui.
fn min_side(pixels_per_point: f32, native_pixels_per_point: f32) -> f32 {
    let min_pixels = (200. * native_pixels_per_point.max(1.)).ceil();
    (min_pixels / pixels_per_point).ceil().max(200.)
}

/// Rects relative to the media area's top-left corner. During a crossfade
/// the player frame holds two players side by side, each at least the size
/// of the single frame, so both stay fully visible.
#[derive(Debug, PartialEq)]
struct MediaLayout {
    width: f32,
    cover: Option<Rect>,
    video: Rect,
}

fn media_layout(height: f32, media: Media, small: f32, blend: bool) -> MediaLayout {
    let gap = 8.;
    let (cover, single) = match media {
        Media::Video => (None, vec2(media_width(height, false), height)),
        Media::Art => (None, vec2(height, height)),
        Media::Small => {
            let side = small.min(height);
            (
                Some(Rect::from_min_size(pos2(0., 0.), vec2(height, height))),
                vec2(side, side),
            )
        }
    };
    let left = cover.map_or(0., |c| c.width() + 10.);
    let top = (height - single.y) / 2.;
    // A wide video can be split in place; otherwise the frame doubles.
    let split = (single.x - gap) / 2. >= small;
    let frame = if blend && !split {
        vec2(single.x * 2. + gap, single.y)
    } else {
        single
    };
    let video = Rect::from_min_size(pos2(left, top), frame);
    MediaLayout {
        width: left + frame.x,
        cover,
        video,
    }
}

fn dock_height(screen: egui::Vec2, min_height: f32, square: bool) -> f32 {
    let available = screen.x - 442.;
    (screen.y * 0.25)
        .min(if square {
            available
        } else {
            available * 9. / 16.
        })
        .min(if square { 232. } else { 270. })
        .round()
        .max(min_height)
}

fn media_dock_size(
    screen: egui::Vec2,
    pixels_per_point: f32,
    native_pixels_per_point: f32,
    media: Media,
    blend: bool,
) -> egui::Vec2 {
    // The native child uses OS scaling, which may differ from egui zoom.
    // Keep both CSS and physical dimensions at least 200 px.
    let small = min_side(pixels_per_point, native_pixels_per_point);
    let height = dock_height(screen, small, media != Media::Video);
    let video = media_layout(height, media, small, blend).width;
    let controls = (screen.x - video - 456.).clamp(418., 500.);
    vec2((video + controls).min(screen.x - 24.), height + 18.)
}

/// Whether two players fit side by side without squeezing the controls.
fn blend_fits(screen: egui::Vec2, pixels: f32, native: f32, media: Media) -> bool {
    let small = min_side(pixels, native);
    let height = dock_height(screen, small, media != Media::Video);
    media_layout(height, media, small, true).width + 418. <= screen.x - 24.
}

#[cfg(test)]
fn video_dock_size(
    screen: egui::Vec2,
    pixels_per_point: f32,
    native_pixels_per_point: f32,
    album_art: bool,
) -> egui::Vec2 {
    media_dock_size(
        screen,
        pixels_per_point,
        native_pixels_per_point,
        if album_art { Media::Art } else { Media::Video },
        false,
    )
}

impl Sonexo {
    fn media(&self) -> Media {
        if self.audio.album_art() {
            Media::Art
        } else if self.audio.video_fallback() {
            Media::Small
        } else {
            Media::Video
        }
    }

    /// Crossfade layout only while it fits beside the controls.
    fn blend_layout(&self, ctx: &egui::Context) -> bool {
        self.audio.blending()
            && blend_fits(
                ctx.screen_rect().size(),
                ctx.pixels_per_point(),
                ctx.native_pixels_per_point().unwrap_or(1.),
                self.media(),
            )
    }

    pub(super) fn dock_size(&self, ctx: &egui::Context) -> egui::Vec2 {
        let r = ctx.screen_rect();
        if self.audio.embedded() {
            return media_dock_size(
                r.size(),
                ctx.pixels_per_point(),
                ctx.native_pixels_per_point().unwrap_or(1.),
                self.media(),
                self.blend_layout(ctx),
            );
        }
        let height = if r.width() >= 1280. && r.height() >= 800. {
            218.
        } else if r.height() >= 715. {
            174.
        } else {
            146.
        };
        vec2((r.width() - 658.).clamp(538., 784.), height)
    }

    pub(super) fn player(&mut self, ctx: &egui::Context) -> Option<Rect> {
        if self.player_closed {
            return None;
        }
        let size = self.dock_size(ctx);
        let screen = ctx.screen_rect();
        let origin = pos2(
            (screen.center().x - size.x * 0.5).round(),
            screen.bottom() - 14. - size.y,
        );
        egui::Area::new("transport".into())
            .order(egui::Order::Middle)
            .movable(false)
            .fixed_pos(origin)
            .constrain(false)
            .default_size(size)
            .show(ctx, |ui| {
                let (outer, _) = ui.allocate_exact_size(size, Sense::hover());
                let p = ui.painter().clone();
                p.add(
                    egui::epaint::Shadow {
                        offset: [0, 7],
                        blur: 24,
                        spread: 2,
                        color: C::from_black_alpha(108),
                    }
                    .as_shape(outer, 22),
                );
                p.rect_filled(outer, 22, C::from_rgba_unmultiplied(18, 18, 28, 237));
                p.rect_stroke(
                    outer,
                    22,
                    Stroke::new(1.0_f32, C::from_rgba_premultiplied(40, 40, 40, 40)),
                    StrokeKind::Inside,
                );
                let i = self.current();
                let embedded = self.audio.embedded();
                let h = outer.height() - 18.;
                let origin = outer.min + vec2(9., 9.);
                let media = self.media();
                let (pixels, native) = (
                    ctx.pixels_per_point(),
                    ctx.native_pixels_per_point().unwrap_or(1.),
                );
                if embedded {
                    self.audio
                        .allow_blend(blend_fits(screen.size(), pixels, native, media));
                }
                let layout = media_layout(
                    h,
                    if embedded { media } else { Media::Art },
                    min_side(pixels, native),
                    embedded && self.blend_layout(ctx),
                );
                let shift = origin.to_vec2();
                let art = Rect::from_min_size(origin, vec2(layout.width, h));
                let video = layout.video.translate(shift);
                let cover = layout.cover.map(|c| c.translate(shift));
                let n = Node {
                    texture: self.art(i),
                    title: self.db.t[i].title.clone(),
                    release: self.db.t[i].album.clone(),
                    subtitle: self.db.t[i].artist.clone(),
                    ..Default::default()
                };
                // Placeholders stay behind the native child. An embedded cover
                // belongs to YouTube even while the child is still loading.
                // Without an Art Track the catalog cover takes the large slot
                // and the official player keeps its own visible frame.
                if let Some(cover) = cover {
                    galaxy::cover(&p, cover, &n);
                }
                if embedded && media != Media::Art {
                    p.rect_filled(video, 8, C::BLACK);
                    brand(
                        &p,
                        video.center(),
                        "youtube",
                        if media == Media::Small { 1. } else { 1.6 },
                    );
                } else {
                    galaxy::cover(&p, video, &n);
                    if !embedded
                        && clickable(
                            ui,
                            "cover",
                            art,
                            self.tr("Explorar canción", "Explore track"),
                        )
                        .clicked()
                    {
                        self.go(Song(i))
                    }
                }
                let col = Rect::from_min_max(
                    pos2(art.right() + 14., outer.top()),
                    outer.max - vec2(13., 0.),
                );
                let compact = outer.height() < 160.;
                let y = |t: f32| outer.top() + t * outer.height();
                self.provider_row(ui, i, col, y(if compact { 0.128 } else { 0.13 }), compact);
                let strip_y = y(if compact { 0.32 } else { 0.317 });
                if let (Some(track), Some(until)) = (self.preview_hold, self.preview_retry) {
                    self.retry_strip(ui, col, strip_y, compact, track, until);
                } else {
                    self.queue_strip(ui, col, strip_y, compact);
                }
                self.play_row(ui, i, col, y(if compact { 0.586 } else { 0.577 }), compact);
                self.dock_actions(ui, i, col, y(if compact { 0.856 } else { 0.866 }), compact);
                (embedded
                    && screen.contains_rect(video)
                    && !ctx.input(|i| i.viewport().minimized.unwrap_or(false)))
                .then_some(video)
            })
            .inner
    }

    fn browser_video(&self) -> bool {
        self.audio.current.is_some() && self.audio.youtube.is_some() && !self.audio.embedded()
    }

    fn provider_row(&mut self, ui: &Ui, i: usize, col: Rect, y: f32, compact: bool) {
        let p = ui.painter();
        let x = col.left();
        let end = col.right();
        let local = self.db.p.files.contains_key(&self.db.t[i].id);
        let spotify = if self.audio.current.is_some() {
            self.audio.is_spotify()
        } else {
            self.spotify
        };
        let video = if self.audio.current.is_some() {
            self.audio.youtube
        } else {
            self.video_service()
        };
        let fallback = self.audio.embedded() && self.audio.video_fallback();
        let source = if fallback {
            self.tr("YT Music · Video", "YT Music · Video")
        } else if let Some(service) = video {
            service.label()
        } else if spotify {
            "Spotify Connect"
        } else if local {
            self.tr("Archivo local", "Local file")
        } else if self.db.p.offline {
            self.tr("Vincular audio", "Link audio")
        } else {
            self.tr("Muestra de Apple", "Apple preview")
        };
        let h = if compact { 23. } else { 31. };
        let source_width = if fallback {
            166.
        } else if video == Some(youtube::Source::YouTube) {
            120.
        } else if compact {
            154.
        } else {
            170.
        };
        let selector = Rect::from_min_size(pos2(x, y - h / 2.), vec2(source_width, h));
        let dropdown = clickable(
            ui,
            "provider",
            selector,
            if fallback {
                self.tr(
                    "YouTube Music · Video de respaldo. Cambiar fuente",
                    "YouTube Music · Fallback video. Change source",
                )
            } else {
                self.tr("Audio y servicios", "Audio and services")
            },
        );
        if dropdown.hovered() {
            p.rect_filled(selector, 16, C::from_rgba_premultiplied(15, 15, 15, 15));
        }
        if video.is_some() {
            brand(p, pos2(x + 15., y), "youtube", 0.86)
        } else if spotify {
            brand(p, pos2(x + 15., y), "spotify", 0.86)
        } else {
            p.text(
                pos2(x + 15., y),
                Align2::CENTER_CENTER,
                if local || self.db.p.offline {
                    ic::FILE_AUDIO
                } else {
                    ic::WAVEFORM
                },
                FontId::proportional(19.),
                AQUA,
            );
        }
        let font = bold(if compact { 12. } else { 13. });
        let title = p.text(
            pos2(x + 31., y),
            Align2::LEFT_CENTER,
            source,
            font,
            if fallback { GOLD } else { FG },
        );
        p.text(
            title.right_center() + vec2(14., 0.),
            Align2::CENTER_CENTER,
            ic::CARET_DOWN,
            FontId::proportional(13.),
            SOFT,
        );
        if dropdown.clicked() {
            self.open_media(i)
        }
        let total = if self.audio.duration > 0. {
            self.audio.duration
        } else if local || spotify {
            self.db.t[i].duration as f32
        } else {
            0.
        };
        let time = format!(
            "{}  /  {}",
            clock(self.audio.elapsed),
            if total > 0. {
                clock(total)
            } else {
                "–:––".into()
            }
        );
        let t = p.text(
            pos2(end - 5., y),
            Align2::RIGHT_CENTER,
            time,
            FontId::proportional(12.),
            C::from_rgb(192, 192, 206),
        );
        if self.browser_video() {
            line(
                p,
                pos2(selector.right() + 3., y),
                t.left() - selector.right() - 12.,
                if self.audio.loading {
                    self.tr("Abriendo…", "Opening…")
                } else {
                    self.tr("En el navegador", "In browser")
                },
                FontId::proportional(12.),
                SOFT,
            );
            return;
        }
        let width = (t.left() - selector.right() - 61.).clamp(35., 85.);
        let level = Rect::from_center_size(pos2(t.left() - 24. - width * 0.5, y), vec2(width, 17.));
        if level.left() > selector.right() + 25. {
            p.text(
                level.left_center() - vec2(11., 0.),
                Align2::RIGHT_CENTER,
                "Vol.",
                FontId::proportional(11.),
                SOFT,
            );
        }
        // Keep the slider when a longer source label leaves no room for "Vol.".
        if level.left() > selector.right() + 6. {
            if let Some(v) = slider(
                ui,
                "volume",
                level,
                self.audio.volume,
                true,
                &format!(
                    "{} · {:.0}%",
                    self.tr("Volumen", "Volume"),
                    self.audio.volume * 100.
                ),
            ) {
                self.audio.set_volume(v);
                if !self.audio.is_spotify() {
                    self.db.p.volume = v;
                    self.dirty = true;
                }
            }
        }
    }

    fn retry_strip(
        &mut self,
        ui: &Ui,
        col: Rect,
        y: f32,
        compact: bool,
        track: usize,
        until: Instant,
    ) {
        let h = if compact {
            26.
        } else {
            (col.height() * 0.18).min(37.)
        };
        let r = Rect::from_center_size(pos2(col.center().x, y), vec2(col.width(), h));
        let pending = until
            .saturating_duration_since(Instant::now())
            .as_secs_f64()
            .ceil() as u64;
        let terminal = services::preview_terminal(&self.preview_error);
        let provider = services::limit_provider(&self.preview_error);
        let p = ui.painter();
        let accent = C::from_rgb(255, 207, 122);
        p.rect_filled(r, 18, accent.gamma_multiply(0.085));
        let status = if pending > 0 {
            self.tr("en pausa", "paused")
        } else if terminal {
            self.tr("sin muestra", "no preview")
        } else {
            self.tr("muestra", "preview")
        };
        let mut label = format!("{provider} · {status}");
        if self.audio.current.is_some() {
            label.push_str(&format!(" · {}", self.db.t[track].title));
        }
        let ready = pending == 0 && !terminal;
        let end = r.right() - 2.;
        let source = Rect::from_center_size(
            pos2(end - 53. - if ready { 99. } else { 0. }, y),
            vec2(106., h - 4.),
        );
        let mut text_end = source.left();
        if pending > 0 {
            ui.ctx().request_repaint_after(Duration::from_millis(500));
            let timer = p.text(
                pos2(source.left() - 9., y),
                Align2::RIGHT_CENTER,
                format!("{}:{:02}", pending / 60, pending % 60),
                bold(12.),
                accent,
            );
            text_end = timer.left();
        }
        let x = r.left() + 11.;
        line(
            p,
            pos2(x, y),
            text_end - x - 6.,
            &label,
            FontId::proportional(12.),
            accent,
        );
        let action = |id, rect: Rect, text, hint: &str| {
            let hit = clickable(ui, id, rect, hint);
            p.rect_filled(
                rect,
                16,
                accent.gamma_multiply(if hit.hovered() || hit.has_focus() {
                    0.26
                } else {
                    0.15
                }),
            );
            p.text(
                rect.center(),
                Align2::CENTER_CENTER,
                text,
                bold(12.),
                accent,
            );
            hit.clicked()
        };
        if action(
            "preview_source",
            source,
            self.tr("Otra fuente", "Other source"),
            &format!(
                "{} · {}",
                self.tr("Audio y servicios", "Audio and services"),
                self.db.t[track].title
            ),
        ) {
            self.open_media(track)
        }
        if ready {
            let retry = Rect::from_center_size(pos2(end - 48., y), vec2(96., h - 4.));
            let text = self.tr("Reintentar", "Retry");
            if action(
                "retry_preview",
                retry,
                text,
                &format!("{text} · {}", self.db.t[track].title),
            ) {
                self.manual(track)
            }
        }
    }

    fn queue_strip(&mut self, ui: &Ui, col: Rect, y: f32, compact: bool) {
        let h = if compact {
            26.
        } else {
            (col.height() * 0.18).min(37.)
        };
        let r = Rect::from_center_size(pos2(col.center().x, y), vec2(col.width(), h));
        let p = ui.painter();
        p.rect_filled(r, 18, C::from_rgba_premultiplied(12, 12, 12, 12));
        let x = r.left() + 5.;
        let step: f32 = if compact { 29. } else { 35. };
        let size = step.min(h);
        if symbol(
            ui,
            pos2(x + step * 0.5, y),
            size,
            ic::SKIP_BACK,
            self.tr("Anterior", "Previous"),
            false,
        ) {
            if self.audio.elapsed > 4. {
                self.audio.seek(0.)
            } else if let Some(j) = self.played.pop() {
                self.manual(j)
            } else {
                self.travel(false)
            }
        }
        if symbol(
            ui,
            pos2(x + step * 1.5, y),
            size,
            ic::SKIP_FORWARD,
            self.tr("Siguiente", "Next"),
            false,
        ) {
            self.advance(true)
        }
        if symbol(
            ui,
            pos2(x + step * 2.5, y),
            size,
            ic::SHUFFLE,
            self.tr("Mezclar afinidad", "Shuffle affinity"),
            !self.override_rows.is_empty(),
        ) {
            if matches!(self.view, Song(_)) {
                self.shuffle()
            } else {
                let tracks = self.db.group(self.view);
                let order = self.db.path(&tracks, false, &mut self.rng);
                self.ordered(order);
            }
        }
        let sep = x + step * 3. + 4.;
        p.line_segment(
            [pos2(sep, y - 8.), pos2(sep, y + 8.)],
            Stroke::new(1.0_f32, C::from_rgba_premultiplied(36, 36, 36, 36)),
        );
        let label = if let Some(next) = self.successor {
            format!(
                "{} · {}",
                self.tr("Siguiente", "Next"),
                self.db.t[next].title
            )
        } else {
            self.tr("Cola de reproducción", "Play queue").to_owned()
        };
        let menu = Rect::from_min_max(pos2(sep + 1., r.top()), r.max);
        let q = clickable(ui, "queue", menu, &label);
        if q.hovered() {
            p.rect_filled(menu, 17, C::from_rgba_premultiplied(10, 10, 10, 10));
        }
        line(
            p,
            pos2(sep + 16., y),
            menu.width() - 59.,
            &label,
            FontId::proportional(12.),
            FG,
        );
        p.text(
            pos2(r.right() - 20., y),
            Align2::CENTER_CENTER,
            ic::QUEUE,
            FontId::proportional(19.),
            if self.successor.is_some() { AQUA } else { FG },
        );
        if q.clicked() {
            self.open(Queue)
        }
    }

    fn play_row(&mut self, ui: &Ui, i: usize, col: Rect, y: f32, compact: bool) {
        let blocked = self.audio.video_blocked();
        let waiting = !blocked && (self.candidate.is_some() || self.audio.loading);
        let playing = !blocked && self.audio.current.is_some() && !self.audio.paused;
        let p = ui.painter();
        let play = pos2(col.left() + 20., y);
        let tip = if waiting {
            self.tr("Cancelar", "Cancel")
        } else if self.preview_blocked(i) {
            self.tr("Elegir otra fuente de audio", "Choose another audio source")
        } else if playing {
            self.tr("Pausar · Espacio", "Pause · Space")
        } else {
            self.tr("Reproducir · Espacio", "Play · Space")
        };
        let hit = clickable(
            ui,
            "play",
            Rect::from_center_size(play, vec2(40., 40.)),
            tip,
        );
        let hot = hit.hovered() || hit.has_focus();
        p.circle_filled(
            play,
            if hot { 21. } else { 20. },
            if hot { C::from_rgb(255, 80, 106) } else { AQUA },
        );
        if waiting {
            p.text(
                play,
                Align2::CENTER_CENTER,
                ic::DOTS_THREE,
                FontId::proportional(25.),
                C::WHITE,
            );
        } else if playing {
            for dx in [-4., 4.] {
                p.rect_filled(
                    Rect::from_center_size(play + vec2(dx, 0.), vec2(4., 15.)),
                    1,
                    C::WHITE,
                );
            }
        } else {
            triangle(p, play + vec2(0.5, 0.), 8., C::WHITE);
        }
        if hit.clicked() {
            if waiting {
                self.candidate = None;
                self.audio.stop();
                self.auto = false;
                self.plan();
            } else {
                self.manual(i)
            }
        }
        let step = if compact || col.width() < 375. {
            30.
        } else {
            37.
        };
        let track =
            Rect::from_center_size(pos2(col.right() - step * 1.5, y), vec2(step * 3., step));
        let mut left = col.left() + 53.;
        if self.audio.embedded() {
            if let Some(tile) = catalog_tile(col, y) {
                let node = Node {
                    texture: self.art(i),
                    title: self.db.t[i].title.clone(),
                    release: self.db.t[i].album.clone(),
                    subtitle: self.db.t[i].artist.clone(),
                    ..Default::default()
                };
                galaxy::cover(p, tile, &node);
                if clickable(
                    ui,
                    "catalog_cover",
                    tile,
                    self.tr("Explorar canción", "Explore track"),
                )
                .clicked()
                {
                    self.go(Song(i));
                }
                left = tile.right() + 10.;
            }
        }
        let width = track.left() - left - 10.;
        let delta = if compact { 13. } else { 16. };
        let t = &self.db.t[i];
        line(
            p,
            pos2(left, y - delta),
            width,
            &t.title,
            bold(if compact { 13. } else { 15. }),
            FG,
        );
        let issue = self.video_issue.as_ref().filter(|(track, _)| *track == i);
        let (subtitle, color) = if issue.is_some() {
            (self.tr("Ver error en Audio", "See error in Audio"), GOLD)
        } else if blocked && self.audio.album_art() {
            (self.tr("Pulsa ▶ en YouTube", "Press Play on YouTube"), GOLD)
        } else if blocked {
            (
                self.tr("Pulsa Play en el video", "Click Play in the video"),
                GOLD,
            )
        } else if self.audio.album_art() && self.audio.loading {
            (self.tr("Cargando canción…", "Loading track…"), SOFT)
        } else if self.audio.embedded() && self.audio.loading {
            (self.tr("Cargando video…", "Loading video…"), SOFT)
        } else {
            (t.artist.as_str(), C::from_rgb(196, 196, 208))
        };
        line(
            p,
            pos2(left, y + 1.),
            width,
            subtitle,
            FontId::proportional(12.),
            color,
        );
        let link = Rect::from_min_size(pos2(left, y - delta - 8.), vec2(width, delta + 15.));
        if let Some((_, message)) = issue {
            if clickable(ui, "video_error", link, message).clicked() {
                self.open_media(i)
            }
        } else if clickable(ui, "record", link, &format!("{} · {}", t.title, t.artist)).clicked() {
            self.go(Song(i))
        }
        let seek =
            Rect::from_center_size(pos2(left + width * 0.5, y + delta + 2.), vec2(width, 14.));
        if let Some(f) = slider(
            ui,
            "seek",
            seek,
            self.audio.elapsed / self.audio.duration.max(0.001),
            self.audio.duration > 0.,
            self.tr("Posición", "Playback position"),
        ) {
            self.audio.seek(f * self.audio.duration)
        }
        let action = |k: f32| pos2(track.left() + (k + 0.5) * step, y);
        if symbol(
            ui,
            action(0.),
            step,
            ic::HEART,
            self.tr("Me gusta", "Like"),
            self.db.stat(i).liked,
        ) {
            self.toggle_mark(i, true)
        }
        let muted = self.audio.volume <= 0.;
        if self.browser_video() {
            if symbol(
                ui,
                action(1.),
                step,
                ic::SPEAKER_HIGH,
                self.tr("Volumen en YouTube", "Volume in YouTube"),
                false,
            ) {
                self.note(self.tr(
                    "Ajusta el volumen en YouTube.",
                    "Adjust the volume in YouTube.",
                ));
            }
        } else if symbol(
            ui,
            action(1.),
            step,
            if muted {
                ic::SPEAKER_X
            } else {
                ic::SPEAKER_HIGH
            },
            self.tr("Silenciar o activar sonido", "Mute or unmute"),
            muted,
        ) {
            self.audio.set_volume(if muted {
                self.db.p.volume.max(0.25)
            } else {
                0.
            })
        }
        if symbol(
            ui,
            action(2.),
            step,
            ic::X,
            self.tr("Cerrar reproductor", "Close player"),
            false,
        ) {
            self.audio.stop();
            self.candidate = None;
            self.now = None;
            self.video_issue = None;
            self.auto = false;
            self.successor = None;
            self.queue.clear();
            self.clear_preview_hold();
            self.player_closed = true;
        }
    }

    fn dock_actions(&mut self, ui: &Ui, i: usize, col: Rect, y: f32, compact: bool) {
        let p = ui.painter();
        let h = if compact {
            30.
        } else {
            (col.height() * 0.2).min(42.)
        };
        let w = (col.width() * 0.39).min(178.);
        let row = Rect::from_min_size(pos2(col.left(), y - h * 0.5), vec2(w, h));
        p.rect_filled(row, 22, C::from_black_alpha(102));
        let step = (w - 4.) * 0.25;
        let size = step.min(h - 2.);
        for (k, (service, provider)) in [
            ("YouTube", "youtube"),
            ("Apple Music", "apple"),
            ("Spotify", "spotify"),
            ("SoundCloud", "soundcloud"),
        ]
        .into_iter()
        .enumerate()
        {
            let center = pos2(row.left() + 2. + (k as f32 + 0.5) * step, y);
            let name = if provider == "youtube" {
                self.tr("Reproducir YouTube en Sonexo", "Play YouTube in Sonexo")
                    .to_owned()
            } else {
                format!("{} {service} ↗", self.tr("Abrir en", "Open in"))
            };
            let hit = clickable(
                ui,
                provider,
                Rect::from_center_size(center, vec2(step, size)),
                &name,
            );
            if hit.hovered() || hit.has_focus() {
                p.circle_filled(
                    center,
                    size * 0.5,
                    C::from_rgba_premultiplied(22, 22, 22, 22),
                );
            }
            brand(p, center, provider, (size / 32.).clamp(0.83, 1.));
            if hit.clicked() {
                if self.db.p.offline {
                    self.note(self.tr("Modo sin conexión", "Offline mode"));
                    continue;
                }
                if provider == "youtube" {
                    self.listen_video(i, youtube::Source::YouTube);
                    continue;
                }
                let url = services::link(&self.db.t[i], provider);
                if open::that_detached(url).is_err() {
                    self.note(self.tr("No se pudo abrir el enlace", "Could not open link"));
                }
            }
        }
        let step = ((col.right() - row.right() - 6.) / 6.).min(44.);
        let size = step.min(h);
        let at = |k: f32| pos2(col.right() - step * (5.5 - k), y);
        if symbol(
            ui,
            at(0.),
            size,
            ic::MICROPHONE_STAGE,
            self.tr("Letra", "Lyrics"),
            false,
        ) {
            self.edit_track = i;
            self.open(Lyrics)
        }
        if symbol(ui, at(1.), size, ic::INFINITY, "Affinity Loop", self.auto) {
            self.toggle_auto()
        }
        if symbol(
            ui,
            at(2.),
            size,
            ic::DISC,
            self.tr("Ver álbum", "View album"),
            false,
        ) {
            self.show_group(Tracks(i))
        }
        if symbol(
            ui,
            at(3.),
            size,
            ic::AIRPLAY,
            self.tr("Transmitir a TV", "Cast screen"),
            self.tv.active(),
        ) {
            self.open(Cast)
        }
        if symbol(
            ui,
            at(4.),
            size,
            ic::SHARE_NETWORK,
            self.tr("Compartir galaxia", "Share galaxy"),
            false,
        ) {
            self.open(Share)
        }
        if symbol(
            ui,
            at(5.),
            size,
            ic::BOOKMARK_SIMPLE,
            self.tr("Guardar canción", "Save song"),
            self.db.stat(i).saved,
        ) {
            self.toggle_mark(i, false)
        }
    }
}

#[test]
fn embedded_artwork_stays_beside_the_video_and_clear_of_controls() {
    for (w, h) in [(840., 460.), (1024., 720.), (1366., 768.), (2048., 1152.)] {
        for square in [true, false] {
            let size = video_dock_size(vec2(w, h), 1., 1., square);
            let right = 9. + media_width(size.y - 18., square);
            let col = Rect::from_min_max(pos2(right + 14., 0.), pos2(size.x - 13., size.y));
            let tile = catalog_tile(col, col.height() * 0.577).unwrap();
            assert!(tile.left() >= right + 14. + 46.);
            assert!(tile.right() + 10. + 135. < col.right() - 3. * 37.);
            assert!(tile.top() > col.height() * 0.317 + 18.);
            assert!(tile.bottom() < col.height() * 0.866 - 18.);
            assert_eq!(tile.width(), tile.height());
        }
    }
}

#[test]
fn embedded_player_preserves_video_and_transport_in_tiled_windows() {
    for (width, height, scale) in [
        (840., 460., 1.),
        (840., 1080., 1.),
        (1024., 720., 1.5),
        (1366., 768., 1.),
        (1920., 1080., 1.),
        (1280., 800., 0.75),
    ] {
        let size = video_dock_size(vec2(width, height), scale, scale, false);
        let h = size.y - 18.;
        let w = media_width(h, false);
        assert!(h >= 200. && w >= 356. && h * scale >= 200.);
        assert!((w / h - 16. / 9.).abs() < 0.003);
        assert!(size.x <= width - 24.);
        assert!(size.x - w - 36. >= 380.);
        assert!(height - size.y - 60. >= 180.);
    }
}

#[test]
fn album_art_reserves_a_square_child_and_room_for_the_queue() {
    for (width, height, pixels, native) in [
        (840., 460., 1., 1.),
        (1366., 768., 1., 1.),
        (1920., 1080., 2., 2.),
        (1280., 800., 0.75, 1.),
        (1440., 900., 1.5, 2.),
        (1600., 950., 1.125, 1.25),
    ] {
        let screen = vec2(width, height);
        let dock = video_dock_size(screen, pixels, native, true);
        let side = dock.y - 18.;
        assert_eq!(media_width(side, true), side);
        assert!(side * pixels >= 200. && side * pixels / native >= 200.);
        assert!(dock.x <= width - 24. && dock.x - side - 36. >= 380.);
        assert!(height - dock.y - 60. >= 180.);
        let fallback = video_dock_size(screen, pixels, native, false);
        assert!(dock.x < fallback.x);
        assert!(dock.y <= fallback.y);
        assert!(media_width(fallback.y - 18., false) > side);
    }
    assert_eq!(
        video_dock_size(vec2(1920., 1080.), 1., 1., true).y,
        232. + 18.
    );
}

#[test]
fn held_preview_source_and_retry_target_the_queued_track_even_during_playback() {
    use egui::{Event, Modifiers, PointerButton, RawInput};
    for (width, height) in [(960., 640.), (1440., 900.)] {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        let map = app.view;
        let current = app.center();
        let next = app.graph[1].track.unwrap();
        app.db.t[current].cover.clear();
        app.db.t[next].cover.clear();
        app.db.t[next].preview.clear();
        app.audio.current = Some(current);
        app.enqueue(next);
        app.preview_hold = Some(next);
        app.preview_retry = Some(Instant::now() + Duration::from_secs(65));
        app.preview_error = services::terminal_error(65);
        let frame = |app: &mut Sonexo, events| {
            let _ = ctx.run(
                RawInput {
                    screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(width, height))),
                    focused: true,
                    events,
                    ..Default::default()
                },
                |ctx| {
                    app.player(ctx);
                },
            );
        };
        frame(&mut app, vec![]);
        let size = app.dock_size(&ctx);
        let pos = pos2((width + size.x) * 0.5 - 66., height - 14. - size.y * 0.68);
        let click = |app: &mut Sonexo| {
            frame(app, vec![Event::PointerMoved(pos)]);
            for pressed in [true, false] {
                frame(
                    app,
                    vec![Event::PointerButton {
                        pos,
                        button: PointerButton::Primary,
                        pressed,
                        modifiers: Modifiers::NONE,
                    }],
                );
            }
        };
        click(&mut app);
        assert_eq!(app.panel, Some(Media));
        assert_eq!(app.edit_track, next);
        assert_eq!(app.audio.current, Some(current));
        assert!(app.fetching.is_empty());
        app.close();
        app.preview_error = services::limited_error("Sonexo", 65);
        app.preview_retry = Some(Instant::now());
        app.db.p.offline = false;
        app.fetching.insert(next); // existing lookup, no network
        click(&mut app);
        assert_eq!(app.candidate, Some(next));
        assert_eq!(app.view, map);
        assert_eq!(app.queue, [next]);
    }
}

#[test]
fn without_an_art_track_the_cover_is_large_and_the_player_keeps_the_minimum_frame() {
    let l = media_layout(232., Media::Small, 200., false);
    let cover = l.cover.unwrap();
    assert_eq!(cover.size(), vec2(232., 232.));
    assert_eq!(l.video.size(), vec2(200., 200.));
    assert!(l.video.left() >= cover.right() + 10.);
    assert_eq!(l.width, l.video.right());
    // Small screens never shrink the official player below its minimum.
    for (screen, pixels, native) in [
        (vec2(840., 460.), 1., 1.),
        (vec2(1366., 768.), 1., 1.),
        (vec2(1440., 900.), 1.5, 2.),
    ] {
        let dock = media_dock_size(screen, pixels, native, Media::Small, false);
        let h = dock.y - 18.;
        let l = media_layout(h, Media::Small, min_side(pixels, native), false);
        assert!(l.video.width() * pixels >= 200. && l.video.height() * pixels >= 200.);
        assert!(dock.x <= screen.x - 24.);
    }
}

#[test]
fn a_crossfade_shows_two_full_size_players_side_by_side() {
    for media in [Media::Video, Media::Art, Media::Small] {
        for h in [200., 232., 270.] {
            let one = media_layout(h, media, 200., false);
            let two = media_layout(h, media, 200., true);
            let half = (two.video.width() - 8.) / 2.;
            assert!(half >= 200. && two.video.height() >= 200., "{media:?} {h}");
            assert!(half >= one.video.width().min(200.), "{media:?} {h}");
            assert_eq!(two.video.left(), one.video.left());
        }
    }
    // A wide 16:9 frame is split in place and the dock does not grow.
    let wide = media_layout(270., Media::Video, 200., true);
    assert_eq!(
        wide.width,
        media_layout(270., Media::Video, 200., false).width
    );
    // Square frames double, so blending needs room beside the controls.
    assert!(blend_fits(vec2(1366., 768.), 1., 1., Media::Art));
    assert!(!blend_fits(vec2(700., 768.), 1., 1., Media::Art));
}
