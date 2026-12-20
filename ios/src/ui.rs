// UIKit calls the delegate and CADisplayLink on the main thread. No view or
// player pointer is sent to the network workers. Each retained image is owned
// by NSCache or by the button presenting it.
use crate::{
    audio, drawing,
    geometry::Sky,
    library::Library,
    media::{Event, Media},
    objc::*,
    video,
};
use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    time::Instant,
};
use Rect as R;
extern "C" {
    fn SXPresent(host: Id, tag:isize);
    fn SXInstallGestures(canvas:Id);
    fn SXCheckIn(host: Id);
    fn SXSelfTests()->bool;
    fn UIAccessibilityIsReduceMotionEnabled()->bool;
    static NSRunLoopCommonModes: Id;
    static NSFileProtectionKey: Id;
    static NSFileProtectionCompleteUntilFirstUserAuthentication: Id;
}

const MINT: u32 = 0x52e3d8;
const ICE: u32 = 0xeef3ff;
const MUTED: u32 = 0xa2aec9;
const PANEL: u32 = 0x15192d;
const GOLD: u32 = 0xffcf74;
const BASE: u32 = 0x090d1c;
use crate::desktop::affinity::PRESET_NAMES_ES as PRESETS;

#[repr(C)]
#[derive(Default, Copy, Clone, PartialEq)]
struct Insets {
    top: f64,
    left: f64,
    bottom: f64,
    right: f64,
}
#[repr(C)]
#[derive(Copy, Clone)]
struct Size {
    w: f64,
    h: f64,
}
#[derive(PartialEq, Clone, Copy)]
enum Page {
    Map,
    Search,
    Saved,
    Local,
    Affinity,
    Privacy,
    Video,
}

