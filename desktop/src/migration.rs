//! User-mediated import of a local, visible My Orbit list. The desktop app
//! never reads the browser profile, makes authenticated web requests or
//! executes imported markup. Previewing does not change the music library.
use super::*;
use crate::web_orbit::Row;
use egui::Ui;
use egui_phosphor::regular as ic;
use std::io::Read;
use ui::{action, muted};

// Only the official site can start its own Google flow. A generic Google
// account chooser would lead to My Account and would not sign in to Sonexo.
const SONEXO_SITE: &str = "https://www.sonexo.app/";

#[derive(Default)]
pub(super) struct Preview {
    rows: Vec<Row>,
    lookup: bool,
    text_only: bool,
    error: Option<String>,
}

fn read_selection(path: &std::path::Path) -> Result<String, ()> {
    const MAX: u64 = 8 * 1024 * 1024;
    let file = std::fs::File::open(path).map_err(|_| ())?;
    let meta = file.metadata().map_err(|_| ())?;
    if !meta.is_file() || meta.len() > MAX {
        return Err(());
    }
    let mut text = String::new();
    file.take(MAX + 1)
        .read_to_string(&mut text)
        .map_err(|_| ())?;
    if text.len() as u64 > MAX {
        return Err(());
    }
    Ok(text)
}

impl Preview {
    fn load(&mut self, text: Result<&str, ()>, en: bool) {
        *self = Self::default();
        let Ok(text) = text else {
            self.error = Some(
                if en {
                    "Choose a UTF-8 file up to 8 MiB."
                } else {
                    "Selecciona un archivo UTF-8 de hasta 8 MiB."
                }
                .into(),
            );
            return;
        };
        match web_orbit::parse(text){
            Ok(rows) if !rows.is_empty()=>{
                self.text_only = !text.contains("data-orbit-play");
                self.rows=rows;
            }
            _=>self.error=Some(if en{
                "Could not read a complete song list. Open My Orbit → Songs → View list in Sonexo and save the complete page again. See the alternative below."
            }else{
                "No se pudo leer la lista completa. Abre Mi Órbita → Canciones → Ver lista en Sonexo y guarda la página completa de nuevo. Hay otra opción más abajo."
            }.into()),
        }
    }
}

fn row_key(title: &str, artist: &str) -> (String, String) {
    let norm = |s: &str| {
        let clean = fold(s);
        if clean.is_empty() {
            s.trim().to_lowercase()
        } else {
            clean
        }
    };
    (norm(title), norm(artist))
}

// Merge snapshots using maxima so a second import cannot inflate play counts.
// Use only local IDs. Never treat page data as a provider URL or file path.
fn merge(db: &mut Library, rows: Vec<Row>) -> HashSet<usize> {
    let mut by_name: HashMap<_, Vec<usize>> = HashMap::new();
    for (i, t) in db.t.iter().enumerate() {
        by_name
            .entry(row_key(&t.title, &t.artist))
            .or_default()
            .push(i);
    }
    let mut ids = HashSet::new();
    for row in rows {
        let key = row_key(&row.title, &row.artist);
        let matches = by_name.entry(key).or_default();
        let edition = fold(&row.album);
        let found = matches
            .iter()
            .copied()
            .find(|&i| !edition.is_empty() && fold(&db.t[i].album) == edition)
            .or_else(|| matches.iter().copied().find(|&i| db.stat(i).member()))
            .or_else(|| matches.first().copied());
        let i = found.unwrap_or_else(|| {
            let bytes = serde_json::to_vec(&[&row.artist, &row.title, &row.album]).unwrap();
            let digest = ring::digest::digest(&ring::digest::SHA256, &bytes);
            use base64::Engine;
            let id = format!(
                "orbit:{}",
                base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest.as_ref())
            );
            let i = db.insert(Track {
                id,
                title: row.title,
                artist: row.artist,
                album: row.album,
                external: true,
                ..Default::default()
            });
            matches.push(i);
            i
        });
        let a = db.stat_mut(i);
        a.liked |= row.liked;
        a.saved |= row.saved;
        a.plays = a.plays.max(row.plays);
        a.searches = a.searches.max(row.searches);
        ids.insert(i);
    }
    ids
}

