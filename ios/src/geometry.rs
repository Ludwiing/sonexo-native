//! Positions are in UIKit points. The same geometry drives touch targets and paths.
use std::f64::consts::TAU;
#[derive(Default, Debug, Copy, Clone, PartialEq)]
#[repr(C)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}
#[derive(Default, Debug, Copy, Clone, PartialEq)]
#[repr(C)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
impl Rect {
    pub fn new(x: f64, y: f64, w: f64, h: f64) -> Self {
        Self {
            x,
            y,
            w: w.max(0.),
            h: h.max(0.),
        }
    }
    pub fn center(self) -> Point {
        Point {
            x: self.x + self.w / 2.,
            y: self.y + self.h / 2.,
        }
    }
}
impl Point {
    pub fn square(self, d: f64) -> Rect {
        Rect::new(self.x - d / 2., self.y - d / 2., d, d)
    }
}
#[derive(Clone, Copy, Default)]
pub struct Sky {
    pub focus: Rect,
    pub ring: Rect,
    pub nodes: [Rect; 8],
    pub count: usize,
    pub t: f64,
}
impl Sky {
    pub fn orbit(w: f64, h: f64, count: usize, t: f64) -> Self {
        let n = count.min(8);
        let c = Point {
            x: w * 0.5,
            y: h * 0.5,
        };
        let d = (w.min(h) * 0.155).clamp(44., 82.);
        let margin = (d * 0.60 + 3.).min(w.min(h) * 0.24);
        let rx = w * 0.5 - margin;
        let ry = h * 0.5 - margin;
        let mut sky = Self {
            focus: c.square((w.min(h) * 0.29).clamp(54., 150.)),
            ring: Rect::new(c.x - rx, c.y - ry, rx * 2., ry * 2.),
            count: n,
            t,
            ..Self::default()
        };
        for i in 0..n {
            let a = (t * TAU / 58. + (i as f64 + 0.5) * TAU / n as f64) % TAU;
            let p = Point {
                x: c.x + rx * a.cos(),
                y: c.y + ry * a.sin(),
            };
            sky.nodes[i] = p.square((d * (0.91 + 0.09 * a.sin())).max(44.));
        }
        sky
    }
    // Pull the chosen cover in along a bent path, with zero endpoint velocity.
    pub fn fly(&mut self, from: Rect, phase: f64) {
        let u = phase.clamp(0., 1.);
        let s = u * u * (3. - 2. * u);
        let a = from.center();
        let b = self.focus.center();
        let bend = (s * (1. - s)) * 0.84;
        self.focus = Point {
            x: a.x + (b.x - a.x) * s - (b.y - a.y) * bend,
            y: a.y + (b.y - a.y) * s + (b.x - a.x) * bend,
        }
        .square(from.w + (self.focus.w - from.w) * s);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn orbit_stays_on_glass() {
        for (w, h) in [
            (300., 260.),
            (367., 460.),
            (780., 747.),
            (980., 530.),
            (340., 200.),
        ] {
            for k in 0..116 {
                let sky = Sky::orbit(w, h, 8, k as f64 / 2.);
                for r in sky.nodes {
                    assert!(
                        r.x >= 0. && r.y >= 0. && r.x + r.w <= w && r.y + r.h <= h && r.w >= 44.
                    );
                }
            }
        }
    }
    #[test]
    fn flight_ends_centered_and_bends() {
        let normal = Sky::orbit(360., 446., 8, 0.);
        let from = normal.nodes[3];
        let mut test = normal;
        test.fly(from, 0.);
        assert_eq!(test.focus, from);
        test = normal;
        test.fly(from, 0.5);
        assert!((test.focus.x + test.focus.w / 2. - (from.center().x + 180.) / 2.).abs() > 3.);
        test = normal;
        test.fly(from, 1.);
        assert!((test.focus.center().x - 180.).abs() < 1e-8);
    }
}

impl Sky {
    pub fn fuse(&mut self,i:usize,phase:f64){
        if i>=self.count {return}
        let u=phase.clamp(0.,1.);
        let k=u*u*(3.-2.*u);
        let a=self.nodes[i].center(); let b=self.focus.center();
        let (s,c)=(k*3.4).sin_cos();
        let x=a.x-b.x;let y=a.y-b.y;
        let center=Point{x:b.x+(1.-k)*(x*c-y*s),y:b.y+(1.-k)*(x*s+y*c)};
        self.nodes[i]=center.square(self.nodes[i].w*(1.-0.65*k));
        self.focus=b.square(self.focus.w*(1.+0.12*k));
    }
}
