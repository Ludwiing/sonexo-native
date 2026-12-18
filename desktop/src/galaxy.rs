//! Native orbit renderer. World space, projection and hit testing share a
//! single frame snapshot, including during a drag, seek or focus transition.
use eframe::egui::{
    self, pos2, vec2, Color32 as C, FontId, Mesh, Painter, Pos2, Rect, Shape, Stroke, StrokeKind,
    Vec2,
};
use std::f32::consts::{PI, TAU};
use std::time::Duration;
mod art;
pub use art::{cover, round_cover};

mod follow;
mod geometry;
mod jump;
pub use jump::Trip;
mod orbits;
mod painting;
mod ship;
mod sun;
mod transit;
mod visitor;
use geometry::{layout, Body, Camera, Slot, PITCH};
const GOLD: C = C::from_rgb(255, 204, 96);
const RED: C = C::from_rgb(250, 40, 72);
const AQUA: C = C::from_rgb(68, 217, 255);
const DARK: C = C::from_rgb(8, 9, 13);
#[derive(Clone, Default, Debug)]
pub struct Node {
    pub track_id: Option<usize>,
    pub title: String,
    pub release: String,
    pub subtitle: String,
    pub score: Option<f32>,
    pub texture: Option<egui::TextureId>,
    /// Index into the same scene. Place each parent before its children.
    pub parent: usize,
    pub gold: bool,
    pub queued: bool,
    pub quick_action: bool,
}

#[derive(Default, Debug)]
pub struct Event {
    pub hovered: Option<usize>,
    pub clicked: Option<usize>,
    pub double_clicked: Option<usize>,
    pub secondary: Option<usize>,
    pub enqueue: Option<usize>,
    pub action_center: Option<Pos2>,
    pub badge_center: Option<Pos2>,
    pub hover_action: Option<(usize, Rect)>,
    pub pressed_action: Option<usize>,
}

pub struct Galaxy {
    pub playing: Option<usize>,
    pub playing_id: Option<usize>,
    pub playing_elapsed: f32,
    pub playing_duration: f32,
    pub three_d: bool,
    pub rotate: bool,
    pub reduced: bool,
    pub frozen: bool,
    /// A visible native video child can own focus instead of the egui canvas.
    pub embedded_visible: bool,
    pub neon: bool,
    pub round: bool,
    pub en: bool,
    pub zoom: f32,
    pub bpm: f32,
    pub duration: f32,
    pub player_height: f32,
    pub orbit_speed: f32,
    pub orbit_paused: bool,
    pub bonds: Vec<(usize, usize, f32)>,
    visitor: visitor::Flight,
    smooth: orbits::Smooth,
    jump: jump::Jump,
    /// Covers seen in the last frame, which a flight carries into the hole.
    seen: Vec<(Node, Rect)>,
    seen_center: Option<Rect>,
    motion: follow::Motion,
    clock: orbits::Clock,
    pressed_orbit: Option<usize>,
    flow: f32,
    pan: Vec2,
    spin: f32,
    pitch: f32,
    velocity: Vec2,
    drag_rotate: bool,
    idle: f32,
    phase: f32,
    expansion: f32,
    transition: f32,
    root: Option<(u32, bool)>,
    keyboard: Option<usize>,
    pointer_node: Option<usize>,
    last_3d: bool,
    last_rects: Vec<Rect>,
    start_rects: Vec<Rect>,
    projection_t: f32,
}

impl Default for Galaxy {
    fn default() -> Self {
        sun::prepare();
        Self {
            playing: None,
            playing_id: None,
            playing_elapsed: 0.,
            playing_duration: 0.,
            three_d: true,
            rotate: true,
            reduced: false,
            frozen: false,
            embedded_visible: false,
            neon: false,
            en: false,
            round: true,
            zoom: 1.,
            bpm: 0.,
            duration: 0.,
            player_height: 0.,
            orbit_speed: 1.,
            orbit_paused: false,
            bonds: Vec::new(),
            visitor: Default::default(),
            motion: Default::default(),
            clock: Default::default(),
            smooth: Default::default(),
            jump: Default::default(),
            seen: Vec::new(),
            seen_center: None,
            pressed_orbit: None,
            flow: 0.,
            pan: Vec2::ZERO,
            spin: 0.,
            pitch: PITCH,
            velocity: Vec2::ZERO,
            drag_rotate: false,
            idle: 0.,
            phase: 0.,
            expansion: 0.,
            transition: 1.,
            root: None,
            keyboard: None,
            pointer_node: None,
            last_3d: true,
            last_rects: vec![],
            start_rects: vec![],
            projection_t: 1.,
        }
    }
}

