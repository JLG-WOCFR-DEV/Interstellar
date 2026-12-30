//! The ship (MA10, shaders/wgsl/ship.wgsl): where it flies. It gives the disk
//! its scale, over the gas in the flyby and in its own view, and over the
//! waves. index.html holds the same paths.

use crate::camera::{PLANET_RADIUS, cross3, norm3};
use crate::{sea, settings::World};
use std::f64::consts::TAU;

/// Radius of its ring: in Rs over the gas, in planet radii over the ocean.
pub const SHIP_SIZE: f64 = 0.030;
const SHIP_SIZE_SEA: f64 = 0.0006;
/// Its own view: circles of the camera around it, from behind, outside and above.
pub const SHIP_DIST_MIN: f64 = 0.0165;
/// Closer than this the camera leaves the ring for the shuttle docked on its side:
/// its middle, along the axis of the ship.
pub const SHIP_CLOSE: f64 = 0.055;
const SHUTTLE_X: f64 = 0.37 * SHIP_SIZE;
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

/// The close view of the console (QA1): the eye goes from the pilots' to right
/// before the screen of the engines, the first on the left. Its centre, from
/// their eye level (m: ahead, up, to the right), half its height and width, and
/// how its face leans (cabin.wgsl: panelAt).
const SCREEN: [f64; 3] = [1.588, -0.525, -0.557];
const SCREEN_HALF: [f64; 2] = [0.135, 0.105];
const SCREEN_LEAN: [f64; 2] = [0.917, 0.399];
/// Where the glass is ahead of that level (GLASS_X in cabin.wgsl).
pub const GLASS_X: f64 = 1.95;
/// How long the pilot takes to lean there, or back (s).
pub const CONSOLE_TIME: f64 = 0.9;
/// How far the head turns there, and the bounds of its zoom.
pub const CONSOLE_TURN: f64 = 0.45;
pub const CONSOLE_ZOOM: [f64; 2] = [0.75, 2.2];

/// How the pilot at `cabin` (yaw, pitch, distance to the glass) sees once
/// `lean` of the way to the console, turned and zoomed there by `look`: yaw,
/// pitch, and how far the eye has moved (m). The screen fills a tall picture in
/// width and a wide one in height, a little above its middle: the dock is below.
pub fn lean(cabin: [f64; 3], lean: f64, look: [f64; 3], focal: f64, aspect: f64) -> ([f64; 2], [f64; 3]) {
    if lean <= 0.0 {
        return ([cabin[0], cabin[1]], [0.0; 3]);
    }
    let k = lean * lean * (3.0 - 2.0 * lean);
    let away = look[2] * focal * (SCREEN_HALF[0] / 0.60).max(SCREEN_HALF[1] / (0.84 * aspect));
    let below = 0.10 * aspect.min(1.0) * away / focal;
    let [c, s] = SCREEN_LEAN;
    let close = [SCREEN[0] - c * away - s * below, SCREEN[1] + s * away - c * below, SCREEN[2]];
    let from = [GLASS_X - cabin[2], 0.0, 0.0];
    // The shortest way round for a head that has turned a lot.
    let turns = (cabin[0] / TAU).round() * TAU;
    let to = [turns + look[0], look[1] - s.atan2(c)];
    (std::array::from_fn(|i| cabin[i] + k * (to[i] - cabin[i])), std::array::from_fn(|i| k * (close[i] - from[i])))
}

/// The undocking (DET9), in seconds from its start: the shuttle hangs under the
/// ring ship, its roof to the port, then sinks away; the ring slides ahead until
/// it hangs beside the hole. The pilot on the left looks up at it through the
/// roof, and comes back down to the windshield. The ring ends as a point of light.
pub const UNDOCK_LENGTH: f64 = 160.0;
/// When the head is back: where a picture that must not move starts.
pub const UNDOCK_STILL: f64 = 25.0;
const UNDOCK_FREE: f64 = 1.0;
/// A radius of the ring, in metres.
const RING_METRES: f64 = 32.0;
/// The head at the start: its pitch, and the eye from the pilots' eye level (m).
const UNDOCK_PITCH: f64 = 1.36;
const UNDOCK_EYE: [f64; 3] = [0.72, 0.18, -0.60];

fn ease(from: f64, to: f64, t: f64) -> f64 {
    let k = ((t - from) / (to - from)).clamp(0.0, 1.0);
    k * k * k * (k * (6.0 * k - 15.0) + 10.0)
}

