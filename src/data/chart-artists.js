// Ediciones de Apple Music (EE. UU.) para abrir el mapa aun sin conexión
// al buscador. Las pistas son una selección, con temas solo para topicTrack.
const chartArtists = [
  {
    id:'1560734944', title:'SOUR', artist:'Olivia Rodrigo',
    year:2021, storeGenre:'Pop',
    tracks:['drivers license','traitor','deja vu','good 4 u'],
    storeIds:{'drivers license':1560735424,traitor:1560735421,'deja vu':1560735548,'good 4 u':1560735551},
    tags:['pop','guitarras','piano','balada','melancolía'],
    profileGenres:['pop','pop rock','pop punk'],
    topicTrack:'drivers license', topics:['ruptura','desamor','recuerdos'],
    cover:'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/33/fd/32/33fd32b1-0e43-9b4a-8ed6-19643f23544e/21UMGIM26092.rgb.jpg/600x600cc.webp',
    url:'https://music.apple.com/us/album/sour/1560734944', origin:'apple', complete:false
  },
  {
    id:'1818408501', title:'One Thing At A Time', artist:'Morgan Wallen',
    year:2023, storeGenre:'Country',
    tracks:['Last Night','Everything I Love','One Thing At A Time','Thinkin’ Bout Me'],
    storeIds:{'last night':1818408858,'everything i love':1818424374,'one thing at a time':1818424391,'thinkin’ bout me':1818425528},
    tags:['country','guitarras','acústico','bajo','ritmo urbano'],
    profileGenres:['country','country pop','country rock'],
    topicTrack:'Last Night', topics:['relación conflictiva','recuerdos','reconciliación'],
    cover:'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/82/eb/b3/82ebb3c6-2bd4-31fd-0eb9-57667f3590e1/00602455239419_Cover.jpg/600x600cc.webp',
    url:'https://music.apple.com/us/album/one-thing-at-a-time/1818408501', origin:'apple', complete:false
  },
  {
    id:'1749121114', title:'hungover', artist:'Ella Langley',
    year:2024, storeGenre:'Country',
    tracks:['nicotine','you look like you love me','paint the town blue','cowboy friends'],
    storeIds:{nicotine:1749121126,'you look like you love me':1749121123,'paint the town blue':1749121559,'cowboy friends':1749121564},
    artists:{'you look like you love me':'Ella Langley & Riley Green'},
    tags:['country','guitarras','acústico','balada','melancolía'],
    profileGenres:['country','country rock','honky tonk'],
    topicTrack:'nicotine', topics:['deseo','dependencia'],
    cover:'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/62/33/40/62334080-6129-4d0c-086b-921cc956cb7a/196872090895.jpg/600x600cc.webp',
    url:'https://music.apple.com/us/album/hungover/1749121114', origin:'apple', complete:false
  }
];
