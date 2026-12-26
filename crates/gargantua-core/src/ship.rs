//! The ship (MA10, shaders/wgsl/ship.wgsl): where it flies. It gives the disk
//! its scale, over the gas in the flyby and in its own view, and over the
//! waves. index.html holds the same paths.

use crate::camera::{PLANET_RADIUS, cross3, norm3};
use crate::{ice, sea};
use std::f64::consts::TAU;

/// Radius of its ring: in Rs over the gas, in planet radii over the ocean.
pub const SHIP_SIZE: f64 = 0.030;
const SHIP_SIZE_SEA: f64 = 0.0006;
/// Its own view: circles of the camera around it, from behind, outside and above.
pub const SHIP_DIST_MIN: f64 = 0.055;
pub const SHIP_DIST_MAX: f64 = 2.4;
pub const SHIP_YAW: f64 = -0.55;
pub const SHIP_PITCH: f64 = 0.14;
pub const SHIP_DIST: f64 = 0.14;
/// Its orbit over the deck of gas: radius, height, bearing at time 0, and how
/// fast it slides past the gas under it (Rs per unit of time).
const SHIP_R: f64 = 6.2;
const SHIP_Y: f64 = 0.62;
const SHIP_START: f64 = 0.8;
const SHIP_DRIFT: f64 = 0.035;
/// Its turn on itself, in radians per second.
const SHIP_TURN: f64 = 0.40;

/// Aboard: yaw and pitch of the head from the bow, and how far the eye is
/// behind the glass (m).
pub const CABIN_VIEW: [f64; 3] = [0.0, 0.0, 2.6];
pub const CABIN_DIST_MIN: f64 = 1.0;
pub const CABIN_DIST_MAX: f64 = 3.4;
pub const CABIN_PITCH_MAX: f64 = 1.1;
/// It stands farther out than the ship's own view: the hole fits its windows.
const CABIN_R: f64 = 12.5;
const CABIN_Y: f64 = 1.25;

/// The ship as ship.wgsl reads it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShipView {
    pub pos: [f32; 3],
    /// Radius of its ring (Rs).
    pub size: f32,
    pub ahead: [f32; 3],
    pub above: [f32; 3],
    /// Its turn on itself (rad) and seconds for the beacons.
    pub turn: f32,
    pub clock: f32,
    pub ocean: bool,
    /// Seen from its cockpit: `pos` is the eye, `size` how far behind the glass.
    pub inside: bool,
}

/// A place with a heading: position, forward, up.
pub type Pose = [[f64; 3]; 3];

pub fn view([pos, ahead, above]: Pose, size: f64, clock: f64, ocean: bool) -> ShipView {
    let narrow = |v: [f64; 3]| v.map(|x| x as f32);
    ShipView {
        pos: narrow(pos),
        size: size as f32,
        ahead: narrow(ahead),
        above: narrow(above),
        turn: (clock * SHIP_TURN).rem_euclid(TAU) as f32,
        // The beacons repeat every 1 / 0.55 s: 200 s holds 110 of them.
        clock: clock.rem_euclid(200.0) as f32,
        ocean,
        inside: false,
    }
}

/// Upright, banked by `bank` radians to its right.
fn upright(pos: [f64; 3], heading: [f64; 3], zenith: [f64; 3], bank: f64) -> Pose {
    let ahead = norm3(heading);
    let right = norm3(cross3(ahead, zenith));
    let up = cross3(right, ahead);
    let (s, c) = bank.sin_cos();
    [pos, ahead, std::array::from_fn(|j| up[j] * c + right[j] * s)]
}

/// In its own view: around the hole with the gas, a little faster than it, its
/// bow turned towards the hole.
/// a: spin parameter, t: disk time.
pub fn over_gas(a: f64, t: f64) -> Pose {
    // The gas turns at the Keplerian rate (gasOmega in scene.wgsl), like the
    // hole: from x towards -z (azimuth).
    let rate = 1.0 / (SHIP_R.powf(1.5) / 0.5f64.sqrt() + a) + SHIP_DRIFT / SHIP_R;
    let (s, c) = (SHIP_START + rate * t).rem_euclid(TAU).sin_cos();
    let y = SHIP_Y + 0.02 * (0.13 * t).sin();
    upright([SHIP_R * c, y, -SHIP_R * s], [-s - 1.8 * c, 0.10, 1.8 * s - c], [0.0, 1.0, 0.0], 0.0)
}

