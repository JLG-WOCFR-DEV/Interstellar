//! Eruptions of the disk (MA13): loops of gas torn off, that light up and are
//! then sheared by the orbits their feet stand on. Like the Sun's events they
//! only depend on the disk time; scene.wgsl draws them (`burstAt`).

use crate::camera::hash3;

/// Seconds of disk time an eruption lasts, and one slot of the schedule.
pub const LIFE: f64 = 24.0;
const SLOT: f64 = 72.0;
/// The way around the hole takes that much more, for what is still bright then.
const ECHO: f64 = 6.0;
/// Beyond, a camera misses the end of it: the next slot is there.
const FAR: f64 = 28.0;
/// An eruption asked for is answered once the last one asked is this old.
pub const AGAIN: f64 = 12.0;

/// Where an eruption stands, packed in the 23 bits an f32 holds exactly:
/// azimuth (8), radius (5), lean of the loop (4), its shape (4), side (1).
/// The last bit, set by `events`, asks for a slow rise.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place(pub u32);

impl Place {
    /// `lean` is the angle between the loop and its orbit.
    pub fn new(azimuth: f64, radius: f64, lean: f64, shape: u32, below: bool) -> Self {
        let turn = (azimuth / std::f64::consts::TAU).rem_euclid(1.0);
        let step = |x: f64, n: f64| (x + 0.5).floor().clamp(0.0, n - 1.0) as u32;
        Place(
            ((turn * 256.0 + 0.5).floor() as u32 % 256)
                | step((radius - 3.0) / 0.08, 32.0) << 8
                | step((lean + 0.9) / 0.12, 16.0) << 13
                | (shape & 15) << 17
                | (below as u32) << 21,
        )
    }
}

/// The eruption scene.wgsl shows at disk time t, for u.probe: its place, as a
/// number below -0.5 that no probe uses, then its age. All 0 when nothing
/// erupts. There is one at a time: the one asked for, or else the one of the
/// schedule. A camera at `far` still sees an eruption that long after its end,
/// and its echo around the hole a little later.
pub fn events(t: f64, asked: Option<(f64, Place)>, far: f64, reduced: bool) -> [f32; 4] {
    let k = (t / SLOT).floor();
    // Late in a slot, its light may still be on the way when the next starts.
    let slot = |k: f64| {
        let h = hash3(k as i32, 113, 9);
        let g = hash3(k as i32, 131, 11);
        let place = Place::new(
            std::f64::consts::TAU * h[1],
            3.3 + 1.9 * h[2],
            -0.6 + 1.2 * g[0],
            4 + (g[1] * 12.0) as u32,
            g[2] < 0.3,
        );
        (k * SLOT + 6.0 * h[0], place)
    };
    let on = |(t0, _): &(f64, Place)| (0.0..LIFE + far.min(FAR) + ECHO).contains(&(t - t0));
    match asked.filter(on).or(Some(slot(k)).filter(on)) {
        Some((t0, place)) => [-1.0 - (place.0 | (reduced as u32) << 22) as f32, (t - t0) as f32, 0.0, 0.0],
        None => [0.0; 4],
    }
}

/// Time light takes over a distance d in the well of the hole, `sum` being how
/// far both ends stand from it: longer than d by the delay of Shapiro. One more
/// unit, for the loop to come out of the gas.
fn way(d: f64, sum: f64) -> f64 {
    d + ((sum + d) / (sum - d).max(0.5)).ln() + 1.0
}

