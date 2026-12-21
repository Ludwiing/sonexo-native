//! Background work posts values only. Navigation and audio commits happen on the UI thread.
use super::*;
mod affinity_loop;

#[derive(PartialEq)]
enum PlayAction {
    Start,
    Resume,
    Planet,
}

// Leave space for the player, search results and profile artwork.
const COVER_LIMIT: usize = 150;
const MAP_COVERS: usize = COVER_LIMIT - 25;

/// Fallback state belongs to one selection, never to the preferred source.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Backup {
    Local(usize),
    Preview(usize),
}

/// Affinity Loop moves past a song that Spotify cannot match exactly.
fn skips_on_spotify(spotify: bool, auto: bool, error: &str) -> bool {
    spotify && auto && error == connect::UNMATCHED
}

#[test]
fn affinity_loop_skips_only_unmatched_spotify_songs() {
    assert!(skips_on_spotify(true, true, connect::UNMATCHED));
    assert!(!skips_on_spotify(true, false, connect::UNMATCHED));
    assert!(!skips_on_spotify(false, true, connect::UNMATCHED));
    assert!(!skips_on_spotify(
        true,
        true,
        "Spotify · Sesión no disponible"
    ));
}

fn provider_error(message: String, en: bool) -> String {
    if services::is_limited(&message) {
        services::limit_message(&message, en)
    } else {
        message
    }
}

impl Sonexo {
    pub(super) fn job(&self, f: impl FnOnce() -> Reply + Send + 'static) {
        let tx = self.tx.clone();
        std::thread::spawn(move || {
            let _ = tx.send(f());
        });
    }
    pub(super) fn hydrate(&self, i: usize) {
        let t = &self.db.t[i];
        if !self.db.p.saver
            && !self.db.p.offline
            && (t.genres.is_empty() || t.duration == 0)
            && t.preview.is_empty()
        {
            let t = t.clone();
            self.job(move || Reply::Hydrate(i, Box::new(enrich::hydrate(&t))))
        }
    }
    pub(super) fn lookup(&mut self) {
        self.request += 1;
        self.searching = false;
        self.remote_error.clear();
        let q = self.query.trim();
        self.remote_after = (!self.db.p.offline
            && !self.db.p.saver
            && q.chars().count() >= 2
            && !q.contains("://")
            && self.search_mode != 3)
            .then(|| Instant::now() + Duration::from_millis(420));
        if self.search_mode == 3 {
            let q = fold(q);
            let g = &self.db.genres;
            self.results = g
                .iter()
                .enumerate()
                .filter(|(_, v)| {
                    if q.is_empty() {
                        v.parent.is_empty()
                    } else {
                        fold(&v.name).contains(&q)
                            || fold(&v.en).contains(&q)
                            || v.aliases.iter().any(|a| fold(a).contains(&q))
                    }
                })
                .map(|(i, _)| i)
                .collect();
            if let Some(id) = catalog::genre_index(&q, g) {
                self.results.retain(|&i| i != id);
                self.results.insert(0, id)
            }
            return;
        }
        // A pasted Spotify song link opens that song, as on the web.
        if let Some(id) = services::spotify_track(q) {
            self.remote_after = None;
            self.results = (0..self.db.t.len())
                .filter(|&i| self.db.t[i].spotify == id)
                .take(1)
                .collect();
            if self.results.is_empty() {
                self.remote_error = self
                    .tr(
                        "Esa canción de Spotify no está en el catálogo. Busca por título y artista.",
                        "That Spotify song isn't in the catalog. Search by title and artist.",
                    )
                    .into();
            }
            return;
        }
        for t in catalog::hits(q) {
            self.db.insert(t);
        }
        self.results = if q.is_empty() {
            self.db.search(q)
        } else {
            catalog::search(&self.db.t, q, self.search_mode == 1)
        };
        if self.search_mode == 2 {
            let mut seen = HashSet::new();
            let query = fold(q);
            if query.is_empty() {
                self.results = (0..self.db.t.len()).collect();
                self.results.sort_by_key(|&i| {
                    catalog::TOP_ARTISTS
                        .iter()
                        .position(|&s| s == artist(&self.db.t[i]))
                        .unwrap_or(999)
                })
            }
            self.results.retain(|&i| {
                let a = artist(&self.db.t[i]);
                fold(a).contains(&query) && seen.insert(a.to_owned())
            });
        }
    }
    pub(super) fn online_search(&mut self) {
        self.remote_after = None;
        if self.db.p.offline || self.searching || self.query.trim().chars().count() < 2 {
            return;
        }
        let q = self.query.trim().to_owned();
        let req = self.request;
        let albums = self.search_mode == 1;
        self.searching = true;
        self.job(move || {
            Reply::Search(
                req,
                if albums {
                    services::search_albums(&q)
                } else {
                    services::search(&q)
                },
            )
        })
    }
    pub(super) fn expand(&mut self, v: View, i: usize, album: bool) {
        if self.db.p.offline || !self.expanded.insert(v) {
            return;
        }
        self.busy.insert(v);
        if let Genre(g) = v {
            self.job(move || Reply::Expand(v, services::directory(g)));
            return;
        }
        let t = self.db.t[i].clone();
        self.job(move || {
            Reply::Expand(
                v,
                if album {
                    services::album(&t)
                } else {
                    services::related(&t)
                },
            )
        })
    }
    pub(super) fn get_lyrics(&mut self, i: usize) {
        if self.db.p.offline || self.lyrics.contains_key(&i) || !self.lyric_wait.insert(i) {
            return;
        }
        let t = self.db.t[i].clone();
        self.job(move || Reply::Lyrics(i, services::lyrics(&t)))
    }
    pub(super) fn import_url(&mut self, s: String) {
        let link = s.trim().to_string();
        if self.db.p.offline && !link.starts_with("#g=") {
            return;
        }
        if link.contains("sonexo.app/") || link.starts_with("#g=") || share::is_short_link(&link) {
            let t = self.db.t.clone();
            self.job(move || Reply::Map(share::fetch(&link, &t)))
        } else {
            self.job(move || Reply::Playlist(services::playlist(&link)))
        }
        self.note(self.tr("Importando…", "Importing…"));
        self.close()
    }
    /// Exploratory branches can be played explicitly. Zooming out must not
    /// change automatic handoffs, the starting song or the current route.
    fn playback_graph(&self) -> &[Vertex] {
        let base = self.layers.as_ref().map_or(self.graph.len(), |(n, _)| *n);
        &self.graph[..base]
    }