struct App {
    me: Id,
    window: Id,
    controller: Id,
    root: Id,
    link: Id,
    docs: PathBuf,
    lib: Library,
    media: Media,
    cache: Id,
    logo: Id,
    started: Instant,
    paused_at: Option<f64>,
    offset: f64,
    flight: Option<(Rect, Instant)>,
    last: Sky,
    wrap: Id,
    canvas: Id,
    layer: Id,
    planets: [Id; 9],
    captions: [Id; 8],
    orbit: Vec<usize>,
    play: Id,
    heart: Id,
    slider: Id,
    clock: Id,
    subtitle: Id,
    source: Id,
    size: Rect,
    insets: Insets,
    page: Page,
    list: Id,
    query: String,
    web: Id,
    consented: bool,
    request: u64,
    loading: bool,
    ready: bool,
    status: String,
    frame_count: u32,
    smoke: u8,
}
thread_local! {static APP:RefCell<Option<App>>=const{RefCell::new(None)};}
fn with(f: impl FnOnce(&mut App)) {
    APP.with(|state| {
        if let Ok(mut s) = state.try_borrow_mut() {
            if let Some(app) = s.as_mut() {
                f(app)
            }
        }
    })
}
unsafe fn color(c: u32) -> Id {
    send4(
        class("UIColor"),
        "colorWithRed:green:blue:alpha:",
        (c >> 16) as f64 / 255.,
        ((c >> 8) & 255) as f64 / 255.,
        (c & 255) as f64 / 255.,
        1f64,
    )
}
unsafe fn frame(v: Id, r: Rect) {
    send1::<(), _>(v, "setFrame:", r)
}
unsafe fn bg(v: Id, c: u32) {
    send1::<(), _>(v, "setBackgroundColor:", color(c))
}
unsafe fn tint(v: Id, c: u32) {
    send1::<(), _>(v, "setTintColor:", color(c))
}
unsafe fn content(v: Id, s: &str) {
    send1::<(), _>(v, "setText:", ns(s))
}
unsafe fn rounded(v: Id, r: f64) {
    send1::<(), _>(send0::<Id>(v, "layer"), "setCornerRadius:", r);
    send1::<(), _>(v, "setClipsToBounds:", true)
}
unsafe fn outline(v: Id, c: u32, w: f64) {
    let layer: Id = send0(v, "layer");
    send1::<(), _>(layer, "setBorderColor:", send0::<Id>(color(c), "CGColor"));
    send1::<(), _>(layer, "setBorderWidth:", w)
}
unsafe fn view(parent: Id, name: &str, r: Rect) -> Id {
    let v: Id = send1(send0::<Id>(class(name), "alloc"), "initWithFrame:", r);
    send1::<(), _>(parent, "addSubview:", v);
    send0::<()>(v, "release");
    v
}
unsafe fn label(parent: Id, r: Rect, s: &str, size: f64, bold: bool, c: u32, align: isize) -> Id {
    let v = view(parent, "UILabel", r);
    content(v, s);
    let f: Id = send1(
        class("UIFont"),
        if bold {
            "boldSystemFontOfSize:"
        } else {
            "systemFontOfSize:"
        },
        size,
    );
    send1::<(), _>(v, "setFont:", f);
    send1::<(), _>(v, "setTextColor:", color(c));
    send1::<(), _>(v, "setTextAlignment:", align);
    v
}
unsafe fn picture(v: Id, img: Id) {
    send2::<(), _, _>(v, "setImage:forState:", img, 0usize)
}
unsafe fn symbol(v: Id, name: &str) {
    picture(v, send1(class("UIImage"), "systemImageNamed:", ns(name)))
}
unsafe fn title(v: Id, s: &str) {
    send2::<(), _, _>(v, "setTitle:forState:", ns(s), 0usize)
}
unsafe fn button(p: Id, me: Id, r: Rect, tag: isize, icon: &str, caption: &str, c: u32) -> Id {
    let b = view(p, "UIButton", r);
    send1::<(), _>(b, "setTag:", tag);
    send3::<(), _, _, _>(
        b,
        "addTarget:action:forControlEvents:",
        me,
        sel("tap:"),
        1usize << 6,
    );
    send1::<(), _>(b, "setAccessibilityLabel:", ns(caption));
    tint(b, c);
    if !icon.is_empty() {
        symbol(b, icon)
    } else {
        title(b, caption);
        send2::<(), _, _>(b, "setTitleColor:forState:", color(c), 0usize);
        let font: Id = send1(class("UIFont"), "boldSystemFontOfSize:", 14f64);
        send1::<(), _>(send0::<Id>(b, "titleLabel"), "setFont:", font);
    }
    b
}
unsafe fn row_button(p: Id, me: Id, r: Rect, tag: isize, caption: &str, active: bool) -> Id {
    let b = button(p, me, r, tag, "", caption, if active { BASE } else { ICE });
    bg(b, if active { MINT } else { 0x222942 });
    rounded(b, 14.);
    b
}
fn fmt(t: f64) -> String {
    let s = t.max(0.) as u32;
    format!("{}:{:02}", s / 60, s % 60)
}
unsafe fn file_url(path: &Path) -> Id {
    send1(
        class("NSURL"),
        "fileURLWithPath:",
        ns(&path.to_string_lossy()),
    )
}
unsafe fn open_link(s: &str) {
    let app: Id = send0(class("UIApplication"), "sharedApplication");
    let url: Id = send1(class("NSURL"), "URLWithString:", ns(s));
    send3::<(), _, _, _>(
        app,
        "openURL:options:completionHandler:",
        url,
        send0::<Id>(class("NSDictionary"), "dictionary"),
        nil,
    )
}
impl App {
    unsafe fn new(me: Id) -> Self {
        let screen: Id = send0(class("UIScreen"), "mainScreen");
        let bounds: Rect = send0(screen, "bounds");
        let window: Id = send1(
            send0::<Id>(class("UIWindow"), "alloc"),
            "initWithFrame:",
            bounds,
        );
        let controller: Id = send0(class("SXRootController"), "new");
        let root: Id = send0(controller, "view");
        bg(root, BASE);
        tint(root, MINT);
        send1::<(), _>(window, "setRootViewController:", controller);
        send0::<()>(window, "makeKeyAndVisible");
        let fm: Id = send0(class("NSFileManager"), "defaultManager");
        let urls: Id = send2(fm, "URLsForDirectory:inDomains:", 9usize, 1usize);
        let docs = PathBuf::from(text(send0(send0::<Id>(urls, "firstObject"), "path")));
        let _ = std::fs::create_dir_all(docs.join("Music"));
        let lib = Library::open(&docs);
        let cache: Id = send0(class("NSCache"), "new");
        send1::<(), _>(cache, "setCountLimit:", 36usize);
        let logo: Id = send1(class("UIImage"), "imageNamed:", ns("logo"));
        // Keep the placeholder alive across UIKit image-cache eviction.
        send0::<Id>(logo, "retain");
        let link: Id = send2(
            class("CADisplayLink"),
            "displayLinkWithTarget:selector:",
            me,
            sel("animate:"),
        );
        send1::<(), _>(link, "setPreferredFramesPerSecond:", 30isize);
        send2::<(), _, _>(
            link,
            "addToRunLoop:forMode:",
            send0::<Id>(class("NSRunLoop"), "mainRunLoop"),
            NSRunLoopCommonModes,
        );
        Self {
            me,
            window,
            controller,
            root,
            link,
            docs,
            lib,
            media: Media::new(),
            cache,
            logo,
            started: Instant::now(),
            paused_at: None,
            offset: 0.,
            flight: None,
            last: Sky::default(),
            wrap: nil,
            canvas: nil,
            layer: nil,
            planets: [nil; 9],
            captions: [nil; 8],
            orbit: Vec::new(),
            play: nil,
            heart: nil,
            slider: nil,
            clock: nil,
            subtitle: nil,
            source: nil,
            size: R::default(),
            insets: Insets::default(),
            page: Page::Map,
            list: nil,
            query: String::new(),
            web: nil,
            consented: false,
            request: 0,
            loading: false,
            ready: false,
            status: String::new(),
            frame_count: 0,
            smoke: 0,
        }
    }
    unsafe fn rebuild(&mut self) {
        send0::<()>(self.wrap, "removeFromSuperview");
        self.size = send0(self.root, "bounds");
        self.insets = send0(self.root, "safeAreaInsets");
        let s = self.insets;
        let w = self.size.w - s.left - s.right;
        let h = self.size.h - s.top - s.bottom;
        self.wrap = view(self.root, "UIView", R::new(s.left, s.top, w, h));
        let theme=self.lib.visual().0;
        bg(self.root,match theme{1=>0x050505,2=>0x1c102b,3=>0x032125,_=>BASE});
        // These are borrowed references into the old view hierarchy.
        self.play = nil;
        self.heart = nil;
        self.clock = nil;
        self.slider = nil;
        self.source = nil;
        self.planets = [nil; 9];
        self.captions = [nil; 8];
        self.canvas = nil;
        self.subtitle = nil;
        self.list = nil;
        if self.page == Page::Video {
            button(
                self.wrap,
                self.me,
                R::new(0., 0., 48., 46.),
                10,
                "chevron.left",
                "Volver",
                MINT,
            );
            label(
                self.wrap,
                R::new(50., 0., w - 100., 46.),
                if self.lib.video_choice().is_some_and(|v|v.1) {"YouTube Music"}else{"YouTube"},
                17.,
                true,
                ICE,
                1,
            );
            button(self.wrap,self.me,R::new(w-48.,0.,46.,46.),18,"quote.bubble","Letras",MINT);
            let vw=if w>h && w>=530.{w*0.56}else{w};
            let vh = (h - 54.).min((vw * 0.5625).max(210.));
            let r = R::new(0., 48., vw, vh);
            if vh < 200. || w < 200. {
                self.close_web();
                self.page = Page::Map;
                self.rebuild();
                return;
            }
            if self.web.is_null() {
                let id = self.lib.video_choice().map(|p|p.0).unwrap_or("");
                self.web = video::show(self.wrap, r, id);
                if self.web.is_null() {
                    self.status = "Video no disponible".into();
                    self.page = Page::Map;
                    self.rebuild();
                }
            } else {
                send1::<(), _>(self.wrap, "addSubview:", self.web);
                video::resize(self.web, r)
            }
            return;
        }
        if self.page != Page::Map {
            self.panel(w, h);
            return;
        }
        let logo = view(self.wrap, "UIImageView", R::new(15., 9., 31., 31.));
        send1::<(), _>(logo, "setImage:", self.logo);
        rounded(logo, 9.);
        label(
            self.wrap,
            R::new(53., 0., w - 241., 48.),
            "iSonexo",
            if w<330. {16.} else {20.},
            true,
            ICE,
            0,
        );
        for (i, (icon, name, tag)) in [
            ("magnifyingglass", "Buscar", 1),
            ("bookmark", "Guardados", 2),
            ("folder", "Mi música", 3),
            ("ellipsis.circle", "Más", 17),
        ]
        .iter()
        .enumerate()
        {
            button(
                self.wrap,
                self.me,
                R::new(w - 186. + 45. * i as f64, 1., 44., 46.),
                *tag,
                icon,
                name,
                ICE,
            );
        }
        let wide = w > h * 1.24 && w >= 550.;
        let pw = if wide {
            (w * 0.44).clamp(282., 410.)
        } else {
            (w - 24.).min(520.)
        };
        let ph = if h < 400. { 173. } else { 201. };
        let px = if wide { w - pw - 8. } else { (w - pw) / 2. };
        let py = if wide {
            (h - ph + 44.) / 2.
        } else {
            h - ph - 8.
        };
        let mw = if wide { px - 6. } else { w };
        let mh = if wide { h - 100. } else { py - 100. };
        let canvas = view(self.wrap, "UIView", R::new(0., 50., mw, mh));
        let actual = view(canvas,"ISonexoMap",R::new(0.,0.,mw,mh));
        send1::<(), _>(actual,"setOpaque:",false);
        send1::<(), _>(actual,"setUserInteractionEnabled:",false);
        self.layer=actual;
        self.canvas = canvas;
        SXInstallGestures(canvas);
        send1::<(), _>(canvas, "setOpaque:", false);
        self.orbit = self.lib.orbit();
        for i in 0..=self.orbit.len() {
            let index = if i == self.orbit.len() {
                self.lib.current
            } else {
                self.orbit[i]
            };
            let track = &self.lib.tracks[index];
            let center = index == self.lib.current;
            let tag = if center { 4 } else { 20 + i as isize };
            let b = button(
                canvas,
                self.me,
                R::default(),
                tag,
                "",
                &format!("{} · {}", track.title, track.artist),
                ICE,
            );
            let slot = if center { 8 } else { i };
            self.planets[slot] = b;
            title(b, "");
            send1::<(), _>(b, "setContentHorizontalAlignment:", 3isize);
            send1::<(), _>(b, "setContentVerticalAlignment:", 3isize);
            let image_view: Id = send0(b, "imageView");
            send1::<(), _>(image_view, "setContentMode:", 2isize);
            bg(b, PANEL);
            outline(
                b,
                if center {
                    MINT
                } else if i == 0 {
                    GOLD
                } else {
                    0x586680
                },
                if center || i == 0 { 2. } else { 0.8 },
            );
            if !center {
                self.captions[i] = label(
                    canvas,
                    R::default(),
                    &track.title,
                    if mw > 620. { 14. } else { 11.5 },
                    true,
                    if i == 0 { GOLD } else { ICE },
                    1,
                );
            }
        }
        self.paint_art();
        self.animate();
        let half = ((mw - 34.) / 2.).min(180.);
        row_button(
            self.wrap,
            self.me,
            R::new(mw / 2. - half - 4., mh + 50., half, 44.),
            8,
            if self.paused_at.is_some() {
                "Girar"
            } else {
                "Pausar giro"
            },
            false,
        );
        row_button(
            self.wrap,
            self.me,
            R::new(mw / 2. + 4., mh + 50., half, 44.),
            9,
            &format!("Afinidad · {}", if self.lib.custom(){"Manual"}else{PRESETS[self.lib.preset()]}),
            false,
        );
        let dock = view(self.wrap, "UIView", R::new(px, py, pw, ph));
        bg(dock,match theme {1=>0x18181c,2=>0x302142,3=>0x10383d,_=>PANEL});
        rounded(dock, 25.);
        outline(dock, 0x2b3550, 1.);
        let tr = &self.lib.tracks[self.lib.current];
        label(
            dock,
            R::new(19., 12., pw - 80., 25.),
            &tr.title,
            19.,
            true,
            ICE,
            0,
        );
        label(
            dock,
            R::new(19., 37., pw - 80., 18.),
            &tr.artist,
            14.,
            false,
            MUTED,
            0,
        );
        self.heart = button(
            dock,
            self.me,
            R::new(pw - 57., 12., 44., 44.),
            7,
            "heart",
            "Guardar",
            MINT,
        );
        self.slider = view(dock, "UISlider", R::new(18., 55., pw - 118., 33.));
        send1::<(), _>(self.slider, "setContinuous:", false);
        send3::<(), _, _, _>(
            self.slider,
            "addTarget:action:forControlEvents:",
            self.me,
            sel("seek:"),
            1usize << 12,
        );
        self.clock = label(
            dock,
            R::new(pw - 95., 55., 80., 33.),
            "",
            11.5,
            false,
            MUTED,
            2,
        );
        let cy = if ph < 200. { 105. } else { 115. };
        for (tag, x, icon, caption) in [
            (5, -68., "backward.end.fill", "Anterior"),
            (4, 0., "play.fill", "Reproducir o pausar"),
            (6, 68., "forward.end.fill", "Siguiente"),
        ] {
            let d = if tag == 4 { 50. } else { 44. };
            let b = button(
                dock,
                self.me,
                R::new(pw / 2. + x - d / 2., cy - d / 2., d, d),
                tag,
                icon,
                caption,
                if tag == 4 { BASE } else { ICE },
            );
            if tag == 4 {
                bg(b, MINT);
                rounded(b, d / 2.);
                self.play = b
            }
        }
        self.source = button(
            dock,
            self.me,
            R::new(pw - 58., cy - 22., 44., 44.),
            28,
            "play.rectangle.fill",
            "Fuente de reproducción",
            0xff637d,
        );

        button(
            dock,
            self.me,
            R::new(10., cy - 22., 44., 44.),
            18,
            "quote.bubble",
            "Letras sincronizadas",
            MINT,
        );
        self.subtitle = label(
            dock,
            R::new(10., ph - 40., pw - 20., 32.),
            "",
            12.5,
            false,
            MUTED,
            1,
        );
        send1::<(), _>(self.subtitle, "setNumberOfLines:", 2isize);
        self.refresh();
    }
    unsafe fn panel(&mut self, w: f64, h: f64) {
        let width = w.min(602.);
        let x = (w - width) * 0.5;
        let p = view(self.wrap, "UIView", R::new(x, 0., width, h));
        bg(p, PANEL);
        rounded(p, 22.);
        button(
            p,
            self.me,
            R::new(4., 6., 44., 44.),
            10,
            "chevron.left",
            "Volver",
            MINT,
        );
        let name = match self.page {
            Page::Search => "Buscar",
            Page::Saved => "Guardados",
            Page::Local => "Mi música",
            Page::Affinity => "Afinidad musical",
            _ => "YouTube",
        };
        label(
            p,
            R::new(56., 0., width - 112., 56.),
            name,
            19.,
            true,
            ICE,
            1,
        );
        let top = match self.page {
            Page::Search => {
                let search = view(p, "UISearchBar", R::new(6., 55., width - 12., 54.));
                send1::<(), _>(search, "setSearchBarStyle:", 2isize);
                send1::<(), _>(search, "setPlaceholder:", ns("Canción, artista o álbum"));
                content(search, &self.query);
                send1::<(), _>(search, "setDelegate:", self.me);
                112.
            }
            Page::Local => {
                row_button(
                    p,
                    self.me,
                    R::new(17., 57., width - 34., 46.),
                    12,
                    "Importar desde Archivos",
                    true,
                );
                let info = if self.status.starts_with("Importación") {
                    self.status.as_str()
                } else {
                    "Tus archivos se reproducen completos, incluso con la pantalla bloqueada."
                };
                let l = label(
                    p,
                    R::new(17., 106., width - 34., 54.),
                    info,
                    14.,
                    false,
                    MUTED,
                    0,
                );
                send1::<(), _>(l, "setNumberOfLines:", 3isize);
                166.
            }
            _ => 58.,
        };
        self.list = view(p, "UIScrollView", R::new(0., top, width, h - top));
        send1::<(), _>(self.list, "setKeyboardDismissMode:", 1isize);
        self.rows();
    }
    unsafe fn rows(&self) {
        let list = self.list;
        if list.is_null() {
            return;
        }
        let children: Id = send0(list, "subviews");
        for i in 0..send0::<usize>(children, "count") {
            let v: Id = send1(children, "objectAtIndex:", i);
            if send0::<isize>(v, "tag") == -400 {
                send0::<()>(v, "removeFromSuperview");
            }
        }
        let bounds: R = send0(list, "bounds");
        let w = bounds.w;
        let body = view(list, "UIView", R::new(0., 0., w, bounds.h));
        send1::<(), _>(body, "setTag:", -400isize);
        let mut y = 8.;
        if self.page == Page::Affinity {
            let hint = label(
                body,
                R::new(20., y, w - 40., 50.),
                "Elige qué pesa más al calcular las ocho conexiones de tu órbita.",
                15.,
                false,
                MUTED,
                0,
            );
            send1::<(), _>(hint, "setNumberOfLines:", 3isize);
            y += 62.;
            for (i, s) in PRESETS.iter().enumerate() {
                row_button(
                    body,
                    self.me,
                    R::new(18., y, w - 36., 49.),
                    30 + i as isize,
                    s,
                    !self.lib.custom() && self.lib.preset() == i,
                );
                y += 59.;
            }
            row_button(body,self.me,R::new(18.,y,w-36.,49.),19,"Ajustar las ocho afinidades",self.lib.custom()); y+=59.;
        } else if self.page == Page::Privacy {
            let hint=label(body,R::new(20.,y,w-40.,210.),"iSonexo usa los servicios de la API de YouTube. Al continuar, aceptas las condiciones de YouTube. Google recibirá solicitudes del reproductor y podrá procesar datos como la dirección IP y el video elegido.\n\nEl video se detiene al salir o bloquear la pantalla. Tus archivos y guardados se mantienen en este dispositivo.",15.,false,ICE,0);
            send1::<(), _>(hint, "setNumberOfLines:", 0isize);
            send1::<(), _>(hint, "setLineBreakMode:", 0isize);
            let size: Size = send1(
                hint,
                "sizeThatFits:",
                Size {
                    w: w - 40.,
                    h: 2000.,
                },
            );
            frame(hint, R::new(20., y, w - 40., size.h + 2.));
            y += size.h + 24.;
            for (tag, name) in [
                (13, "Aceptar y ver el video"),
                (14, "Condiciones de YouTube"),
                (15, "Privacidad de Google"),
                (16, "Privacidad de iSonexo"),
            ] {
                row_button(
                    body,
                    self.me,
                    R::new(16., y, w - 32., 48.),
                    tag,
                    name,
                    tag == 13,
                );
                y += 56.;
            }
        } else {
            let rows = match self.page {
                Page::Search => self.lib.search(&self.query),
                Page::Saved => self.lib.saved(),
                _ => self.lib.local(),
            };
            if rows.is_empty() {
                let message = match self.page {
                    Page::Local => "Importa archivos MP3, M4A, FLAC o WAV.",
                    Page::Saved => "Toca el corazón para guardar una canción.",
                    _ => "Prueba con otro título o artista.",
                };
                let hint = label(
                    body,
                    R::new(18., y, w - 36., 76.),
                    message,
                    15.,
                    false,
                    MUTED,
                    1,
                );
                send1::<(), _>(hint, "setNumberOfLines:", 3isize);
            }
            for i in rows {
                let tr = &self.lib.tracks[i];
                let b = button(
                    body,
                    self.me,
                    R::new(12., y, w - 24., 59.),
                    100 + i as isize,
                    "",
                    &tr.title,
                    ICE,
                );
                title(b, "");
                if i == self.lib.current {
                    bg(b, 0x24334a);
                    rounded(b, 13.);
                }
                let a = label(
                    b,
                    R::new(9., 5., w - 83., 24.),
                    &tr.title,
                    16.,
                    true,
                    ICE,
                    0,
                );
                send1::<(), _>(a, "setUserInteractionEnabled:", false);
                label(
                    b,
                    R::new(9., 29., w - 83., 23.),
                    &tr.artist,
                    14.,
                    false,
                    MUTED,
                    0,
                );
                let img = view(b, "UIImageView", R::new(w - 60., 19., 20., 20.));
                send1::<(), _>(
                    img,
                    "setImage:",
                    send1::<Id, _>(
                        class("UIImage"),
                        "systemImageNamed:",
                        ns(if tr.file.is_some() {
                            "waveform"
                        } else {
                            "play.circle"
                        }),
                    ),
                );
                tint(img, MINT);
                y += 61.;
            }
        }
        frame(body, R::new(0., 0., w, y + 24.));
        send1::<(), _>(
            list,
            "setContentSize:",
            Size {
                w,
                h: y + if self.page == Page::Search { 350. } else { 24. },
            },
        );
        send1::<(), _>(list, "setContentOffset:", Point::default());
    }
    unsafe fn paint_art(&mut self) {
        if self.page != Page::Map {
            return;
        }
        for (slot, i) in
            std::iter::once((8, self.lib.current)).chain(self.orbit.iter().copied().enumerate())
        {
            let key = &self.lib.tracks[i].cover;
            let mut img: Id = send1(self.cache, "objectForKey:", ns(key));
            if img == nil {
                if !key.is_empty() && !self.lib.offline() {
                    self.media.request_cover(key)
                }
                img = self.logo
            }
            picture(self.planets[slot], img)
        }
    }
    unsafe fn animate(&mut self) {
        let canvas = self.canvas;
        if canvas.is_null() {
            return;
        }
        let r: R = send0(canvas, "bounds");
        let t = self
            .paused_at
            .unwrap_or_else(|| self.started.elapsed().as_secs_f64() - self.offset);
        let (_,shape,still)=self.lib.visual();
        let still=still || UIAccessibilityIsReduceMotionEnabled();
        let mut sky = Sky::orbit(r.w, r.h, self.orbit.len(), if still{0.}else{t});
        let radius=|d:f64|match shape{1=>d*0.16,2=>0.,_=>d*0.5};
        if still {self.flight=None;}
        if !still && self.flight.is_none() && self.ready && self.lib.continue_playing() && !self.lib.loop_one() {
            let (p,d)=audio::progress();
            if d>0. && p>0. && d-p<3.0 && sky.count>0 && self.lib.tracks[self.lib.current].file.is_none() {
                let u=(1.-(d-p)/3.).clamp(0.,1.);
                if let Some(i)=self.lib.upcoming().and_then(|n|self.orbit.iter().position(|i|*i==n)) {
                    sky.fuse(i,u);
                }
            }
        }
        let mut alpha = 1.;
        if let Some((start, time)) = self.flight {
            let u = time.elapsed().as_secs_f64() / 0.86;
            sky.fly(start, u);
            alpha = (u * 1.2).clamp(0., 1.);
            if u >= 1. {
                self.flight = None
            }
        }
        for (i, bounds) in sky.nodes.iter().enumerate().take(sky.count) {
            let v = self.planets[i];
            frame(v, *bounds);
            rounded(v, radius(bounds.w));
            send1::<(), _>(v, "setAlpha:", alpha);
            let center = bounds.center();
            let width = (r.w * 0.225).clamp(62., 148.);
            let y = if center.y < r.h / 2. {
                bounds.y - 20.
            } else {
                bounds.y + bounds.h + 1.
            };
            let cap = self.captions[i];
            let x = (center.x - width / 2.).clamp(0., (r.w - width).max(0.));
            frame(cap, R::new(x, y.clamp(0., (r.h - 20.).max(0.)), width, 19.));
            send1::<(), _>(cap, "setAlpha:", if r.h < 240. { 0. } else { alpha });
        }
        frame(self.planets[8], sky.focus);
        rounded(self.planets[8], radius(sky.focus.w));
        self.last = sky;
        drawing::update(sky);
        send0::<()>(self.layer, "setNeedsDisplay")
    }
    unsafe fn tick(&mut self) {
        #[cfg(any(target_abi = "sim", target_arch = "x86_64"))]
        if self.smoke == 1 {
            let shared: Id = send0(class("UIApplication"), "sharedApplication");
            if send0::<isize>(shared, "applicationState") == 0
                && audio::progress().0 > 0.5
                && !self.docs.join("Playing.txt").exists()
            {
                std::fs::write(self.docs.join("Playing.txt"), "Go to background").unwrap();
                // Go through the public UIKit Settings link so the host's
                // simulator-command latency is not part of the media clock.
                extern "C" {
                    static UIApplicationOpenSettingsURLString: Id;
                }
                eprintln!(
                    "Active playback at {:.2}s. Opening Settings via UIKit",
                    audio::progress().0
                );
                open_link(&text(UIApplicationOpenSettingsURLString));
            }
        }
        if send0::<Rect>(self.root, "bounds") != self.size
            || send0::<Insets>(self.root, "safeAreaInsets") != self.insets
        {
            self.flight = None;
            self.rebuild()
        }
        if self.paused_at.is_none() || self.flight.is_some() {
            self.animate()
        }
        self.frame_count = self.frame_count.wrapping_add(1);
        if self.frame_count % 12 == 0 {
            self.timer()
        }
        self.poll();
    }
    unsafe fn poll(&mut self) {
        let mut art = false;
        while let Some(event) = self.media.poll() {
            match event {
                Event::Cover(key, bytes) => {
                    let data: Id = send2(
                        class("NSData"),
                        "dataWithBytes:length:",
                        bytes.as_ptr(),
                        bytes.len(),
                    );
                    let img: Id = send1(class("UIImage"), "imageWithData:", data);
                    if !img.is_null() {
                        send2::<(), _, _>(self.cache, "setObject:forKey:", img, ns(&key));
                        art = true;
                    }
                }
                Event::Preview(n, url) if self.loading && n == self.request => {
                    self.loading = false;
                    if let Some(url) = url {
                        self.start_url(send1(class("NSURL"), "URLWithString:", ns(&url)));
                    } else {
                        self.status =
                            "Sin muestra disponible. Prueba YouTube o importa tu archivo.".into();
                        self.refresh();
                    }
                }
                _ => {}
            }
        }
        if art {
            self.paint_art()
        }
    }
    unsafe fn timer(&self) {
        if self.page != Page::Map || self.subtitle.is_null() {
            return;
        }
        let (pos, dur) = audio::progress();
        if !send0::<bool>(self.slider, "isTracking") {
            send1::<(), _>(
                self.slider,
                "setValue:",
                if dur > 0. { (pos / dur) as f32 } else { 0f32 },
            );
        }
        send1::<(), _>(self.slider, "setEnabled:", dur > 0.);
        content(
            self.clock,
            &format!(
                "{} / {}",
                fmt(pos),
                if dur > 0. {
                    fmt(dur)
                } else {
                    "–:––".to_string()
                }
            ),
        );
    }
    unsafe fn refresh(&self) {
        if self.page != Page::Map || self.subtitle.is_null() {
            return;
        }
        let tr = &self.lib.tracks[self.lib.current];
        symbol(
            self.play,
            if self.loading || audio::playing() {
                "pause.fill"
            } else {
                "play.fill"
            },
        );
        let saved = self.lib.is_saved(self.lib.current);
        symbol(self.heart, if saved { "heart.fill" } else { "heart" });
        send1::<(), _>(
            self.heart,
            "setAccessibilityLabel:",
            ns(if saved {
                "Quitar de Guardados"
            } else {
                "Guardar"
            }),
        );
        content(
            self.subtitle,
            if !self.status.is_empty() {
                &self.status
            } else if self.loading {
                "Buscando muestra…"
            } else if tr.file.is_some() {
                "Archivo local  ·  Audio con pantalla bloqueada"
            } else {
                "Muestra de Apple  ·  Carpeta para importar"
            },
        );
        self.timer()
    }
    unsafe fn start_url(&mut self, url: Id) {
        let tr = &self.lib.tracks[self.lib.current];
        match audio::play(url, &tr.title, &tr.artist) {
            Ok(()) => {
                self.lib.count_play();
                self.ready = true;
                self.status.clear()
            }
            Err(e) => {
                self.ready = false;
                self.status = e
            }
        }
        self.refresh()
    }
    unsafe fn start(&mut self) {
        self.request = self.request.wrapping_add(1);
        self.ready = false;
        self.status.clear();
        self.loading = false;
        let tr = &self.lib.tracks[self.lib.current];
        if let Some(path) = &tr.file {
            self.start_url(file_url(path))
        } else if self.lib.offline() {
            audio::stop(); self.status="Sin conexión · Elige un archivo local".into(); self.refresh()
        } else if self.lib.source()!=0 && self.lib.video_choice().is_some()
            && self.consented && send0::<isize>(send0::<Id>(class("UIApplication"),"sharedApplication"),"applicationState")==0 {
            audio::stop(); self.page=Page::Video;
            if self.web.is_null(){self.rebuild()}

        } else {
            audio::stop();
            self.loading = true;
            self.media
                .preview(self.request, &tr.album_id, tr.number, &tr.title, &tr.artist);
            self.refresh()
        }
    }
    unsafe fn action(&mut self, tag: isize) {
        match tag {
            1 => {
                self.query.clear();
                self.page = Page::Search
            }
            2 => self.page = Page::Saved,
            3 => {
                self.lib.rescan();
                self.page = Page::Local
            }
            4 => {
                if self.loading {
                    self.loading = false
                } else if audio::playing() {
                    audio::pause()
                } else if self.ready {
                    audio::resume()
                } else {
                    self.start()
                }
                self.refresh();
                return;
            }
            5 | 6 | 20..=27 | 100.. => {
                let prev = self.lib.current;
                match tag {
                    5 => self.lib.previous(),
                    6 => self.lib.advance(),
                    20..=27 => {
                        if let Some(i) = self.orbit.get(tag as usize - 20) {
                            self.lib.select(*i)
                        }
                    }
                    _ => self.lib.select(tag as usize - 100),
                }
                self.flight = if self.page == Page::Map && prev != self.lib.current {
                    self.orbit
                        .iter()
                        .position(|&i| i == self.lib.current)
                        .map(|i| (self.last.nodes[i], Instant::now()))
                } else {
                    None
                };
                self.close_web();
                self.page=Page::Map;
                self.start();
            }
            7 => {
                self.lib.toggle_saved();
                self.refresh();
                return;
            }
            8 => {
                let t = self.started.elapsed().as_secs_f64();
                if let Some(then) = self.paused_at.take() {
                    self.offset = t - then
                } else {
                    self.paused_at = Some(t - self.offset)
                }
            }
            9 => self.page = Page::Affinity,
            10 => {
                self.close_web();
                self.page = Page::Map
            }
            17 | 18 | 19 | 28 | 29 => {
                SXPresent(self.controller,tag);
                return;
            }
            11 | 13 => {
                if self.lib.offline() || self.lib.video_choice().is_none(){
                    self.page=Page::Map; self.status="No se encontró el video. Elige otra fuente.".into(); self.rebuild();return;
                }
                if tag == 13 {
                    self.consented = true
                }
                if self.consented {
                    self.loading = false;
                    self.ready = false;
                    audio::stop();
                    self.status.clear();
                    self.page = Page::Video
                } else {
                    self.page = Page::Privacy
                }
            }
            12 => {
                self.pick();
                return;
            }
            14 => {
                open_link("https://www.youtube.com/t/terms");
                return;
            }
            15 => {
                open_link("https://policies.google.com/privacy");
                return;
            }
            16 => {
                open_link(
                    "https://github.com/Ludwiing/sonexo-native/blob/ios-native/ios/PRIVACY.md",
                );
                return;
            }
            30..=34 => {
                self.lib.set_preset(tag as usize - 30);
                self.page = Page::Map
            }
            _ => return,
        }
        self.rebuild()
    }
    unsafe fn close_web(&mut self) {
        video::close(std::mem::replace(&mut self.web, nil))
    }
    unsafe fn pick(&self) {
        let types: Id = send1(class("NSArray"), "arrayWithObject:", ns("public.audio"));
        let picker: Id = send2(
            send0::<Id>(class("UIDocumentPickerViewController"), "alloc"),
            "initWithDocumentTypes:inMode:",
            types,
            0usize,
        );
        send1::<(), _>(picker, "setDelegate:", self.me);
        send1::<(), _>(picker, "setAllowsMultipleSelection:", true);
        send3::<(), _, _, _>(
            self.controller,
            "presentViewController:animated:completion:",
            picker,
            true,
            nil,
        );
        send0::<()>(picker, "release");
    }
}

