// Interchange is metadata only. Device paths and session credentials never
// travel with a track. Existing 0.5 libraries supply defaults for every field.
use super::*;
use serde_json::{json,Value};

fn field(v:&Value, key:&str, limit:usize)->String {
    v[key].as_str().unwrap_or("").trim().chars().filter(|c| !c.is_control()).take(limit).collect()
}
fn number(v:&Value, key:&str, limit:u64)->u64 {
    v[key].as_u64().or_else(||v[key].as_str()?.parse().ok()).unwrap_or(0).min(limit)
}
fn tuple(t:&Value)->Value {
    if !t.is_array() {return t.clone()}
    let art = t[5].as_str().unwrap_or("");
    json!({"album_id":t[0],"title":t[1],"artist":t[2],"album":t[3],"year":t[4],
           "cover":if art.is_empty(){String::new()}else{format!("https://{art}")},
           "apple":t[6],"genres":t[7]})
}
impl Library {
    pub fn invalidate(&mut self) {
        for row in &mut self.neighbors { *row=Default::default(); }
    }
    pub fn weights(&self)->affinity::Weights {
        self.state.weights.unwrap_or(affinity::PRESETS[self.preset()])
    }
    pub fn custom(&self)->bool {self.state.weights.is_some()}
    pub fn visual(&self)->(u8,u8,bool){(self.state.theme,self.state.shape,self.state.still)}
    pub fn source(&self)->u8 {self.state.source}
    pub fn offline(&self)->bool {self.state.offline}
    pub fn count_play(&mut self){
        let key=self.tracks[self.current].id.clone();
        let n=self.state.counts.entry(key).or_default();
        *n=n.saturating_add(1);
        self.persist();
    }
    pub fn loop_one(&self)->bool {self.state.repeat_one}
    pub fn continue_playing(&self)->bool {
        !self.state.queue.is_empty() || (!self.state.stop_at_end && !self.state.no_auto)
    }
    pub fn dequeue(&mut self)->Option<usize> {
        for _ in 0..self.state.queue.len() {
            let id=self.state.queue.remove(0);
            if self.state.queue.is_empty() && !self.state.repeat_all.is_empty(){
                self.state.queue.clone_from(&self.state.repeat_all);
            }
            if let Some(&idx)=self.index.get(&id) {
                self.persist(); return Some(idx);
            }
        }
        None
    }
    pub fn lookup(&self,id:&str)->Option<usize>{self.index.get(id).copied()}
    pub fn project(&self,i:usize)->Value {
        let t=&self.entries[i];
        json!({"id":t.id,"title":t.title,"artist":t.artist,"album":t.album,
        "album_id":t.album_id.parse::<u64>().unwrap_or(0),"albumKey":t.album_id,"album_artist":t.album_artist,
        "number":t.number,"language":t.language,"chords":t.chords,"structure":t.structure,"catalogDuration":t.duration,"year":t.year,"duration":t.duration,"bpm":t.bpm,"cover":t.cover,
        "genres":t.genres,"tags":t.tags,"apple":t.apple,"youtube":t.youtube,"spotify":t.spotify,
        "streams":t.streams,"rank":t.rank,"plays":self.state.counts.get(&t.id).copied().unwrap_or(0),
        "local":self.tracks[i].file.is_some(),"saved":self.is_saved(i)})
    }
    fn comparison(&self, i:usize)->Value {
        let m=affinity::compare(&self.entries[self.current],&self.entries[i],&self.weights());
        let mut t=self.project(i);
        t["score"]=json!(m.score);t["values"]=json!(m.values.map(|v|v.map(|x|x*100.)));t["criteria"]=json!(m.criteria);
        t["linked"]=json!(m.linked);t["star"]=json!(m.star);t["shared"]=json!(m.shared);t
    }
    fn resolve(&mut self, raw:&Value)->Option<String> {
        let v=tuple(raw);
        if let Some(id)=v["id"].as_str().filter(|k|self.index.contains_key(*k)){return Some(id.to_owned())}
        let title=field(&v,"title",200);
        let artist=field(&v,"artist",160);
        if title.is_empty(){return None}
        let mut album=field(&v,"album_id",120);
        if album.is_empty(){album=number(&v,"album_id",9_007_199_254_740_991).to_string();}
        if album=="0"{album.clear()}
        let key=title.to_lowercase();
        let artist_key=artist.to_lowercase();
        let mut fallback=None;
        for t in self.entries.iter().take(self.neighbors.len()) {
            if t.title.to_lowercase()!=key {continue}
            let same=!album.is_empty() && t.album_id==album;
            if same && (artist.is_empty() || t.artist.to_lowercase()==artist_key){return Some(t.id.clone())}
            if !artist.is_empty() && t.artist.to_lowercase()==artist_key && (album.is_empty()||t.album_id.is_empty()) {
                fallback=Some(t.id.clone())
            }
        }
        if fallback.is_some(){return fallback}
        if artist.is_empty() || self.state.imported.len()>=10000 {return None}
        let id=format!("import:{album}|{artist_key}|{key}");
        if self.index.contains_key(&id) {return Some(id)}
        let mut cover=field(&v,"cover",512);
        if !crate::media::valid_art(&cover){cover.clear()}
        let t=model::Track{id:id.clone(),recording:id.clone(),title,artist,album:field(&v,"album",180),
            album_artist:field(&v,"album_artist",160),album_id:album,cover,external:true,
            number:number(&v,"number",9999) as u16,year:number(&v,"year",2200) as u16,
            duration:number(&v,"duration",86400) as u32,bpm:v["bpm"].as_f64().unwrap_or(0.).clamp(0.,400.),
            apple:v["apple"].as_u64().map(|i|i.to_string()).unwrap_or_else(||field(&v,"apple",64)),
            youtube:v["youtube"].as_str().filter(|s|valid_video_id(s)).unwrap_or("").to_owned(),
            rank:number(&v,"rank",255) as u8,
            spotify:v["spotify"].as_str().filter(|s|s.len()==22 && s.bytes().all(|b|b.is_ascii_alphanumeric())).unwrap_or("").to_owned(),
            genres:v["genres"].as_array().into_iter().flatten().filter_map(|s|s.as_str()).take(8)
            .map(|s|s.chars().take(60).collect()).collect(),..Default::default()};
        // Insert ahead of the local-file suffix. Rebuild the local index once on commit.
        let i=self.neighbors.len();
        self.state.imported.push(t.clone());
        self.entries.insert(i,t.clone()); self.neighbors.push(Default::default());
        self.tracks.insert(i,Track::new(&t,None)); self.index.insert(id.clone(),i);
        Some(id)
    }
    fn remember(&mut self, id:&str, save:bool) {
        if save && !self.state.saved.iter().any(|k|k==id){self.state.saved.insert(0,id.to_owned())}
        if !save {self.state.saved.retain(|k|k!=id)}
    }
    fn combine(&mut self, op:&str, v:&Value)->i64 {
        let old=self.state.clone();
        let mut n=0i64;
        let web=op=="web";
        if (web && v["version"].as_u64()!=Some(1)) || (!web&&!v.is_array()){return -1}
        if op!="listsIn" {
            let raw=if web{&v["saved"]}else{v};
            for t in raw.as_array().into_iter().flatten().take(10000){
                if let Some(id)=self.resolve(t) {
                    if op!="tracksIn"{self.remember(&id,true)}
                    n+=1;
                }
            }
        }
        if web {
            for r in v["orbit"].as_array().into_iter().flatten().take(5000) {
                if let Some(id)=self.resolve(&r["track"]) {
                    if r["liked"]==true {self.remember(&id,true)}
                    let plays=self.state.counts.entry(id).or_default();
                    *plays=(*plays).max(number(r,"plays",1_000_000_000));
                    n+=1;
                }
            }
            for album in v["albums"].as_array().into_iter().flatten().take(500) {
                if let Some(a)=album[0].as_str().filter(|s|!s.is_empty()) {
                    let keys:Vec<_>=self.entries.iter().filter(|t|t.album_id==a).map(|t|t.id.clone()).collect();
                    for k in keys {self.remember(&k,true);n+=1;}
                }
            }
        }
        if web || op=="listsIn" {
            let lists=if web{&v["playlists"]}else{v};
            for entry in lists.as_array().into_iter().flatten().take(256) {
                let title=field(entry,"title",240);
                if title.is_empty(){continue}
                let mut ids=Vec::new();
                for row in entry["tracks"].as_array().into_iter().flatten().take(5000) {
                    if let Some(id)=self.resolve(row){ids.push(id)}
                }
                let p=self.state.playlists.entry(title).or_default();
                for id in ids {if !p.contains(&id){p.push(id)}n+=1;}
            }
        }
        if !self.persist(){
            self.entries=load_catalog();
            self.entries.extend(old.imported.iter().cloned());
            self.tracks=self.entries.iter().map(|e|Track::new(e,None)).collect();
            self.neighbors=vec![Default::default();self.entries.len()];
            self.state=old; self.rescan(); return -1
        }
        if self.state.imported.len()!=old.imported.len(){self.invalidate();self.rescan()}
        n
    }
    fn project_ids(&self, ids:&[String])->Vec<Value>{
        ids.iter().filter_map(|k|self.lookup(k)).map(|i|self.project(i)).collect()
    }
    pub fn call(&mut self, op:&str, v:&Value)->Value {
        match op{
            "all"=>return Value::Array((0..self.entries.len()).map(|i|self.project(i)).collect()),
            "saved"=>return Value::Array(self.project_ids(&self.state.saved)),
            "weights"=>return json!(self.weights()),
            "history"=>return Value::Array(self.project_ids(&self.state.history).into_iter().rev().collect()),
            "queue"=>return Value::Array(self.project_ids(&self.state.queue)),
            "lists"=>return Value::Array(self.state.playlists.iter().map(|(title,ids)|json!({"title":title,"tracks":self.project_ids(ids)})).collect()),
            "neighbors"=>return Value::Array(self.orbit().into_iter().map(|i|self.comparison(i)).collect()),
            "compare"=>return v.as_str().and_then(|id|self.lookup(id)).map(|i|self.comparison(i)).unwrap_or_default(),
            "options"=>return json!({"theme":self.state.theme,"shape":self.state.shape,"still":self.state.still,
                "language":self.state.language,"others":self.state.others,"source":self.state.source,"offline":self.state.offline,
                "loop":!self.state.repeat_all.is_empty(),"shuffle":self.state.shuffle,"auto":!self.state.no_auto,"repeat":self.state.repeat_one}),
            "setOptions"=>{
                self.state.theme=number(v,"theme",3) as u8;
                self.state.shape=number(v,"shape",2) as u8;
                self.state.still=v["still"]==true;self.state.language=number(v,"language",4) as u8;
                self.state.others=v["others"]==true;self.state.source=number(v,"source",2) as u8;
                self.state.offline=v["offline"]==true;self.state.shuffle=v["shuffle"]==true;
                self.state.no_auto=v["auto"]==false;self.state.repeat_one=v["repeat"]==true;
                self.invalidate();
            }
            "setWeights"=>{
                let Ok(w)=serde_json::from_value::<affinity::Weights>(v.clone()) else{return json!(false)};
                if w.iter().any(|&n|n>100)||w.iter().all(|&n|n==0){return json!(false)}
                self.state.weights=Some(w); self.invalidate();
            }
            "save"=>if let Some(k)=v["id"].as_str().filter(|id|self.index.contains_key(*id)){self.remember(k,v["save"]==true)},
            "tracksIn"|"savedIn"|"listsIn"|"web"=>return json!(self.combine(op,v)),
            "clearHistory"=>self.state.history.clear(),
            "replaceList"=>{
                let title=field(v,"title",240);
                if title.is_empty(){return json!(false)}
                let ids=v["ids"].as_array().into_iter().flatten().filter_map(|x|x.as_str())
                    .filter(|k|self.index.contains_key(*k)).take(5000).map(str::to_owned).collect();
                self.state.playlists.insert(title,ids);
            }
            "renameList"=>{
                let old=field(v,"title",240);
                let new=field(v,"newTitle",240);
                if new.is_empty()||self.state.playlists.contains_key(&new){return json!(false)}
                if let Some(list)=self.state.playlists.remove(&old){self.state.playlists.insert(new,list);}
                else{return json!(false)}
            }
            "removeList"=>{if let Some(k)=v.as_str(){self.state.playlists.remove(k);}},
            "queueAdd"=>if let Some(id)=v.as_str().filter(|id|self.index.contains_key(*id)){
                self.state.queue.push(id.into());
            },
            "queueSet"=>{
                self.state.queue=v["ids"].as_array().into_iter().flatten().filter_map(|i|i.as_str())
                  .filter(|id|self.index.contains_key(*id)).take(5000).map(str::to_owned).collect();
                self.state.stop_at_end=!self.state.queue.is_empty();
                self.state.repeat_all=if v["loop"]==true{self.state.queue.clone()}else{vec![]};
            }
            _=>return Value::Null,
        }
        json!(self.persist())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migration_import_and_queue(){
        let docs=std::env::temp_dir().join(format!("sx060-{}",std::process::id()));
        fs::create_dir_all(&docs).unwrap();
        fs::write(docs.join(STATE_FILE),br#"{"preset":2,"saved":["file:Song.mp3"],"current":"file:Song.mp3"}"#).unwrap();
        fs::write(docs.join("Song.mp3"),b"test").unwrap();
        let mut l=Library::open(&docs);
        let remote=json!({"version":1,"saved":[["12345","Example","Example band","Demo",2024,"",0,[]]],
            "playlists":[{"title":"Demo","tracks":[["12345","Example"]]}]});
        assert_eq!(l.call("web",&remote),json!(2));
        assert_eq!(l.call("web",&remote),json!(2));
        assert_eq!(l.call("saved",&Value::Null).as_array().unwrap().len(),2);
        assert_eq!(l.tracks[l.current].id,"file:Song.mp3");
        assert_eq!(l.call("lists",&Value::Null)[0]["tracks"][0]["title"],"Example");
        assert_eq!(l.call("setWeights",&json!(vec![0;8])),json!(false));
        assert_eq!(l.call("setWeights",&json!([1,2,3,4,5,6,7,8])),json!(true));
        let id=l.state.saved[0].clone();
        l.call("queueSet",&json!({"ids":[id]}));
        let mut l=Library::open(&docs);
        assert_eq!(l.weights(),[1,2,3,4,5,6,7,8]);
        l.advance(); assert_eq!(l.tracks[l.current].title,"Example");
        assert!(!l.continue_playing());
        fs::remove_dir_all(docs).unwrap();
    }
}

impl Library {
    pub fn upcoming(&self)->Option<usize>{
        if let Some(i)=self.state.queue.iter().find_map(|id|self.lookup(id)){return Some(i)}
        if self.state.shuffle || !self.continue_playing(){return None}
        self.orbit().into_iter().min_by_key(|&i|self.state.history.iter().rposition(|id|
            self.index.get(id).is_some_and(|&j| self.entries[j].recording==self.entries[i].recording)))
    }
}
