// iSonexo. UIKit owns the application lifecycle. Rust owns navigation and playback.
#![cfg_attr(target_os = "ios", allow(dead_code))]
#[path = "../../desktop/src"]
#[allow(unused_imports, dead_code)]
mod desktop {
    pub mod affinity;
    pub mod catalog;
    pub mod model;
}
use desktop::{catalog, model};
#[cfg(target_os = "ios")]
mod audio;
#[cfg(target_os = "ios")]
mod drawing;
mod geometry;
#[path = "model.rs"]
mod library;
mod media;
#[cfg(target_os = "ios")]
mod objc;
#[cfg(target_os = "ios")]
mod ui;
#[cfg(target_os = "ios")]
mod video;

#[cfg(target_os = "ios")]
#[no_mangle]
pub unsafe extern "C" fn main(argc: i32, argv: *mut *mut std::ffi::c_char) -> i32 {
    use objc::*;
    extern "C" {
        fn UIApplicationMain(
            argc: i32,
            argv: *mut *mut std::ffi::c_char,
            principal: Id,
            delegate: Id,
        ) -> i32;
    }
    let _pool: Id = send0(class("NSAutoreleasePool"), "new");
    ui::register();
    UIApplicationMain(argc, argv, nil, ns("ISonexoDelegate"))
}