/// The place for an eruption asked for from this camera (columns of `rot`:
/// right, up, back): large in the frame, beside its middle, seen from the
/// side, clear of the hole once it has risen. With it comes the time its light
/// takes to the camera: started that long ago, it lights up at once.
pub fn place(pos: [f32; 3], rot: [f32; 9], focal: f32, a: f64) -> (f64, Place) {
    let pos = pos.map(|x| x as f64);
    let axis = |k: usize| [rot[k] as f64, rot[k + 1] as f64, rot[k + 2] as f64];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let (right, up, back) = (axis(0), axis(3), axis(6));
    let below = pos[1] < 0.0;
    // The farther the camera, the larger the loop.
    let shape = (dot(pos, pos).sqrt() * 0.9 - 3.0 + 0.5).clamp(1.0, 15.0) as u32;
    let mut best = (f64::NEG_INFINITY, 0.0, Place(0));
    for r in [3.2, 3.8, 4.4, 5.0] {
        for i in 0..64 {
            let phi = i as f64 * std::f64::consts::TAU / 64.0;
            let (s, c) = phi.sin_cos();
            let d = [r * c - pos[0], if below { -0.5 } else { 0.5 } - pos[1], -r * s - pos[2]];
            let depth = -dot(d, back);
            if depth < 1.2 {
                continue;
            }
            let (x, y) = (focal as f64 * dot(d, right) / depth, focal as f64 * dot(d, up) / depth);
            let size = focal as f64 / depth;
            // How close to the hole the line of sight passes on its way.
            let k = (-dot(pos, d) / dot(d, d)).clamp(0.0, 1.0);
            let miss = [pos[0] + k * d[0], pos[1] + k * d[1], pos[2] + k * d[2]];
            let hidden = (2.9 - dot(miss, miss).sqrt()).max(0.0);
            let score = size.min(0.75) - 0.8 * (x.abs() - 0.55).powi(2) - 0.5 * y * y - hidden;
            if score > best.0 {
                // The lean that lays the loop across the line of sight.
                let flat = d[0].hypot(d[2]).max(1e-6);
                let (out, along) = ((c * d[0] - s * d[2]) / flat, (-s * d[0] - c * d[2]) / flat);
                let across = if out < 0.0 { (along).atan2(-out) } else { (-along).atan2(out) };
                // It is there 4 s into the eruption.
                let start = phi - 4.0 / (r.powf(1.5) / std::f64::consts::FRAC_1_SQRT_2 + a);
                best = (score, way(dot(d, d).sqrt(), dot(pos, pos).sqrt() + r), Place::new(start, r, across.clamp(-0.9, 0.9), shape, below));
            }
        }
    }
    (best.1, best.2)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::{look_matrix_toward, pos_from_orbit};

    fn unpack(code: u32) -> (f64, f64, f64, u32, bool) {
        (
            (code & 255) as f64 / 256.0 * std::f64::consts::TAU,
            3.0 + 0.08 * (code >> 8 & 31) as f64,
            -0.9 + 0.12 * (code >> 13 & 15) as f64,
            code >> 17 & 15,
            code >> 21 & 1 == 1,
        )
    }

    fn view(yaw: f64, pitch: f64, dist: f64) -> ([f32; 3], [f32; 9]) {
        let p = pos_from_orbit(yaw, pitch, dist);
        (p.map(|x| x as f32), look_matrix_toward(p.map(|x| -x / dist)))
    }

    /// The same numbers in tools/test-temporal.js, for the edition in JavaScript.
    #[test]
    fn schedule_and_places_are_those_of_the_other_edition() {
        for (t, code, age) in [
            (5.0, 0.0, 0.0),
            (80.0, -740616.0, 4.48291015625),
            (150.0, -3110914.0, 0.81298828125),
            (230.0, -2001499.0, 11.72216796875),
            (500.0, 0.0, 0.0),
        ] {
            assert_eq!(events(t, None, 17.0, false), [code, age, 0.0, 0.0]);
        }
        for (yaw, pitch, dist, code, light) in [
            (0.28, 0.07, 9.5, 883146, 6.3820),
            (2.0, 0.3, 12.0, 1161494, 9.5996),
            (-1.0, -0.12, 6.0, 2405000, 2.9394),
        ] {
            let (pos, rot) = view(yaw, pitch, dist);
            let (way, place) = place(pos, rot, 2.356, 0.3);
            assert_eq!(place, Place(code));
            assert!((way - light).abs() < 1e-3, "{way}");
        }
    }

    #[test]
    fn one_at_a_time_and_the_asked_first() {
        let asked = Some((100.0, Place(1234)));
        assert_eq!(events(99.0, asked, 9.0, false)[0], -740617.0 + 1.0);
        assert_eq!(events(103.0, asked, 9.0, false), [-1235.0, 3.0, 0.0, 0.0]);
        // Reduced motion only sets the last bit, which an f32 holds.
        assert_eq!(events(103.0, asked, 9.0, true), [-(1235.0 + 4194304.0), 3.0, 0.0, 0.0]);
        assert_eq!(events(100.0 + LIFE + 9.0 + ECHO, asked, 9.0, false)[0], 0.0);
        // The disk is quiet part of the time, and an eruption fits in its slot
        // as seen from afar.
        let busy = (0..7200).filter(|i| events(*i as f64 * 0.5, None, 9.0, false)[0] != 0.0).count();
        assert!((0.45..0.6).contains(&(busy as f64 / 7200.0)), "{busy}");
        assert!(6.0 + LIFE + FAR + ECHO <= SLOT);
    }

    #[test]
    fn a_place_survives_its_code() {
        for (phi, r, lean, shape, below) in [(0.0, 3.0, -0.9, 0, false), (6.27, 5.48, 0.9, 15, true), (3.0, 4.2, 0.1, 7, false)] {
            let (p, q, l, s, b) = unpack(Place::new(phi, r, lean, shape, below).0);
            let turn = (p - phi).abs();
            assert!(turn.min(std::f64::consts::TAU - turn) < 0.0124 && (q - r).abs() < 0.041 && (l - lean).abs() < 0.061);
            assert_eq!((s, b), (shape, below));
        }
    }

    /// From wherever the camera looks at the hole, the loop asked for stands in
    /// the frame, on its side of the disk, and clear of the shadow.
    #[test]
    fn it_rises_in_view() {
        let focal = 2.356;
        for yaw in 0..8 {
            for pitch in [-1.1, -0.3, -0.06, 0.05, 0.07, 0.3, 1.1] {
                for dist in [6.0, 9.5, 17.5, 30.0] {
                    let (pos, rot) = view(yaw as f64 * 0.8, pitch, dist);
                    let (way, place) = place(pos, rot, focal, 0.3);
                    let (start, r, _, _, below) = unpack(place.0);
                    assert_eq!(below, pitch < 0.0);
                    let phi = start + 4.0 / (r.powf(1.5) * std::f64::consts::SQRT_2 + 0.3);
                    let d = [r * phi.cos() - pos[0] as f64, -(pos[1] as f64), -r * phi.sin() - pos[2] as f64];
                    let on = |k: usize| (0..3).map(|j| d[j] * rot[k + j] as f64).sum::<f64>();
                    let (x, y) = (focal as f64 * on(0) / -on(6), focal as f64 * on(3) / -on(6));
                    let label = format!("{yaw} {pitch} {dist}: {x:.2} {y:.2} way {way:.1}");
                    assert!(on(6) < 0.0 && x.abs() < 1.6 && y.abs() < 1.0, "{label}");
                    let far = d.iter().map(|x| x * x).sum::<f64>().sqrt();
                    assert!(way > far && way < far + 6.0, "{label}");
                }
            }
        }
    }
}
