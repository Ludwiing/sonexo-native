//! Headless regression tests exercise the very same UI as the native window.
use super::*;

fn frame(ctx: &egui::Context, app: &mut Sonexo, w: f32, h: f32) {
    let output = ctx.run(
        egui::RawInput {
            screen_rect: Some(egui::Rect::from_min_size(
                egui::Pos2::ZERO,
                egui::vec2(w, h),
            )),
            focused: true,
            ..Default::default()
        },
        |c| app.render(c),
    );
    assert!(output.shapes.len() > 20);
    for mesh in ctx.tessellate(output.shapes, output.pixels_per_point) {
        assert!(mesh.clip_rect.is_finite());
        if let egui::epaint::Primitive::Mesh(m) = mesh.primitive {
            assert!(m.vertices.iter().all(|v| v.pos.is_finite()))
        }
    }
}

#[test]
fn all_panels_and_navigation_both_languages() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    app.db.p.offline = true;
    let i = app.center();
    let j = app.db.search("Coldplay Trouble")[0];
    assert_eq!(app.db.t.len(), 582);
    assert_eq!(app.graph[1].track, Some(j));
    app.toggle_mark(i, true);
    app.toggle_mark(j, false);
    app.make_list("test".into(), vec![i, j, i]);
    assert_eq!(app.db.p.lists[0].ids.len(), 2);
    app.go(Song(i));
    app.pair = [i, j];
    app.edit_track = i;
    app.list_title = "test".into();
    let map = app.snapshot();
    app.db.p.maps.push(map);
    for lang in [1, 2] {
        app.db.p.language = lang;
        for v in [
            Song(i),
            Album(i),
            Tracks(i),
            Artist(i),
            Top(i),
            Genre(0),
            Orbit,
            Playlist(0),
            Snapshot(0),
        ] {
            app.go(v);
            for (w, h) in [(950.5, 640.), (1440., 900.)] {
                frame(&ctx, &mut app, w, h)
            }
        }
        app.go(Song(i));
        for panel in [
            Options,
            Search,
            Shelf,
            Compare,
            Affinity,
            Settings,
            WebProfile,
            GoogleSetup,
            OrbitLink,
            Updates,
            Queue,
            Lyrics,
            Import,
            BringOrbit,
            Details,
            Collection,
            Media,
            Cast,
            Chart,
            Edit,
            Share,
        ] {
            app.open(panel);
            for _ in 0..2 {
                frame(&ctx, &mut app, 1140., 740.)
            }
            app.close();
        }
        app.open(Shelf);
        for k in 0..5 {
            app.library_tab = k;
            frame(&ctx, &mut app, 1300., 750.)
        }
        app.close();
    }
}

#[test]
fn search_ignores_out_of_order_responses_even_after_navigation() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    app.new_search(0, None);
    let old = app.request;
    app.query = "Radiohead".into();
    app.lookup();
    let result = app.results.clone();
    app.tx
        .send(Reply::Search(
            old,
            Ok(vec![Track {
                id: "stale".into(),
                ..Default::default()
            }]),
        ))
        .unwrap();
    app.tick(&ctx);
    assert_eq!(app.results, result);
    assert!(!app.db.ids.contains_key("stale"));
    app.choose(Song(app.results[0]));
    assert!(app.panel.is_none());
    assert_eq!(app.db.p.searches.len(), 1);
    app.travel(false);
    assert_eq!(app.db.t[app.center()].title, "The Scientist");
    app.travel(true);
    assert_eq!(app.center(), result[0])
}

#[test]
fn queue_has_priority_over_auto_and_manual_navigation_does_not_stop_music() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    let i = app.center();
    let j = app.graph[1].track.unwrap();
    app.db.p.offline = false;
    app.db.p.saver = true;
    app.now = Some(i);
    app.auto = true;
    app.db.p.different = true;
    app.plan();
    let other = app.successor.unwrap();
    assert_ne!(artist(&app.db.t[other]), artist(&app.db.t[i]));
    app.enqueue(j);
    assert_eq!(app.successor, Some(j));
    app.go(Artist(other));
    assert_eq!(app.current(), i);
    assert_eq!(app.queue.front(), Some(&j));
    app.toggle_auto();
    assert_eq!(app.successor, Some(j));
}
#[test]
fn library_roundtrip_preserves_editions_and_omits_expiring_urls() {
    let mut db = Library::new(Profile::default());
    let i = db.insert(Track {
        id: "remote:1".into(),
        artist: "Unique".into(),
        title: "Track A".into(),
        preview: "https://example.test/transient".into(),
        ..Default::default()
    });
    db.stat_mut(i).liked = true;
    db.stat_mut(i).saved = true;
    let v = serde_json::to_string(&db.snapshot()).unwrap();
    assert!(!v.contains("transient"));
    let db = Library::new(serde_json::from_str(&v).unwrap());
    assert_eq!(db.orbit().len(), 1);
    assert_eq!(db.t[db.orbit()[0]].id, "remote:1")
}
#[test]
fn shuffle_is_reversible_and_does_not_change_scores() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    let links = |a: &Sonexo| {
        a.graph
            .iter()
            .map(|v| (v.track, v.score))
            .collect::<Vec<_>>()
    };
    let normal = links(&app);
    app.shuffle();
    assert_ne!(normal, links(&app));
    app.override_rows.clear();
    app.rebuild();
    assert_eq!(normal, links(&app))
}