// Optional public catalog search is scoped to this import and this session.
// Only fetch missing visible songs, one at a time. Never upload a list.
#[derive(Default)]
pub(super) struct Lookup {
    pub eligible: HashSet<usize>,
    pub active: Option<usize>,
    last: Option<Instant>,
    pub changed: bool,
}
impl Sonexo {
    pub(super) fn pending_artwork(&mut self) {
        if self.view != Orbit
            || self.panel.is_some()
            || self.inspect
            || self.db.p.saver
            || self.db.p.offline
            || self.orbit_lookup.active.is_some()
        {
            return;
        }
        let available = self
            .graph
            .iter()
            .skip(1)
            .filter(|v| v.parent == 0)
            .filter_map(|v| v.track)
            .find(|&i| self.orbit_lookup.eligible.contains(&i) && self.db.t[i].cover.is_empty());
        let Some(i) = available else {
            if self.orbit_lookup.changed && self.picked == 0 {
                self.orbit_lookup.changed = false;
                self.rebuild()
            }
            return;
        };
        if self
            .orbit_lookup
            .last
            .is_some_and(|t| t.elapsed() < Duration::from_millis(3250))
        {
            return;
        }
        self.orbit_lookup.eligible.remove(&i);
        self.orbit_lookup.active = Some(i);
        self.orbit_lookup.last = Some(Instant::now());
        let t = self.db.t[i].clone();
        self.job(move || Reply::Hydrate(i, Box::new(enrich::hydrate(&t))));
    }

    pub(super) fn google_web(&mut self) {
        if self.panel != Some(WebProfile) {
            self.open(WebProfile);
        }
        self.open_account_page();
    }

    fn open_account_page(&self) {
        if !cfg!(test) {
            self.job(|| Reply::AccountOpened(browser::open_account(SONEXO_SITE).is_ok()));
        }
    }

    pub(super) fn web_profile(&mut self, ui: &mut Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        ui.add_space(6.);
        ui.horizontal(|ui| {
            ui.label(
                egui::RichText::new(ic::USER_CIRCLE)
                    .size(35.)
                    .color(ui::AQUA),
            );
            ui.vertical(|ui| {
                ui.strong(tr("Cuenta de Sonexo", "Sonexo account"));
                muted(ui, "www.sonexo.app");
            });
        });
        ui.add_space(6.);
        ui.label(tr(
            "En sonexo.app, abre el menú de tres puntos, elige Mi perfil y pulsa Continuar con Google.",
            "On sonexo.app, open the three-dot menu, choose My profile and select Continue with Google.",
        ));
        ui.add_space(4.);
        ui.horizontal_wrapped(|ui| {
            if action(
                ui,
                ic::GOOGLE_LOGO,
                tr("Continuar con Google", "Continue with Google"),
                true,
            ) {
                self.google_web();
            }
            if action(ui, ic::COPY, tr("Copiar enlace", "Copy link"), false) {
                ui.ctx().copy_text(SONEXO_SITE.into());
                self.note(tr("Enlace de Sonexo copiado", "Sonexo link copied"));
            }
        });
        ui.add_space(6.);
        ui.separator();
        ui.add_space(4.);
        ui.strong(tr("Mi Órbita", "My Orbit"));
        muted(ui, tr(
            "La sesión queda en el navegador. Puedes importar una copia de tus canciones a este equipo.",
            "You stay signed in on the website. You can import a copy of your songs to this computer.",
        ));
        if action(
            ui,
            ic::PLANET,
            tr("Traer mi órbita", "Import my orbit"),
            false,
        ) {
            self.open(BringOrbit);
        }
    }

