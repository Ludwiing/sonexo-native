//! Sonexo guide, the desktop counterpart of the web's help panel
//! (src/features/settings/guide.js). Browser-only steps, such as touch
//! gestures, Picture-in-Picture or analytics, are replaced by what the
//! desktop app actually does.
use super::*;

/// (Spanish heading, English heading, Spanish text, English text)
const SECTIONS: &[(&str, &str, &str, &str)] = &[
    (
        "Explora el mapa",
        "Explore the map",
        "Pasa el cursor sobre una canción para ver su afinidad y haz clic para centrarla. La música sigue sonando. Si pulsas Reproducir en un planeta o en el centro, ∞ usa las afinidades de esa canción para elegir la siguiente. Haz doble clic en un álbum para desplegar sus pistas en el mapa. Arrastra el fondo para moverte y usa las flechas del historial para volver.",
        "Hover a song to see its affinity and click to center it. The music keeps playing. When you press Play on a planet or in the center, ∞ uses that song’s connections to choose the next track. Double-click an album to unfold its tracks on the map. Drag the background to move and use the history arrows to go back.",
    ),
    (
        "Géneros y artistas",
        "Genres and artists",
        "Géneros abre un árbol de familias, subgéneros y estilos derivados. Artistas empieza en el top 3 del Billboard Artist 100. Busca por nombre o sigue una rama. Pulsa la portada central para escuchar sus canciones.",
        "Genres opens a tree of families, subgenres and derived styles. Artists starts with the top 3 of the Billboard Artist 100. Search by name or follow a branch. Click the central cover to listen to its songs.",
    ),
    (
        "Inicio personalizado",
        "Personalized home",
        "Al abrir Sonexo o pulsar el logo verás una canción guardada en Mi Órbita o una afín. Sin canciones guardadas se elige una del Top 50 mundial de Spotify, sin repetirse hasta completar la ronda. La insignia indica el puesto y la fecha de la lista.",
        "When you open Sonexo or click the logo you see a song saved in My Orbit or a related one. Without saved songs Sonexo picks one from Spotify's global Top 50, without repeats until the round ends. The badge shows the position and the chart date.",
    ),
    (
        "Tu música",
        "Your music",
        "Elige la fuente en la barra inferior: fragmento de Apple, archivo local, YouTube o YouTube Music. YouTube Music muestra la portada del álbum cuando encuentra la pista oficial. En Más → Guardados encontrarás tus canciones, álbumes, playlists y galaxias.",
        "Choose the source in the bottom bar: Apple preview, local file, YouTube or YouTube Music. YouTube Music shows the album cover when it finds the official track. More → Saved holds your songs, albums, playlists and galaxies.",
    ),
    (
        "Tu cuenta",
        "Your account",
        "En Más → Mi perfil, pulsa Continuar con GitHub. Sonexo recuerda la sesión en el llavero del sistema y sincroniza galaxias, playlists, Me gusta, guardados, recuentos de Mi Órbita y preferencias de reproducción con tu repositorio privado. Lo que borras en un equipo se borra en los demás.",
        "In More → My profile, click Continue with GitHub. Sonexo remembers the session in the system keychain and syncs galaxies, playlists, likes, saved songs, My Orbit counts and playback preferences with your private repository. Anything you remove on one computer is removed on the others.",
    ),
    (
        "Escucha y crea",
        "Listen and create",
        "Reproduce un álbum completo desde su mapa. Playlist similar muestra el porcentaje de cada tema y te deja editar la lista o enviarla a tu servicio de música. En Mi biblioteca → Historial puedes crear una playlist con tus últimas 5, 10, 20 o 50 escuchas.",
        "Play a whole album from its map. Similar playlist shows each song's percentage and lets you edit the list or send it to your music service. In My library → History you can create a playlist from your last 5, 10, 20 or 50 plays.",
    ),
    (
        "Mezclar afinidades",
        "Shuffle affinities",
        "Con una canción en el centro, pulsa Mezclar afinidades para descubrir otras conexiones mientras escuchas. La mezcla favorece canciones nuevas y artistas variados. Restaurar afinidad recupera la selección anterior.",
        "With a song in the center, click Shuffle affinities to discover other connections while you listen. The shuffle favors new songs and varied artists. Restore affinity brings back the earlier selection.",
    ),
    (
        "∞ Affinity Loop",
        "∞ Affinity Loop",
        "Pulsa ∞ junto a una canción o en el reproductor. Sonexo da prioridad a las canciones que comparten varios criterios y evita repetir las que ya escuchaste. En Ajustar afinidad, activa o desactiva Otro artista para actualizar Siguiente al instante. El filtro evita repetir artistas en recomendaciones automáticas, incluso en colaboraciones que Sonexo reconoce. Los pesos y el idioma requieren pulsar Aplicar. Puedes elegir canciones manualmente. Con ∞ desactivado, los álbumes y las listas conservan su orden.",
        "Click ∞ next to a song or in the player. Sonexo prefers songs that share several criteria and avoids repeating what you already heard. In Adjust affinity, switch Different artist on or off to update Next immediately. The filter skips repeat artists in automatic recommendations, including collaborators Sonexo can identify. Changes to weights or language require Apply. You can still play any song manually. With ∞ off, albums and playlists keep their order.",
    ),
    (
        "Explorar en 3D",
        "Explore in 3D",
        "Con 3D y Girar activos, arrastra para girar la red. Para mover el mapa o Mi Órbita sin girar, mantén pulsada Ctrl o ⌘ Command mientras arrastras. La rueda acerca y aleja la vista. Puedes reducir el movimiento en los ajustes.",
        "With 3D and Rotate on, drag to rotate the network. To move the map or My Orbit without rotating, hold Ctrl or ⌘ Command while dragging. The wheel zooms in and out. You can reduce motion in Settings.",
    ),
    (
        "Mi Órbita",
        "My Orbit",
        "Pulsa el icono dorado con una órbita. Las canciones que guardas o marcas con Me gusta aparecen enseguida. Las demás entran al escucharlas 21 veces. Puedes borrar los recuentos en Mi perfil → Actividad de Mi Órbita.",
        "Click the gold orbit icon. Songs you save or like appear right away. Other songs join on their 21st play. You can clear counts in My profile → My Orbit activity.",
    ),
    (
        "Cómo leer las ramas",
        "How to read the branches",
        "Las coincidencias directas más fuertes quedan más cerca del centro. En una rama exterior verás dos porcentajes, uno con el centro y otro con el origen de la rama. La estrella llena exige al menos un 50 % y dos criterios musicales. En Ajustar afinidad elige un perfil o Manual y pulsa Aplicar al mapa.",
        "The strongest direct matches sit closest to the center. On an outer branch you see two percentages, one to the center and one to the branch origin. A filled star needs at least 50% and two musical criteria. In Adjust affinity choose a profile or Manual and click Apply to map.",
    ),
    (
        "Busca por título y artista",
        "Search by title and artist",
        "Prueba con Burbujas de Amor Juan Luis Guerra o Get Lucky Daft Punk. Puedes omitir las tildes. La tecla / abre el buscador y Esc lo cierra. También puedes pegar un enlace de canción de Spotify. Pulsa el título para explorar el mapa o el botón de reproducción de la portada para escuchar la canción y seguir sus afinidades con ∞. Las canciones que pusiste en cola manualmente tienen prioridad.",
        "Try Burbujas de Amor Juan Luis Guerra or Get Lucky Daft Punk. Accents are optional. The / key opens search and Esc closes it. You can also paste a Spotify song link. Click the title to explore the map or play the song from its cover to follow its connections with ∞. Songs you queued manually still come first.",
    ),
    (
        "¿Por qué están conectados?",
        "Why are they connected?",
        "Sonexo compara género, estilo, instrumentos, artista, temas de las letras, año, tempo, secuencia de acordes, progresión armónica y estructura. Los criterios sin datos se excluyen. En Comparar puedes consultar las fuentes o guardar tus propias fichas. La distancia en el mapa no equivale a una puntuación.",
        "Sonexo compares genre, style, instruments, artist, lyric themes, year, tempo, chord sequence, harmonic progression and structure. Criteria without data are left out. In Compare you can check the sources or save your own details. Distance on the map is not a score.",
    ),
    (
        "Idioma",
        "Language",
        "Sonexo detecta el idioma del sistema. Puedes elegir español o inglés en Ajustes y volver a la detección automática cuando quieras.",
        "Sonexo detects the system language. You can choose Spanish or English in Settings and return to automatic detection at any time.",
    ),
];