#[test]
fn desktop_controls_route_pointer_events_without_drilling_through_to_map() {
    use egui::{pos2, Event, Modifiers, PointerButton, RawInput, Rect, Vec2};
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    assert!(app.db.p.depth && app.db.p.round_covers && !app.db.p.neon);
    assert!(!app.inspect && !app.player_closed);
    let step = |app: &mut Sonexo, events: Vec<Event>| {
        let _output = ctx.run(
            RawInput {
                screen_rect: Some(Rect::from_min_size(
                    egui::Pos2::ZERO,
                    Vec2::new(1364., 936.),
                )),
                focused: true,
                events,
                ..Default::default()
            },
            |ctx| app.render(ctx),
        );
    };
    let click = |app: &mut Sonexo, x: f32, y: f32| {
        let pos = pos2(x, y);
        step(app, vec![]);
        step(app, vec![Event::PointerMoved(pos)]);
        for pressed in [true, false] {
            step(
                app,
                vec![Event::PointerButton {
                    pos,
                    button: PointerButton::Primary,
                    pressed,
                    modifiers: Modifiers::NONE,
                }],
            );
        }
        step(app, vec![Event::PointerGone]);
    };
    let original = app.view;
    click(&mut app, 1173., 29.);
    assert!(!app.db.p.depth);
    click(&mut app, 1173., 29.);
    assert!(app.db.p.depth);
    click(&mut app, 925., 29.);
    assert_eq!(app.panel, Some(Search));
    app.close();
    click(&mut app, 1208., 892.);
    assert_eq!(app.panel, Some(Compare));
    assert_eq!(app.pair, [app.center(), app.graph[1].track.unwrap()]);
    app.close();
    click(&mut app, 842., 519.);
    assert!(app.db.stat(app.center()).saved);
    click(&mut app, 712., 370.);
    assert!(app.db.stat(app.center()).liked);
    assert_eq!(app.panel, None);
    click(&mut app, 1003., 830.);
    assert!(app.player_closed);
    assert_eq!(app.view, original);
    assert!(app.prev.is_empty());
    click(&mut app, 1321., 29.);
    assert_eq!(app.panel, Some(Options));
    app.close();
    step(&mut app, vec![]);
    click(&mut app, 1118., 29.);
    assert_eq!(app.view, Orbit);
    assert!(app.panel.is_none());
    click(&mut app, 36., 88.);
    assert!(app.galaxy.orbit_paused);
    for speed in [1.5, 2., 0.5, 1.] {
        click(&mut app, 78., 88.);
        assert_eq!(app.galaxy.orbit_speed, speed);
        assert!(app.galaxy.orbit_paused);
    }
    click(&mut app, 36., 88.);
    assert!(!app.galaxy.orbit_paused);
    // On wide displays the mode tabs precede the affinity controls.
    let base = app.graph.len();
    app.galaxy.zoom = 0.33;
    step(&mut app, vec![]);
    assert!(app.graph.len() > base);
    let expanded = app.graph.len();
    step(&mut app, vec![]);
    assert_eq!(app.graph.len(), expanded);
    click(&mut app, 529., 29.);
    assert_eq!(app.orbit_mode, 1);
    assert!(app.layers.is_none());
    click(&mut app, 631., 29.);
    assert_eq!(app.orbit_mode, 0);
    assert_eq!(app.graph.len(), base);
    click(&mut app, 969., 88.);
    assert_eq!(app.view, original);
}

