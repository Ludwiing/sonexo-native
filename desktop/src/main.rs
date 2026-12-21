#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
mod affinity;
mod audio;
mod browser;
mod catalog;
mod connect;
mod enrich;
mod events;
mod galaxy;
mod github;
mod google;
#[cfg(test)]
mod integration;
mod library;
mod lyrics;
mod migration;
mod model;
mod network;
mod panels;
mod personal;
mod profiles;
mod services;
mod share;
mod sync_model;
mod tv;
mod ui;
mod update;
mod vault;
mod video_help;
mod visit;
mod web_link;
mod web_orbit;
mod youtube;
use eframe::egui;
use galaxy::{Galaxy, Node};
use library::{album_key, artist, fold, random, recent, Library, List, Profile};
use model::Track;
use network::{Vertex, View, View::*};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc,
    },
    time::{Duration, Instant},
};

#[derive(Debug, PartialEq, Clone, Copy)]
enum Panel {
    Options,
    Search,
    Shelf,
    Compare,
    Affinity,
    Settings,
    WebProfile,
    GitHub,
    GoogleSetup,
    OrbitLink,
    Updates,
    Queue,
    Lyrics,
    Share,
    Import,
    BringOrbit,
    Details,
    Collection,
    Media,
    Cast,
    Chart,
    Edit,
    Help,
}
use Panel::*;
enum Reply {
    AccountOpened(bool),
    YouTubeAccount(bool),
    Hydrate(usize, Box<Result<Track, String>>),
    Cover(String, Result<image::RgbaImage, String>),
    Search(u64, Result<Vec<Track>, String>),
    Expand(View, Result<Vec<Track>, String>),
    Preview(usize, Result<String, String>),
    Lyrics(usize, Result<lyrics::Lyrics, String>),
    Playlist(Result<(Vec<Track>, bool), String>),
    Chart(Result<(Vec<Track>, String), String>),
    Video(usize, Result<String, String>),
    Map(Result<share::Map, String>),
    Export(Result<String, String>),
    Link(Result<(String, bool), String>),
}

struct Sonexo {
    db: Library,
    updater: update::Updater,
    vault: Option<vault::Vault>,
    passphrase: String,
    copy_profile: bool,
    related: HashMap<usize, Vec<usize>>,
    en: bool,
    os_en: bool,
    protect: bool,
    dirty: bool,
    last_save: Instant,
    view: View,
    graph: Vec<Vertex>,
    // Index of the first exploratory vertex, then its and its successors' layers.
    // Dropped with the graph so a different view can never reuse stale parent IDs.
    layers: Option<(usize, Vec<u8>)>,
    page: usize,
    group_count: usize,
    orbit_lookup: migration::Lookup,
    prev: Vec<View>,
    forward: Vec<View>,
    picked: usize,
    inspect: bool,
    player_closed: bool,
    orbit_mode: usize,
    github: github::Link,
    google: google::Link,
    web_link: web_link::Link,
    orbit_import: migration::Preview,
    orbit_share: share::OrbitShare,
    override_rows: Vec<usize>,
    seen: Vec<usize>,
    rng: u64,
    galaxy: Galaxy,
    panel: Option<Panel>,
    back_panel: Vec<Panel>,
    query: String,
    search_mode: usize,
    // Opening a result is navigation. Only Play commits its playback route.
    search_target: Option<usize>,
    focus: bool,
    compare_slot: Option<usize>,
    remote_after: Option<Instant>,
    request: u64,
    searching: bool,
    remote_error: String,
    results: Vec<usize>,
    pair: [usize; 2],
    compare_mode: usize,
    edit: [String; 2],
    edit_track: usize,
    weights: affinity::Weights,
    lang: u8,
    library_tab: usize,
    /// "Create from recently played": title and number of songs.
    journey: (String, usize),
    filter: String,
    collection: View,
    list_title: String,
    input: String,
    video_input: String,
    palette: usize,
    clip: Option<PathBuf>,
    offset: f32,
    progress: Arc<AtomicUsize>,
    exporting: bool,
    link: String,
    tv: tv::Tv,
    pin: String,
    mirror: bool,
    second: Galaxy,
    tx: mpsc::Sender<Reply>,
    rx: mpsc::Receiver<Reply>,
    textures: HashMap<String, egui::TextureHandle>,
    pixels: HashMap<String, image::RgbaImage>,
    loading: HashSet<String>,
    missed: HashMap<String, Instant>,
    fetching: HashSet<usize>,
    lyrics: HashMap<usize, Result<lyrics::Lyrics, String>>,
    lyric_wait: HashSet<usize>,
    expanded: HashSet<View>,
    busy: HashSet<View>,
    lyric_due: Option<Instant>,
    lyric_targets: VecDeque<usize>,
    audio: audio::Audio,
    candidate: Option<usize>,
    music_backup: Option<events::Backup>,
    video_issue: Option<(usize, String)>,
    video_follow: Option<(usize, View)>,
    /// The YouTube song ended and the queued one is loading: the merge is
    /// complete, as on sonexo.app, until the next song starts.
    song_ended: bool,
    preview_hold: Option<usize>,
    preview_retry: Option<Instant>,
    preview_error: String,
    now: Option<usize>,
    queue: VecDeque<usize>,
    // Entries inherited from Play All, excluding explicit Play Next choices.
    ordered_tracks: HashSet<usize>,
    played: Vec<usize>,
    visited: HashSet<String>,
    auto: bool,
    successor: Option<usize>,
    spotify: bool,
    failures: u8,
    toast: Option<(String, Instant)>,
}