    pub(super) fn orbit_import_panel(&mut self, ui: &mut Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        if self.orbit_import.rows.is_empty() {
            ui.horizontal_wrapped(|ui| {
                if action(
                    ui,
                    ic::ARROW_SQUARE_OUT,
                    tr("Abrir Sonexo", "Open Sonexo"),
                    false,
                ) {
                    self.open_account_page();
                }
                if action(
                    ui,
                    ic::PLANET,
                    tr("Ver órbita de ejemplo", "View demo orbit"),
                    false,
                ) {
                    self.go(DemoOrbit);
                }
            });
            if self.panel != Some(BringOrbit) {
                return;
            }
            ui.label(tr(
                "1. En sonexo.app, abre Mi perfil desde el menú de tres puntos y pulsa Continuar con Google si hace falta.",
                "1. On sonexo.app, open My profile from the three-dot menu and choose Continue with Google if needed.",
            ));
        }
        if self.protect {
            muted(
                ui,
                tr(
                    "Perfil de solo lectura. Abre un perfil que permita guardar.",
                    "Read-only profile. Open a writable profile first.",
                ),
            );
            return;
        }
        if self.orbit_import.rows.is_empty() {
            ui.label(tr("2. En Mi Órbita, elige Canciones y pulsa Ver lista. Con la lista abierta, pulsa Ctrl+S y elige «Página web, completa».","2. In My Orbit, choose Songs and select View list. With the list open, press Ctrl+S and choose “Webpage, Complete”."));
            ui.label(tr(
            "3. Selecciona el archivo .html guardado y revisa las canciones antes de añadirlas.",
            "3. Choose the saved .html file, then review the songs before adding them.",
        ));
            ui.horizontal_wrapped(|ui| {
                if action(
                    ui,
                    ic::FILE_ARROW_DOWN,
                    tr("Elegir HTML o TXT", "Choose HTML or TXT"),
                    true,
                ) {
                    if let Some(path) = rfd::FileDialog::new()
                        .add_filter("Sonexo", &["html", "htm", "txt"])
                        .pick_file()
                    {
                        self.orbit_import
                            .load(read_selection(&path).as_deref().map_err(|_| ()), en);
                    }
                }
                if action(
                    ui,
                    ic::CLIPBOARD_TEXT,
                    tr("Pegar lista", "Paste list"),
                    false,
                ) {
                    ui.ctx()
                        .send_viewport_cmd(egui::ViewportCommand::RequestPaste);
                }
            });
        }
        let pasted = ui.input(|i| {
            i.events.iter().find_map(|e| match e {
                egui::Event::Paste(s) => Some(s.clone()),
                _ => None,
            })
        });
        if let Some(text) = pasted {
            self.orbit_import.load(Ok(&text), en);
        }
        if let Some(error) = &self.orbit_import.error {
            ui.colored_label(ui::LILAC, error);
        }
        if !self.orbit_import.rows.is_empty() {
            let count = self.orbit_import.rows.len();
            let liked = self.orbit_import.rows.iter().filter(|r| r.liked).count();
            let saved = self.orbit_import.rows.iter().filter(|r| r.saved).count();
            ui.label(
                egui::RichText::new(if en {
                    format!("Songs  {count}    ·    Likes  {liked}    ·    Saved  {saved}")
                } else {
                    format!(
                        "Canciones  {count}    ·    Me gusta  {liked}    ·    Guardadas  {saved}"
                    )
                })
                .strong(),
            );
            egui::ScrollArea::vertical()
                .id_salt("orbit-review")
                .max_height(140.)
                .show_rows(ui, 21., count, |ui, range| {
                    for n in range {
                        let r = &self.orbit_import.rows[n];
                        let line = format!("{}. {} · {}", n + 1, r.title, r.artist);
                        ui.add(egui::Label::new(line).truncate())
                            .on_hover_text(format!(
                                "{} · {}  |  {} {} · {} {}",
                                r.title,
                                r.artist,
                                r.plays,
                                tr("escuchas", "plays"),
                                r.searches,
                                tr("búsquedas", "searches")
                            ));
                    }
                });
            muted(
                ui,
                if self.orbit_import.text_only {
                    tr("El TXT se incorporará como canciones guardadas, sin inventar reproducciones ni Me gusta.","TXT tracks will be saved without adding plays or likes.")
                } else {
                    tr("Se conservan los Me gusta y marcadores locales. Para cada contador se usa la cifra mayor. Puedes repetir la importación.","Local likes and saves are kept. Each counter uses the higher value. You can repeat this import.")
                },
            );
            if !self.db.p.offline && !self.db.p.saver {
                ui.checkbox(
                    &mut self.orbit_import.lookup,
                    tr(
                        "Buscar portadas que falten en Apple con el título y artista",
                        "Look up missing covers on Apple by title and artist",
                    ),
                );
            }
            ui.horizontal_wrapped(|ui| {
                if action(
                    ui,
                    ic::PLANET,
                    tr("Añadir a mi órbita", "Add to my orbit"),
                    true,
                ) {
                    let rows = std::mem::take(&mut self.orbit_import.rows);
                    let ids = merge(&mut self.db, rows);
                    let total = ids.len();
                    self.orbit_lookup.eligible.clear();
                    if self.orbit_import.lookup && !self.db.p.offline && !self.db.p.saver {
                        self.orbit_lookup.eligible = ids
                            .into_iter()
                            .filter(|&i| {
                                self.db.t[i].id.starts_with("orbit:")
                                    && self.db.t[i].cover.is_empty()
                            })
                            .collect();
                    }
                    self.dirty = true;
                    self.go(Orbit);
                    self.save();
                    if !self.dirty {
                        self.note(if en {
                            format!("Orbit updated · {total} tracks processed")
                        } else {
                            format!("Órbita actualizada · {total} canciones procesadas")
                        });
                    }
                }
                if action(ui, ic::X, tr("Descartar", "Discard"), false) {
                    self.orbit_import = Default::default();
                }
            });
        }
        if self.orbit_import.rows.is_empty() {
            ui.collapsing(tr("Si el navegador no guarda la lista","If the browser omits the list"),|ui|{
            muted(ui,tr("En la lista web haz clic derecho en un título y elige Inspeccionar. En Elementos, selecciona el contenedor div.libraryPanel.orbitList. Copia solo su HTML exterior y pulsa Pegar lista aquí. También puedes importar un TXT con una línea por canción en formato Artista - Título.","In the web list, right-click a song and inspect it. Select the div.libraryPanel.orbitList container in Elements. Copy just its outer HTML, then choose Paste list here. You can also import a TXT with one Artist - Title per line."));
        });
        }
        muted(ui,tr("No pegues contraseñas ni cookies. Las sesiones quedan en el navegador. La copia local no modifica tu órbita en sonexo.app ni se sincroniza automáticamente.","Never paste passwords or cookies. Sign-in stays in your browser. This local copy leaves your orbit on sonexo.app unchanged and does not sync automatically."));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn web_sign_in_uses_official_site_and_leaves_local_orbit_unchanged() {
        assert_eq!(SONEXO_SITE, "https://www.sonexo.app/");

        let mut app = Sonexo::new(&egui::Context::default());
        let before = app.db.orbit();
        app.open(Settings);
        app.google_web();
        app.google_web();
        assert_eq!(app.panel, Some(WebProfile));
        assert_eq!(app.back_panel, [Settings]);
        assert!(app.orbit_import.rows.is_empty());
        assert_eq!(app.db.orbit(), before);
    }
    #[test]
    fn preview_is_local_merge_is_idempotent_and_keeps_favorites() {
        let mut db = Library::new(Profile::default());
        let i = db.search("Coldplay The Scientist")[0];
        db.stat_mut(i).liked = true;
        db.stat_mut(i).plays = 42;
        let mut preview = Preview::default();
        preview.load(
            Ok("Coldplay - The Scientist\nMusic Example - Synthetic test track"),
            false,
        );
        assert_eq!(preview.rows.len(), 2);
        assert!(preview.text_only);
        assert_eq!(db.orbit().len(), 1);
        preview.rows[0].plays = 20;
        preview.rows[1].searches = 11;
        preview.rows[1].plays = 9;
        for _ in 0..2 {
            assert_eq!(merge(&mut db, preview.rows.clone()).len(), 2);
        }
        let db = Library::new(db.snapshot());
        assert!(db.stat(i).liked && db.stat(i).saved);
        assert_eq!(db.stat(i).plays, 42);
        let j = db.search("Synthetic test track")[0];
        assert_eq!((db.stat(j).plays, db.stat(j).searches), (9, 11));
        assert_eq!(db.orbit().len(), 2);
    }
    #[test]
    fn bad_import_discards_old_preview() {
        let mut v = Preview::default();
        v.load(Ok("Example - Demo"), true);
        assert_eq!(v.rows.len(), 1);
        v.load(Ok("<html><p>unrelated</p></html>"), true);
        assert!(v.rows.is_empty() && v.error.is_some());
    }
}