fn expansion(p: f32, duration: f32) -> f32 {
    let tail = if duration > 0. {
        (3. / duration).min(0.2)
    } else {
        0.
    };
    let phase = if p <= 0.5 {
        p
    } else {
        0.5 + 0.5 * (p - 0.5) / (0.5 - tail)
    };
    0.5 - 0.5 * (TAU * phase.clamp(0., 1.)).cos()
}
fn tint(c: C, alpha: f32) -> C {
    c.gamma_multiply(alpha.clamp(0., 1.))
}
fn rounding(r: Rect) -> u8 {
    (r.width() * 0.11).clamp(2., 17.) as u8
}

fn halo(mesh: &mut Mesh, at: Pos2, r: Vec2, col: C, opacity: f32) {
    let segments = if r.x < 10. { 8 } else { 48 };
    let base = mesh.vertices.len() as u32;
    mesh.colored_vertex(at, tint(col, opacity));
    for n in 0..segments {
        let dir = Vec2::angled(TAU * n as f32 / segments as f32);
        mesh.colored_vertex(at + dir * r, C::TRANSPARENT);
        mesh.add_triangle(base, base + 1 + n, base + 1 + ((n + 1) % segments));
    }
}

impl Galaxy {
    /// Fly through a black hole, like the web's return flight: to a song
    /// picked in search, or back to My Orbit when `returning`.
    pub fn jump(&mut self, trip: Trip) {
        if !self.reduced {
            self.jump.start(self.seen.clone(), self.seen_center, trip);
        }
    }

    #[cfg(test)]
    pub(crate) fn flying(&self) -> bool {
        self.jump.active()
    }

    pub(crate) fn flight_hides(&self) -> bool {
        self.jump.hide_planets()
    }

    /// Paint the flight over the new map, or remember this map's covers.
    fn fly(
        &mut self,
        ui: &egui::Ui,
        stage: Rect,
        canvas: Rect,
        nodes: &[Node],
        bodies: &[Body],
        visible: &[usize],
    ) {
        if !self.jump.active() {
            self.remember_covers(nodes, bodies, visible);
            return;
        }
        let points: Vec<Rect> = visible
            .iter()
            .filter(|&&i| i > 0)
            .map(|&i| bodies[i].rect)
            .collect();
        let round = self.round;
        let paint = move |p: &Painter, r: Rect, n: &Node| {
            if round {
                art::round_cover(p, r, n)
            } else {
                art::cover(p, r, n)
            }
        };
        if self.jump.draw(
            ui,
            stage,
            canvas,
            bodies.first().map(|b| b.rect),
            &points,
            self.en,
            &paint,
        ) {
            self.jump.finish();
        }
    }

    /// Covers of this frame for a flight that may start before the next one.
    fn remember_covers(&mut self, nodes: &[Node], bodies: &[Body], visible: &[usize]) {
        self.seen_center = bodies.first().map(|b| b.rect);
        self.seen.clear();
        for &i in visible.iter().rev().take(48) {
            if i > 0 {
                self.seen.push((nodes[i].clone(), bodies[i].rect));
            }
        }
    }