    /// Request and retain exactly the same bounded set. Without this, deep
    /// maps evict their own visible covers and fetch them again every frame.
    pub(super) fn map_covers(&self) -> Vec<bool> {
        let mut mask = vec![false; self.graph.len()];
        let mut remaining = MAP_COVERS;
        let mut include = |k: usize| {
            if remaining > 0 && self.graph[k].track.is_some() {
                mask[k] = true;
                remaining -= 1;
            }
        };
        let base = self.playback_graph();
        for (k, v) in base.iter().enumerate() {
            if v.parent == 0 {
                include(k);
            }
        }
        let orbit = self.is_orbit() || matches!(self.view, Tracks(_) | Top(_));
        let mut zoom = self.galaxy.shown_zoom().min(self.galaxy.zoom);
        if self.mirror {
            zoom = zoom.min(self.second.shown_zoom()).min(self.second.zoom);
        }
        if (orbit && !self.db.p.saver) || (!orbit && zoom < 0.97) {
            // At deep zoom the largest song covers are on the outer rings.
            // In My Orbit protect every system's center before its moons.
            if let Some((start, layers)) = &self.layers {
                for (offset, &layer) in layers.iter().enumerate().rev() {
                    let threshold = if orbit {
                        0.91
                    } else {
                        0.73_f32.powi(i32::from(layer) - 1)
                    };
                    if layer > 0 && zoom < threshold {
                        include(*start + offset);
                    }
                }
            }
            for (k, v) in base.iter().enumerate() {
                if v.parent != 0 {
                    include(k);
                }
            }
        }
        mask
    }

    fn evictable_cover(&self) -> Option<String> {
        let keep: HashSet<_> = self
            .graph
            .iter()
            .zip(self.map_covers())
            .filter_map(|(v, visible)| if visible { v.track } else { None })
            .chain(self.audio.current)
            .chain(self.candidate)
            .chain(self.now)
            .chain(self.graph.get(self.picked).and_then(|v| v.track))
            .map(|i| self.db.t[i].cover.as_str())
            .collect();
        self.textures
            .keys()
            .find(|url| !keep.contains(url.as_str()))
            .cloned()
    }

    pub(super) fn art(&mut self, i: usize) -> Option<egui::TextureId> {
        let url = &self.db.t[i].cover;
        if let Some(h) = self.textures.get(url) {
            return Some(h.id());
        }
        if self.db.p.offline
            || url.is_empty()
            || self.loading.len() >= if self.db.p.saver { 1 } else { 3 }
            || self
                .missed
                .get(url)
                .is_some_and(|t| t.elapsed().as_secs() < 900)
            || !self.loading.insert(url.clone())
        {
            return None;
        }
        let url = url.clone();
        let t = self.db.t[i].clone();
        self.job(move || Reply::Cover(url, enrich::cover(&t)));
        None
    }
    fn source(&self, i: usize) -> Option<String> {
        let t = &self.db.t[i];
        self.db.p.files.get(&t.id).cloned().or_else(|| {
            (!self.db.p.offline && t.preview.starts_with("https://")).then(|| t.preview.clone())
        })
    }
    fn resolve(&mut self, i: usize) {
        if self.fetching.insert(i) {
            let t = self.db.t[i].clone();
            self.job(move || Reply::Preview(i, services::preview(&t)))
        }
    }
    /// The chosen service persists across temporary per-song fallbacks.
    pub(crate) fn video_service(&self) -> Option<youtube::Source> {
        self.db
            .p
            .youtube_player
            .filter(|_| !self.db.p.offline && !self.spotify)
    }

    pub(crate) fn choose_video(&mut self, source: youtube::Source) {
        self.spotify = false;
        self.db.p.youtube_player = Some(source);
        self.clear_preview_hold();
        self.dirty = true;
    }

    pub(super) fn preview_blocked(&self, i: usize) -> bool {
        let t = &self.db.t[i];
        self.preview_hold == Some(i)
            && self
                .preview_retry
                .is_some_and(|until| until > Instant::now())
            && !self.spotify
            && self.video_service().is_none()
            && !self.db.p.files.contains_key(&t.id)
            && (services::limit_provider(&self.preview_error) == "Apple Music"
                || !t.preview.starts_with("https://"))
    }
    pub(super) fn play(&mut self, i: usize) {
        self.target_visit(i);
        if self.start_audio(i) {
            self.select_route(i, PlayAction::Start);
        }
    }

    // A planet's Play button is a choice of song, unlike transport controls,
    // navigating the map or listening to a representative track of an album.
    pub(super) fn play_planet(&mut self, k: usize) {
        let node = &self.graph[k];
        let Some(i) = node.track else { return };
        if node.view == Song(i) && self.audio.current != Some(i) && !self.preview_blocked(i) {
            self.start_planet(i);
        } else {
            self.manual(i);
        }
    }

    pub(super) fn start_planet(&mut self, i: usize) {
        self.failures = 0;
        if self.visiting_map().is_some() {
            self.play(i);
        } else if self.start_audio(i) {
            if self.view != Song(i) {
                self.go(Song(i));
            } else if self.panel == Some(Details) {
                self.close();
            }
            self.select_route(i, PlayAction::Planet);
        }
    }

