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

// A search result from outside the bundled catalog. The store identifies the
// broad genre only, with no BPM, chord analysis or independent style tags.
fn summoning() -> Track {
    services::parse_song(&serde_json::json!({
        "kind":"song", "artistName":"Sleep Token", "trackName":"The Summoning",
        "collectionName":"Take Me Back To Eden", "trackId":1669568232_u64,
        "collectionId":1669567703_u64, "trackTimeMillis":395716,
        "releaseDate":"2023-01-06T12:00:00Z", "primaryGenreName":"Metal"
    }))
    .unwrap()
}

#[test]
fn imported_metal_keeps_its_planets_and_advances_on_both_youtube_players() {
    for source in [youtube::Source::YouTube, youtube::Source::Music] {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.saver = true;
        app.db.p.offline = false;
        app.db.p.youtube_continue = true;
        app.db.p.different = true;
        app.choose_video(source);
        for track in &mut app.db.t {
            track.cover.clear();
        }
        let i = app.db.insert(summoning());
        app.choose(Song(i));
        app.manual(i);
        let tx = app.audio.test_player(i, source);
        tx.send((audio::Event::Started(i), 396.)).unwrap();
        app.tick(&ctx);
        assert!(app.auto && app.view == Song(i));
        let direct: Vec<_> = app.graph.iter().skip(1).filter(|n| n.parent == 0).collect();
        assert!(!direct.is_empty(), "no planets, next = {:?}", app.successor);
        let next = app
            .successor
            .expect("must have a successor before playback ends");
        assert!(direct.iter().any(|n| n.track == Some(next)));
        for node in direct {
            let b = &app.db.t[node.track.unwrap()];
            assert_ne!(b.artist, "Sleep Token");
            assert!(b.genres.iter().any(|g| g.contains("metal")));
            assert!(node.score.is_none() && !node.gold);
        }
        tx.send((audio::Event::Ended(i), 0.)).unwrap();
        app.tick(&ctx);
        assert_eq!(app.candidate, Some(next));
        let tx = app.audio.test_player(next, source);
        tx.send((audio::Event::Started(next), 240.)).unwrap();
        app.tick(&ctx);
        assert_eq!(app.now, Some(next));
        assert_eq!(app.view, Song(next));
        assert!(app.auto && app.successor.is_some());
    }
}

#[test]
fn imported_metal_respects_language_history_and_manual_play_next() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    app.db.p.saver = true;
    app.db.p.offline = false;
    let i = app.db.insert(summoning());
    let same = app.db.insert(Track {
        id: "same-band".into(),
        apple: Default::default(),
        title: "Another track".into(),
        ..summoning()
    });
    app.go(Song(i));
    app.now = Some(i);
    app.audio.current = Some(i);
    app.auto = true;
    app.db.p.different = false;
    app.refresh_affinity();
    assert!(app.graph.iter().any(|n| n.track == Some(same)));
    app.db.p.different = true;
    app.refresh_affinity();
    assert!(app.graph.iter().all(|n| n.track != Some(same)));
    let next = app.successor.unwrap();
    app.visited.insert(affinity::recording_key(&app.db.t[next]));
    app.plan();
    assert_ne!(app.successor.unwrap(), next);
    // Same-language mode excludes candidates when the seed language is unknown.
    app.db.p.lang = 1;
    app.refresh_affinity();
    assert_eq!(app.successor, None);
    app.enqueue(same);
    assert_eq!(app.successor, Some(same));
}