/// With the camera in its cockpit: on a wider and higher circle, the bow a little
/// off the hole, rolling slowly.
pub fn cabin(a: f64, t: f64) -> Pose {
    let rate = 1.0 / (CABIN_R.powf(1.5) / 0.5f64.sqrt() + a);
    let (s, c) = (SHIP_START + rate * t).rem_euclid(TAU).sin_cos();
    let y = CABIN_Y + 0.03 * (0.11 * t).sin();
    let bank = 0.030 * (0.17 * t).sin() + 0.012 * (0.43 * t).sin();
    let nose = -0.045 + 0.008 * (0.29 * t).sin();
    upright([CABIN_R * c, y, -CABIN_R * s], [-c - 0.04 * s, nose, s - 0.04 * c], [0.0, 1.0, 0.0], bank)
}

/// Over a planet the camera is the pilot: it looks ahead and up as given, and
/// leans with the ship.
pub fn sway(ahead: [f64; 3], up: [f64; 3], t: f64) -> [[f64; 3]; 2] {
    let nose = 0.008 * (0.29 * t).sin();
    let bank = 0.045 * (0.17 * t).sin() + 0.014 * (0.43 * t).sin();
    let [_, ahead, up] = upright([0.0; 3], std::array::from_fn(|j| ahead[j] + nose * up[j]), up, bank);
    [ahead, up]
}

/// Forward and up of a head turned by yaw (to its right) and pitch (up) there.
pub fn head([_, ahead, above]: Pose, yaw: f64, pitch: f64) -> [[f64; 3]; 2] {
    let right = cross3(ahead, above);
    let ((sy, cy), (sp, cp)) = (yaw.sin_cos(), pitch.sin_cos());
    let flat: [f64; 3] = std::array::from_fn(|j| cy * ahead[j] + sy * right[j]);
    [std::array::from_fn(|j| cp * flat[j] + sp * above[j]), std::array::from_fn(|j| cp * above[j] - sp * flat[j])]
}

/// Camera around it: yaw from behind, towards its right, the side of the hole.
pub fn chase([pos, ahead, _]: Pose, yaw: f64, pitch: f64, dist: f64) -> [f64; 3] {
    let flat = norm3([ahead[0], 0.0, ahead[2]]);
    let right = [flat[2], 0.0, -flat[0]];
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    [
        pos[0] + dist * cp * (right[0] * sy - flat[0] * cy),
        pos[1] + dist * sp,
        pos[2] + dist * cp * (right[2] * sy - flat[2] * cy),
    ]
}

/// In the flyby: it crosses the frame ahead of the camera, whose orbit is given,
/// from right to left, `phase` seconds into the film. None while it is out of sight.
pub fn in_flyby(phase: f64, yaw: f64, pitch: f64, dist: f64) -> Option<Pose> {
    const IN: f64 = 8.5;
    const OUT: f64 = 20.5;
    if !(IN..OUT).contains(&phase) {
        return None;
    }
    let k = (phase - IN) / 16.0;
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    let gap = 1.30 - 0.50 * (k * std::f64::consts::PI).sin();
    // Faster at both ends: it comes in and leaves outside the widest frame.
    let ends = 0.75 * (1.0 - 6.0 * k).max(0.0).powi(2) - 9.0 * (k - 0.6).max(0.0).powi(2);
    let side = 1.15 - 2.3 * k + ends;
    let r = dist * cp - gap;
    // Right of the camera is where yaw grows.
    let pos = [r * sy + side * cy, dist * sp - 0.20, r * cy - side * sy];
    Some(upright(pos, [-cy - 1.6 * sy, 0.10, sy - 1.6 * cy], [0.0, 1.0, 0.0], 0.0))
}