    fn select_route(&mut self, i: usize, action: PlayAction) {
        let new_route = action == PlayAction::Planet
            || (self.search_target == Some(i) && self.panel != Some(Search));
        if new_route {
            self.search_target = None;
            // Keep explicit Play Next choices, even if they were promoted
            // from the previous list. The selected song is already starting.
            self.queue
                .retain(|j| *j != i && !self.ordered_tracks.contains(j));
            self.ordered_tracks.clear();
        }
        // Single YouTube choices follow the listener's ∞ setting. Resuming
        // an existing list must leave its finite playback mode unchanged.
        let enable = !self.auto
            && (new_route || (action != PlayAction::Resume && self.queue.is_empty()))
            && self.video_service().is_some()
            && self.db.p.youtube_continue;
        if enable || (new_route && self.auto) {
            self.auto = true;
            self.begin_loop();
        }
        if new_route {
            // The candidate already points to the new center. Drop any old
            // preload immediately, without crediting a play before Started.
            self.song_ended = false;
            self.plan();
        }
    }
    // Embedded YouTube may have a dedicated clip for the catalog's Topic
    // ID. An explicit link supplied by the listener always takes precedence.
    fn pinned_video(&self, i: usize) -> bool {
        let t = &self.db.t[i];
        self.db.p.videos.contains_key(&t.id) || t.id.starts_with("yt:")
    }
    fn video_track(&self, i: usize, source: youtube::Source) -> std::borrow::Cow<'_, Track> {
        let t = &self.db.t[i];
        if source == youtube::Source::YouTube && !t.youtube.is_empty() && !self.pinned_video(i) {
            if let Some(clip) = services::local_video(t).filter(|&v| v != t.youtube) {
                let mut copy = t.clone();
                copy.youtube = clip.to_owned();
                return std::borrow::Cow::Owned(copy);
            }
        }
        std::borrow::Cow::Borrowed(t)
    }
    fn start_audio(&mut self, i: usize) -> bool {
        self.player_closed = false;
        if self.preview_blocked(i) {
            self.note(self.preview_notice());
            return false;
        }
        if self.db.p.offline && !self.db.p.files.contains_key(&self.db.t[i].id) {
            self.note(self.tr(
                "Sin conexión. Vincula un archivo en Audio.",
                "Offline. Attach a file in Audio.",
            ));
            return false;
        }
        self.clear_preview_hold();
        self.music_backup = None;
        self.video_issue = None;
        self.video_follow = None;
        self.candidate = Some(i);
        if self.spotify && !self.db.p.offline {
            self.audio.play_spotify(i, &self.db.t[i])
        } else if let Some(source) = self.video_service() {
            let song = self.video_track(i, source).into_owned();
            self.audio.play_youtube(
                i,
                &song,
                source,
                self.pinned_video(i),
                self.en,
                #[cfg(target_os = "linux")]
                self.db.p.video_renderer,
            );
        } else if let Some(s) = self.source(i) {
            self.audio.play(i, s)
        } else {
            self.audio.stop();
            self.resolve(i)
        }
        true
    }
    pub(super) fn manual(&mut self, i: usize) {
        self.failures = 0;
        if self.audio.current == Some(i)
            && (self.candidate.is_none() || self.audio.embedded())
            && self.audio.is_spotify() == self.spotify
            && (self.audio.youtube == self.video_service()
                || (self.music_backup.is_some() && self.video_service().is_some()))
        {
            if self.audio.paused && !self.audio.loading {
                self.target_visit(i);
                self.select_route(i, PlayAction::Resume);
            }
            self.audio.toggle()
        } else if self.preview_blocked(i) {
            self.open_media(i)
        } else {
            self.play(i)
        }
    }
    pub(super) fn ordered(&mut self, items: Vec<usize>) {
        if let Some((&i, list)) = items.split_first() {
            self.auto = false;
            self.search_target = None;
            self.queue = list.iter().copied().collect();
            self.ordered_tracks = list.iter().copied().collect();
            self.failures = 0;
            self.target_visit(i);
            self.start_audio(i);
            self.plan()
        }
    }
    pub(super) fn enqueue(&mut self, i: usize) {
        self.ordered_tracks.remove(&i);
        self.queue.retain(|&x| x != i);
        self.queue.push_front(i);
        self.plan();
        self.note(self.tr("Se reproducirá a continuación", "Playing next"))
    }
    pub(super) fn plan(&mut self) {
        // A queued preview is no longer pending if the user removed or
        // replaced it. Rebuilding the map alone must not lift its hold.
        if self.preview_hold.is_some()
            && self.preview_hold == self.successor
            && self.queue.front().copied() != self.successor
        {
            self.clear_preview_hold();
        }
        let seed = self.current();
        // An explicit Play Next always wins. With the filter on, defer an
        // inherited album track until the singer changes, without deleting it.
        let queued = self.queue.iter().copied().find(|&j| {
            !self.auto
                || !self.db.p.different
                || !self.ordered_tracks.contains(&j)
                || affinity::allows(&self.db.t[seed], &self.db.t[j], 0, true)
        });
        let next = queued.or_else(|| {
            if self.auto {
                self.next_in_loop(seed)
            } else {
                None
            }
        });
        if self.successor != next {
            self.audio.clear_preload();
        }
        self.successor = next;
    }

    fn consume_queued(&mut self, i: usize) {
        if self.queue.front() == Some(&i) {
            self.queue.pop_front();
        } else if self.successor == Some(i) && self.ordered_tracks.contains(&i) {
            if let Some(k) = self.queue.iter().position(|&j| j == i) {
                self.queue.remove(k);
            }
        }
    }
    pub(super) fn toggle_auto(&mut self) {
        self.auto = !self.auto;
        if self.video_service().is_some() {
            self.db.p.youtube_continue = self.auto;
            self.dirty = true;
        }
        self.failures = 0;
        if self.auto {
            if self.view == Orbit && self.orbit_mode != 0 {
                self.select_orbit_mode(0);
            }
            self.begin_loop();
            if let Some(i) = self.now {
                self.visited.insert(affinity::recording_key(&self.db.t[i]));
            }
            if self.visiting_map().is_some() {
                let i = self.galaxy.visitor_target().unwrap_or_else(|| {
                    let current = self.current();
                    if self
                        .playback_graph()
                        .iter()
                        .any(|n| n.track == Some(current))
                    {
                        current
                    } else {
                        self.center()
                    }
                });
                if self.audio.current == Some(i) || self.candidate == Some(i) {
                    self.target_visit(i);
                } else {
                    self.play(i);
                }
            } else if self.audio.current.is_none() && self.candidate.is_none()
                || self.is_orbit()
                    && !self
                        .playback_graph()
                        .iter()
                        .any(|n| n.track.is_some() && n.track == self.now)
            {
                if self.is_orbit() && self.playback_graph().len() == 1 {
                    self.auto = false;
                    return;
                }
                self.play(self.center());
            }
        } else {
            self.visited.clear();
        }
        self.plan()
    }
    pub(super) fn advance(&mut self, manual: bool) {
        if !manual && self.preview_hold.is_some() {
            return;
        }
        if manual
            && !self.auto
            && self.visiting_map().is_some()
            && self.successor.is_none()
            && (self.preview_hold.is_none() || self.audio.current.is_none())
        {
            self.visit_affinity();
            return;
        }
        let i = self.successor.or_else(|| {
            if manual {
                self.preview_hold
                    .filter(|_| self.audio.current.is_some())
                    .or_else(|| {
                        if self.auto {
                            None
                        } else {
                            self.next_in_loop(self.current())
                        }
                    })
            } else {
                None
            }
        });
        if let Some(i) = i {
            if manual {
                self.failures = 0;
                self.play(i);
            } else {
                // An unrelated queue may already be playing on arrival.
                self.visit_started(i);
                self.start_audio(i);
            }
            if self.audio.embedded() && matches!(self.view, Song(_)) {
                self.video_follow = Some((i, self.view));
            }
        } else {
            self.auto = false;
            self.note(self.tr("Fin de la ruta", "End of path"))
        }
    }
    pub(super) fn clear_preview_hold(&mut self) {
        self.preview_hold = None;
        self.preview_retry = None;
        self.preview_error.clear();
    }

    fn preview_notice(&self) -> String {
        if services::preview_terminal(&self.preview_error) {
            return services::preview_message(&self.preview_error, self.en);
        }
        let provider = services::limit_provider(&self.preview_error);
        if self.en {
            format!("{provider} temporarily paused previews. Try another source or link a file.")
        } else {
            format!("{provider} ha pausado las muestras. Elige otra fuente o vincula un archivo.")
        }
    }

    // A quota applies to the service, not to this recording. Keep the queue
    // intact and leave an outgoing track alone if its preload was rejected.
    fn hold_preview(&mut self, i: usize, e: &str) {
        self.auto = false;
        self.plan();
        self.preview_hold = Some(i);
        self.preview_retry = Some(Instant::now() + Duration::from_secs(services::limit_seconds(e)));
        self.preview_error = e.to_owned();
        self.note(self.preview_notice());
    }

    fn failure(&mut self, i: usize, e: String) {
        self.music_backup = None;
        self.song_ended = false;
        self.candidate = None;
        if services::preview_terminal(&e) || services::is_limited(&e) {
            self.hold_preview(i, &e);
            return;
        }
        self.note(e);
        self.failures = self.failures.saturating_add(1);
        self.visited.insert(affinity::recording_key(&self.db.t[i]));
        self.consume_queued(i);
        if self.failures >= 5 {
            self.auto = false;
            self.plan();
            return;
        }
        self.plan();
        if self.successor.is_some() {
            self.advance(false)
        }
    }
    // An unavailable recommendation may be replaced before the final
    // spiral. Only try a known recording on the same map, never change an
    // explicit queue or issue a chain of search requests after a failure.
    fn replace_missing_suggestion(&mut self, missing: usize) {
        let Song(current) = self.view else { return };
        if !self.auto
            || !self.queue.is_empty()
            || self.now != Some(current)
            || self.successor != Some(missing)
        {
            return;
        }
        let alternate = self.known_video_alternate(current, missing);
        if let Some(i) = alternate {
            self.successor = Some(i);
            self.visited
                .insert(affinity::recording_key(&self.db.t[missing]));
        }
    }

    fn start_backup(&mut self, i: usize) {
        if let Some(path) = self.db.p.files.get(&self.db.t[i].id).cloned() {
            self.music_backup = Some(Backup::Local(i));
            self.audio.play(i, path);
        } else {
            self.backup_preview(i);
        }
    }

    fn backup_preview(&mut self, i: usize) {
        // Always use the normal resolver, including its URL checks and cooldowns.
        self.music_backup = Some(Backup::Preview(i));
        self.resolve(i);
    }

    fn tick_audio(&mut self) {
        for event in self.audio.tick() {
            match event {
                audio::Event::Started(i) => {
                    self.song_ended = false;
                    // Open lyrics follow the music to the next song, as in Apple Music.
                    if self.panel == Some(Lyrics) && self.edit_track != i {
                        self.edit_track = i;
                        self.get_lyrics(i);
                    }
                    self.visit_started(i);
                    self.clear_preview_hold();
                    if self.music_backup == Some(Backup::Preview(i)) {
                        self.note(self.tr(
                            "Sin video disponible. Reproduciendo una muestra de Apple.",
                            "No video available. Playing an Apple preview.",
                        ));
                    }
                    let follow = if self.audio.embedded() || self.music_backup.is_some() {
                        // Never return to an old map after the listener navigated away.
                        self.video_follow.take() == Some((i, self.view))
                    } else {
                        self.successor == Some(i) && self.auto && !self.is_orbit()
                    };
                    self.candidate = None;
                    self.failures = 0;
                    if let Some(old) = self.now.replace(i) {
                        if old != i {
                            self.played.push(old)
                        }
                    }
                    self.consume_queued(i);
                    self.remember_play(i);
                    let a = self.db.stat_mut(i);
                    a.plays = a.plays.saturating_add(1);
                    self.dirty = true;
                    if follow && self.panel.is_none() {
                        self.go(Song(i))
                    } else if self.view == Orbit && self.orbit_mode != 0 {
                        self.rebuild();
                    } else if self.visiting_map().is_none()
                        && (self.is_orbit() || matches!(self.view, Tracks(_) | Top(_)))
                    {
                        // Resolve page changes by recording after the play affects ranking.
                        // Preserve the old layout for a moon still below the 21-play threshold.
                        let group = self.db.group(self.view);
                        let page = group.iter().position(|&id| id == i).map(|rank| rank / 24);
                        if let Some(page) = page {
                            if self.view == Orbit || self.page != page {
                                self.page = page;
                                self.rebuild();
                            }
                        }
                    }
                    self.plan()
                }
                audio::Event::Ended(_) => {
                    self.music_backup = None;
                    if self.candidate.is_none() && self.successor.is_some() {
                        // The song is over: the merge stays complete while the
                        // queued video loads, as on sonexo.app.
                        self.song_ended = self.audio.embedded();
                        self.advance(false)
                    } else {
                        if self.audio.embedded() {
                            self.audio.stop();
                        }
                        if self.successor.is_none() {
                            self.auto = false;
                        }
                    }
                }
                audio::Event::RecordingMissing(i, _)
                    if self.candidate == Some(i) && self.video_service().is_some() =>
                {
                    self.start_backup(i);
                }
                audio::Event::RecordingMissing(i, e) | audio::Event::VideoError(i, e) => {
                    self.song_ended = false;
                    // Keep the failed recording selected. Never skip it, mark
                    // it played, launch a browser or advance the queue here.
                    self.auto = false;
                    self.candidate = None;
                    self.note(e.clone());
                    self.video_issue = Some((i, e));
                    if self.video_follow.take() == Some((i, self.view))
                        && self.panel.is_none()
                        && self.view != Song(i)
                    {
                        self.go(Song(i));
                    }
                    self.plan();
                }
                audio::Event::External(e) => {
                    self.auto = false;
                    self.candidate = None;
                    self.note(e)
                }
                // As on the web, Affinity Loop skips a song Spotify cannot
                // match instead of stopping. Other Spotify errors stop it.
                audio::Event::Error(i, e) if skips_on_spotify(self.spotify, self.auto, &e) => {
                    self.failure(i, provider_error(e, self.en))
                }
                audio::Event::Error(_, e) if self.spotify => {
                    self.auto = false;
                    self.candidate = None;
                    self.note(provider_error(e, self.en))
                }
                audio::Event::Error(i, _)
                    if self.music_backup == Some(Backup::Local(i))
                        && self.candidate == Some(i)
                        && self.video_service().is_some() =>
                {
                    self.backup_preview(i);
                }
                audio::Event::Error(i, e) => self.failure(i, e),
            }
        }
        if !self.db.p.saver
            && self.audio.embedded()
            && self.candidate.is_none()
            && !self.audio.loading
            && !self.audio.paused
            && self.audio.duration > 0.
            && self.audio.duration - self.audio.elapsed <= 18.
        {
            if let (Some(next), Some(source)) = (self.successor, self.video_service()) {
                let song = self.video_track(next, source).into_owned();
                self.audio
                    .prepare_video(next, &song, source, self.pinned_video(next));
                // Prefer a known playable video when the loop is exploring.
                // A linked file or an explicit queue keeps its place.
                if source == youtube::Source::YouTube
                    && !self.db.p.files.contains_key(&self.db.t[next].id)
                    && self.audio.video_unavailable()
                    && self.audio.duration - self.audio.elapsed > 3.
                {
                    self.replace_missing_suggestion(next);
                }
            }
        }
        if !self.db.p.saver
            && !self.audio.is_spotify()
            && self.audio.youtube.is_none()
            && self.video_service().is_none()
            && self.audio.current.is_some()
            && self.candidate.is_none()
            && self.preview_hold.is_none()
            && self.audio.duration > 0.
            && self.audio.duration - self.audio.elapsed <= 6.
        {
            if let Some(i) = self.successor {
                if let Some(s) = self.source(i) {
                    self.audio.set_next(Some((i, s)))
                } else if !self.db.p.offline {
                    self.resolve(i)
                }
            }
        }
    }
    fn lyric_prefetch(&mut self) {
        let Song(seed) = self.view else { return };
        if self.db.p.saver
            || self.db.p.offline
            || self.panel.is_some()
            || (self.db.p.weights[3] == 0 && self.db.p.lang == 0)
        {
            return;
        }
        if self.lyric_due.is_some_and(|time| Instant::now() >= time) {
            self.lyric_due = None;
            self.get_lyrics(seed);
            let count = if self.db.p.weights[3] >= 80 { 8 } else { 3 };
            self.lyric_targets = self
                .graph
                .iter()
                .skip(1)
                .filter(|n| n.parent == 0)
                .filter_map(|n| n.track)
                .take(count)
                .collect();
        }
        if self.lyrics.get(&seed).is_some_and(Result::is_ok) && self.lyric_wait.len() < 2 {
            if let Some(j) = self.lyric_targets.pop_front() {
                self.get_lyrics(j)
            }
        }
    }
    pub(super) fn tick(&mut self, ctx: &egui::Context) {
        self.tick_web_music(ctx);
        if self.remote_after.is_some_and(|t| t <= Instant::now()) {
            self.online_search()
        }
        self.tick_audio();
        self.lyric_prefetch();
        while let Ok(msg) = self.rx.try_recv() {
            match msg {
                Reply::YouTubeAccount(ok) => {
                    if !ok {
                        self.note(self.tr(
                            "No se pudo abrir el navegador para YouTube.",
                            "Could not open the browser for YouTube.",
                        ));
                    }
                }
                Reply::AccountOpened(ok) => {
                    if !ok {
                        self.note(self.tr(
                            "No se pudo abrir un navegador. Visita www.sonexo.app desde tu navegador.",
                            "Could not open a browser. Visit www.sonexo.app in your browser.",
                        ));
                    }
                }
                Reply::Hydrate(i, r) => {
                    if self.orbit_lookup.active == Some(i) {
                        self.orbit_lookup.active = None;
                        self.orbit_lookup.changed |= r.is_ok();
                    }
                    if let Ok(mut t) = *r {
                        let old = &self.db.t[i];
                        t.rank = old.rank;
                        t.chords.clone_from(&old.chords);
                        t.structure.clone_from(&old.structure);
                        t.youtube.clone_from(&old.youtube);
                        if old.id.starts_with("orbit:") {
                            self.dirty = true;
                        }
                        self.db.replace(i, t);
                        if self.view == Song(i) {
                            self.rebuild();
                            self.plan()
                        }
                    }
                }
                Reply::Cover(url, r) => {
                    self.loading.remove(&url);
                    if let Ok(image) = r {
                        if self.textures.len() >= COVER_LIMIT {
                            if let Some(key) = self.evictable_cover() {
                                self.textures.remove(&key);
                                self.pixels.remove(&key);
                            }
                        }
                        let pixels = egui::ColorImage::from_rgba_unmultiplied(
                            [image.width() as usize, image.height() as usize],
                            image.as_raw(),
                        );
                        self.textures.insert(
                            url.clone(),
                            ctx.load_texture("art", pixels, egui::TextureOptions::LINEAR),
                        );
                        self.pixels.insert(url, image);
                    } else {
                        self.missed.insert(url, Instant::now());
                    }
                }
                Reply::Search(version, r) => {
                    if version != self.request || self.panel != Some(Search) {
                        continue;
                    }
                    self.searching = false;
                    match r {
                        Ok(items) => {
                            let ids: Vec<_> =
                                items.into_iter().map(|t| self.db.insert(t)).collect();
                            self.results = catalog::ranked_search(
                                &self.db.t,
                                &self.query,
                                self.search_mode == 1,
                                &ids,
                            );
                            if self.search_mode == 2 {
                                let query = fold(&self.query);
                                let mut seen = HashSet::new();
                                self.results.retain(|&i| {
                                    let credit = fold(artist(&self.db.t[i]));
                                    credit.contains(&query) && seen.insert(credit)
                                });
                            }
                        }
                        Err(e) => self.remote_error = provider_error(e, self.en),
                    }
                }
                Reply::Expand(view, r) => {
                    self.busy.remove(&view);
                    if let Ok(items) = r {
                        let ids = items
                            .into_iter()
                            .map(|t| {
                                let i = self.db.insert(t);
                                if let Genre(g) = view {
                                    if !self.db.members[i].contains(&g) {
                                        self.db.t[i].genres.push(self.db.genres[g].name.clone());
                                        self.db.members[i] =
                                            catalog::memberships(&self.db.t[i], &self.db.genres);
                                    }
                                }
                                i
                            })
                            .collect::<Vec<_>>();
                        if let Song(i) = view {
                            self.related.insert(i, ids);
                        }
                        if view == self.view {
                            self.rebuild();
                            if self.auto && self.candidate.is_none() && view == Song(self.current())
                            {
                                self.plan();
                            }
                        }
                    } else if view == self.view
                        || (self.panel == Some(Collection) && self.collection == view)
                    {
                        self.note(
                            self.tr("No se pudo ampliar el catálogo", "Could not expand catalog"),
                        )
                    }
                }
                Reply::Preview(i, r) => {
                    self.fetching.remove(&i);
                    // Do not restart an audio session that has already taken
                    // over this request (e.g. a newly attached local file).
                    let waiting = self.candidate == Some(i) && self.audio.current.is_none();
                    let backup = self.music_backup == Some(Backup::Preview(i));
                    let remote = if backup {
                        self.video_service().is_none()
                    } else {
                        self.spotify || self.video_service().is_some()
                    };
                    if waiting && remote {
                        self.music_backup = None;
                        self.candidate = None;
                    }
                    match r {
                        Ok(s) => {
                            self.db.t[i].preview = s.clone();
                            if waiting && !remote {
                                self.audio.play(i, s)
                            }
                        }
                        Err(e) => {
                            if waiting && !remote {
                                self.failure(i, e)
                            } else if self.successor == Some(i)
                                && self.candidate.is_none()
                                && self.audio.current.is_some()
                                && !remote
                                && self.audio.youtube.is_none()
                            {
                                if services::preview_terminal(&e) || services::is_limited(&e) {
                                    self.hold_preview(i, &e);
                                } else {
                                    self.visited.insert(affinity::recording_key(&self.db.t[i]));
                                    self.consume_queued(i);
                                    self.plan()
                                }
                            }
                        }
                    }
                }
                Reply::Lyrics(i, r) => {
                    self.lyric_wait.remove(&i);
                    if let Ok(ref l) = r {
                        affinity::register_lyrics(&self.db.t[i], &l.text, l.instrumental);
                        let target = self.graph[self.picked].view;
                        self.rebuild();
                        self.picked = self
                            .graph
                            .iter()
                            .position(|n| n.view == target)
                            .unwrap_or(0);
                        self.plan()
                    }
                    if self.lyrics.len() >= 12 {
                        if let Some(&k) = self.lyrics.keys().next() {
                            self.lyrics.remove(&k);
                        }
                    }
                    self.lyrics.insert(i, r);
                }
                Reply::Playlist(r) => match r {
                    Ok((items, partial)) => {
                        let ids = items.into_iter().map(|t| self.db.insert(t)).collect();
                        self.make_list("YouTube".into(), ids);
                        if partial {
                            self.note(self.tr("Importación parcial", "Partial import"))
                        }
                    }
                    Err(e) => self.note(provider_error(e, self.en)),
                },
                Reply::Chart(Ok((tracks, date)))
                    if tracks.len() == 50 && date >= self.db.p.chart_date =>
                {
                    for t in &mut self.db.t {
                        t.rank = 0
                    }
                    let ids: Vec<_> = tracks
                        .into_iter()
                        .enumerate()
                        .map(|(k, t)| {
                            let j = self.db.insert(t);
                            self.db.t[j].rank = (k + 1) as u8;
                            j
                        })
                        .collect();
                    self.db.p.chart = self.db.ids_of(&ids);
                    self.db.p.chart_date = date;
                    self.dirty = true;
                }
                Reply::Chart(_) => {
                    if self.panel == Some(Chart) {
                        self.note(self.tr(
                            "Mostrando la última edición guardada",
                            "Showing last available edition",
                        ))
                    }
                }
                Reply::Video(i, r) => match r {
                    Ok(id) => {
                        if self.edit_track == i && self.panel == Some(Media) {
                            self.video_input = id
                        }
                    }
                    Err(e) => self.note(provider_error(e, self.en)),
                },
                Reply::Map(r) => match r {
                    Ok(m) => {
                        let k = self.db.p.maps.len();
                        self.db.p.maps.push(m);
                        self.open_map(k)
                    }
                    Err(e) => self.note(e),
                },
                Reply::Export(r) => {
                    self.exporting = false;
                    self.note(r.unwrap_or_else(|e| e))
                }
                Reply::Link(r) => {
                    self.exporting = false;
                    match r {
                        Ok((link, short)) => {
                            self.link = link.clone();
                            ctx.copy_text(link);
                            self.note(if short {
                                self.tr("Enlace copiado", "Link copied")
                            } else {
                                self.tr(
                                    "Enlace copiado. sonexo.app no aceptó la publicación, así que el enlace lleva la órbita dentro y funciona igual.",
                                    "Link copied. sonexo.app didn't accept the publication, so the link carries the orbit itself and works the same.",
                                )
                            })
                        }
                        Err(e) => self.note(e),
                    }
                }
            }
        }
        if !self.db.p.offline
            && !self.db.p.saver
            && (!self.orbit_lookup.eligible.is_empty() || self.orbit_lookup.changed)
        {
            self.pending_artwork();
        }
        self.github_tick(ctx);
        if self.last_save.elapsed() > Duration::from_secs(2) {
            self.save()
        }
        if self.tv.active() && self.tv.due() {
            let map = matches!(self.view, Song(_) | Album(_)).then(|| self.snapshot());
            let play = self.audio.current.map(|i| {
                (
                    &self.db.t[i],
                    !self.audio.paused,
                    self.audio.elapsed / self.audio.duration.max(1.),
                    self.auto,
                )
            });
            self.tv.send(
                map.as_ref(),
                matches!(self.view, Album(_)),
                self.db.p.neon,
                self.db.p.round_covers,
                self.db.p.depth,
                play,
            );
        }
        ctx.request_repaint_after(Duration::from_millis(
            if self.audio.current.is_some() || self.candidate.is_some() || !self.loading.is_empty()
            {
                45
            } else {
                140
            },
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expanding_the_map_keeps_playback_and_artwork_bounded() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.view = Orbit;
        app.db.p.saver = false;
        app.galaxy.zoom = 0.33;
        app.graph = vec![Vertex::new(&app.db, Orbit), Vertex::new(&app.db, Song(0))];
        for i in 1..=COVER_LIMIT {
            let mut v = Vertex::new(&app.db, Song(i));
            v.parent = 1;
            app.graph.push(v);
        }
        let base = app.graph.len();
        let mut outer = Vertex::new(&app.db, Song(COVER_LIMIT + 1));
        outer.parent = 1;
        app.graph.push(outer);
        app.layers = Some((base, vec![1]));
        assert_eq!(app.playback_graph().len(), base);
        let mask = app.map_covers();
        assert!(mask[1] && mask[base]);
        assert_eq!(mask.iter().filter(|&&show| show).count(), MAP_COVERS);
        let pixel = egui::ColorImage::from_rgba_unmultiplied([1, 1], &[255; 4]);
        let art = ctx.load_texture("test", pixel, egui::TextureOptions::LINEAR);
        app.db.t[COVER_LIMIT + 1].cover = "outer".into();
        app.textures.insert("outer".into(), art.clone());
        app.textures.insert("old".into(), art);
        assert_eq!(app.evictable_cover().as_deref(), Some("old"));
        app.db.p.saver = true;
        assert_eq!(app.map_covers().iter().filter(|&&show| show).count(), 1);
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn youtube_and_music_use_the_embedded_player_for_selection_and_play() {
        let mut app = Sonexo::new(&egui::Context::default());
        let i = app.center();
        app.db.p.offline = false;
        app.db.t[i].artist = "Thornhill".into();
        app.db.t[i].title = "Arkangel".into();
        app.db.t[i].youtube = "https://music.youtube.com/watch?v=ew04Md9YUvk".into();
        for source in [youtube::Source::YouTube, youtube::Source::Music] {
            app.open_media(i);
            app.listen_video(i, source);
            assert_eq!(app.panel, None);
            assert_eq!(app.video_service(), Some(source));
            assert!(app.auto);
            assert_eq!(app.audio.youtube, Some(source));
            assert!(app.audio.embedded());
            // Without a visible slot, the worker cannot open the widget.
            // Dropping each session also cancels its pending request.
            app.audio.stop();
            app.manual(i);
            assert_eq!(app.audio.youtube, Some(source));
            assert!(app.audio.embedded());
            app.audio.stop();
        }
        assert!(app.db.p.history.is_empty());
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn embedded_handoff_commits_after_playback_and_respects_infinity_and_lists() {
        let mut app = Sonexo::new(&egui::Context::default());
        let source = youtube::Source::YouTube;
        app.db.p.saver = true;
        app.db.p.offline = false;
        let i = app.center();
        app.go(Song(i));
        for song in &mut app.db.t {
            song.youtube = "Abc-123_456".into();
        }
        app.listen_video(i, source);
        assert!(app.auto);
        let tx = app.audio.test_player(i, source);
        tx.send((audio::Event::Started(i), 200.)).unwrap();
        app.tick_audio();
        let missing = app.successor.unwrap();
        app.replace_missing_suggestion(missing);
        let next = app.successor.unwrap();
        assert_ne!(missing, next);
        tx.send((audio::Event::Ended(i), 0.)).unwrap();
        app.tick_audio();
        assert_eq!(app.candidate, Some(next));
        assert_eq!(app.view, Song(i));
        assert_eq!(app.now, Some(i));
        assert!(app.audio.embedded() && app.audio.loading);
        // The same channel must survive Ended. No listen is credited for loading.
        tx.send((audio::Event::Started(next), 205.)).unwrap();
        app.tick_audio();
        assert_eq!(app.view, Song(next));
        assert_eq!(app.now, Some(next));
        assert_eq!(app.db.p.history.len(), 2);
        app.toggle_auto();
        let p: Profile = serde_json::from_slice(&serde_json::to_vec(&app.db.p).unwrap()).unwrap();
        assert!(!p.youtube_continue);
        app.audio.stop();
        app.play(i);
        assert!(!app.auto);
        app.toggle_auto();
        assert!(app.db.p.youtube_continue);
        app.ordered(vec![i, next]);
        assert!(!app.auto);
        app.replace_missing_suggestion(next);
        assert_eq!(app.queue, [next]);
        assert_eq!(app.successor, Some(next));
        app.audio.stop();
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn failed_transition_preserves_selection_without_reverting_or_crediting_a_play() {
        let mut app = Sonexo::new(&egui::Context::default());
        app.db.p.saver = true;
        let old = app.center();
        app.go(Song(old));
        let i = app.graph[1].track.unwrap();
        app.now = Some(old);
        app.candidate = Some(i);
        app.video_follow = Some((i, app.view));
        let tx = app.audio.test_player(i, youtube::Source::Music);
        tx.send((audio::Event::VideoError(i, "Unavailable".into()), 0.))
            .unwrap();
        app.tick_audio();
        assert_eq!(app.view, Song(i));
        assert_eq!(app.current(), i);
        assert_eq!(app.now, Some(old));
        assert!(app.db.p.history.is_empty());
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn unavailable_video_keeps_the_target_and_queue_until_manual_retry() {
        let mut app = Sonexo::new(&egui::Context::default());
        let previous = app.center();
        let track = app.graph[1].track.unwrap();
        let later = app.graph[2].track.unwrap();
        app.db.p.offline = false;
        app.en = true;
        app.now = Some(previous);
        app.queue = VecDeque::from([track, later]);
        app.auto = true;
        // Invalid metadata fails locally and cannot initiate a search.
        app.db.t[track].youtube.clear();
        app.db.t[track].artist.clear();
        app.plan();
        app.listen_video(track, youtube::Source::Music);
        let until = Instant::now() + Duration::from_secs(3);
        while app.audio.current.is_some() && Instant::now() < until {
            app.tick_audio();
            std::thread::sleep(Duration::from_millis(5));
        }
        for _ in 0..3 {
            app.tick_audio();
        }
        assert!(app.audio.current.is_none() && app.candidate.is_none());
        assert!(!app.auto);
        assert_eq!(app.queue, [track, later]);
        assert_eq!(app.current(), track);
        assert_eq!(app.now, Some(previous));
        assert!(app.db.p.history.is_empty());
        assert!(app.video_issue.as_ref().unwrap().1.contains("Audio"));
        app.db.t[track].youtube = "Abc-123_456".into();
        app.manual(app.current());
        assert_eq!(app.audio.current, Some(track));
        assert!(app.audio.embedded() && app.video_issue.is_none());
        app.audio.stop();
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn both_youtube_modes_preserve_the_queue_and_return_to_the_preferred_service() {
        for source in [youtube::Source::YouTube, youtube::Source::Music] {
            check_video_backup(source);
        }
    }

    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn check_video_backup(source: youtube::Source) {
        let mut app = Sonexo::new(&egui::Context::default());
        app.db.p.offline = false;
        app.db.p.saver = true;
        app.en = false;
        let i = app.center();
        let next = app.graph[1].track.unwrap();
        app.choose_video(source);
        app.db.t[next].artist = "Thornhill".into();
        app.db.t[next].title = "Arkangel".into();
        app.db.t[next].youtube = "87DbU_dHJTg".into();
        app.queue = VecDeque::from([i, next]);
        app.candidate = Some(i);
        app.db
            .p
            .files
            .insert(app.db.t[i].id.clone(), "nonexistent-sonexo-test.mp3".into());
        app.fetching.insert(i); // simulate an in-flight preview lookup without network
        let yt = app.audio.test_player(i, source);
        yt.send((audio::Event::RecordingMissing(i, "missing".into()), 0.))
            .unwrap();
        app.tick_audio();
        assert_eq!(app.music_backup, Some(Backup::Local(i)));
        let file = app.audio.test_file_player(i);
        file.send((audio::Event::Error(i, "file missing".into()), 0.))
            .unwrap();
        app.tick_audio();
        assert_eq!(app.music_backup, Some(Backup::Preview(i)));
        assert_eq!(app.queue, [i, next]);
        assert!(app.db.p.history.is_empty());
        let preview = app.audio.test_file_player(i);
        preview.send((audio::Event::Started(i), 30.)).unwrap();
        app.tick_audio();
        assert!(app.toast.as_ref().unwrap().0.contains("muestra de Apple"));
        assert_eq!(app.queue, [next]);
        assert_eq!(app.db.p.history.len(), 1);
        app.manual(i);
        assert!(app.audio.paused);
        app.manual(i);
        preview.send((audio::Event::Ended(i), 0.)).unwrap();
        app.tick_audio();
        assert_eq!(app.candidate, Some(next));
        assert_eq!(app.audio.youtube, Some(source));
        assert_eq!(app.video_service(), Some(source));
        assert!(app.music_backup.is_none());
        app.audio.stop();
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn late_preview_cannot_interrupt_a_pinned_video_retry() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = false;
        app.db.p.saver = true;
        let i = app.center();
        let id = app.db.t[i].id.clone();
        let pinned = "Abc-123_456";
        app.db.t[i].youtube = pinned.into();
        app.db.p.videos.insert(id.clone(), pinned.into());
        app.choose_video(youtube::Source::YouTube);
        app.fetching.insert(i);
        app.candidate = Some(i);
        let yt = app.audio.test_player(i, youtube::Source::YouTube);
        yt.send((audio::Event::RecordingMissing(i, "blocked".into()), 0.))
            .unwrap();
        app.tick_audio();
        assert_eq!(app.music_backup, Some(Backup::Preview(i)));
        app.listen_video(i, youtube::Source::YouTube);
        assert!(app.pinned_video(i) && app.music_backup.is_none());
        app.tx
            .send(Reply::Preview(
                i,
                Ok("https://example.invalid/stale".into()),
            ))
            .unwrap();
        app.tick(&ctx);
        assert!(app.audio.embedded() && app.audio.loading);
        assert_eq!(app.candidate, Some(i));
        assert_eq!(app.db.p.videos[&id], pinned);
        assert_eq!(app.db.t[i].youtube, pinned);
        assert!(app.db.p.history.is_empty());
        app.audio.stop();
    }

    #[test]
    #[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
    fn missing_music_and_preview_advance_without_credit() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        app.db.p.offline = false;
        app.db.p.saver = true;
        let i = app.center();
        let next = app.graph[1].track.unwrap();
        app.choose_video(youtube::Source::Music);
        app.db.t[next].artist = "Thornhill".into();
        app.db.t[next].title = "Arkangel".into();
        app.db.t[next].youtube = "87DbU_dHJTg".into();
        app.queue = VecDeque::from([i, next]);
        app.candidate = Some(i);
        app.fetching.insert(i);
        app.start_backup(i);
        assert_eq!(app.music_backup, Some(Backup::Preview(i)));
        app.tx
            .send(Reply::Preview(i, Err("no preview".into())))
            .unwrap();
        app.tick(&ctx);
        assert_eq!(app.candidate, Some(next));
        assert_eq!(app.queue, [next]);
        assert!(app.db.p.history.is_empty());
        assert_eq!(app.audio.youtube, Some(youtube::Source::Music));
        assert!(app.music_backup.is_none());
        app.audio.stop();
    }

    fn limited_preview(app: &mut Sonexo, ctx: &egui::Context, track: usize) {
        app.fetching.insert(track);
        app.tx
            .send(Reply::Preview(
                track,
                Err(services::limited_error("Apple Music", 45)),
            ))
            .unwrap();
        app.tick(ctx);
    }

    #[test]
    fn limited_preview_stops_cascade_and_manual_retry_targets_the_same_recording() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        let old = app.center();
        let next = app.graph[1].track.unwrap();
        let later = app.graph[2].track.unwrap();
        app.en = false;
        app.db.p.offline = false;
        app.db.p.saver = true;
        app.now = Some(old);
        app.auto = true;
        app.queue = VecDeque::from([next, later]);
        app.plan();
        app.candidate = Some(next);
        let before = Instant::now();
        limited_preview(&mut app, &ctx, next);
        assert!(!app.auto && app.candidate.is_none() && app.fetching.is_empty());
        assert_eq!(app.now, Some(old));
        assert_eq!(app.current(), next);
        assert_eq!(app.preview_hold, Some(next));
        assert!(app.preview_retry.unwrap() >= before + Duration::from_secs(45));
        assert_eq!(app.successor, Some(next));
        assert_eq!(app.queue, [next, later]);
        assert!(app.visited.is_empty());
        assert_eq!(app.failures, 0);
        let message = &app.toast.as_ref().unwrap().0;
        assert!(message.contains("Apple Music") && !message.contains("45"));
        let map = app.view;
        app.manual(app.current());
        assert_eq!(app.panel, Some(Media));
        assert_eq!(app.edit_track, next);
        app.play(next);
        assert!(app.fetching.is_empty() && app.candidate.is_none());
        assert_eq!(app.view, map);
        app.close();

        // Simulate an existing lookup so no live provider is used in this test.
        app.preview_retry = Some(Instant::now());
        app.db.t[next].preview.clear();
        app.fetching.insert(next);
        app.manual(app.current());
        assert_eq!(app.candidate, Some(next));
        assert!(app.preview_hold.is_none() && app.preview_retry.is_none());
        assert_eq!(app.queue, [next, later]);

        // A second refusal is a source problem, never a reason to skip songs.
        let error = services::terminal_error(75);
        app.tx
            .send(Reply::Preview(next, Err(error.clone())))
            .unwrap();
        app.tick(&ctx);
        assert_eq!(
            app.toast.as_ref().unwrap().0,
            services::preview_message(&error, false)
        );
        for _ in 0..3 {
            app.advance(false);
            app.manual(next);
            app.tick(&ctx);
        }
        assert_eq!(app.queue, [next, later]);
        assert_eq!(app.current(), next);
        assert_eq!(app.view, map);
        assert_eq!(app.panel, Some(Media));
        assert!(app.fetching.is_empty() && app.candidate.is_none());
        app.spotify = true;
        assert!(!app.preview_blocked(next));
        app.spotify = false;
        app.db
            .p
            .files
            .insert(app.db.t[next].id.clone(), "local.flac".into());
        assert!(!app.preview_blocked(next));
    }

    #[test]
    fn limited_preload_does_not_skip_or_repeat_while_the_outgoing_track_plays() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        let old = app.center();
        let next = app.graph[1].track.unwrap();
        app.db.p.offline = false;
        app.db.p.saver = false;
        app.lyric_due = None;
        app.db.t[next].preview.clear();
        app.audio.current = Some(old);
        app.audio.duration = 30.;
        app.audio.elapsed = 26.;
        app.now = Some(old);
        app.auto = true;
        app.enqueue(next);
        limited_preview(&mut app, &ctx, next);
        for _ in 0..5 {
            app.plan();
            app.tick_audio();
        }
        assert_eq!(app.audio.current, Some(old));
        assert_eq!(app.current(), old);
        assert_eq!(app.preview_hold, Some(next));
        assert_eq!(app.successor, Some(next));
        assert!(app.fetching.is_empty() && app.visited.is_empty());
        app.audio.stop();
        app.advance(false);
        assert!(app.candidate.is_none());
        assert!(app.fetching.is_empty());
        assert_eq!(app.current(), next);
        assert_eq!(app.queue, [next]);
        app.queue.clear();
        app.plan();
        assert!(app.preview_hold.is_none() && app.preview_retry.is_none());
        assert_eq!(app.current(), old);
    }

    #[test]
    fn limited_affinity_preload_keeps_the_target_for_manual_next() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        let old = app.center();
        app.db.p.offline = false;
        app.db.p.saver = true;
        app.now = Some(old);
        app.audio.current = Some(old);
        app.auto = true;
        app.plan();
        let next = app.successor.unwrap();
        limited_preview(&mut app, &ctx, next);
        assert!(!app.auto && app.successor.is_none());
        assert_eq!(app.preview_hold, Some(next));
        assert_eq!(app.audio.current, Some(old));
        assert!(app.queue.is_empty() && app.visited.is_empty());
        app.db.t[next].preview.clear();
        app.preview_retry = Some(Instant::now());
        app.fetching.insert(next);
        app.advance(true);
        assert_eq!(app.candidate, Some(next));
        assert!(app.preview_hold.is_none() && app.preview_retry.is_none());
    }

    #[test]
    fn stale_preview_limit_cannot_cancel_a_new_selection() {
        let ctx = egui::Context::default();
        let mut app = Sonexo::new(&ctx);
        let old = app.center();
        let new = app.graph[1].track.unwrap();
        app.enqueue(old);
        app.auto = true;
        app.candidate = Some(new);
        limited_preview(&mut app, &ctx, old);
        assert_eq!(app.candidate, Some(new));
        assert!(app.auto && app.preview_hold.is_none());
        assert_eq!(app.queue, [old]);

        // Switching provider before the previous lookup finishes must
        // release the pending indicator without dropping the queued song.
        app.spotify = true;
        limited_preview(&mut app, &ctx, new);
        assert!(app.candidate.is_none() && app.preview_hold.is_none());
        assert_eq!(app.queue, [old]);
    }
}