#[test]
fn web_orbit_paste_review_and_confirm_through_native_ui() {
    use egui::{Event, Modifiers, PointerButton, RawInput, Rect, Vec2};
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    app.en = false;
    app.db.p.language = 1;
    app.db.p.offline = true;
    let raw = r#"<!doctype html><html><body>
        <script>const unrelated='dummy-not-profile-data';</script>
        <div class="libraryPanel orbitList">
        <div class="libraryRow"><button data-orbit-play="0"><span>
        <b>1. The Scientist</b><small>Coldplay</small><small>Guardada · 27 escuchas · 4 búsquedas</small>
        </span></button><button data-orbit-like="0" aria-pressed="true"></button></div>
        <div class="libraryRow"><button data-orbit-play="1"><span>
        <b>2. Ejemplo</b><small>Artista ficticio</small><small>21 escuchas · 1 búsqueda</small>
        </span></button><button data-orbit-like="1" aria-pressed="false"></button></div>
        </div></body></html>"#;
    let frame = |app: &mut Sonexo, events: Vec<Event>| {
        let output = ctx.run(
            RawInput {
                screen_rect: Some(Rect::from_min_size(
                    egui::Pos2::ZERO,
                    Vec2::new(1364., 936.),
                )),
                events,
                focused: true,
                ..Default::default()
            },
            |cx| app.render(cx),
        );
        output.shapes.into_iter().find_map(|s| match s.shape {
            egui::Shape::Text(t) if t.galley.text().contains("Añadir a mi órbita") => {
                Some(t.pos + t.galley.size() * 0.5)
            }
            _ => None,
        })
    };
    for attempt in 0..2 {
        app.open(BringOrbit);
        frame(&mut app, vec![]);
        frame(&mut app, vec![Event::Paste(raw.into())]);
        for _ in 0..4 {
            frame(&mut app, vec![]);
        }
        let pos = frame(&mut app, vec![]).expect("Review before import");
        assert_eq!(app.db.orbit().len(), attempt * 2);
        frame(&mut app, vec![Event::PointerMoved(pos)]);
        for pressed in [true, false] {
            frame(
                &mut app,
                vec![Event::PointerButton {
                    pos,
                    pressed,
                    button: PointerButton::Primary,
                    modifiers: Modifiers::NONE,
                }],
            );
        }
        frame(&mut app, vec![Event::PointerGone]);
        assert_eq!(app.view, Orbit);
        assert_eq!(app.panel, None);
        assert_eq!(app.group_count, 2);
        assert!(app.orbit_lookup.eligible.is_empty());
    }
    let p = app.db.snapshot();
    assert!(!serde_json::to_string(&p)
        .unwrap()
        .contains("dummy-not-profile-data"));
    let db = Library::new(p);
    let i = db.search("The Scientist Coldplay")[0];
    let a = db.stat(i);
    assert!(a.liked && a.saved);
    assert_eq!((a.plays, a.searches), (27, 4));
    let b = db.stat(db.search("Artista ficticio")[0]);
    assert_eq!((b.plays, b.searches), (21, 1));
    assert!(!b.liked && !b.saved);
    assert_eq!(db.orbit().len(), 2);
}

#[test]
fn orbit_links_are_local_to_each_page_and_exclude_history_only_songs() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    for i in 0..28 {
        app.toggle_mark(i, true);
    }
    app.db.stat_mut(35).plays = 50;
    app.go(Orbit);
    assert_eq!(app.group_count, 29);
    assert!(!app.galaxy.bonds.is_empty());
    for page in 0..2 {
        app.page = page;
        app.rebuild();
        let mut degrees = vec![0; app.graph.len()];
        for &(a, b, score) in &app.galaxy.bonds {
            assert!(a < b && a > 0 && (0.0..=1.0).contains(&score));
            for idx in [a, b] {
                assert_eq!(app.graph[idx].parent, 0);
                assert_ne!(app.graph[idx].track, Some(35));
                degrees[idx] += 1;
                assert!(degrees[idx] <= 2);
            }
        }
        assert_eq!(app.galaxy.bonds, app.second.bonds);
        // Hovering a planet shows every pair above the threshold, which
        // includes the capped bonds of the overview.
        assert!(app.galaxy.focus_bonds.len() >= app.galaxy.bonds.len());
        assert!(app
            .galaxy
            .bonds
            .iter()
            .all(|b| app.galaxy.focus_bonds.contains(b)));
        assert!(app.galaxy.focus_bonds.windows(2).all(|w| w[0].2 >= w[1].2));
        assert_eq!(app.galaxy.focus_bonds, app.second.focus_bonds);
    }
    app.go(Song(0));
    assert!(app.galaxy.bonds.is_empty());
    assert!(app.galaxy.focus_bonds.is_empty());
}

#[test]
fn demo_orbit_uses_catalog_without_changing_personal_orbit() {
    let ctx = egui::Context::default();
    let mut app = Sonexo::new(&ctx);
    app.toggle_mark(101, true);
    let snapshot = serde_json::to_value(app.db.snapshot()).unwrap();
    app.go(DemoOrbit);
    assert!(app.is_orbit());
    assert_eq!(app.group_count, 8);
    assert!(app.graph.iter().any(|n| n.parent > 0));
    assert_eq!(
        app.db.group(DemoOrbit),
        vec![0, 35, 60, 105, 278, 317, 338, 389]
    );
    frame(&ctx, &mut app, 1364., 936.);
    assert_eq!(app.db.group(Orbit), vec![101]);
    assert_eq!(serde_json::to_value(app.db.snapshot()).unwrap(), snapshot);
}