/// Over the ocean, on a circle between the sea view and its wave, which lifts it
/// as it passes. The planet's frame: its centre, the direction of the hole, the
/// side, up; the yaw and pitch of the view. Over the ice, on the same circle
/// at the altitude ice[0], or as near to it as the land and the clouds let it,
/// ice[1] times as wide and ice[2] to the side of the view.
pub fn over_sea(
    centre: [f64; 3],
    [to_hole, side, up]: Pose,
    [yaw, pitch]: [f64; 2],
    t: f64,
    ice: Option<[f64; 3]>,
) -> Pose {
    let around = |yaw: f64, pitch: f64| -> [f64; 3] {
        let (sp, cp) = pitch.sin_cos();
        let (sy, cy) = yaw.sin_cos();
        std::array::from_fn(|j| -to_hole[j] * cp * cy + side[j] * cp * sy + up[j] * sp)
    };
    let [_, wide, aside] = ice.unwrap_or([0.0, 1.0, -0.002]);
    let at = |t: f64| {
        let (s, c) = (0.05 * t).sin_cos();
        (yaw + 0.013 + 0.002 * wide * c, pitch + aside + 0.006 * wide * s)
    };
    let (y, p) = at(t);
    let zenith = around(y, p);
    let (y1, p1) = at(t + 0.1);
    let next = around(y1, p1);
    let over = sea::place(y, p);
    let high = ice.map_or_else(|| (sea::floor(over, t) + 0.0004).max(0.0044), |[want, ..]| ice::fly(over, want));
    let k = PLANET_RADIUS as f64 * (1.0 + high);
    let pos = std::array::from_fn(|j| centre[j] + k * zenith[j]);
    upright(pos, std::array::from_fn(|j| next[j] - zenith[j]), zenith, 0.20)
}

