//! Narrow, typed arm64/x86-64 bridge. Each call site must supply the exact
//! method signature. Never pass an unsuffixed float/int where NSInteger is used.
use std::ffi::{c_char, c_void, CStr, CString};

pub type Id = *mut c_void;
pub type Sel = Id;
#[allow(non_upper_case_globals)]
pub const nil: Id = std::ptr::null_mut();
pub use crate::geometry::{Point, Rect};

extern "C" {
    fn objc_getClass(name: *const c_char) -> Id;
    fn objc_allocateClassPair(parent: Id, name: *const c_char, extra: usize) -> Id;
    pub fn objc_registerClassPair(class: Id);
    fn sel_registerName(name: *const c_char) -> Sel;
    fn class_addMethod(cls: Id, selector: Sel, imp: *const c_void, types: *const c_char) -> bool;
    fn objc_msgSend();
    #[cfg(target_arch = "x86_64")]
    fn objc_msgSend_stret();
}
pub unsafe fn class(name: &str) -> Id {
    objc_getClass(CString::new(name).unwrap().as_ptr())
}
pub unsafe fn subclass(base: &str, name: &str) -> Id {
    let c = objc_allocateClassPair(class(base), CString::new(name).unwrap().as_ptr(), 0);
    assert!(!c.is_null());
    c
}
pub unsafe fn sel(name: &str) -> Sel {
    sel_registerName(CString::new(name).unwrap().as_ptr())
}
pub unsafe fn add(cls: Id, selector: &str, imp: *const c_void, encoding: &str) {
    assert!(class_addMethod(
        cls,
        sel(selector),
        imp,
        CString::new(encoding).unwrap().as_ptr()
    ));
}
macro_rules! dispatch {
    ($fn:ident $(, $t:ident $v:ident)*) => {
        #[inline]
        pub unsafe fn $fn<R,$($t),*>(obj:Id,method:&str,$($v:$t),*) -> R {
            let ptr = objc_msgSend as *const ();
            #[cfg(target_arch="x86_64")]
            let ptr = if std::mem::size_of::<R>() > 16 { objc_msgSend_stret as *const () } else {ptr};
            let call:unsafe extern "C" fn(Id,Sel,$($t),*)->R=std::mem::transmute(ptr);
            call(obj,sel(method),$($v),*)
        }
    }
}
dispatch!(send0);
dispatch!(send1,A a);
dispatch!(send2,A a,B b);
dispatch!(send3,A a,B b,C c);
dispatch!(send4,A a,B b,C c,D d);
dispatch!(send5,A a,B b,C c,D d,E e);
dispatch!(send6,A a,B b,C c,D d,E e,F f);
pub unsafe fn ns(s: &str) -> Id {
    let c = CString::new(s).unwrap_or_else(|_| CString::new(s.replace('\0', "")).unwrap());
    send1(class("NSString"), "stringWithUTF8String:", c.as_ptr())
}
pub unsafe fn text(value: Id) -> String {
    if value.is_null() {
        return String::new();
    }
    let p: *const c_char = send0(value, "UTF8String");
    if p.is_null() {
        String::new()
    } else {
        CStr::from_ptr(p).to_string_lossy().into_owned()
    }
}