impl Sonexo {
    pub(crate) fn guide_panel(&mut self, ui: &mut Ui) {
        let en = self.en;
        for &(es_title, en_title, es_text, en_text) in SECTIONS {
            section(ui, if en { en_title } else { es_title });
            ui.label(if en { en_text } else { es_text });
            ui.add_space(4.);
        }
        section(
            ui,
            if en {
                "Catalogs and data"
            } else {
                "Catálogos y datos"
            },
        );
        let tracks = self.db.base;
        let tempos = self.db.t[..tracks].iter().filter(|t| t.bpm > 0.).count();
        ui.label(if en {
            format!(
                "The local collection includes {tracks} songs and {tempos} estimated tempos. Sonexo searches iTunes and MusicBrainz to find more albums and tracks. Online searches and external covers need a connection. Player previews come from Apple's store. Sonexo does not store audio from these services."
            )
        } else {
            format!(
                "La selección local incluye {tracks} canciones y {tempos} tempos estimados. Sonexo consulta iTunes y MusicBrainz para localizar más álbumes y pistas. Las búsquedas en línea y las portadas externas requieren conexión. Las muestras del reproductor proceden de la tienda de Apple. Sonexo no guarda el audio de estos servicios."
            )
        });
        muted(
            ui,
            if en {
                "Sonexo sends the titles you type when searching online. History and saved items stay in this computer's library and, if you sign in, in your private GitHub repository. The desktop app has no analytics."
            } else {
                "Sonexo envía los títulos escritos al buscar en línea. El historial y los guardados se conservan en la biblioteca de este equipo y, si inicias sesión, en tu repositorio privado de GitHub. La app de escritorio no usa analítica."
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_section_is_translated_and_desktop_specific() {
        for &(es_title, en_title, es_text, en_text) in SECTIONS {
            assert!(!es_title.is_empty() && !en_title.is_empty());
            assert!(es_text.len() > 40 && en_text.len() > 40, "{en_title}");
            for web_only in ["PiP", "navegador", "browser", "Vercel", "toca", "tap"] {
                assert!(!es_text.contains(web_only), "{es_title}: {web_only}");
                assert!(!en_text.contains(web_only), "{en_title}: {web_only}");
            }
        }
    }
}