pub fn sea_size() -> f64 {
    SHIP_SIZE_SEA * PLANET_RADIUS as f64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::{CameraController, FLYBY_PERIOD, RenderState, Shot};
    use crate::settings::Settings;

    fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }

    fn length(a: [f32; 3]) -> f32 {
        dot(a, a).sqrt()
    }

    /// Where a straight line shows it: across and up, in half-heights of the frame.
    fn seen(state: &RenderState) -> Option<[f32; 2]> {
        let ship = state.ship?;
        let to: [f32; 3] = std::array::from_fn(|j| ship.pos[j] - state.cam_pos[j]);
        let axis = |i: usize| -> [f32; 3] { std::array::from_fn(|j| state.cam_rot[3 * i + j]) };
        let depth = -dot(to, axis(2));
        (depth > 0.0).then(|| [0, 1].map(|i| dot(to, axis(i)) * state.focal / depth))
    }

    fn shown(shot: &str, disk_time: f64) -> (CameraController, Settings) {
        let (mut cam, mut settings) = (CameraController::default(), Settings::default());
        cam.disk_time = disk_time;
        cam.shoot(&mut settings, Shot::find(shot).unwrap(), 1000.0, false);
        (cam, settings)
    }

    /// In the film the ship comes in and leaves by the sides, flows from one
    /// frame to the next, and stays over the gas, never near the lens.
    #[test]
    fn crosses_the_flyby() {
        let (mut cam, settings) = shown("flyby", 0.0);
        let mut last: Option<(ShipView, f32)> = None;
        let mut frames = 0;
        for k in 0..(FLYBY_PERIOD * 60.0) as i32 {
            let now = 1000.0 + k as f64 * 1000.0 / 60.0;
            let state = cam.step(&settings, now, 1000.0 / 60.0, 1280, 720, 120.0, 0.6);
            // Behind the camera counts as far to the side.
            let here = state.ship.map(|ship| (ship, seen(&state).map_or(9.0, |p| p[0])));
            match (last, here) {
                (None, Some((_, x))) => assert!(x > EDGE, "comes in at {x}"),
                (Some((_, x)), None) => assert!(x < -EDGE, "leaves at {x}"),
                (Some((a, _)), Some((b, x))) => {
                    assert!(length(std::array::from_fn(|j| b.pos[j] - a.pos[j])) < 0.08, "{k}");
                    let gap = length(std::array::from_fn(|j| b.pos[j] - state.cam_pos[j]));
                    assert!(gap > 8.0 * b.size, "{k}: {gap}");
                    assert!((0.15..1.2).contains(&b.pos[1]), "{k}: {}", b.pos[1]);
                    frames += i32::from(x.abs() < 1.7);
                }
                (None, None) => {}
            }
            last = here;
        }
        assert!((240..720).contains(&frames), "{frames} frames in sight");
    }
    /// Half the width of a 21:9 frame, in half-heights.
    const EDGE: f32 = 2.4;

    /// In its own view it stays centred, whatever the time and the way around it.
    #[test]
    fn its_view_follows_it() {
        for (yaw, pitch, dist) in [(SHIP_YAW, SHIP_PITCH, SHIP_DIST), (-2.0, 1.2, SHIP_DIST_MIN), (4.0, -1.2, SHIP_DIST_MAX)] {
            for t in [0.0, 37.0, 9_000.0] {
                let (mut cam, settings) = shown("ship", t);
                [cam.ship_yaw, cam.ship_pitch, cam.ship_dist] = [yaw, pitch, dist];
                let state = cam.step(&settings, 1016.0, 16.0, 1280, 720, 120.0, 0.6);
                let [x, y] = seen(&state).unwrap();
                assert!(x.abs() < 1e-3 && (-0.4..0.0).contains(&y), "{x} {y}");
                let gap = length(std::array::from_fn(|j| state.ship.unwrap().pos[j] - state.cam_pos[j]));
                assert!((gap as f64 / dist - 1.0).abs() < 1e-3, "{gap}");
            }
        }
    }

    /// Aboard, the hole stays behind the glass, the eye outside the ring's thick
    /// gas, and the head turns to its right and up without rolling.
    #[test]
    fn its_cockpit_faces_the_hole() {
        for t in [0.0, 37.0, 9_000.0] {
            let (mut cam, settings) = shown("cabin", t);
            let state = cam.step(&settings, 1016.0, 16.0, 1280, 720, 120.0, 0.6);
            let ship = state.ship.unwrap();
            assert!(ship.inside && ship.pos == state.cam_pos);
            let rot = state.cam_rot;
            let row = |i: usize| [rot[3 * i], rot[3 * i + 1], rot[3 * i + 2]];
            let hole = state.cam_pos.map(|x| -x);
            let ahead = -dot(row(2), hole);
            let [x, y] = [0, 1].map(|i| dot(row(i), hole) * state.focal / ahead);
            assert!(ahead > 0.0 && x.abs() < 0.3 && y.abs() < 0.3, "{x} {y}");
            for i in 0..3 {
                for j in 0..=i {
                    assert!((dot(row(i), row(j)) - f32::from(i == j)).abs() < 1e-5);
                }
            }
            [cam.cabin[0], cam.cabin[1]] = [0.5, 0.0];
            let right = cam.step(&settings, 1016.0, 0.0, 1280, 720, 120.0, 0.6);
            assert!(-dot(row(0), [right.cam_rot[6], right.cam_rot[7], right.cam_rot[8]]) > 0.4);
            [cam.cabin[0], cam.cabin[1]] = [0.0, 0.5];
            let up = cam.step(&settings, 1016.0, 0.0, 1280, 720, 120.0, 0.6);
            assert!(-dot(row(1), [up.cam_rot[6], up.cam_rot[7], up.cam_rot[8]]) > 0.4);
        }
    }

    /// Over the ocean it flies above most of the waves, level with the camera's
    /// horizon, nose first, and only once the sea has been shown.
    #[test]
    fn skims_the_ocean() {
        let (mut cam, settings) = shown("arrival", 0.0);
        assert_eq!(cam.step(&settings, 1016.0, 16.0, 1280, 720, 120.0, 0.6).ship, None);
        let planet = PLANET_RADIUS as f64;
        for t in 0..60 {
            let t = t as f64 * 2.5;
            let (mut cam, settings) = shown("sea", t);
            let state = cam.step(&settings, 1016.0, 0.0, 1280, 720, 120.0, 0.6);
            let centre = crate::camera::planet_center(&settings, t);
            let ship = state.ship.expect("the ship over the sea");
            let from: [f32; 3] = std::array::from_fn(|j| ship.pos[j] - centre[j] as f32);
            let gap = length(std::array::from_fn(|j| ship.pos[j] - state.cam_pos[j]));
            // Between the view and its wave, before the crest.
            let height = length(from) as f64 / planet - 1.0;
            assert!((0.0043..0.011).contains(&height), "{height}");
            assert!((0.005..0.03).contains(&(gap as f64 / planet)), "{gap}");
            assert!(dot(ship.ahead, from).abs() < 1e-3 && dot(ship.above, from) > 0.0);
            assert!(dot(ship.ahead, ship.above).abs() < 1e-5);
        }
    }

    /// It shows nowhere else, nor without the bending of light, which places it.
    #[test]
    fn stays_out_of_the_other_views() {
        for shot in ["wide", "gas", "edge", "globe"] {
            let (mut cam, settings) = shown(shot, 0.0);
            assert_eq!(cam.step(&settings, 1016.0, 16.0, 1280, 720, 120.0, 0.6).ship, None, "{shot}");
        }
        let (mut cam, mut settings) = shown("ship", 0.0);
        settings.lensing = false;
        assert_eq!(cam.step(&settings, 1016.0, 16.0, 1280, 720, 120.0, 0.6).ship, None);
    }

    /// VA1: boarding the tracked ship keeps its exact orbit, heading, thrust load
    /// and previous chase camera — both paused and running at full thrust.
    #[test]
    fn boarding_the_tracked_ship_keeps_its_orbit_and_chase_camera() {
        use crate::sound::{Heard, Score};
        // Peak thrust around t = 27.08 (sin(0.29 * t) ~ +1, load ~ 1.0)
        for &paused in &[true, false] {
            let (mut cam, mut settings) = shown("ship", 27.08);
            settings.paused = paused;
            [cam.ship_yaw, cam.ship_pitch, cam.ship_dist] = [-0.82, 0.27, 0.19];
            let mut score = Score::default();
            let mut now = 1000.0;
            let dt = 1000.0 / 60.0;

            let before = cam.step(&settings, now, dt, 1280, 720, 120.0, 0.6);
            let h_before = Heard::of(&before, &settings);
            assert!(score.step(&h_before, 1.0 / 60.0).cues.is_empty());
            let s_before = before.ship.unwrap();
            assert!(!s_before.inside && !s_before.ocean);
            assert!(h_before.load > 0.99, "peak thrust: {}", h_before.load);

            // Board the tracked ship
            assert!(cam.toggle_aboard(&settings));
            assert!(cam.aboard);
            // Reference at the same instant if paused, or next frame if running
            let same_t = cam.step(&settings, now, 0.0, 1280, 720, 120.0, 0.6);
            let s_same = same_t.ship.unwrap();
            assert!(s_same.inside && !s_same.ocean);
            assert_eq!(s_same.pos, s_before.pos);
            assert_eq!(s_same.ahead, s_before.ahead);
            assert_eq!(s_same.above, s_before.above);
            let h_same = Heard::of(&same_t, &settings);
            assert!((h_same.load - h_before.load).abs() < 1e-9);
            // Valve must NOT fire at the cut into full thrust
            assert!(score.step(&h_same, 1.0 / 60.0).cues.is_empty(), "valve fired on boarding cut");

            // Turn head & zoom inside cockpit: exterior chase must stay untouched
            cam.on_drag(&mut settings, 40.0, -20.0, now);
            cam.on_zoom(&mut settings, -150.0, now);
            assert_eq!([cam.ship_yaw, cam.ship_pitch, cam.ship_dist], [-0.82, 0.27, 0.19]);

            // Advance a few frames while aboard (orbit continues smoothly when running)
            let mut prev_pos = s_same.pos;
            for _ in 0..10 {
                now += dt;
                let st = cam.step(&settings, now, dt, 1280, 720, 120.0, 0.6);
                let sh = st.ship.unwrap();
                assert!(sh.inside);
                let step_d = length(std::array::from_fn(|j| sh.pos[j] - prev_pos[j]));
                if paused {
                    assert!(step_d < 1e-6);
                } else {
                    assert!(step_d > 1e-5 && step_d < 0.02, "orbit continuity: {step_d}");
                }
                prev_pos = sh.pos;
                let _ = score.step(&Heard::of(&st, &settings), 1.0 / 60.0);
            }

            // Leave the ship: exterior pose & chase camera restored
            let aboard_last = cam.step(&settings, now, 0.0, 1280, 720, 120.0, 0.6);
            assert!(cam.toggle_aboard(&settings));
            assert!(!cam.aboard);
            let after = cam.step(&settings, now, 0.0, 1280, 720, 120.0, 0.6);
            let s_after = after.ship.unwrap();
            assert!(!s_after.inside && !s_after.ocean);
            assert_eq!(s_after.pos, aboard_last.ship.unwrap().pos);
            assert_eq!(s_after.ahead, aboard_last.ship.unwrap().ahead);
            assert_eq!(s_after.above, aboard_last.ship.unwrap().above);
            assert_eq!([cam.ship_yaw, cam.ship_pitch, cam.ship_dist], [-0.82, 0.27, 0.19]);
            if paused {
                assert_eq!(after.cam_pos, before.cam_pos);
                assert_eq!(after.cam_rot, before.cam_rot);
            }
            assert!(score.step(&Heard::of(&after, &settings), 1.0 / 60.0).cues.is_empty());
        }
    }
}