impl Sonexo {
    fn new(ctx: &egui::Context) -> Self {
        ui::install(ctx);
        let saved = if cfg!(test) {
            Ok(Profile::default())
        } else {
            Profile::load()
        };
        let mut app = Self::with_profile(saved, None);
        if !cfg!(test) {
            app.updater = update::Updater::local();
        }
        app
    }
    fn with_profile(saved: Result<Profile, String>, vault: Option<vault::Vault>) -> Self {
        let protect = saved.is_err();
        let mut db = Library::new(saved.unwrap_or_default());
        let os_en = sys_locale::get_locale().is_some_and(|s| s.to_lowercase().starts_with("en"));
        let en = db.p.language == 2 || (db.p.language == 0 && os_en);
        let mut rng = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos() as u64;
        let mut i = db.home(&mut rng);
        // CLI search is local and never starts playback.
        if let Some(q) = std::env::args().nth(1).filter(|q| !q.starts_with('-')) {
            if let Some(&j) = db.search(&q).first() {
                i = j
            }
        }
        if cfg!(test) {
            i = db.search("The Scientist Coldplay")[0];
            db.p.offline = true;
        }
        let mut audio = audio::Audio::default();
        audio.set_volume(db.p.volume);
        let (tx, rx) = mpsc::channel();
        let view = Song(i);
        let mut app = Self {
            updater: Default::default(),
            vault,
            passphrase: String::new(),
            copy_profile: false,
            related: HashMap::new(),
            weights: db.p.weights,
            lang: db.p.lang,
            db,
            en,
            os_en,
            protect,
            dirty: true,
            last_save: Instant::now(),
            view,
            graph: vec![],
            layers: None,
            page: 0,
            group_count: 0,
            orbit_lookup: Default::default(),
            prev: vec![],
            forward: vec![],
            picked: 0,
            inspect: false,
            player_closed: false,
            orbit_mode: 0,
            github: Default::default(),
            google: Default::default(),
            web_link: Default::default(),
            orbit_import: Default::default(),
            orbit_share: Default::default(),
            override_rows: vec![],
            seen: vec![],
            rng,
            galaxy: Default::default(),
            panel: None,
            back_panel: vec![],
            query: String::new(),
            search_mode: 0,
            search_target: None,
            focus: false,
            compare_slot: None,
            remote_after: None,
            request: 0,
            searching: false,
            remote_error: String::new(),
            results: vec![],
            pair: [i, i],
            compare_mode: 0,
            edit: Default::default(),
            edit_track: i,
            library_tab: 0,
            journey: (String::new(), 10),
            filter: String::new(),
            collection: view,
            list_title: String::new(),
            input: String::new(),
            video_input: String::new(),
            palette: 0,
            clip: None,
            offset: 0.,
            progress: Arc::new(AtomicUsize::new(0)),
            exporting: false,
            link: String::new(),
            tv: Default::default(),
            pin: String::new(),
            mirror: false,
            second: Default::default(),
            tx,
            rx,
            textures: HashMap::new(),
            pixels: HashMap::new(),
            loading: HashSet::new(),
            missed: HashMap::new(),
            fetching: HashSet::new(),
            lyrics: HashMap::new(),
            lyric_wait: HashSet::new(),
            expanded: HashSet::new(),
            busy: HashSet::new(),
            lyric_due: Some(Instant::now() + Duration::from_secs(2)),
            lyric_targets: VecDeque::new(),
            audio,
            candidate: None,
            music_backup: None,
            video_issue: None,
            video_follow: None,
            song_ended: false,
            preview_hold: None,
            preview_retry: None,
            preview_error: String::new(),
            now: None,
            queue: VecDeque::new(),
            ordered_tracks: HashSet::new(),
            played: vec![],
            visited: HashSet::new(),
            auto: false,
            successor: None,
            spotify: false,
            failures: 0,
            toast: None,
        };
        app.rebuild();
        if protect {
            app.note("library.json · Error de lectura / Read error. Solo lectura / Read only.")
        }
        if !app.db.p.saver && !app.db.p.offline {
            app.job(|| Reply::Chart(services::chart()));
            app.hydrate(i);
        }
        app
    }
    fn tr(&self, es: &'static str, en: &'static str) -> &'static str {
        if self.en {
            en
        } else {
            es
        }
    }
    fn note(&mut self, s: impl Into<String>) {
        self.toast = Some((s.into(), Instant::now()))
    }
    fn center(&self) -> usize {
        self.graph[0]
            .track
            .or_else(|| self.graph.iter().find_map(|n| n.track))
            .or(self.now)
            .unwrap_or(0)
    }
    fn selected(&self) -> usize {
        self.graph[self.picked]
            .track
            .unwrap_or_else(|| self.center())
    }
    fn current(&self) -> usize {
        self.candidate
            .or(self.audio.current)
            .or(self.preview_hold)
            .or_else(|| self.video_issue.as_ref().map(|(track, _)| *track))
            .or(self.now)
            .unwrap_or_else(|| self.center())
    }
    fn rebuild(&mut self) {
        self.layers = None;
        if self.view == Orbit && self.orbit_mode != 0 {
            let groups = self.db.personal_groups(self.orbit_mode);
            self.group_count = groups.len();
            self.page = self.page.min(self.group_count.saturating_sub(1) / 24);
            self.graph = vec![Vertex::new(&self.db, Orbit)];
            self.graph
                .extend(groups.into_iter().skip(self.page * 24).take(24));
            self.galaxy.bonds.clear();
            self.second.bonds.clear();
            self.galaxy.focus_bonds.clear();
            self.second.focus_bonds.clear();
            self.picked = 0;
            return;
        }
        self.group_count = if self.is_orbit() || matches!(self.view, Tracks(_) | Top(_)) {
            self.db.group(self.view).len()
        } else {
            0
        };
        self.page = self.page.min(self.group_count.saturating_sub(1) / 24);
        self.graph = self.db.graph(self.view, &self.override_rows, self.page);
        // Provider suggestions without measurable evidence never receive invented scores.
        if let Song(i) = self.view {
            if self.graph.len() == 1 && self.db.p.weights == affinity::PRESETS[0] {
                if let Some(items) = self.related.get(&i) {
                    let mut seen = HashSet::from([affinity::recording_key(&self.db.t[i])]);
                    for &j in items {
                        if !affinity::allows(
                            &self.db.t[i],
                            &self.db.t[j],
                            self.db.p.lang,
                            self.db.p.different,
                        ) || !seen.insert(affinity::recording_key(&self.db.t[j]))
                        {
                            continue;
                        }
                        self.graph.push(Vertex::new(&self.db, Song(j)));
                        if self.graph.len() == 9 {
                            break;
                        }
                    }
                }
            }
        }
        self.galaxy.bonds.clear();
        self.galaxy.focus_bonds.clear();
        if self.is_orbit() {
            let pairs = self.db.orbit_pairs(&self.graph, self.view != Orbit);
            self.galaxy.bonds = network::cap_bonds(pairs.clone(), self.graph.len());
            self.galaxy.focus_bonds = pairs;
        }
        self.second.bonds.clone_from(&self.galaxy.bonds);
        self.second.focus_bonds.clone_from(&self.galaxy.focus_bonds);
        self.picked = 0;
    }
    fn change(&mut self, v: View) {
        self.search_target = None;
        self.inspect = false;
        self.close();
        self.view = v;
        // Navigating elsewhere while landing must not leave a stale return
        // animation attached to the next map.
        self.galaxy.stop_return();
        self.second.stop_return();
        let visit = self.visiting_map();
        self.galaxy.visit(visit);
        self.second.visit(visit);
        self.lyric_due = Some(Instant::now() + Duration::from_millis(1200));
        self.lyric_targets.clear();
        self.page = 0;
        self.seen.clear();
        self.override_rows.clear();
        self.rebuild();
        self.galaxy.navigate();
        if let Album(i) | Tracks(i) = v {
            if self.db.t[i].external && self.db.album(i).len() < 3 {
                self.expand(v, i, true)
            }
        }
        if let Song(i) = v {
            self.hydrate(i);
            if !self.db.p.saver && self.graph.len() < 5 {
                self.expand(v, i, false)
            }
        }
    }
    fn go(&mut self, v: View) {
        if v == Orbit && self.view != Orbit {
            self.orbit_mode = 0;
        }
        if v != self.view {
            self.prev.push(self.view);
            if self.prev.len() > 100 {
                self.prev.remove(0);
            }
            self.forward.clear();
        }
        self.change(v)
    }
    /// Keep navigation consistent after a playlist or galaxy was removed at
    /// `removed`, or after synchronization replaced the collections.
    fn collections_changed(&mut self, removed: Option<View>) {
        let shift = |v: View| -> Option<View> {
            match (removed, v) {
                (Some(Playlist(r)), Playlist(k)) if k == r => None,
                (Some(Playlist(r)), Playlist(k)) if k > r => Some(Playlist(k - 1)),
                (Some(Snapshot(r)), Snapshot(k)) if k == r => None,
                (Some(Snapshot(r)), Snapshot(k)) if k > r => Some(Snapshot(k - 1)),
                _ => Some(v),
            }
        };
        let (lists, maps) = (self.db.p.lists.len(), self.db.p.maps.len());
        let valid = |v: &View| match v {
            Playlist(k) => *k < lists,
            Snapshot(k) => *k < maps,
            _ => true,
        };
        self.prev = self
            .prev
            .drain(..)
            .filter_map(shift)
            .filter(valid)
            .collect();
        self.forward = self
            .forward
            .drain(..)
            .filter_map(shift)
            .filter(valid)
            .collect();
        match shift(self.view).filter(valid) {
            Some(v) if v == self.view => {}
            Some(v) => self.view = v,
            None => {
                let i = self.now.unwrap_or(0).min(self.db.t.len().saturating_sub(1));
                self.view = Song(i);
                self.change(Song(i));
            }
        }
    }
    fn remove_list(&mut self, k: usize) {
        if k < self.db.p.lists.len() {
            self.db.p.lists.remove(k);
            self.dirty = true;
            self.collections_changed(Some(Playlist(k)));
            self.rebuild();
        }
    }
    fn remove_map(&mut self, k: usize) {
        if k < self.db.p.maps.len() {
            self.db.p.maps.remove(k);
            self.dirty = true;
            self.collections_changed(Some(Snapshot(k)));
            self.rebuild();
        }
    }
    fn travel(&mut self, forward: bool) {
        let v = if forward {
            self.forward.pop()
        } else {
            self.prev.pop()
        };
        if let Some(v) = v {
            if forward {
                self.prev.push(self.view)
            } else {
                self.forward.push(self.view)
            }
            self.change(v)
        }
    }
    fn home(&mut self) {
        let i = self.db.home(&mut self.rng);
        self.dirty = true;
        self.go(Song(i))
    }
    fn shuffle(&mut self) {
        if let Song(i) = self.view {
            self.seen.extend(
                self.graph
                    .iter()
                    .skip(1)
                    .filter(|n| n.parent == 0)
                    .filter_map(|n| n.track),
            );
            self.override_rows = affinity::shuffle(
                &self.db.t,
                &self.db.ranked(i, 96),
                &self.seen,
                8,
                &mut self.rng,
            );
            self.rebuild()
        }
    }
    fn toggle_mark(&mut self, i: usize, heart: bool) {
        let a = self.db.stat_mut(i);
        if heart {
            a.liked = !a.liked
        } else {
            a.saved = !a.saved
        }
        self.dirty = true;
        if self.view == Orbit {
            self.rebuild()
        }
    }
    fn open(&mut self, p: Panel) {
        if let Some(last) = self.panel {
            if p != last {
                if last == GitHub {
                    self.github.cancel();
                }
                if matches!(last, WebProfile | GoogleSetup | OrbitLink) {
                    self.web_link.cancel();
                    self.google.cancel();
                }
                self.back_panel.push(last)
            }
        }
        self.panel = Some(p);
        match p {
            Affinity => {
                self.weights = self.db.p.weights;
                self.lang = self.db.p.lang;
            }
            Media => self.video_input = self.db.t[self.selected()].youtube.clone(),
            Lyrics => self.get_lyrics(self.edit_track),
            Share => {
                self.orbit_share = Default::default();
                self.clip = None;
                self.offset = 0.;
                self.list_title = self.graph[0].text(&self.db, self.en).0;
                self.link.clear();
                self.palette = usize::from(self.is_orbit())
            }
            _ => {}
        }
    }
    fn close(&mut self) {
        self.github.cancel();
        self.web_link.cancel();
        self.google.cancel();
        self.orbit_import = Default::default();
        self.orbit_share = Default::default();
        self.panel = None;
        self.passphrase.clear();
        self.back_panel.clear();
        self.compare_slot = None;
        self.remote_after = None;
        self.request += 1
    }
    fn back(&mut self) {
        if self.panel == Some(GitHub) {
            self.github.cancel();
        }
        if matches!(self.panel, Some(WebProfile | GoogleSetup | OrbitLink)) {
            self.web_link.cancel();
            self.google.cancel();
        }
        if self.panel == Some(BringOrbit) {
            self.orbit_import = Default::default();
        }
        if self.panel == Some(Share) {
            self.orbit_share = Default::default();
        }
        if self.panel == Some(Search) {
            self.compare_slot = None;
            self.remote_after = None;
            self.request += 1
        }
        self.passphrase.clear();
        self.panel = self.back_panel.pop()
    }
    fn new_search(&mut self, mode: usize, slot: Option<usize>) {
        self.search_mode = mode;
        self.compare_slot = slot;
        self.query.clear();
        self.focus = true;
        self.open(Search);
        self.lookup()
    }
    fn choose(&mut self, v: View) {
        if let Some(i) = Vertex::new(&self.db, v).track {
            let id = self.db.t[i].id.clone();
            recent(&mut self.db.p.searches, &id, 10);
            let a = self.db.stat_mut(i);
            a.searches = a.searches.saturating_add(1);
            self.dirty = true;
            if let Some(k) = self.compare_slot {
                self.pair[k] = i;
                self.back();
                return;
            }
        }
        // Travel to another map through a black hole while the music plays.
        if v != self.view && matches!(v, Song(_) | Album(_)) {
            self.galaxy.jump(galaxy::Trip::Song);
        }
        self.go(v);
        if let Song(i) = v {
            self.search_target = Some(i);
        }
    }
    fn compare(&mut self, i: usize, j: usize) {
        self.pair = [i, j];
        self.compare_mode = match self.view {
            Album(_) => 1,
            Artist(_) => 2,
            _ => 0,
        };
        self.open(Compare);
        if !self.db.p.saver && self.compare_mode == 0 {
            self.get_lyrics(i);
            self.get_lyrics(j)
        }
    }
    fn show_group(&mut self, v: View) {
        self.collection = v;
        if let Genre(g) = v {
            if !self.db.p.saver {
                self.expand(v, g, false)
            }
        }
        if let Album(i) | Tracks(i) = v {
            if self.db.album(i).len() < 3 && !self.db.p.saver {
                self.expand(v, i, true);
            }
        }
        self.filter.clear();
        self.open(Collection)
    }
    fn make_list(&mut self, name: String, items: Vec<usize>) {
        let items = self.db.unique(items);
        if items.is_empty() {
            self.note(self.tr("Sin canciones disponibles", "No songs available"));
            return;
        }
        let k = self.db.p.lists.len();
        self.db.p.lists.push(List {
            name,
            ids: self.db.ids_of(&items),
        });
        self.dirty = true;
        self.go(Playlist(k));
        self.show_group(Playlist(k))
    }
    fn is_orbit(&self) -> bool {
        matches!(self.view, Orbit | DemoOrbit | Playlist(_)) || self.visiting_map().is_some()
    }
    fn snapshot(&self) -> share::Map {
        if let Snapshot(k) = self.view {
            if !self.db.p.maps[k].orbit {
                let mut map = self.db.p.maps[k].clone();
                map.name = self.list_title.clone();
                return map;
            }
        }
        let orbit = self.is_orbit();
        let entries: Vec<_> = if orbit {
            self.db
                .group(self.view)
                .into_iter()
                .map(|i| (i, 0.))
                .collect()
        } else {
            self.graph
                .iter()
                .filter(|n| n.parent == 0)
                .filter_map(|n| n.track.map(|i| (i, n.score.unwrap_or(0.))))
                .take(9)
                .collect()
        };
        let (tracks, scores) = entries
            .into_iter()
            .map(|(i, s)| {
                let mut t = self.db.t[i].clone();
                t.preview.clear();
                (t, s)
            })
            .unzip();
        share::Map {
            evidence: Vec::new(),
            name: self.list_title.clone(),
            orbit,
            tracks,
            scores,
            weights: self.db.p.weights,
        }
    }
    fn open_map(&mut self, k: usize) {
        let m = self.db.p.maps[k].clone();
        for t in m.tracks {
            self.db.insert(t);
        }
        // A map describes its creator's choices, not a change in our settings.
        self.dirty = true;
        self.go(Snapshot(k));
        self.plan()
    }
    fn save(&mut self) {
        if self.dirty && !self.protect && !cfg!(test) {
            let snapshot = self.db.snapshot();
            let result = match self.vault.as_mut() {
                Some(vault) => vault.write(&snapshot),
                None => snapshot.store().map_err(|e| e.to_string()),
            };
            if let Err(e) = result {
                self.note(e)
            } else {
                self.dirty = false
            }
        }
        self.last_save = Instant::now()
    }
}
impl eframe::App for Sonexo {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.render(ctx);
        #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
        self.audio
            // The lyrics leave the player uncovered, so it stays shown and plays.
            .place_video(
                _frame,
                (self.panel.is_none() || self.panel == Some(Lyrics)) && !self.player_closed,
            );
    }
    fn on_exit(&mut self, _: Option<&eframe::glow::Context>) {
        self.save();
        self.tv.disconnect()
    }
}
fn main() -> eframe::Result {
    #[cfg(target_os = "linux")]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--sonexo-player-check"))
    {
        video_help::probe();
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    if std::env::args_os()
        .nth(1)
        .is_some_and(|s| s == "--sonexo-youtube")
    {
        if let Err(err) = youtube::widget() {
            eprintln!("Sonexo player: {err}");
            std::process::exit(1);
        }
        return Ok(());
    }
    if std::env::args_os().any(|s| s == "--self-test") {
        if std::env::args_os()
            .filter_map(|s| s.into_string().ok())
            .any(|s| {
                s.strip_prefix("--expect-version=")
                    .is_some_and(|v| v != env!("CARGO_PKG_VERSION"))
            })
        {
            std::process::exit(2)
        }
        let db = Library::new(Profile::default());
        let a = db.search("Coldplay The Scientist")[0];
        let b = db.search("Coldplay Trouble")[0];
        let m = db.measure(Song(a), a, b);
        let map = db.graph(Song(a), &[], 0);
        assert!(
            (m.score - 86.41).abs() < 0.02
                && m.mass == 273
                && map[1].track == Some(b)
                && db.t.len() == 582
        );
        println!("Sonexo Native {} | {} tracks | {} genres | The Scientist / Trouble = {:.2}% | {} nodes | OK",
            env!("CARGO_PKG_VERSION"),db.t.len(),db.genres.len(),m.score,map.len());
        return Ok(());
    }
    update::install::remember();
    let native = eframe::NativeOptions {
        run_and_return: true,
        // GTK3 video uses a real child surface. Prefer XWayland on mixed
        // desktops. Keep native Wayland when no X server is available.
        #[cfg(target_os = "linux")]
        event_loop_builder: Some(Box::new(|builder| {
            use winit::platform::x11::EventLoopBuilderExtX11;
            if std::env::var_os("DISPLAY").is_some_and(|s| !s.is_empty())
                && std::env::var_os("SONEXO_NATIVE_WAYLAND").is_none()
            {
                builder.with_x11();
            }
        })),
        viewport: egui::ViewportBuilder::default()
            .with_app_id("io.github.ludwiing.sonexo-native")
            .with_inner_size([1420., 880.])
            .with_min_inner_size([840., 460.])
            .with_icon(ui::icon()),
        ..Default::default()
    };
    eframe::run_native(
        if cfg!(feature = "isolated-preview") {
            "Sonexo  ·  Native  ·  Preview"
        } else {
            "Sonexo  ·  Native"
        },
        native,
        Box::new(|cc| Ok(Box::new(Sonexo::new(&cc.egui_ctx)))),
    )?;
    update::finish();
    Ok(())
}
