// Keep the verified music/video pairs in one place across iOS and Desktop.
fn main() {
    let src="../desktop/src/services/lists.rs";
    println!("cargo:rerun-if-changed={src}");
    let text=std::fs::read_to_string(src).unwrap();
    let start=text.find("const LOCAL_MUSIC:").expect("Desktop must expose its verified music catalog");
    let end=text[start..].find("\n];").expect("music data not terminated")+start+3;
    let output=std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    std::fs::write(output.join("music.rs"),&text[start..end]).unwrap();
}
