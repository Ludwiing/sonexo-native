//! Temporary YouTube queues from the Share panel. Preparing one does not
//! publish the map, change the current player or write an account playlist.
use super::*;
use std::sync::OnceLock;

fn order_orbit(rows: &mut [usize], plays: impl Fn(usize) -> u32, rng: Option<&mut u64>) {
    if let Some(rng) = rng {
        for i in (1..rows.len()).rev() {
            rows.swap(i, (random(rng) * (i + 1) as f64) as usize);
        }
    } else if rows.len() > 100 {
        rows.sort_by_key(|&i| std::cmp::Reverse(plays(i)));
    }
}

fn galaxy_order(db: &Library, map: &share::Map, playing: Option<usize>) -> Vec<usize> {
    let center = map.tracks.first().and_then(|t| db.identifier(t));
    let Some(seed) = playing.or(center) else {
        return vec![];
    };
    let ranked = db.ranked(seed, 60);
    // Keep the exact visible connections, including manually selected ones.
    // If the player moved elsewhere, use the playing song's own neighbors.
    let mut edges: Vec<_> = if center == Some(seed) {
        map.tracks
            .iter()
            .zip(&map.scores)
            .skip(1)
            .filter_map(|(t, score)| Some((db.identifier(t)?, *score)))
            .collect()
    } else {
        ranked.iter().take(8).map(|(i, m)| (*i, m.score)).collect()
    };
    edges.sort_by(|a, b| b.1.total_cmp(&a.1));
    edges.sort_by_cached_key(|(i, _)| {
        affinity::compare(&db.t[seed], &db.t[*i], &db.p.weights).limited
    });
    let mut rows = vec![seed];
    rows.extend(edges.into_iter().map(|(i, _)| i));
    let release = album_key(&db.t[seed]);
    rows.extend(
        ranked
            .into_iter()
            .map(|(i, _)| i)
            .filter(|&i| album_key(&db.t[i]) != release)
            .take(30),
    );
    db.unique(rows)
}

#[derive(Clone)]
struct Queue {
    key: egui::Id,
    result: Arc<OnceLock<Result<(String, usize), String>>>,
}