pub unsafe fn register() {
    let map = subclass("UIView", "ISonexoMap");
    add(
        map,
        "drawRect:",
        drawing::draw as *const _,
        "v@:{CGRect={CGPoint=dd}{CGSize=dd}}",
    );
    objc_registerClassPair(map);
    let c = subclass("UIResponder", "ISonexoDelegate");
    add(
        c,
        "application:didFinishLaunchingWithOptions:",
        launch as *const _,
        "B@:@@",
    );
    add(c, "window", window as *const _, "@@:");
    add(
        c,
        "applicationWillResignActive:",
        inactive as *const _,
        "v@:@",
    );
    add(c, "applicationDidBecomeActive:", active as *const _, "v@:@");
    add(c, "animate:", animate as *const _, "v@:@");
    add(c, "tap:", tap as *const _, "v@:@");
    add(c, "seek:", seek as *const _, "v@:@");
    add(
        c,
        "documentPicker:didPickDocumentsAtURLs:",
        import as *const _,
        "v@:@@",
    );
    add(c, "searchBar:textDidChange:", search as *const _, "v@:@@");
    add(
        c,
        "searchBarSearchButtonClicked:",
        submit as *const _,
        "v@:@",
    );
    #[cfg(any(target_abi = "sim", target_arch = "x86_64"))]
    add(
        c,
        "applicationDidEnterBackground:",
        smoke::background as *const _,
        "v@:@",
    );
    audio::register(c);
    objc_registerClassPair(c);
}
unsafe extern "C" fn launch(me: Id, _: Sel, _: Id, _: Id) -> bool {
    let mut app = App::new(me);
    audio::setup(me);
    app.rebuild();
    APP.with(|slot| *slot.borrow_mut() = Some(app));
    #[cfg(any(target_abi = "sim", target_arch = "x86_64"))]
    {
        let args: Id = send0(
            send0::<Id>(class("NSProcessInfo"), "processInfo"),
            "arguments",
        );
        if send1::<bool, _>(args, "containsObject:", ns("-iSonexoSmoke")) {
            assert!(SXSelfTests(),"Native integration checks failed");
            with(|a| smoke::begin(a));
        }
    }
    true
}
unsafe extern "C" fn window(_: Id, _: Sel) -> Id {
    let mut w = nil;
    with(|app| w = app.window);
    w
}
unsafe extern "C" fn inactive(_: Id, _: Sel, _: Id) {
    with(|app| {
        // Native AVPlayer is intentionally left running when locking the device.
        send1::<(), _>(app.link, "setPaused:", true);
        if app.page == Page::Video {
            app.action(10)
        }
    })
}
unsafe extern "C" fn active(_: Id, _: Sel, _: Id) {
    with(|app| {
        send1::<(), _>(app.link, "setPaused:", false);
        app.refresh();
        SXCheckIn(app.controller);
    })
}
unsafe extern "C" fn animate(_: Id, _: Sel, _: Id) {
    with(|a| a.tick())
}
unsafe extern "C" fn tap(_: Id, _: Sel, b: Id) {
    with(|a| a.action(send0(b, "tag")))
}
unsafe extern "C" fn seek(_: Id, _: Sel, b: Id) {
    let val: f32 = send0(b, "value");
    audio::seek(audio::progress().1 * val as f64)
}
unsafe extern "C" fn submit(_: Id, _: Sel, s: Id) {
    send0::<bool>(s, "resignFirstResponder");
}
unsafe extern "C" fn search(_: Id, _: Sel, _: Id, s: Id) {
    with(|a| {
        if a.page == Page::Search {
            a.query = text(s);
            a.rows()
        }
    })
}

