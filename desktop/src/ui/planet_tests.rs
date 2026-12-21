use super::*;
use egui::{Event, Modifiers, PointerButton, RawInput};

fn click_listen(ctx: &egui::Context, app: &mut Sonexo) {
    let mut draw = |events| {
        ctx.run(
            RawInput {
                screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(420., 820.))),
                focused: true,
                events,
                ..Default::default()
            },
            |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| app.inspector_inner(ui));
            },
        )
        .shapes
        .into_iter()
        .find_map(|shape| match shape.shape {
            egui::Shape::Text(t) if t.galley.text().ends_with("Escuchar") => {
                Some(t.pos + t.galley.size() * 0.5)
            }
            _ => None,
        })
    };
    draw(vec![]);
    let pos = draw(vec![]).expect("inspector Play button");
    draw(vec![Event::PointerMoved(pos)]);
    for pressed in [true, false] {
        draw(vec![Event::PointerButton {
            pos,
            button: PointerButton::Primary,
            pressed,
            modifiers: Modifiers::NONE,
        }]);
    }
}

fn playing_album(ctx: &egui::Context) -> (Sonexo, usize, usize, usize) {
    let mut app = Sonexo::new(ctx);
    app.en = false;
    app.db.p.saver = true;
    app.db.p.offline = false;
    app.choose_video(youtube::Source::Music);
    let old = app.db.search("Blue Velvet Thornhill")[0];
    let stale = app.db.search("The Haze Thornhill")[0];
    let target = app.db.search("The Scientist Coldplay")[0];
    for song in &mut app.db.t {
        song.cover.clear();
    }
    app.db.stat_mut(old).saved = true;
    app.db.stat_mut(target).saved = true;
    app.go(Orbit);
    app.ordered(vec![old, stale]);
    let tx = app.audio.test_player(old, youtube::Source::Music);
    tx.send((audio::Event::Started(old), 210.)).unwrap();
    app.tick(ctx);
    app.toggle_auto();
    assert_eq!(app.successor, Some(stale));
    let k = app
        .graph
        .iter()
        .position(|v| v.view == Song(target))
        .unwrap();
    app.pick_planet(k);
    assert_eq!(app.view, Orbit);
    assert_eq!(app.now, Some(old));
    assert_eq!(app.successor, Some(stale));
    (app, old, stale, target)
}

#[test]
fn planet_play_replaces_the_old_route_and_follows_the_new_song_to_the_end() {
    let ctx = egui::Context::default();
    let (mut app, old, stale, target) = playing_album(&ctx);
    let next = app.db.search("Trouble Coldplay")[0];
    click_listen(&ctx, &mut app);
    assert_eq!(app.candidate, Some(target));
    assert_eq!(app.view, Song(target));
    assert_eq!(app.now, Some(old));
    assert_eq!(app.db.stat(target).plays, 0);
    assert_eq!(app.db.stat(target).searches, 0);
    assert!(app.queue.is_empty());
    assert_eq!(app.successor, Some(next));
    let tx = app.audio.test_player(target, youtube::Source::Music);
    tx.send((audio::Event::Started(target), 266.)).unwrap();
    app.tick(&ctx);
    assert_eq!(app.successor, Some(next));
    tx.send((audio::Event::Ended(target), 0.)).unwrap();
    app.tick(&ctx);
    assert_eq!(app.candidate, Some(next));
    tx.send((audio::Event::Started(next), 270.)).unwrap();
    app.tick(&ctx);
    assert_eq!(app.view, Song(next));
    assert_eq!(app.now, Some(next));
    assert_eq!(app.db.stat(stale).plays, 0);
    assert_eq!(app.prev.last(), Some(&Song(target)));
}

#[test]
fn planet_center_play_replaces_inherited_tracks_and_keeps_manual_choices() {
    let ctx = egui::Context::default();
    let (mut app, old, stale, target) = playing_album(&ctx);
    app.toggle_auto();
    let pinned = app.db.search("Trouble Coldplay")[0];
    app.ordered(vec![old, stale, pinned]);
    app.enqueue(pinned);
    app.go(Song(target));
    assert_eq!(app.queue, [pinned, stale]);
    click_listen(&ctx, &mut app);
    assert_eq!(app.candidate, Some(target));
    assert_eq!(app.queue, [pinned]);
    assert_eq!(app.successor, Some(pinned));
    assert!(!app.auto);
}

#[test]
fn switching_playing_planets_ignores_late_events_and_does_not_pull_back_a_browsed_map() {
    let ctx = egui::Context::default();
    let (mut app, _, stale, target) = playing_album(&ctx);
    app.play_planet(app.picked);
    let first = app.audio.test_player(target, youtube::Source::Music);
    first.send((audio::Event::Started(target), 266.)).unwrap();
    app.tick(&ctx);
    let neighbor = app
        .graph
        .iter()
        .position(|v| {
            v.parent == 0
                && v.track != Some(target)
                && v.track != app.successor
                && v.track != Some(stale)
        })
        .unwrap();
    let chosen = app.graph[neighbor].track.unwrap();
    first.send((audio::Event::Ended(target), 0.)).unwrap();
    app.play_planet(neighbor);
    let second = app.audio.test_player(chosen, youtube::Source::Music);
    app.tick(&ctx);
    assert_eq!(app.view, Song(chosen));
    assert_eq!(app.candidate, Some(chosen));
    assert_ne!(app.successor, Some(target));
    assert_ne!(app.successor, Some(stale));
    app.go(Song(target));
    second.send((audio::Event::Started(chosen), 205.)).unwrap();
    app.tick(&ctx);
    assert_eq!(app.now, Some(chosen));
    assert_eq!(app.view, Song(target));
    assert_eq!(app.db.stat(chosen).plays, 1);
}

#[test]
fn pausing_a_planet_and_trying_an_unavailable_one_leave_the_album_intact() {
    let ctx = egui::Context::default();
    let (mut app, old, stale, _) = playing_album(&ctx);
    let k = app.graph.iter().position(|v| v.view == Song(old)).unwrap();
    app.play_planet(k);
    assert!(app.audio.paused);
    app.play_planet(k);
    assert!(!app.audio.paused);
    app.db.p.offline = true;
    app.play_planet(app.picked);
    assert_eq!(app.view, Orbit);
    assert_eq!(app.now, Some(old));
    assert_eq!(app.queue, [stale]);
    assert_eq!(app.successor, Some(stale));
}