impl Sonexo {
    pub(super) fn share_queue_panel(&mut self, ui: &mut Ui, map: &share::Map) {
        if self.db.p.offline {
            return;
        }
        let limit = if map.orbit {
            map.tracks.len().min(100)
        } else {
            20
        };
        let id = egui::Id::new("sonexo-shared-youtube-queue");
        let key = egui::Id::new((
            self.view,
            self.audio.current,
            self.db.p.weights,
            map.weights,
            self.db.p.lang,
            map.tracks
                .iter()
                .zip(&map.scores)
                .map(|(t, s)| (&t.id, &t.youtube, s.to_bits()))
                .collect::<Vec<_>>(),
        ));
        section(
            ui,
            self.tr("Cola temporal de YouTube", "Temporary YouTube queue"),
        );
        if let Some(state) = ui
            .data(|d| d.get_temp::<Queue>(id))
            .filter(|q| q.key == key)
        {
            match state.result.get() {
                None => {
                    ui.horizontal(|ui| {
                        ui.spinner();
                        muted(ui, self.tr("Buscando videos…", "Finding videos…"));
                    });
                    return;
                }
                Some(Ok((url, n))) => {
                    muted(
                        ui,
                        format!(
                            "{n} / {limit} · {}",
                            self.tr("Videos disponibles", "Videos available")
                        ),
                    );
                    ui.horizontal_wrapped(|ui| {
                        if action(
                            ui,
                            ic::YOUTUBE_LOGO,
                            self.tr("Abrir en YouTube", "Open in YouTube"),
                            true,
                        ) {
                            if let Err(err) = browser::open_video(url) {
                                self.note(err);
                            }
                        }
                        if action(ui, ic::X, self.tr("Descartar", "Discard"), false) {
                            ui.data_mut(|d| d.remove::<Queue>(id));
                        }
                    });
                    return;
                }
                Some(Err(e)) => muted(ui, e),
            }
        }
        let choose = map.orbit && map.tracks.len() > 100;
        let personal = self.view == Orbit;
        let label = if choose && personal {
            self.tr("100 más reproducidas", "Top 100 by plays")
        } else if choose {
            self.tr("Primeras 100", "First 100")
        } else {
            self.tr("Preparar cola", "Prepare queue")
        };
        if !map.orbit {
            let seed = self
                .audio
                .current
                .map(|i| &self.db.t[i])
                .unwrap_or(&map.tracks[0]);
            muted(
                ui,
                format!(
                    "{} «{}» · {}",
                    self.tr("Hasta 20, desde", "Up to 20, starting with"),
                    short(&seed.title, 48),
                    short(&seed.artist, 32)
                ),
            );
        }
        let mut prepare = None;
        ui.horizontal_wrapped(|ui| {
            if action(ui, ic::YOUTUBE_LOGO, label, false) {
                prepare = Some(false);
            }
            if choose
                && action(
                    ui,
                    ic::SHUFFLE,
                    self.tr("100 al azar", "100 at random"),
                    false,
                )
            {
                prepare = Some(true);
            }
        });
        let Some(shuffle) = prepare else { return };
        let rows = if map.orbit {
            let mut rows: Vec<_> = map
                .tracks
                .iter()
                .filter_map(|t| self.db.identifier(t))
                .collect();
            if personal || shuffle {
                order_orbit(
                    &mut rows,
                    |i| self.db.stat(i).plays,
                    shuffle.then_some(&mut self.rng),
                );
            }
            self.db.unique(rows)
        } else {
            galaxy_order(&self.db, map, self.audio.current)
        };
        let items: Vec<_> = rows.into_iter().map(|i| self.db.t[i].clone()).collect();
        let mode = if map.orbit {
            "orbit-queue"
        } else {
            "galaxy-queue"
        };
        let ctx = ui.ctx().clone();
        // Each click owns its result. An old worker cannot overwrite a newer
        // request for the same map or open a browser after the panel closes.
        let result = Arc::new(OnceLock::new());
        ui.data_mut(|d| {
            d.insert_temp(
                id,
                Queue {
                    key,
                    result: result.clone(),
                },
            )
        });
        std::thread::spawn(move || {
            let _ = result.set(services::transfer(mode, "", &items));
            ctx.request_repaint();
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orbit_queue_keeps_small_lists_and_orders_long_ones_before_cutoff() {
        let mut rows: Vec<_> = (0..100).collect();
        order_orbit(&mut rows, |i| i as u32, None);
        assert_eq!(rows[0], 0);
        rows.push(100);
        order_orbit(&mut rows, |i| u32::from(i == 100), None);
        assert_eq!(&rows[..3], &[100, 0, 1]);
        order_orbit(&mut rows, |_| 0, Some(&mut 17));
        assert_ne!(rows[0], 100);
        rows.sort();
        assert_eq!(rows, (0..101).collect::<Vec<_>>());
    }

    #[test]
    fn galaxy_queue_puts_playback_or_shared_seed_before_sorted_connections() {
        let db = Library::new(Profile::default());
        let ids = db.unique((0..db.t.len()).collect());
        let tracks = [ids[0], ids[1], ids[2], ids[0], ids[1]]
            .into_iter()
            .map(|i| db.t[i].clone())
            .collect();
        let map = share::Map {
            name: String::new(),
            orbit: false,
            tracks,
            scores: vec![0., 30., 80., 100., 30.],
            weights: db.p.weights,
            evidence: vec![],
        };
        let order = galaxy_order(&db, &map, None);
        assert_eq!(&order[..3], &[ids[0], ids[2], ids[1]]);
        assert_eq!(db.unique(order.clone()), order);
        let playing = galaxy_order(&db, &map, Some(ids[3]));
        assert_eq!(playing[0], ids[3]);
    }
}
