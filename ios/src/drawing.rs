//! Core Graphics paints a compact star field, a dashed orbital plane and
//! animated affinity links beneath the native cover buttons.
use crate::{geometry::Sky, objc::*};
use std::cell::Cell;
thread_local! {static SKY:Cell<Sky>=Cell::new(Sky::default());}
pub fn update(sky: Sky) {
    SKY.set(sky);
}
extern "C" {
    fn UIGraphicsGetCurrentContext() -> Id;
    fn CGContextSetRGBFillColor(c: Id, r: f64, g: f64, b: f64, a: f64);
    fn CGContextSetRGBStrokeColor(c: Id, r: f64, g: f64, b: f64, a: f64);
    fn CGContextFillEllipseInRect(c: Id, rect: Rect);
    fn CGContextStrokeEllipseInRect(c: Id, rect: Rect);
    fn CGContextSetLineWidth(c: Id, w: f64);
    fn CGContextSetLineDash(c: Id, phase: f64, pattern: *const f64, count: usize);
    fn CGContextMoveToPoint(c: Id, x: f64, y: f64);
    fn CGContextAddQuadCurveToPoint(c: Id, cx: f64, cy: f64, x: f64, y: f64);
    fn CGContextStrokePath(c: Id);
}
pub unsafe extern "C" fn draw(_: Id, _: Sel, rect: Rect) {
    let c = UIGraphicsGetCurrentContext();
    if c.is_null() {
        return;
    }
    let sky = SKY.get();
    let a = sky.focus.center();
    let mut seed = 1231u32;
    let mut random = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        seed as f64 / u32::MAX as f64
    };
    for _ in 0..(rect.w * rect.h / 970.).clamp(90., 550.) as usize {
        let x = random() * rect.w;
        let y = random() * rect.h;
        let s = 0.65 + random() * 1.1;
        CGContextSetRGBFillColor(c, 0.72, 0.83, 1., 0.13 + 0.52 * random());
        CGContextFillEllipseInRect(c, Rect::new(x, y, s, s));
    }
    let dash = [3., 5.];
    CGContextSetLineDash(c, 0., dash.as_ptr(), 2);
    CGContextSetRGBStrokeColor(c, 0.78, 0.77, 1., 0.28);
    CGContextSetLineWidth(c, 0.7);
    CGContextStrokeEllipseInRect(c, sky.ring);
    CGContextSetLineDash(c, 0., std::ptr::null(), 0);
    for (i, r) in sky.nodes[..sky.count].iter().enumerate() {
        let b = r.center();
        let k = Point {
            x: (a.x + b.x) * 0.5 + (b.y - a.y) * 0.21,
            y: (a.y + b.y) * 0.5 - (b.x - a.x) * 0.21,
        };
        let (rgb, w) = if i == 0 {
            ((1., 0.78, 0.35), 2.2)
        } else {
            ((0.25, 0.84, 1.), 1.15)
        };
        let (red, g, blue) = rgb;
        CGContextSetRGBStrokeColor(c, red, g, blue, if i == 0 { 0.92 } else { 0.55 });
        CGContextSetLineWidth(c, w);
        CGContextMoveToPoint(c, a.x, a.y);
        CGContextAddQuadCurveToPoint(c, k.x, k.y, b.x, b.y);
        CGContextStrokePath(c);
        let t = (sky.t * 0.18 + i as f64 / 8.).fract();
        let u = 1. - t;
        let p = Point {
            x: u * u * a.x + 2. * t * u * k.x + t * t * b.x,
            y: u * u * a.y + 2. * t * u * k.y + t * t * b.y,
        };
        for (d, alpha) in [(14., 0.09), (8., 0.17), (3., 0.98)] {
            CGContextSetRGBFillColor(c, red, g, blue, alpha);
            CGContextFillEllipseInRect(c, p.square(d));
        }
    }
    for j in 0..24 {
        let d = sky.focus.w * (1. + j as f64 * 0.055);
        CGContextSetRGBFillColor(c, 0.16, 0.79, 0.99, 0.055 * (1. - j as f64 / 24.).powi(2));
        CGContextFillEllipseInRect(c, a.square(d));
    }
}
