//! The plain local guest library and password-protected portable profiles have separate stores.
use super::*;
use egui_phosphor::regular as ic;

/// A copy can inherit the music and the account mix-up guard, but it must
/// never resume or rotate the guest's Sonexo device grant.
fn new_portable_profile(db: &Library, copy: bool) -> Profile {
    if !copy {
        return Profile {
            language: db.p.language,
            offline: db.p.offline,
            saver: db.p.saver,
            ..Default::default()
        };
    }
    let mut p = db.snapshot();
    p.files.clear();
    p.google_account = None;
    p.web_slot = None;
    p.web_forget = None;
    p.web_baseline = None;
    p
}

impl Sonexo {
    fn switch_to(&mut self, p: Profile, vault: Option<vault::Vault>) {
        self.audio.stop();
        affinity::clear_session();
        self.tv.disconnect();
        if connect::available() {
            connect::logout();
        }
        // Dropping the receiver also invalidates in-flight search and preview responses.
        let updater = std::mem::take(&mut self.updater);
        *self = Self::with_profile(Ok(p), vault);
        self.updater = updater;
    }

    fn guard_switch(&mut self) -> bool {
        self.save();
        if self.exporting {
            self.note(self.tr(
                "Espera a que termine la exportación.",
                "Wait for the export to finish.",
            ));
            return false;
        }
        if self.dirty && !self.protect && !cfg!(test) {
            self.note(self.tr(
                "No se ha podido guardar el perfil actual.",
                "Could not save the active profile.",
            ));
            return false;
        }
        true
    }

    pub(super) fn profile_panel(&mut self, ui: &mut egui::Ui) {
        let en = self.en;
        let tr = |es: &'static str, eng: &'static str| if en { eng } else { es };
        if self.vault.is_some() {
            ui::section(ui, tr("Perfil portátil activo", "Active portable profile"));
            ui::muted(ui,tr("Los cambios se guardan en el archivo cifrado. Las rutas de audio se conservan solo en esta sesión.","Changes are saved to the encrypted file. Audio paths last for this session only."));
            if ui::action(
                ui,
                ic::LOCK,
                tr(
                    "Cerrar perfil y volver al invitado",
                    "Lock profile and return to guest",
                ),
                false,
            ) && self.guard_switch()
            {
                match Profile::load() {
                    Ok(p) => self.switch_to(p, None),
                    Err(e) => self.note(e),
                }
            }
            return;
        }
        ui::section(ui, tr("Perfil local de invitado", "Local guest profile"));
        ui.collapsing(tr("Crear o abrir un perfil con contraseña","Create or open a password-protected profile"),|ui|{
            ui::muted(ui,tr("Elige un archivo personal o una carpeta sincronizada y usa un solo equipo a la vez. La contraseña no se puede recuperar. El invitado queda separado en este equipo.","Choose a personal file or a synced folder and use one device at a time. The password cannot be recovered. The local guest library stays separate."));
            ui.add(egui::TextEdit::singleline(&mut self.passphrase).password(true).char_limit(256).hint_text(tr("Contraseña","Password")));
            ui.checkbox(&mut self.copy_profile,tr("Copiar mi biblioteca de invitado al crear","Copy my guest library when creating"));
            ui.horizontal_wrapped(|ui|{
                if ui::action(ui,ic::LOCK_OPEN,tr("Abrir perfil","Open profile"),false)&&self.guard_switch(){
                    if let Some(path)=rfd::FileDialog::new().add_filter("Sonexo",&["sonexo-profile"]).pick_file(){
                        let res=vault::Vault::open(path,&self.passphrase);self.passphrase.clear();
                        match res{Ok((v,p))=>self.switch_to(p,Some(v)),Err(e)=>self.note(e)}
                    }
                }
                if ui::action(ui,ic::PLUS,tr("Crear perfil","Create profile"),true)&&self.guard_switch(){
                    if self.passphrase.chars().count()<10{
                        self.note(tr("Usa al menos 10 caracteres.","Use at least 10 characters."));return
                    }
                    if let Some(path)=rfd::FileDialog::new().set_file_name("Sonexo.sonexo-profile").add_filter("Sonexo",&["sonexo-profile"]).save_file(){
                        let p = new_portable_profile(&self.db, self.copy_profile);
                        let res=vault::Vault::create(path,&self.passphrase,&p);self.passphrase.clear();
                        match res{Ok(v)=>self.switch_to(p,Some(v)),Err(e)=>self.note(e)}
                    }
                }
            });
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_profiles_never_inherit_the_guest_web_session() {
        let mut db = Library::new(Profile {
            orbit_owner: Some("owner".into()),
            web_slot: Some("a".repeat(32)),
            web_forget: Some("b".repeat(32)),
            web_baseline: Some(Default::default()),
            ..Default::default()
        });
        db.stat_mut(0).saved = true;
        for copy in [false, true] {
            let p = new_portable_profile(&db, copy);
            assert!(p.web_slot.is_none() && p.web_baseline.is_none() && p.web_forget.is_none());
            assert_eq!(p.orbit_owner.as_deref(), copy.then_some("owner"));
            assert_eq!(p.stats.contains_key(&db.t[0].id), copy);
        }
        assert!(db.p.web_slot.is_some() && db.p.web_baseline.is_some());
    }
}