    pub fn recenter(&mut self) {
        self.interrupt_motion();
        self.pan = Vec2::ZERO;
        self.zoom = 1.;
        self.spin = 0.;
        self.pitch = PITCH;
        self.velocity = Vec2::ZERO;
        self.idle = 0.;
        self.phase = 0.;
        self.expansion = 0.;
        self.keyboard = None;
    }
    pub fn zoom_by(&mut self, ratio: f32) {
        self.zoom_at(ratio, Vec2::ZERO)
    }
    fn zoom_at(&mut self, ratio: f32, anchor: Vec2) {
        if !ratio.is_finite() || ratio <= 0. {
            return;
        }
        self.interrupt_motion();
        let before = self.zoom;
        self.zoom = (self.zoom * ratio).clamp(0.16, 4.);
        self.pan = anchor + (self.pan - anchor) * (self.zoom / before);
        self.idle = 0.;
        self.velocity = Vec2::ZERO;
    }
    fn drag(&mut self, delta: Vec2) {
        self.interrupt_motion();
        if self.drag_rotate && self.three_d {
            self.spin += delta.x * 0.005;
            self.pitch = (self.pitch + delta.y * 0.004) % TAU;
        } else {
            self.pan += delta
        }
        self.idle = 0.;
    }
    fn interact(&mut self, ui: &egui::Ui, res: &egui::Response, center: Pos2, dt: f32) {
        let pointer = res.hover_pos();
        let (scroll, zoom, touch, start) = ui.input(|i| {
            let right = i.pointer.secondary_down();
            let pan = i.pointer.middle_down() || i.modifiers.ctrl || i.modifiers.command;
            let rotate = !pan && (right || (self.rotate ^ i.modifiers.shift));
            (
                i.smooth_scroll_delta.y,
                i.zoom_delta(),
                i.multi_touch(),
                i.pointer.any_pressed().then_some(rotate),
            )
        });
        if let Some(spin) = start.filter(|_| pointer.is_some() || res.is_pointer_button_down_on()) {
            self.drag_rotate = spin;
            self.velocity = Vec2::ZERO;
        }
        if let Some(t) = touch.filter(|t| res.rect.contains(t.start_pos)) {
            self.zoom_at(t.zoom_delta, t.center_pos - center);
            self.pan += t.translation_delta;
            if self.three_d {
                self.spin += t.rotation_delta
            }
        } else if res.dragged() {
            let delta = res.drag_delta();
            self.drag(delta);
            self.velocity = (delta / dt).clamp(Vec2::splat(-1500.), Vec2::splat(1500.));
            ui.ctx().set_cursor_icon(egui::CursorIcon::Grabbing);
        } else {
            if let Some(at) = pointer {
                let ratio = (scroll * 0.003).exp() * zoom;
                if (ratio - 1.).abs() > 0.00001 {
                    self.zoom_at(ratio, at - center);
                }
            }
            if !self.reduced && self.velocity.length() > 3. {
                self.drag(self.velocity * dt);
                self.velocity *= (-11. * dt).exp();
                ui.ctx().request_repaint();
            } else {
                self.velocity = Vec2::ZERO
            }
        }
    }
    fn keys(
        &mut self,
        ui: &egui::Ui,
        res: &egui::Response,
        bodies: &[Body],
        visible: &[usize],
        ev: &mut Event,
    ) {
        use egui::Key;
        if ui.ctx().wants_keyboard_input() && !res.has_focus() {
            self.keyboard = None;
            return;
        }
        if res.has_focus() {
            ui.memory_mut(|m| {
                m.set_focus_lock_filter(
                    res.id,
                    egui::EventFilter {
                        vertical_arrows: true,
                        horizontal_arrows: true,
                        ..Default::default()
                    },
                )
            });
        }
        if ui.input(|i| {
            i.pointer.any_pressed() || i.pointer.delta() != Vec2::ZERO || i.key_pressed(Key::Escape)
        }) {
            self.keyboard = None;
        }
        self.keyboard = self.keyboard.filter(|i| visible.contains(i));
        for (key, dir) in [
            (Key::ArrowRight, Vec2::X),
            (Key::ArrowLeft, -Vec2::X),
            (Key::ArrowUp, -Vec2::Y),
            (Key::ArrowDown, Vec2::Y),
        ] {
            if !ui.input_mut(|i| i.consume_key(egui::Modifiers::NONE, key)) {
                continue;
            }
            let source = self.keyboard.or(ev.hovered).unwrap_or(0);
            let origin = bodies[source].rect.center();
            let candidate = visible
                .iter()
                .filter_map(|&i| {
                    let target = bodies[i].rect.center();
                    let delta = target - origin;
                    let advance = delta.dot(dir);
                    if advance <= 1. || !res.rect.contains(target) {
                        return None;
                    }
                    Some((i, delta.length_sq() / advance))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1));
            self.keyboard = Some(candidate.map_or(source, |p| p.0));
            self.idle = 0.;
            res.request_focus();
        }
        ev.hovered = self.keyboard.or(ev.hovered);
        if let Some(i) = ev.hovered {
            if ui.input_mut(|input| input.consume_key(egui::Modifiers::SHIFT, Key::Enter)) {
                ev.clicked = None;
                ev.enqueue = Some(i);
            } else if ui.input_mut(|input| input.consume_key(egui::Modifiers::NONE, Key::Enter)) {
                ev.clicked = Some(i);
            }
        }
    }
    // Use the last visible frame as an origin even if the user reverses
    // the transition halfway through. Painting and pointer tests then see
    // identical rectangles for both layouts.
    fn animate_projection(&mut self, bodies: &mut [Body], dt: f32) {
        if self.three_d != self.last_3d {
            self.last_3d = self.three_d;
            self.start_rects.clone_from(&self.last_rects);
            self.projection_t = 0.;
        }
        if self.reduced || self.start_rects.len() != bodies.len() {
            self.projection_t = 1.;
        } else if !self.frozen {
            self.projection_t = (self.projection_t + dt / 1.18).min(1.);
        }
        self.last_rects.clear();
        let t = self.projection_t;
        let f = follow::ease(t);
        for (i, b) in bodies.iter_mut().enumerate() {
            if t < 1. {
                let from = self.start_rects[i];
                b.rect = follow::arc_rect(from, b.rect, f, 0.78);
                if i > 0 {
                    b.slot = None;
                }
            }
            self.last_rects.push(b.rect);
        }
    }
    /// Progress is a fraction, independent of the provider's duration unit.
    pub fn show(
        &mut self,
        ui: &mut egui::Ui,
        nodes: &[Node],
        orbit: bool,
        progress: Option<f32>,
        paused: bool,
    ) -> Event {
        let (rect, res) =
            ui.allocate_exact_size(ui.available_size(), egui::Sense::click_and_drag());
        if rect.width() < 2. || rect.height() < 2. {
            return Event::default();
        }
        let (dt, focused, minimized) = ui.input(|i| {
            (
                i.unstable_dt.clamp(0.001, 0.070),
                i.focused,
                i.viewport().minimized.unwrap_or(false),
            )
        });
        let visible = !self.frozen && !minimized;
        let interactive = visible && focused;
        let animate = visible && (focused || self.embedded_visible);
        let active_dt = if animate { dt } else { 0. };
        let height = self
            .visitor
            .dock_height(self.player_height, active_dt, self.reduced);
        if animate && height != self.player_height {
            ui.ctx().request_repaint();
        }
        let stage = geometry::stage(rect, height);
        let center = stage.center();
        let p = ui.painter_at(stage);
        let key = nodes.first().map(|n| (art::seed(n), orbit));
        if self.root.is_some() && self.root != key {
            self.begin_map(nodes, orbit);
            self.transition = 0.;
            self.projection_t = 1.;
            self.last_rects.clear();
            self.pointer_node = None;
        }
        if self.root != key && orbit {
            self.motion.observed = None;
            self.clock = Default::default();
            // A different orbit map opens without replaying entries.
            self.smooth.clear();
            self.flow = 0.;
            self.pressed_orbit = None;
        }
        self.root = key;

        if !focused || minimized {
            // A stale hover, keyboard selection or drag must not hold the
            // planets in place after input moves to the native video.
            self.pointer_node = None;
            self.keyboard = None;
            self.pressed_orbit = None;
            self.velocity = Vec2::ZERO;
        }
        if interactive {
            self.interact(ui, &res, center, dt);
        }
        if animate {
            let stationary = paused && self.motion.following();
            if orbit {
                let down = interactive && res.is_pointer_button_down_on();
                let hold = interactive
                    && (self.pointer_node.is_some_and(|i| i > 0)
                        || self.keyboard.is_some()
                        || res.dragged()
                        || self.velocity.length() > 8.);
                self.clock.step(
                    dt,
                    self.orbit_speed,
                    self.reduced || self.orbit_paused || down || stationary,
                    hold,
                );
                self.flow = self.clock.time();
                let turning = self.clock.orient(dt, self.three_d, self.reduced);
                if turning
                    || (!stationary
                        && !self.orbit_paused
                        && !self.reduced
                        && self.clock.running(hold))
                {
                    ui.ctx().request_repaint();
                }
            } else if !self.reduced {
                self.idle += dt;
                self.flow += dt;
                self.transition = (self.transition + dt / 1.10).min(1.);
                if self.idle > 5. && !stationary {
                    let pace = if self.bpm > 0. {
                        (self.bpm / 108.).powf(0.23).clamp(0.9, 1.1)
                    } else {
                        1.
                    };
                    let ease = (self.idle - 5.).min(1.);
                    self.phase += dt * 0.36 * pace * ease;
                    if !paused || progress.is_none() {
                        let target = progress.map(|v| expansion(v, self.duration)).unwrap_or(0.);
                        self.expansion += (target - self.expansion) * (1. - (-4. * dt).exp());
                    }
                }
                let delay = if self.transition < 1. { 0 } else { 16 };
                ui.ctx().request_repaint_after(Duration::from_millis(delay));
            } else {
                self.expansion = 0.;
                self.transition = 1.;
            }
        }
        let tracking = self.track_playing(nodes, stage, orbit, active_dt, paused);
        if tracking.is_some() || (active_dt > 0. && self.motion.arrival.is_some()) {
            ui.ctx().request_repaint();
        }
        let mut cam = if orbit {
            self.orbit_camera(stage)
        } else {
            self.camera(stage)
        };
        let flight_dt = if self.orbit_paused {
            0.
        } else {
            active_dt * self.orbit_speed.clamp(0.35, 2.)
        };
        if orbit {
            self.visitor.approach(&mut cam, flight_dt, self.reduced);
        }
        // A jump to a searched song runs on wall time, also while paused.
        self.jump.step(dt);
        if self.jump.active() {
            ui.ctx().request_repaint();
        }
        art::sky(
            &ui.painter_at(rect),
            rect,
            self.neon,
            self.pan * 0.035,
            self.flow,
            cam,
        );
        if nodes.is_empty() {
            return Event::default();
        }
        let mut bodies = layout(cam, nodes, orbit);
        if orbit {
            self.smooth
                .apply(cam, nodes, &mut bodies, active_dt, self.reduced);
        } else {
            self.animate_projection(&mut bodies, active_dt);
        }
        if let Some(t) = tracking {
            self.center_playing(&mut cam, &mut bodies, t);
        }
        if !orbit {
            self.arrive(&mut bodies, active_dt, stage);
            self.merge_projection(nodes, &mut bodies);
        }
        self.remember_frame(nodes, &bodies, stage);
        self.visitor.remember(cam, nodes, &bodies, orbit);

        let mut visible: Vec<usize> = (0..bodies.len())
            .filter(|&i| bodies[i].opacity > 0.03 && stage.intersects(bodies[i].rect.expand(45.)))
            .collect();
        visible.sort_by(|&a, &b| {
            if orbit {
                return bodies[a].depth.total_cmp(&bodies[b].depth);
            }
            (a == 0)
                .cmp(&(b == 0))
                .then_with(|| bodies[a].primary.cmp(&bodies[b].primary))
                .then_with(|| bodies[a].depth.total_cmp(&bodies[b].depth))
        });
        let round_covers = self.round;
        let hidden = (orbit && self.visitor.hide_planets()) || self.jump.hide_planets();
        // The center song's buttons sit above any record passing behind them.
        let buttons = (!orbit && cam.zoom >= 0.64 && stage.contains(bodies[0].rect.center()))
            .then(|| center_buttons(cam, bodies[0]));
        let hit = |pt: Pos2| {
            if !stage.contains(pt) || hidden || buttons.is_some_and(|b| b.contains(pt)) {
                return None;
            }
            visible.iter().rev().copied().find(|&index| {
                let body = bodies[index];
                let margin = if body.primary { 5. } else { 3. };
                let cover = if round_covers || (index == 0 && orbit) {
                    body.rect.center().distance(pt) <= body.rect.width() * 0.5 + margin
                } else {
                    body.rect.expand(margin).contains(pt)
                };
                cover
                    || (!orbit
                        && nodes[index].score.is_some()
                        && body.rect.width() >= 39.
                        && Rect::from_center_size(body.rect.center_bottom(), vec2(48., 22.))
                            .contains(pt))
            })
        };
        let mut event = Event::default();
        if !orbit && cam.zoom >= 0.64 && stage.contains(bodies[0].rect.center()) {
            event.action_center = Some(cam.action_center(bodies[0]));
            event.badge_center = Some(
                bodies[0].rect.center_top()
                    - vec2(0., if stage.height() < 560. { 25. } else { 35. }),
            );
        }
        if orbit && (!interactive || res.dragged()) {
            self.pressed_orbit = None;
        }
        if interactive && !res.dragged() {
            event.hovered = res.hover_pos().and_then(hit);
            let mut pressed = res.interact_pointer_pos().and_then(hit);
            if orbit {
                if ui.input(|i| i.pointer.any_pressed()) {
                    self.pressed_orbit = pressed;
                }
                if ui.input(|i| i.pointer.any_released()) {
                    pressed = self
                        .pressed_orbit
                        .take()
                        .filter(|i| visible.contains(i))
                        .or(pressed);
                }
            }
            if res.double_clicked() {
                event.double_clicked = pressed
            } else if res.clicked() {
                event.clicked = pressed
            } else if res.secondary_clicked() {
                event.secondary = pressed
            }
            if !hidden {
                self.keys(ui, &res, &bodies, &visible, &mut event);
            }
            if res.hovered() {
                ui.ctx().set_cursor_icon(if event.hovered.is_some() {
                    egui::CursorIcon::PointingHand
                } else {
                    egui::CursorIcon::Grab
                });
            }
        }
        if orbit {
            let before = self.pointer_node;
            self.pointer_node = event.hovered;
            if before != self.pointer_node && !self.orbit_paused && !self.reduced {
                ui.ctx().request_repaint();
            }
            if self
                .visitor
                .step(cam, nodes, &bodies, flight_dt, self.reduced)
                && flight_dt > 0.
            {
                ui.ctx().request_repaint();
            }
            // Planets leaving the orbit drift outward behind the others.
            if !self.visitor.hide_planets() {
                for (node, rect, alpha) in self.smooth.ghosts(cam) {
                    let mut ghost = p.clone();
                    ghost.set_opacity(alpha);
                    art::cover(&ghost, rect, &node);
                }
                if self.smooth.animating() {
                    ui.ctx().request_repaint();
                }
            }
            self.paint(&p, cam, nodes, &bodies, &visible, event.hovered, orbit);
            self.fly(ui, stage, rect, nodes, &bodies, &visible);
            return event;
        }
        // Leave a five-point bridge to the adjacent sample button.
        // Keep the action stable as the cover moves underneath the pointer.
        let pointer = res
            .hover_pos()
            .filter(|pt| stage.contains(*pt) && interactive && !res.dragged());
        let prior = self
            .pointer_node
            .filter(|i| *i < bodies.len() && visible.contains(i));
        let side = |r: Rect| (r.width() * 0.30).clamp(34., 48.);
        let action = |i: usize| {
            let r = bodies[i].rect;
            if i == 0 {
                Rect::from_center_size(
                    r.center() + r.size() * vec2(0.22, 0.19),
                    Vec2::splat(side(r)),
                )
            } else {
                let x = if r.right() + 38. < stage.right() {
                    r.right() + 21.
                } else {
                    r.left() - 21.
                };
                Rect::from_center_size(pos2(x, r.top() + 16.), Vec2::splat(32.))
            }
        };
        self.pointer_node = pointer.and_then(|pt| {
            hit(pt).or_else(|| {
                prior.filter(|&i| action(i).union(bodies[i].rect).expand(3.).contains(pt))
            })
        });
        if let Some(i) = self.pointer_node.filter(|&i| bodies[i].rect.width() >= 36.) {
            event.hovered = Some(i);
            let merging = nodes[i].queued
                && self.playing == Some(0)
                && self.playing_duration > 0.
                && self.playing_elapsed > self.playing_duration * 0.68;
            if nodes[i].quick_action && !merging {
                let rect = action(i);
                event.hover_action = Some((i, rect));
                if pointer.is_some_and(|pt| pt.distance(rect.center()) <= rect.width() * 0.5) {
                    ui.ctx().set_cursor_icon(egui::CursorIcon::PointingHand);
                    if res.clicked() || res.double_clicked() {
                        event.clicked = None;
                        event.double_clicked = None;
                        event.pressed_action = Some(i)
                    }
                }
            }
        }
        self.paint(&p, cam, nodes, &bodies, &visible, event.hovered, orbit);
        self.fly(ui, stage, rect, nodes, &bodies, &visible);
        event
    }
}