/// What the undocking adds to the head of a pilot `dist` behind the glass:
/// pitch, and how far the eye is moved (m).
pub fn undock_seat(t: f64, dist: f64) -> (f64, [f64; 3]) {
    let up = 1.0 - ease(9.0, UNDOCK_STILL, t);
    let from = [GLASS_X - dist, 0.0, 0.0];
    (up * UNDOCK_PITCH, std::array::from_fn(|i| up * (UNDOCK_EYE[i] - from[i])))
}

/// The ring ship then, from the shuttle flying at `craft` whose pilot's eye has
/// moved by `eye` (m) from behind the glass.
pub fn undocked([pos, ahead, above]: Pose, t: f64, eye: [f64; 3]) -> Pose {
    let right = cross3(ahead, above);
    let free = (t - UNDOCK_FREE).max(0.0);
    let gone = (free - 40.0).max(0.0) / 60.0;
    let far = 0.222 + 0.026 * free * free / (1.0 + free / 25.0) * (1.0 + gone * gone * gone);
    // From overhead, round the pane on the left, to that side of the windshield.
    let slide = ease(5.0, 23.0, t);
    let (s, c) = (slide * 1.385).sin_cos();
    let (sy, cy) = (slide * (1.4 * slide - 1.555)).sin_cos();
    let way = [s * cy, c, s * sy];
    // Its port faces the shuttle; it leans towards the light, then to its side.
    let port: [f64; 3] = {
        let (lit, aside) = (0.80 * ease(2.0, 10.0, t) * (1.0 - slide), 0.65 * slide);
        norm3([lit - way[0] + aside * sy, -way[1], -way[2] - aside * cy])
    };
    let world = |v: [f64; 3]| -> [f64; 3] { std::array::from_fn(|j| v[0] * ahead[j] + v[1] * above[j] + v[2] * right[j]) };
    let from = world(std::array::from_fn(|i| far * way[i] - eye[i] / RING_METRES));
    let place = std::array::from_fn(|j| pos[j] + SHIP_SIZE * from[j]);
    upright(place, world(port), ahead, 0.0)
}