unsafe extern "C" fn import(_: Id, _: Sel, _: Id, urls: Id) {
    with(|a| {
        // Import mode gives us a private temporary copy. Use only its basename.
        let music = a.docs.join("Music");
        let _ = std::fs::create_dir_all(&music);
        let mut first = None;
        let mut protected = false;
        let mut failures = 0;
        for i in 0..send0::<usize>(urls, "count") {
            let url: Id = send1(urls, "objectAtIndex:", i);
            if !send0::<bool>(url, "isFileURL") {
                continue;
            }
            let src = PathBuf::from(text(send0(url, "path")));
            if !src.is_file() || src.is_symlink() {
                continue;
            }
            let Some(name) = src.file_name() else {
                continue;
            };
            let dst = music.join(name);
            if src != dst {
                // Both paths are in our sandbox. Linking never overwrites a song.
                if std::fs::hard_link(&src, &dst).is_err() {
                    let copy = || -> std::io::Result<()> {
                        let mut input = std::fs::File::open(&src)?;
                        let mut output = std::fs::File::create_new(&dst)?;
                        if let Err(e) = std::io::copy(&mut input, &mut output) {
                            let _ = std::fs::remove_file(&dst);
                            return Err(e);
                        }
                        Ok(())
                    };
                    if copy().is_err() {
                        failures += 1;
                        continue;
                    }
                }
            }
            // Allow the next song to be opened after the first unlock, including
            // a transition made while the display is locked.
            let attrs: Id = send2(
                class("NSDictionary"),
                "dictionaryWithObject:forKey:",
                NSFileProtectionCompleteUntilFirstUserAuthentication,
                NSFileProtectionKey,
            );
            let fm: Id = send0(class("NSFileManager"), "defaultManager");
            protected |= !send3::<bool, _, _, _>(
                fm,
                "setAttributes:ofItemAtPath:error:",
                attrs,
                ns(&dst.to_string_lossy()),
                nil,
            );
            first.get_or_insert(dst);
        }
        a.lib.rescan();
        if let Some(i) = first.and_then(|path| {
            a.lib
                .tracks
                .iter()
                .position(|t| t.file.as_ref() == Some(&path))
        }) {
            a.action(100 + i as isize);
            if protected {
                a.status =
                    "iOS no confirmó el acceso a todos los archivos con la pantalla bloqueada."
                        .into();
                a.refresh();
            }
        } else {
            a.status = if failures > 0 {
                "Importación sin cambios. Comprueba el nombre y el espacio libre."
            } else {
                "Importación sin audio compatible."
            }
            .into();
            a.rebuild()
        }
    })
}
pub unsafe fn next() {
    with(|a| {
        #[cfg(any(target_abi = "sim", target_arch = "x86_64"))]
        if a.smoke != 0 {
            smoke::ended(a);
            return;
        }
        if a.lib.loop_one() { a.start(); return; }
        if !a.lib.continue_playing() || (a.lib.orbit().is_empty() && a.lib.upcoming().is_none()) {
            audio::stop();
            a.ready = false;
            a.refresh();
        } else {
            a.action(6)
        }
    })
}
pub unsafe fn previous() {
    with(|a| a.action(5))
}
pub unsafe fn refresh() {
    with(|a| a.refresh())
}
pub unsafe fn failed() {
    with(|a| {
        a.ready = false;
        a.loading = false;
        a.status = "No se pudo reproducir la pista. Prueba con otro archivo o canción.".into();
        a.refresh();
        if a.smoke != 0 {
            eprintln!("AVPlayer failed during simulator playback")
        }
    })
}