/// The row of buttons under the center song, as wide as it is drawn.
fn center_buttons(cam: geometry::Camera, center: geometry::Body) -> Rect {
    let width = if cam.stage.width() >= 1200. {
        360.
    } else {
        296.
    };
    Rect::from_center_size(cam.action_center(center), vec2(width, 37.))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn frame(ctx: &egui::Context, scene: &mut Galaxy, events: Vec<egui::Event>) -> Event {
        frame_with_focus(ctx, scene, events, true)
    }
    fn frame_with_focus(
        ctx: &egui::Context,
        scene: &mut Galaxy,
        events: Vec<egui::Event>,
        focused: bool,
    ) -> Event {
        let raw = egui::RawInput {
            events,
            focused,
            screen_rect: Some(Rect::from_min_size(Pos2::ZERO, vec2(800., 500.))),
            ..Default::default()
        };
        let nodes = [
            Node::default(),
            Node {
                title: "Right".into(),
                ..Default::default()
            },
        ];
        let mut event = Event::default();
        let output = ctx.run(raw, |ctx| {
            egui::CentralPanel::default()
                .frame(egui::Frame::NONE)
                .show(ctx, |ui| {
                    event = scene.show(ui, &nodes, false, Some(0.5), false);
                });
        });
        assert!(!ctx
            .tessellate(output.shapes, output.pixels_per_point)
            .is_empty());
        event
    }
    #[test]
    fn embedded_video_keeps_the_song_map_turning_without_accepting_clicks() {
        let ctx = egui::Context::default();
        let mut scene = Galaxy {
            embedded_visible: true,
            idle: 6.,
            ..Default::default()
        };
        frame(&ctx, &mut scene, vec![]);
        let phase = scene.phase;
        let pos = scene.last_rects[0].center();
        for pressed in [true, false] {
            let events = vec![
                egui::Event::PointerMoved(pos),
                egui::Event::PointerButton {
                    pos,
                    button: egui::PointerButton::Primary,
                    pressed,
                    modifiers: egui::Modifiers::NONE,
                },
            ];
            let ev = frame_with_focus(&ctx, &mut scene, events, false);
            assert!(ev.hovered.is_none() && ev.clicked.is_none() && ev.pressed_action.is_none());
        }
        assert!(scene.phase > phase);
        let phase = scene.phase;
        scene.embedded_visible = false;
        frame_with_focus(&ctx, &mut scene, vec![], false);
        assert_eq!(phase, scene.phase);
    }
    #[test]
    fn keyboard_targets_neighbor_and_enqueues_without_recentering() {
        let ctx = egui::Context::default();
        let mut scene = Galaxy::default();
        frame(&ctx, &mut scene, vec![]);
        let input = |key, modifiers| egui::Event::Key {
            key,
            physical_key: None,
            pressed: true,
            repeat: false,
            modifiers,
        };
        let arrow = input(egui::Key::ArrowRight, egui::Modifiers::NONE);
        assert_eq!(frame(&ctx, &mut scene, vec![arrow]).hovered, Some(1));
        let queue = input(egui::Key::Enter, egui::Modifiers::SHIFT);
        let ev = frame(&ctx, &mut scene, vec![queue]);
        assert_eq!(ev.enqueue, Some(1));
        assert_eq!(ev.clicked, None);
    }
    #[test]
    fn projection_switch_uses_visible_locations_and_respects_reduced_motion() {
        let ctx = egui::Context::default();
        let mut scene = Galaxy::default();
        frame(&ctx, &mut scene, vec![]);
        let first = scene.last_rects[1];
        scene.three_d = false;
        frame(&ctx, &mut scene, vec![]);
        assert!(scene.projection_t > 0. && scene.projection_t < 1.);
        assert_eq!(scene.start_rects[1], first);
        let halfway = scene.last_rects[1];
        scene.three_d = true;
        frame(&ctx, &mut scene, vec![]);
        assert_eq!(scene.start_rects[1], halfway);
        scene.reduced = true;
        scene.three_d = false;
        frame(&ctx, &mut scene, vec![]);
        assert_eq!(scene.projection_t, 1.);
    }
    #[test]
    fn projection_switch_curves_through_the_midpoint_and_stops_on_target() {
        let stage = Rect::from_min_size(Pos2::ZERO, vec2(1140., 680.));
        let mut scene = Galaxy::default();
        let nodes = vec![Node::default(); 7];
        let before = layout(scene.camera(stage), &nodes, false);
        scene.last_rects = before.iter().map(|body| body.rect).collect();
        scene.three_d = false;
        let goal = layout(scene.camera(stage), &nodes, false);
        let mut halfway = goal.clone();
        scene.animate_projection(&mut halfway, 0.59);
        let start = before[1].rect.center();
        let end = goal[1].rect.center();
        let chord = start - end;
        let offset = halfway[1].rect.center() - end;
        assert!(offset.dot(chord.rot90()) > 0.20 * chord.length_sq());
        assert!((offset.dot(chord) / chord.length_sq() - 0.5).abs() < 0.001);
        let mut last = goal.clone();
        scene.animate_projection(&mut last, 0.59);
        assert_eq!(last[1].rect, goal[1].rect);
    }
    #[test]
    fn reduced_motion_and_dialog_freeze_camera() {
        let ctx = egui::Context::default();
        let mut scene = Galaxy {
            idle: 6.,
            ..Default::default()
        };
        frame(&ctx, &mut scene, vec![]);
        let phase = scene.phase;
        assert!(phase > 0. && scene.expansion > 0.);
        scene.frozen = true;
        frame(&ctx, &mut scene, vec![]);
        assert_eq!(scene.phase, phase);
        scene.reduced = true;
        scene.frozen = false;
        frame(&ctx, &mut scene, vec![]);
        assert_eq!(scene.phase, phase);
        assert_eq!(scene.expansion, 0.);
    }
    #[test]
    fn pressing_center_uses_the_rendered_projection() {
        let ctx = egui::Context::default();
        let mut scene = Galaxy {
            round: true,
            ..Default::default()
        };
        frame(&ctx, &mut scene, vec![]);
        let pos = scene
            .camera(geometry::stage(
                Rect::from_min_size(Pos2::ZERO, vec2(800., 500.)),
                0.,
            ))
            .origin;
        let button = |pressed| egui::Event::PointerButton {
            pos,
            button: egui::PointerButton::Primary,
            pressed,
            modifiers: egui::Modifiers::NONE,
        };
        frame(
            &ctx,
            &mut scene,
            vec![egui::Event::PointerMoved(pos), button(true)],
        );
        assert_eq!(
            frame(&ctx, &mut scene, vec![button(false)]).clicked,
            Some(0)
        );
    }
    fn camera() -> Camera {
        Galaxy::default().camera(Rect::from_min_size(Pos2::ZERO, vec2(960., 540.)))
    }
    #[test]
    fn reference_map_at_desktop_resolution() {
        let cam = Galaxy::default().camera(geometry::stage(
            Rect::from_min_size(Pos2::ZERO, vec2(1363., 936.)),
            218.,
        ));
        let mut nodes = vec![Node::default()];
        for score in [86., 50., 42., 41., 39., 36., 35., 33.] {
            nodes.push(Node {
                score: Some(score),
                ..Default::default()
            });
        }
        let map = layout(cam, &nodes, false);
        let expected = [
            (682., 344.),
            (860., 231.),
            (471., 205.),
            (439., 539.),
            (929., 536.),
            (1192., 295.),
            (165., 287.),
            (1215., 441.),
            (144., 449.),
        ];
        for (node, (x, y)) in map.iter().zip(expected) {
            assert!(
                node.rect.center().distance(pos2(x, y)) < 7.,
                "{:?} differs from {x} {y}",
                node.rect.center()
            );
        }
        assert!((cam.action_center(map[0]).y - 519.).abs() < 2.);
    }
    #[test]
    fn rotating_covers_stay_on_their_orbit_and_behind_the_center_buttons() {
        let mut nodes = vec![Node::default(); 9];
        for (n, score) in nodes[1..]
            .iter_mut()
            .zip([86., 50., 42., 41., 39., 36., 35., 33.])
        {
            n.score = Some(score);
        }
        for (w, h) in [(1363., 936.), (1024., 768.), (1280., 720.)] {
            let stage = geometry::stage(Rect::from_min_size(Pos2::ZERO, vec2(w, h)), 218.);
            for step in 0..120 {
                let mut cam = Galaxy::default().camera(stage);
                cam.spin = step as f32 * TAU / 120.;
                let map = layout(cam, &nodes, false);
                for body in &map[1..] {
                    // No record is pushed off its orbit near the buttons.
                    let slot = body.slot.expect("song map slot");
                    assert!(
                        body.rect.center().distance(cam.on_disk(slot).at) < 0.01,
                        "{w} x {h}, step {step}"
                    );
                }
                // The buttons stay clickable over a record passing behind.
                let buttons = center_buttons(cam, map[0]);
                assert!(buttons.width() >= 296.);
            }
        }
    }
    #[test]
    fn perspective_preserves_center_and_changes_depth() {
        let cam = camera();
        assert_eq!(cam.project(Vec2::ZERO, 0.).at, cam.origin);
        assert!(cam.project(Vec2::Y, 0.).gain > cam.project(-Vec2::Y, 0.).gain);
        let flat = Camera { pitch: 0., ..cam };
        assert_eq!(flat.project(Vec2::Y, 0.).gain, 1.);
    }
    #[test]
    fn zoom_keeps_cursor_fixed_and_respects_limits() {
        let mut view = Galaxy::default();
        let anchor = vec2(61., -54.);
        view.pan = vec2(-10., 23.);
        let point = anchor - view.pan;
        view.zoom_at(2., anchor);
        assert_eq!(view.pan + point * view.zoom, anchor);
        view.zoom_by(10.);
        assert_eq!(view.zoom, 4.);
        view.recenter();
        assert_eq!(view.pan, Vec2::ZERO);
    }
    #[test]
    fn track_expands_then_returns_before_end() {
        assert_eq!(expansion(0., 30.), 0.);
        assert_eq!(expansion(0.5, 30.), 1.);
        assert_eq!(expansion(0.9, 30.), 0.);
        assert_eq!(expansion(0.8, 10.), 0.);
    }
    #[test]
    fn branches_reveal_outward_and_orbit_moons_stay_local() {
        let nodes = [
            Node::default(),
            Node::default(),
            Node {
                parent: 1,
                ..Default::default()
            },
        ];
        let cam = camera();
        let direct = layout(cam, &nodes, false);
        assert_eq!(direct[2].opacity, 0.);
        let zoomed = layout(Camera { zoom: 0.5, ..cam }, &nodes, false);
        assert_eq!(zoomed[2].opacity, 1.);
        assert!(zoomed[2].world.length() > zoomed[1].world.length());
        let orbit = layout(cam, &nodes, true);
        assert!((orbit[2].world - orbit[1].world).length() < 0.35);
    }
}