/// Load of the engines over the gas, from 0 to 1, and which way it goes: 1 it
/// rises, 0 it holds, -1 it falls (engineLoad in ship.wgsl, engineTrend in cabin.wgsl).
pub fn thrust(t: f64) -> (f64, i32) {
    let (s, c) = (0.29 * t).sin_cos();
    (0.5 + 0.5 * s, i32::from(c > 0.35) - i32::from(c < -0.35))
}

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
    /// Aboard, how far the eye has moved to the console (m: ahead, up, to the right).
    pub lean: [f32; 3],
    /// Without the shuttle of its forward port (DET9).
    pub left: bool,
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
        lean: [0.0; 3],
        left: false,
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
/// Where it stands, and what it looks at.
pub fn chase([pos, ahead, _]: Pose, yaw: f64, pitch: f64, dist: f64) -> [[f64; 3]; 2] {
    let flat = norm3([ahead[0], 0.0, ahead[2]]);
    let right = [flat[2], 0.0, -flat[0]];
    let (sp, cp) = pitch.sin_cos();
    let (sy, cy) = yaw.sin_cos();
    let way = [cp * (right[0] * sy - flat[0] * cy), sp, cp * (right[2] * sy - flat[2] * cy)];
    // Beside the ring its modules sweep by: the camera swings out around them.
    let along: f64 = (0..3).map(|j| way[j] * ahead[j]).sum();
    let clear = ((along.abs() - 0.25) / 0.30).clamp(0.0, 1.0);
    let clear = clear * clear * (3.0 - 2.0 * clear);
    let short = (SHIP_CLOSE - dist).max(0.0) * clear;
    let dist = if dist < SHIP_CLOSE { SHIP_CLOSE - short } else { dist };
    let aim = SHUTTLE_X * along.signum() * short / (SHIP_CLOSE - SHIP_DIST_MIN);
    let at = std::array::from_fn(|j| pos[j] + aim * ahead[j]);
    [std::array::from_fn(|j| at[j] + dist * way[j]), at]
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
/// side, up; the yaw and pitch of the view. Over the ice or the sand, on the same
/// circle at the altitude way[0], or as near to it as the land and the clouds let
/// it, way[1] times as wide and way[2] to the side of the view.
pub fn over_sea(
    centre: [f64; 3],
    [to_hole, side, up]: Pose,
    [yaw, pitch]: [f64; 2],
    t: f64,
    land: Option<(World, [f64; 3])>,
) -> Pose {
    let around = |yaw: f64, pitch: f64| -> [f64; 3] {
        let (sp, cp) = pitch.sin_cos();
        let (sy, cy) = yaw.sin_cos();
        std::array::from_fn(|j| -to_hole[j] * cp * cy + side[j] * cp * sy + up[j] * sp)
    };
    let [_, wide, aside] = land.map_or([0.0, 1.0, -0.002], |(_, way)| way);
    let at = |t: f64| {
        let (s, c) = (0.05 * t).sin_cos();
        (yaw + 0.013 + 0.002 * wide * c, pitch + aside + 0.006 * wide * s)
    };
    let (y, p) = at(t);
    let zenith = around(y, p);
    let (y1, p1) = at(t + 0.1);
    let next = around(y1, p1);
    let over = sea::place(y, p);
    let high = land.map_or_else(|| (sea::floor(over, t) + 0.0004).max(0.0044), |(world, [want, ..])| world.fly(over, want));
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
        for (yaw, pitch, dist) in [(SHIP_YAW, SHIP_PITCH, SHIP_DIST), (-2.0, 1.2, SHIP_CLOSE), (4.0, -1.2, SHIP_DIST_MAX)] {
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

    /// Closer, it goes to the shuttle on its side without a jump, and never
    /// through the ring, the spoke or the hub.
    #[test]
    fn its_view_comes_close_to_a_shuttle() {
        let pose = over_gas(0.6, 37.0);
        let place = |yaw: f64, pitch: f64, dist: f64| {
            let [pos, at] = chase(pose, yaw, pitch, dist);
            let from: [f64; 3] = std::array::from_fn(|j| (pos[j] - pose[0][j]) / SHIP_SIZE);
            let x: f64 = (0..3).map(|j| from[j] * pose[1][j]).sum();
            let r = (from.iter().map(|v| v * v).sum::<f64>() - x * x).max(0.0).sqrt();
            (x, r, std::array::from_fn(|j| (at[j] - pose[0][j]) / SHIP_SIZE))
        };
        for i in 0..360 {
            for pitch in [-1.35, -0.7, 0.0, 0.14, 0.7, 1.35] {
                for k in 0..=40 {
                    let yaw = f64::from(i) * TAU / 360.0;
                    let dist = SHIP_DIST_MIN + (SHIP_CLOSE - SHIP_DIST_MIN) * f64::from(k) / 40.0;
                    let (x, r, _) = place(yaw, pitch, dist);
                    assert!(x.abs() > 0.30 || r > 1.15, "{yaw} {pitch} {dist}: {x} {r}");
                    let (x1, r1, _) = place(yaw + 1e-4, pitch, dist);
                    assert!((x1 - x).abs() + (r1 - r).abs() < 2e-3, "{yaw} {pitch} {dist}");
                }
            }
        }
        let (x, r, at) = place(SHIP_YAW, SHIP_PITCH, SHIP_DIST_MIN);
        assert!(x < -0.7 && r < 0.6, "{x} {r}");
        assert!((length(at.map(|v: f64| v as f32)) - 0.37).abs() < 1e-3);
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

    /// QA1: the pilot leans to the console in both cockpits over the gas, sees the
    /// screen of the engines whole on a phone, a tablet and a desktop, moves there
    /// evenly, and comes back to the very view they left.
    #[test]
    fn the_console_is_read_from_close_by_and_left_as_it_was() {
        for (shot, w, h, paused, still) in [("cabin", 390, 844, false, false), ("ship", 768, 1024, true, false), ("cabin", 1280, 720, true, true), ("ship", 844, 390, false, true)] {
            let (mut cam, mut settings) = shown(shot, 3.0);
            settings.paused = paused;
            cam.reduced_motion = still;
            let clock = std::cell::Cell::new(1000.0);
            let step = |cam: &mut CameraController, settings: &Settings| {
                clock.set(clock.get() + 16.0);
                cam.step(settings, clock.get(), 16.0, w, h, 120.0, 0.6)
            };
            if shot == "ship" {
                assert!(!cam.toggle_console(&settings), "no console from outside");
                cam.toggle_aboard(&settings);
            }
            cam.cabin = [6.6, -0.21, 1.9];
            let before = step(&mut cam, &settings);
            assert_eq!(before.ship.unwrap().lean, [0.0; 3]);
            assert!(cam.toggle_console(&settings) && cam.console());
            let (mut last, mut frames) = (before.ship.unwrap().lean, 0);
            let there = loop {
                let state = step(&mut cam, &settings);
                let eye = state.ship.unwrap().lean;
                let moved = (0..3).map(|j| (eye[j] - last[j]).powi(2)).sum::<f32>().sqrt();
                if moved == 0.0 {
                    break state;
                }
                assert!(still || moved < 0.06, "{shot}: {moved} m in a frame");
                assert!(state.moving);
                (last, frames) = (eye, frames + 1);
            };
            assert!(if still { frames == 1 } else { (50..62).contains(&frames) }, "{frames} frames");
            // Its four corners, in the picture (-1 to 1), clear of its edges, of the
            // top buttons and of the dock, and large enough to read.
            let (yaw, pitch) = (0.0f64, -(SCREEN_LEAN[1].atan2(SCREEN_LEAN[0])));
            let eye = [GLASS_X - cam.cabin[2] + last[0] as f64, last[1] as f64, last[2] as f64];
            let [fwd, up] = head([[0.0; 3], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]], yaw, pitch);
            let aspect = w as f64 / h as f64;
            let mut most = [0.0f64; 2];
            for (a, b) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                let [c, s] = SCREEN_LEAN;
                let p = [SCREEN[0] + a * SCREEN_HALF[0] * s - eye[0], SCREEN[1] + a * SCREEN_HALF[0] * c - eye[1], SCREEN[2] + b * SCREEN_HALF[1] - eye[2]];
                let deep: f64 = (0..3).map(|j| p[j] * fwd[j]).sum();
                let x = there.focal as f64 * p[2] / deep / aspect;
                let y = there.focal as f64 * (0..3).map(|j| p[j] * up[j]).sum::<f64>() / deep;
                assert!(deep > 0.2 && x.abs() < 0.86 && (-0.55..0.75).contains(&y), "{w}x{h}: {x} {y}");
                most = [most[0].max(x.abs()), most[1].max(y.abs())];
            }
            assert!(most[0] > 0.8 || most[1] > 0.6, "{w}x{h}: too small {most:?}");
            // Turned and zoomed there, the view that is left does not move.
            cam.on_drag(&mut settings, 900.0, -900.0, clock.get());
            cam.on_zoom(&mut settings, 5000.0, clock.get());
            assert_eq!(cam.cabin, [6.6, -0.21, 1.9]);
            assert!(cam.toggle_console(&settings) && !cam.console());
            for _ in 0..70 {
                step(&mut cam, &settings);
            }
            let after = step(&mut cam, &settings);
            assert_eq!((after.ship.unwrap().lean, cam.cabin), ([0.0; 3], [6.6, -0.21, 1.9]));
            if paused {
                assert_eq!((after.cam_pos, after.cam_rot), (before.cam_pos, before.cam_rot));
            }
            // Leaving the cockpit closes it, and so does another view of it.
            cam.toggle_console(&settings);
            cam.shoot(&mut settings, Shot::find("cabin").unwrap(), clock.get(), true);
            assert!(!cam.console());
            cam.toggle_console(&settings);
            cam.shoot(&mut settings, Shot::find("wide").unwrap(), clock.get(), false);
            step(&mut cam, &settings);
            assert!(!cam.console() && !cam.toggle_console(&settings));
        }
    }

    /// The word of the console agrees with the load it stands by.
    #[test]
    fn the_thrust_says_which_way_it_goes() {
        let mut seen = [0; 3];
        for i in 0..2200 {
            let t = i as f64 * 0.01;
            let ((a, way), (b, _)) = (thrust(t), thrust(t + 0.01));
            assert!((0.0..=1.0).contains(&a));
            assert!(if way == 0 { (b - a).abs() < 0.0006 } else { (b - a) * way as f64 > 0.0004 }, "{t}: {way}");
            seen[(way + 1) as usize] += 1;
        }
        assert!(seen.iter().all(|&n| n > 300), "{seen:?}");
    }
}
