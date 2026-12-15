// Cada guía tiene su propia URL estable y enlaza directamente a ejemplos del catálogo inicial.
export const guides = [
  {
    examples: ['bachata-rosa', 'aventura', 'ojitos-lindos'],
    es: {
      path: '/apps-para-descubrir-musica',
      label: 'Apps para descubrir música',
      title: 'Apps para descubrir música según lo que buscas',
      description: 'Compara Sonexo, Music-Map, Spotify Radio y Shazam. Elige cómo encontrar canciones parecidas, descubrir artistas o identificar un tema que está sonando.',
      intro: 'Si ya tienes una canción en mente, puedes usarla para armar una lista, descubrir otro artista o encontrar un ritmo parecido. Cada una de estas cuatro herramientas resuelve una parte distinta de esa búsqueda.',
      heading: '¿Por dónde quieres empezar?',
      sections: [
        ['Quiero canciones con el mismo ritmo', 'En <a href="/">Sonexo</a>, busca una canción y elige la grabación que te gusta. En <b>Ajustar afinidad</b>, selecciona <b>Ritmo</b> y pulsa <b>Aplicar al mapa</b>. Así le das más peso al tempo. Si lo que te atrae es la guitarra, prueba <b>Estilo</b> y compara qué portadas se acercan al centro.'],
        ['Me gusta un artista y quiero escuchar a otros', 'En <a href="https://www.music-map.com/aventura">Music-Map</a>, los nombres cercanos a Aventura indican que sus oyentes podrían disfrutar de ambos artistas. En Sonexo puedes comparar una canción de cada artista para averiguar qué tienen en común.'],
        ['Quiero una lista que se vaya renovando', 'En <a href="https://support.spotify.com/es/article/spotify-radio/">Spotify Radio</a>, abre el menú de una canción, álbum o artista y elige la opción de radio. Es una forma de seguir escuchando a partir de una pista que acabas de descubrir en el mapa.'],
        ['Solo sé que me gusta lo que está sonando', 'Abre <a href="https://support.apple.com/es-es/guide/shazam/dev9748744b6/web">Shazam</a> mientras suena la canción para identificarla. Copia el título y el intérprete en Sonexo. Si hay varias versiones, comprueba el álbum antes de elegir. Una toma acústica puede llevarte por otra rama del mapa.']
      ],
      note: ['Un disco para empezar', 'Busca <i>Bachata Rosa</i> de Juan Luis Guerra 4.40. El título aparece como álbum y como canción. Abre el disco con un doble toque para ver todas sus pistas o elige la canción para descubrir otras que se le parecen.']
    },
    en: {
      path: '/en/music-discovery-apps',
      label: 'Music discovery apps',
      title: 'Music discovery apps for different ways of listening',
      description: 'Compare Sonexo, Music-Map, Spotify Radio and Shazam to find similar songs, explore related artists or identify a track playing nearby.',
      intro: 'One song can lead to a playlist, a new favorite artist or a track with a familiar beat. Pick a starting point based on what caught your ear.',
      heading: 'What do you want to hear next?',
      sections: [
        ['Songs with a similar beat', 'Search for a song in <a href="/">Sonexo</a> and choose the recording you like. Open <b>Adjust affinity</b>, select <b>Rhythm</b> and choose <b>Apply to map</b> to give tempo more weight. If the guitar caught your ear, try <b>Style</b> and see which covers move closer to the center.'],
        ['Other artists I might like', 'On <a href="https://www.music-map.com/aventura">Music-Map</a>, the names closest to Aventura are artists their listeners may also enjoy. In Sonexo, pick a song by each artist and compare the two to find out what they share.'],
        ['A playlist that updates over time', 'Open the menu for a song, album or artist in Spotify and choose the radio option. <a href="https://support.spotify.com/us/article/spotify-radio/">Spotify Radio</a> builds a selection around that choice. Try starting a station with a track you just found on the map.'],
        ['The name of a song I can hear', 'Open <a href="https://support.apple.com/en-us/118570">Shazam</a> while the song plays to identify it. Enter the title and artist in Sonexo. If you see several versions, check the album before choosing one. An acoustic take can lead you down a different branch.']
      ],
      note: ['Start with an album', 'Look up <i>Bachata Rosa</i> by Juan Luis Guerra 4.40. Both an album and a song have this title. Double-tap the album to reveal its tracks, or choose the song to find others that sound like it.']
    }
  },
  {
    examples: ['obsesion', 'blinding-lights', 'ojitos-lindos'],
    es: {
      path: '/canciones-similares',
      label: 'Canciones similares',
      title: 'Cómo encontrar canciones similares a una que te gusta',
      description: 'Busca una canción en Sonexo y encuentra música parecida por ritmo, letra, acordes o estilo. Prueba el mapa con Obsesión de Aventura o Blinding Lights.',
      intro: '¿Qué te gustaría volver a escuchar en otra canción? Prueba con «Obsesión» de Aventura. El pulso de la bachata te lleva en una dirección y la historia que cuenta la letra, en otra.',
      heading: 'Una canción, tres formas de buscar',
      sections: [
        ['El mismo pulso', 'Elige «Obsesión» del álbum <i>We Broke the Rules</i>. En <b>Ajustar afinidad</b>, selecciona <b>Ritmo</b> y pulsa <b>Aplicar al mapa</b>. El catálogo de Sonexo registra 133 pulsaciones por minuto para «Obsesión» y 132 para «You» de Romeo Santos. Escucha las dos y fíjate en el paso que marcarías al bailar.'],
        ['Una historia parecida', 'Vuelve a la canción inicial y aplica <b>Letra</b>. «Rival» de Romeo Santos baja a 83 pulsaciones por minuto, pero también habla de celos y de amor no correspondido. Cuando falta la letra completa, Sonexo recurre a los temas registrados en el catálogo.'],
        ['El sonido de los instrumentos o los acordes', 'Si buscas el sonido de las guitarras, prueba <b>Estilo</b>. Si te interesa cómo se suceden los acordes, prueba <b>Armonía</b>. Abre <b>Comparar</b> para consultar los datos disponibles de dos canciones. Los criterios sin información quedan fuera del cálculo.']
      ],
      note: ['¿Te salen siempre los mismos temas?', 'Pulsa <b>Mezclar afinidades</b> para cambiar las recomendaciones y conservar la canción central y tus ajustes. Para probar con otro género, abre «Blinding Lights» y compara los mapas de Ritmo y Estilo.']
    },
    en: {
      path: '/en/find-similar-songs',
      label: 'Similar songs',
      title: 'How to find similar songs by rhythm, lyrics or style',
      description: 'Find songs like your favorites on the Sonexo music map. Compare tempo, lyrics, chords and style with examples from Aventura and The Weeknd.',
      intro: 'Which part of a song do you want to hear again? Start with “Obsesión” by Aventura. Following its bachata beat takes you in one direction. Following the story in the lyrics takes you in another.',
      heading: 'One song, three ways to search',
      sections: [
        ['Match the pulse', 'Choose “Obsesión” from <i>We Broke the Rules</i>. Open <b>Adjust affinity</b>, select <b>Rhythm</b> and choose <b>Apply to map</b>. The Sonexo catalog lists “Obsesión” at 133 beats per minute and “You” by Romeo Santos at 132. Try tapping along as you move between the two.'],
        ['Follow the story', 'Return to the original song and apply <b>Lyrics</b>. “Rival” by Romeo Santos drops to 83 beats per minute, yet it shares two themes with “Obsesión” — jealousy and unrequited love. Sonexo uses catalog themes when the full lyrics are unavailable.'],
        ['Explore instruments or chords', 'Try <b>Style</b> for a similar guitar sound. Choose <b>Harmony</b> if you like how the chords move. Open <b>Compare</b> to check the available data for two songs. The calculation leaves out criteria with missing information.']
      ],
      note: ['Seeing the same recommendations?', 'Choose <b>Shuffle Affinity</b> to refresh the selection while keeping the song at the center and your settings in place. To try another genre, open “Blinding Lights” and compare the Rhythm and Style maps.']
    }
  },
  {
    examples: ['aventura', 'the-weeknd', 'bachata'],
    es: {
      path: '/artistas-similares',
      label: 'Artistas similares',
      title: 'Cómo descubrir artistas similares en el mapa musical',
      description: 'Encuentra artistas parecidos a Aventura o The Weeknd en Sonexo. Explora sus canciones, sigue conexiones entre géneros y compara dos repertorios.',
      intro: 'Si te gusta Aventura, prueba dos recorridos. Empieza por el grupo para descubrir voces afines o entra por la bachata para explorar qué otros estilos nacen de ella.',
      heading: 'De un artista a otro',
      sections: [
        ['Empieza por un nombre', 'Abre <b>Artistas</b>, busca Aventura y elige el grupo. Con los ajustes iniciales del catálogo, entre los artistas similares a Aventura aparecen Romeo Santos, Prince Royce y Juan Luis Guerra 4.40. Elige una rama y escucha una canción de cada artista para reconocer los elementos que comparten.'],
        ['Explora más allá del tema más conocido', 'Pulsa <b>Top 10</b> bajo el artista central para desplegar sus canciones. Aléjate en el mapa para explorar las conexiones de las pistas. Una balada y una canción bailable del mismo grupo pueden llevarte a intérpretes distintos. Usa <b>Artistas afines</b> para volver a la red.'],
        ['Sigue el género', 'En <b>Géneros</b>, recorre Música latina → Música tropical → Bachata → Bachata urbana. Las ramas muestran familias y estilos derivados. Úsalas para ubicar un sonido y después vuelve a <b>Artistas</b> para explorar repertorios.']
      ],
      note: ['¿Por qué cambia el resultado?', 'El mapa de «Blinding Lights» parte de una sola canción. El de The Weeknd compara su repertorio disponible con el de otros artistas. Con los ajustes iniciales puedes explorar sus conexiones con Dua Lipa y Tame Impala por el pop bailable, o con Lorde por la melancolía.']
    },
    en: {
      path: '/en/similar-artists',
      label: 'Similar artists',
      title: 'How to find similar artists on an interactive music map',
      description: 'Find artists like Aventura or The Weeknd in Sonexo. Explore their tracks, trace related genres and compare artists through their songs.',
      intro: 'If you like Aventura, try two routes through the map. Start with the band to find related artists or start with bachata to explore the styles that grew from it.',
      heading: 'From one artist to another',
      sections: [
        ['Start with a name', 'Open <b>Artists</b>, search for Aventura and select the band. With the default settings, the built-in catalog connects Aventura to Romeo Santos, Prince Royce and Juan Luis Guerra 4.40. Follow a branch and listen to a track by each artist to hear what they share.'],
        ['Go beyond the biggest hit', 'Select <b>Top 10</b> under the artist at the center to reveal their songs. Zoom out to explore connections for individual tracks. A ballad and a dance track by the same band can lead to different artists. Use <b>Related artists</b> to return to the network.'],
        ['Follow a genre', 'In <b>Genres</b>, follow Latin music → Tropical music → Bachata → Urban bachata. The branches show families and the styles that grew from them. Use them to place a sound, then return to <b>Artists</b> to explore more recordings.']
      ],
      note: ['Why do the results change?', 'The map for “Blinding Lights” starts with one song. The artist map compares The Weeknd’s available catalog with other artists’ songs. With the default settings, explore the dance pop connections to Dua Lipa and Tame Impala, or follow the more melancholy link to Lorde.']
    }
  }
];