#[cfg(any(target_abi = "sim", target_arch = "x86_64"))]
mod smoke {
    use super::*;
    fn wave(freq: f64) -> Vec<u8> {
        let mut wav = b"RIFF".to_vec();
        let len = 88200u32 * if freq < 400. { 160 } else { 6 };
        wav.extend((36 + len).to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        wav.extend(1u16.to_le_bytes());
        wav.extend(1u16.to_le_bytes());
        wav.extend(44100u32.to_le_bytes());
        wav.extend(88200u32.to_le_bytes());
        wav.extend(2u16.to_le_bytes());
        wav.extend(16u16.to_le_bytes());
        wav.extend(b"data");
        wav.extend(len.to_le_bytes());
        for i in 0..len / 2 {
            let p = i as f64 / 44100.;
            let sample = (500. * (std::f64::consts::TAU * freq * p).sin()) as i16;
            wav.extend(sample.to_le_bytes());
        }
        wav
    }
    pub unsafe fn begin(a: &mut App) {
        let dir = a.docs.join("Music");
        for (name, hz) in [("one.wav", 330.), ("two.wav", 440.)] {
            std::fs::write(dir.join(name), wave(hz)).unwrap()
        }
        a.lib.rescan();
        let first = a.lib.local()[0];
        // Exercise the same UI path as "Mi música" selecting an imported item.
        a.action(3);
        a.smoke = 1;
        a.action(100 + first as isize);
        eprintln!("iSonexo: playing first generated WAV");
    }
    pub unsafe extern "C" fn background(_: Id, _: Sel, _: Id) {
        with(|a| {
            if a.smoke == 1 {
                std::fs::write(
                    a.docs.join("Background.txt"),
                    "UIApplicationDidEnterBackground",
                )
                .unwrap();
                let (elapsed, duration) = audio::progress();
                eprintln!("Entered background at {elapsed:.2} / {duration:.2} s");
                if duration > 10. && audio::playing() {
                    audio::seek(duration - 6.0);
                }
            }
        });
    }
    pub unsafe fn ended(a: &mut App) {
        let shared: Id = send0(class("UIApplication"), "sharedApplication");
        let state: isize = send0(shared, "applicationState");
        if state != 2 {
            eprintln!("Test expected background playback, state={state}");
            return;
        }
        eprintln!(
            "WAV {} completed while iSonexo was in the background",
            a.smoke
        );
        if a.smoke == 1 {
            a.smoke = 2;
            let id = a.lib.current;
            a.action(6);
            assert_ne!(id, a.lib.current);
            eprintln!("iSonexo: second item selected after AVPlayer ended");
        } else {
            audio::stop();
            a.smoke = 0;
            a.ready = false;
            for name in ["one.wav", "two.wav"] {
                let _ = std::fs::remove_file(a.docs.join("Music").join(name));
            }
            a.lib.select(0);
            a.lib.rescan();
            a.flight = None;
            a.rebuild();
            std::fs::write(
                a.docs.join("SmokePassed.txt"),
                "AVPlayer: both WAV items ended in the background, automatic transition OK",
            )
            .unwrap();
        }
    }
}

// The native sheets run on the main queue after UIKit has returned from tap:.
// Returning an autoreleased NSString keeps allocations on their owning side.
#[no_mangle]
pub unsafe extern "C" fn SXDispatch(command:Id, data:Id)->Id{
    use serde_json::{Value,json};
    let op=text(command);
    let v:Value=serde_json::from_str(&text(data)).unwrap_or(Value::Null);
    let mut out=Value::Null;
    with(|a|{
        match op.as_str(){
            "pause"=>{a.loading=false;audio::pause();a.refresh();out=json!(true)},
            "canVideo"=>out=json!(a.lib.video_choice().is_some()),
            "current"=>{
                out=a.lib.project(a.lib.current);
                let (p,d)=audio::progress();
                if d>0.{out["duration"]=json!(d)}
                out["position"]=json!(p);out["video"]=json!(a.page==Page::Video);
                out["playing"]=json!(audio::playing());
            },
            "select"=>if let Some(i)=v.as_str().and_then(|id|a.lib.lookup(id)){a.action(100+i as isize);out=json!(true)},
            "tap"=>if let Some(t @ (1..=13 | 17..=19 | 28..=29))=v.as_i64(){a.action(t as isize);out=json!(true)},
            "seek"=>if let Some(t)=v.as_f64().filter(|t|t.is_finite() && *t>=0.){audio::seek(t);out=json!(true)},
            "beginQueue"=>if let Some(i)=a.lib.dequeue(){a.action(100+i as isize);out=json!(true)},
            "videoEnded"=>if a.page==Page::Video{
                a.close_web();a.page=Page::Map;
                if a.lib.loop_one(){a.action(11)}else if a.lib.continue_playing(){a.action(6)}else{a.rebuild()}
                out=json!(true);
            },
            "usePreview"=>{a.close_web();a.page=Page::Map;a.start();a.rebuild();out=json!(true)},
            _=>{
                out=a.lib.call(&op,&v);
                if matches!(op.as_str(),"setOptions"|"setWeights"|"web"|"savedIn"|"listsIn"|"tracksIn"){
                    if op=="setWeights"{a.page=Page::Map}
                    if a.page==Page::Map {a.rebuild()}
                }else if op=="save"{a.refresh()}
            }
        }
    });
    ns(&out.to_string())
}
